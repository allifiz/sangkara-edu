import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import {rateLimit} from 'express-rate-limit';
import {z,ZodError} from 'zod';
import {randomUUID} from 'node:crypto';
import {eq,and,gt,count} from 'drizzle-orm';
import {db} from './db.js';
import {schools,users,sessions,students,audit,moduleStates} from './schema.js';
import {token,digest,hashPassword,verifyPassword,dummyHash,initialPassword} from './security.js';
import {planQuotas,provision,prepareTenant} from './tenants.js';
import {registerSuite} from './suite.js';
import {registerMfa, consumeMfa, throttleLogin, enforceMfa} from './mfa.js';
export const app=express();
app.disable('x-powered-by');
app.use(helmet(),express.json({limit:'2mb'}),cookieParser());
const production=process.env.NODE_ENV==='production';
const origins=new Set([process.env.APP_ORIGIN,...(process.env.VERCEL==='1'?[process.env.VERCEL_URL,process.env.VERCEL_BRANCH_URL,process.env.VERCEL_PROJECT_PRODUCTION_URL].filter(Boolean).map(host=>'https://'+host):[])].filter(Boolean));
if(!origins.size)throw new Error('APP_ORIGIN required');
if(production && [...origins].some(origin=>!origin.startsWith('https://')))throw new Error('HTTPS origin required');
const cookieName=production?'__Host-edu':'edu';
const cookieOpts={httpOnly:true,secure:production,sameSite:'strict',path:'/'};
const ttl=8*60*60*1000;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const email=z.string().trim().email().max(254).transform(v=>v.toLowerCase());
const password=z.string().min(1).max(256);
const strong=z.string().min(16).max(256);
const id=z.string().uuid();
const plan=z.enum(['Starter','Pro','Enterprise']);
const status=z.enum(['ACTIVE','TRIAL','SUSPENDED']);
const schoolInput=z.object({name:z.string().trim().min(2).max(150),slug:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(63),level:z.string().min(2).max(30),address:z.string().min(2).max(500),email,accent:z.string().regex(/^#[0-9a-fA-F]{6}$/),plan,quota:z.number().int().min(1).max(100000).optional(),adminName:z.string().min(2).max(150),adminEmail:email,demo:z.boolean().optional()});
const baseDomain=(process.env.TENANT_BASE_DOMAIN??'').trim().toLowerCase();
if(baseDomain&&!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(baseDomain))throw new Error('Invalid TENANT_BASE_DOMAIN');
async function allowedOrigin(req){
 const origin=req.get('origin');if(origins.has(origin))return true;
 if(!baseDomain||!origin)return false;
 try{
 const url=new URL(origin);if(url.protocol!=='https:'||url.origin!==origin||url.port||url.hostname!==req.get('host')?.toLowerCase())return false;
 if(!url.hostname.endsWith('.'+baseDomain))return false;
 const slug=url.hostname.slice(0,-baseDomain.length-1);if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)||['www','app','admin','api'].includes(slug))return false;
 const [s]=await db.select({id:schools.id,status:schools.status}).from(schools).where(eq(schools.slug,slug));return !!s&&s.status!=='SUSPENDED';
 }catch{return false;}
}
app.use('/api',async(req,res,next)=>{
 res.set('Cache-Control','no-store');
 if(!['GET','HEAD','OPTIONS'].includes(req.method)&&!await allowedOrigin(req))return next(fail(403,'Invalid origin'));
 next();
});
const safeUser=u=>({id:u.id,name:u.name,email:u.email,role:u.role,schoolId:u.schoolId,mustChange:u.mustChange});
const log=(tx,actorId,schoolId,action)=>tx.insert(audit).values({id:randomUUID(),actorId,schoolId,action,createdAt:Date.now()});
async function issue(res,userId,schoolId=null){
 const raw=token();
 await db.insert(sessions).values({tokenHash:digest(raw),userId,impersonatedSchoolId:schoolId,expiresAt:Date.now()+ttl,createdAt:Date.now()});
 res.cookie(cookieName,raw,{...cookieOpts,maxAge:ttl});
}
async function auth(req,res,next){
 const raw=req.cookies[cookieName];
 if(!raw||typeof raw!=='string')throw fail(401,'Silakan masuk');
 const [row]=await db.select({session:sessions,user:users}).from(sessions).innerJoin(users,eq(sessions.userId,users.id)).where(and(eq(sessions.tokenHash,digest(raw)),gt(sessions.expiresAt,Date.now())));
 if(!row||!row.user.active)throw fail(401,'Sesi tidak valid');
 req.identity=row;
 if(row.user.schoolId){
  const [school]=await db.select().from(schools).where(eq(schools.id,row.user.schoolId));
  if(!school||school.status==='SUSPENDED')throw fail(403,'Layanan sekolah ditangguhkan');
 }
 next();
}
function ready(req,res,next){if(req.identity.user.mustChange)throw fail(403,'Ubah kata sandi terlebih dahulu');next();}
async function superadmin(req,res,next){if(req.identity.user.role!=='SUPERADMIN'||req.identity.session.impersonatedSchoolId)throw fail(403,'Akses ditolak');await enforceMfa(req.identity.user.id);next();}
async function tenant(req,res,next){
 const {user,session}=req.identity;
 const schoolId=user.role==='SUPERADMIN'?session.impersonatedSchoolId:user.role==='SCHOOL_ADMIN'?user.schoolId:null;
 if(!schoolId)throw fail(403,'Akses tenant ditolak');
 if(user.role==='SUPERADMIN')await enforceMfa(user.id);
 const [school]=await db.select().from(schools).where(eq(schools.id,schoolId));
 if(!school||school.status==='SUSPENDED')throw fail(403,'Layanan sekolah ditangguhkan');
 req.school=school;next();
}
app.get('/api/health',async(req,res)=>{await db.select({id:schools.id}).from(schools).limit(1);res.json({ok:true});});
app.post('/api/auth/login',async(req,res)=>{
 const input=z.object({email,password,otp:z.string().trim().max(80).optional()}).strict().parse(req.body);
 await throttleLogin(req,input.email);
 const [u]=await db.select().from(users).where(eq(users.email,input.email));
 const valid=await verifyPassword(input.password,u?.passwordHash??dummyHash);
 if(!u||!u.active||!valid)throw fail(401,'Email atau kata sandi salah');
 const raw=token(),old=req.cookies[cookieName];
 const user=await db.transaction(async tx=>{
 const [fresh]=await tx.select().from(users).where(eq(users.id,u.id));
 if(!fresh||!fresh.active||fresh.passwordHash!==u.passwordHash)throw fail(401,'Kredensial berubah; masuk ulang');
 if(fresh.schoolId){const [s]=await tx.select().from(schools).where(eq(schools.id,fresh.schoolId));if(!s||s.status==='SUSPENDED')throw fail(403,'Layanan sekolah ditangguhkan');}
 if(fresh.role==='SUPERADMIN')await consumeMfa(tx,fresh.id,input.otp);
 if(typeof old==='string')await tx.delete(sessions).where(eq(sessions.tokenHash,digest(old)));
 await tx.update(users).set({lastLogin:Date.now()}).where(eq(users.id,fresh.id));
 await tx.insert(sessions).values({tokenHash:digest(raw),userId:fresh.id,expiresAt:Date.now()+ttl,createdAt:Date.now()});
 return fresh;
 });
 res.cookie(cookieName,raw,{...cookieOpts,maxAge:ttl});res.json({user:safeUser(user),impersonatedSchoolId:null});
});
app.post('/api/auth/logout',async(req,res)=>{const raw=req.cookies[cookieName];if(raw)await db.delete(sessions).where(eq(sessions.tokenHash,digest(raw)));res.clearCookie(cookieName,cookieOpts).json({ok:true});});
app.get('/api/auth/me',auth,(req,res)=>res.json({user:safeUser(req.identity.user),impersonatedSchoolId:req.identity.session.impersonatedSchoolId}));
app.post('/api/auth/change-password',auth,async(req,res)=>{
 if(req.identity.session.impersonatedSchoolId)throw fail(403,'Akhiri impersonasi dahulu');
 const input=z.object({currentPassword:password,newPassword:strong}).parse(req.body),u=req.identity.user;
 if(!await verifyPassword(input.currentPassword,u.passwordHash))throw fail(401,'Kata sandi salah');
 const hash=await hashPassword(input.newPassword);
 await db.transaction(async tx=>{
 const result=await tx.update(users).set({passwordHash:hash,mustChange:false}).where(and(eq(users.id,u.id),eq(users.passwordHash,u.passwordHash)));
 if(!result.rowsAffected)throw fail(409,'Kredensial telah berubah');
 await tx.delete(sessions).where(eq(sessions.userId,u.id));
 });
 res.clearCookie(cookieName,cookieOpts).json({ok:true});
});
app.get('/api/public/schools',async(req,res)=>res.json(await db.select({slug:schools.slug,name:schools.name,level:schools.level,accent:schools.accent}).from(schools).where(eq(schools.status,'ACTIVE'))));
app.get('/api/public/schools/:slug',async(req,res)=>{
 const [s]=await db.select({slug:schools.slug,name:schools.name,level:schools.level,address:schools.address,email:schools.email,accent:schools.accent,status:schools.status}).from(schools).where(eq(schools.slug,req.params.slug));
 if(!s||s.status==='SUSPENDED')throw fail(404,'Sekolah tidak ditemukan');res.json(s);
});
app.get('/api/superadmin/schools',auth,ready,superadmin,async(req,res)=>res.json(await db.select().from(schools)));
app.post('/api/superadmin/schools',auth,ready,superadmin,async(req,res)=>{
 const input=schoolInput.parse(req.body),prepared=await prepareTenant(input);
 const school=await db.transaction(async tx=>{
 if((await tx.select({id:schools.id}).from(schools).where(eq(schools.slug,input.slug))).length)throw fail(409,'Slug sudah digunakan');
 if((await tx.select({id:users.id}).from(users).where(eq(users.email,input.adminEmail))).length)throw fail(409,'Email sudah digunakan');
 return provision(tx,input,req.identity.user.id,prepared.passwordHash,prepared.ids);
 });
 res.status(201).json({school,credentials:{email:input.adminEmail,password:prepared.password}});
});
app.patch('/api/superadmin/schools/:id',auth,ready,superadmin,async(req,res)=>{
 const schoolId=id.parse(req.params.id),input=z.object({status:status.optional(),plan:plan.optional(),quota:z.number().int().min(1).max(100000).optional(),accent:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()}).strict().parse(req.body);
 if(!Object.keys(input).length)throw fail(400,'Tidak ada perubahan');
 await db.transaction(async tx=>{
 const [s]=await tx.select().from(schools).where(eq(schools.id,schoolId));if(!s)throw fail(404,'Sekolah tidak ditemukan');
 const quota=input.quota??(input.plan?planQuotas[input.plan]:s.quota);
 const [n]=await tx.select({n:count()}).from(students).where(eq(students.schoolId,schoolId));if(n.n>quota)throw fail(409,'Kuota lebih kecil dari jumlah siswa');
 await tx.update(schools).set({...input,quota}).where(eq(schools.id,schoolId));
 await log(tx,req.identity.user.id,schoolId,'SCHOOL_UPDATED');
 });res.json({ok:true});
});
app.post('/api/superadmin/schools/:id/reset-password',auth,ready,superadmin,async(req,res)=>{
 const schoolId=id.parse(req.params.id),raw=initialPassword(),hash=await hashPassword(raw);
 const admin=await db.transaction(async tx=>{
 const [u]=await tx.select().from(users).where(and(eq(users.schoolId,schoolId),eq(users.role,'SCHOOL_ADMIN')));if(!u)throw fail(404,'Admin tidak ditemukan');
 await tx.update(users).set({passwordHash:hash,mustChange:true}).where(eq(users.id,u.id));await tx.delete(sessions).where(eq(sessions.userId,u.id));await log(tx,req.identity.user.id,schoolId,'ADMIN_PASSWORD_RESET');return u;
 });res.json({credentials:{email:admin.email,password:raw}});
});
app.post('/api/superadmin/schools/:id/impersonate',auth,ready,superadmin,async(req,res)=>{
 const schoolId=id.parse(req.params.id);
 await db.transaction(async tx=>{
 const [s]=await tx.select().from(schools).where(eq(schools.id,schoolId));if(!s||s.status==='SUSPENDED')throw fail(403,'Tenant tidak tersedia');
 await tx.update(sessions).set({impersonatedSchoolId:schoolId}).where(eq(sessions.tokenHash,req.identity.session.tokenHash));await log(tx,req.identity.user.id,schoolId,'IMPERSONATION_START');
 });res.json({ok:true});
});
app.post('/api/auth/end-impersonation',auth,ready,async(req,res)=>{
 const {user,session}=req.identity;if(user.role!=='SUPERADMIN'||!session.impersonatedSchoolId)throw fail(403,'Akses ditolak');
 await db.transaction(async tx=>{await tx.update(sessions).set({impersonatedSchoolId:null}).where(eq(sessions.tokenHash,session.tokenHash));await log(tx,user.id,session.impersonatedSchoolId,'IMPERSONATION_END');});res.json({ok:true});
});
app.get('/api/tenant/students',auth,ready,tenant,async(req,res)=>res.json({school:req.school,students:await db.select().from(students).where(eq(students.schoolId,req.school.id))}));
app.post('/api/tenant/students',auth,ready,tenant,async(req,res)=>{
 const input=z.object({number:z.string().trim().min(1).max(50),name:z.string().trim().min(2).max(150),className:z.string().trim().min(1).max(50)}).strict().parse(req.body),schoolId=req.school.id;
 const student=await db.transaction(async tx=>{
 const [suite]=await tx.select().from(moduleStates).where(and(eq(moduleStates.schoolId,schoolId),eq(moduleStates.key,'edu:students')));if(suite)throw fail(409,'Gunakan direktori siswa Sangkara Edu');
 const [s]=await tx.select().from(schools).where(eq(schools.id,schoolId));if(!s||s.status==='SUSPENDED')throw fail(403,'Layanan ditangguhkan');
 const [n]=await tx.select({n:count()}).from(students).where(eq(students.schoolId,schoolId));if(n.n>=s.quota)throw fail(409,'Kuota siswa penuh');
 const [existing]=await tx.select({id:students.id}).from(students).where(and(eq(students.schoolId,schoolId),eq(students.number,input.number)));if(existing)throw fail(409,'Nomor siswa sudah digunakan');
 const record={id:randomUUID(),schoolId,...input,createdAt:Date.now()};await tx.insert(students).values(record);await log(tx,req.identity.user.id,schoolId,'STUDENT_CREATED');return record;
 });res.status(201).json(student);
});
registerMfa(app,{auth,ready,log,clearCookie:res=>res.clearCookie(cookieName,cookieOpts)});
registerSuite(app,{auth,ready,superadmin,tenant,fail,log});
app.use('/api',(req,res)=>res.status(404).json({error:'Endpoint tidak ditemukan'}));
app.use((err,req,res,next)=>{if(res.headersSent)return next(err);if(err instanceof ZodError)return res.status(400).json({error:'Data tidak valid',issues:err.issues.map(i=>({path:i.path,message:i.message}))});if(err.status&&err.status<500)return res.status(err.status).json({error:err.message});console.error('API error',err.code??err.name);res.status(500).json({error:'Terjadi kesalahan server'});});
