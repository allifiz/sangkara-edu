import {randomBytes,createHmac,createCipheriv,createDecipheriv,timingSafeEqual} from 'node:crypto';
import {and,eq,lt,sql} from 'drizzle-orm';
import {z} from 'zod';
import {db} from './db.js';
import {userMfa,authThrottle,users,sessions} from './schema.js';
import {digest,verifyPassword} from './security.js';
const err=(status,message)=>Object.assign(new Error(message),{status});
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const password=z.string().min(1).max(256);
function base32(bytes){let v=0,bits=0,out='';for(const byte of bytes){v=(v<<8)|byte;bits+=8;while(bits>=5){out+=alphabet[(v>>>(bits-5))&31];bits-=5;}}if(bits)out+=alphabet[(v<<(5-bits))&31];return out;}
function fromBase32(value){let v=0,bits=0,out=[];for(const ch of value.toUpperCase().replace(/=+$/,'')){const n=alphabet.indexOf(ch);if(n<0)throw new Error('Invalid base32');v=(v<<5)|n;bits+=5;if(bits>=8){out.push((v>>>(bits-8))&255);bits-=8;}}return Buffer.from(out);}
export function totpCode(secret,step,digits=6){const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));const h=createHmac('sha1',fromBase32(secret)).update(counter).digest();const offset=h[h.length-1]&15;return String((h.readUInt32BE(offset)&0x7fffffff)%10**digits).padStart(digits,'0');}
export function verifyTotp(secret,code,now=Date.now(),lastStep=-1){if(!/^\d{6}$/.test(code??''))return null;const step=Math.floor(now/30000);for(const c of [step,step-1,step+1])if(c>lastStep&&c>=0&&timingSafeEqual(Buffer.from(totpCode(secret,c)),Buffer.from(code)))return c;return null;}
function key(){const value=process.env.MFA_ENCRYPTION_KEY;if(!/^[a-f0-9]{64}$/i.test(value??''))throw err(503,'MFA belum dikonfigurasi pada server');return Buffer.from(value,'hex');}
export function seal(userId,secret){const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),nonce);cipher.setAAD(Buffer.from(userId));const encrypted=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);return [nonce,cipher.getAuthTag(),encrypted].map(x=>x.toString('base64url')).join('.');}
export function unseal(userId,value){const [nonce,tag,encrypted]=value.split('.').map(x=>Buffer.from(x,'base64url'));const dec=createDecipheriv('aes-256-gcm',key(),nonce);dec.setAAD(Buffer.from(userId));dec.setAuthTag(tag);return Buffer.concat([dec.update(encrypted),dec.final()]).toString('utf8');}
const recoveryHash=(uid,code)=>digest(uid+':'+code.replace(/[ -]/g,'').toUpperCase());
async function throttle(req,scope,identity,limit=20){
 const ip=process.env.VERCEL==='1'?(req.get('x-vercel-forwarded-for')||req.ip||'unknown').split(',')[0].trim():req.ip||'unknown';
 const now=Date.now(),cutoff=now-15*60*1000;
 const limits=[[digest(scope+':pair:'+identity+':'+ip),limit],[digest(scope+':identity:'+identity),limit*2],[digest(scope+':ip:'+ip),100]];
 let blocked=false;
 await db.transaction(async tx=>{
 for(const [k,max] of limits){
 await tx.insert(authThrottle).values({key:k,attempts:1,windowStart:now}).onConflictDoUpdate({target:authThrottle.key,set:{attempts:sql`CASE WHEN ${authThrottle.windowStart} <= ${cutoff} THEN 1 ELSE ${authThrottle.attempts}+1 END`,windowStart:sql`CASE WHEN ${authThrottle.windowStart} <= ${cutoff} THEN ${now} ELSE ${authThrottle.windowStart} END`}});
 const [r]=await tx.select().from(authThrottle).where(eq(authThrottle.key,k));if(r.attempts>max)blocked=true;
 }
 await tx.delete(authThrottle).where(lt(authThrottle.windowStart,now-86400000));
 });
 if(blocked)throw err(429,'Terlalu banyak percobaan. Coba lagi dalam 15 menit.');
}
export const throttleLogin=(req,email)=>throttle(req,'login',email,20);
export async function enforceMfa(uid){if(process.env.SUPERADMIN_REQUIRE_MFA!=='true')return;const [r]=await db.select().from(userMfa).where(eq(userMfa.userId,uid));if(!r?.enabled)throw err(403,'Aktifkan MFA pada menu Keamanan akun');}
export async function consumeMfa(tx,uid,otp){
 const [row]=await tx.select().from(userMfa).where(eq(userMfa.userId,uid));if(!row?.enabled)return;
 if(!otp)throw err(401,'Kode MFA diperlukan');
 const secret=unseal(uid,row.secret),step=verifyTotp(secret,otp,Date.now(),row.lastStep);
 if(step!==null){const r=await tx.update(userMfa).set({lastStep:step}).where(and(eq(userMfa.userId,uid),eq(userMfa.lastStep,row.lastStep)));if(r.rowsAffected!==1)throw err(409,'Kode telah digunakan');return;}
 const hash=recoveryHash(uid,otp),codes=row.recoveryHashes;
 if(!codes.includes(hash))throw err(401,'Kode MFA tidak valid atau sudah digunakan');
 const r=await tx.update(userMfa).set({recoveryHashes:codes.filter(x=>x!==hash)}).where(and(eq(userMfa.userId,uid),eq(userMfa.recoveryHashes,codes)));
 if(r.rowsAffected!==1)throw err(409,'Kode pemulihan telah digunakan');
}
export function registerMfa(app,{auth,ready,log,clearCookie}){
 const owner=(req,res,next)=>{if(req.identity.user.role!=='SUPERADMIN'||req.identity.session.impersonatedSchoolId)throw err(403,'Akses ditolak');next();};
 app.get('/api/auth/mfa/status',auth,ready,owner,async(req,res)=>{const [r]=await db.select().from(userMfa).where(eq(userMfa.userId,req.identity.user.id));res.json({configured:/^[a-f0-9]{64}$/i.test(process.env.MFA_ENCRYPTION_KEY??''),enabled:!!r?.enabled,required:process.env.SUPERADMIN_REQUIRE_MFA==='true',recoveryRemaining:r?.enabled?r.recoveryHashes.length:0});});
 app.post('/api/auth/mfa/setup',auth,ready,owner,async(req,res)=>{
 const u=req.identity.user,input=z.object({currentPassword:password}).strict().parse(req.body);await throttle(req,'mfa',u.id,10);
 if(!await verifyPassword(input.currentPassword,u.passwordHash))throw err(401,'Kata sandi salah');
 const secret=base32(randomBytes(20)),encrypted=seal(u.id,secret),now=Date.now();
 await db.transaction(async tx=>{const [fresh]=await tx.select().from(users).where(eq(users.id,u.id));if(!fresh||fresh.passwordHash!==u.passwordHash)throw err(401,'Kredensial berubah');const [row]=await tx.select().from(userMfa).where(eq(userMfa.userId,u.id));if(row?.enabled)throw err(409,'MFA sudah aktif');await tx.insert(userMfa).values({userId:u.id,secret:encrypted,enabled:false,lastStep:-1,pendingUntil:now+600000,recoveryHashes:[],createdAt:now}).onConflictDoUpdate({target:userMfa.userId,set:{secret:encrypted,enabled:false,lastStep:-1,pendingUntil:now+600000,recoveryHashes:[]}});});
 res.json({secret,issuer:'Sangkara Edu',account:u.email,expiresAt:now+600000});
 });
 app.post('/api/auth/mfa/enable',auth,ready,owner,async(req,res)=>{
 const u=req.identity.user,{code}=z.object({code:z.string().regex(/^\d{6}$/)}).strict().parse(req.body);await throttle(req,'mfa',u.id,10);
 const recoveryCodes=Array.from({length:8},()=>randomBytes(16).toString('hex').toUpperCase());
 await db.transaction(async tx=>{const [r]=await tx.select().from(userMfa).where(eq(userMfa.userId,u.id));if(!r||r.enabled||r.pendingUntil<Date.now())throw err(409,'Mulai ulang pengaturan MFA');const step=verifyTotp(unseal(u.id,r.secret),code);if(step===null)throw err(401,'Kode MFA salah');const updated=await tx.update(userMfa).set({enabled:true,lastStep:step,pendingUntil:0,recoveryHashes:recoveryCodes.map(c=>recoveryHash(u.id,c))}).where(and(eq(userMfa.userId,u.id),eq(userMfa.enabled,false),eq(userMfa.secret,r.secret)));if(updated.rowsAffected!==1)throw err(409,'Pengaturan MFA berubah');await tx.delete(sessions).where(eq(sessions.userId,u.id));await log(tx,u.id,null,'MFA_ENABLED');});
 clearCookie(res);res.json({recoveryCodes});
 });
 app.post('/api/auth/mfa/disable',auth,ready,owner,async(req,res)=>{
 if(process.env.SUPERADMIN_REQUIRE_MFA==='true')throw err(403,'MFA wajib untuk Superadmin');
 const u=req.identity.user,{currentPassword,code}=z.object({currentPassword:password,code:z.string().min(6).max(80)}).strict().parse(req.body);await throttle(req,'mfa',u.id,10);
 if(!await verifyPassword(currentPassword,u.passwordHash))throw err(401,'Kata sandi salah');
 await db.transaction(async tx=>{const [r]=await tx.select().from(userMfa).where(eq(userMfa.userId,u.id));if(!r?.enabled)throw err(409,'MFA tidak aktif');await consumeMfa(tx,u.id,code);await tx.delete(userMfa).where(eq(userMfa.userId,u.id));await tx.delete(sessions).where(eq(sessions.userId,u.id));await log(tx,u.id,null,'MFA_DISABLED');});clearCookie(res);res.json({ok:true});
 });
}
