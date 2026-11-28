import {randomUUID} from 'node:crypto';
import {eq,and} from 'drizzle-orm';
import {db,client} from './db.js';
import {users,sessions,audit,userMfa} from './schema.js';
import {hashPassword,verifyPassword} from './security.js';
const expected='libsql://sangkara-edu-zhusyren7.aws-ap-southeast-1.turso.io';
try{
 const mode=process.argv[2];
 if(!['check','recover'].includes(mode)||process.env.VERCEL_ENV!=='preview'||process.env.TURSO_DATABASE_URL!==expected||!process.env.TURSO_AUTH_TOKEN)throw new Error('Owner maintenance: unexpected target or mode');
 const email=process.env.SUPERADMIN_EMAIL?.trim().toLowerCase();
 if(!email)throw new Error('Owner maintenance: SUPERADMIN_EMAIL missing');
 const [owner]=await db.select().from(users).where(eq(users.email,email));
 if(!owner){console.log('Owner check: account not found for configured email');if(mode==='recover')throw new Error('Recovery refused: existing owner required');}
 else if(owner.role!=='SUPERADMIN'||owner.schoolId!==null||!owner.active){console.log('Owner check: account is not an active platform superadmin');if(mode==='recover')throw new Error('Recovery refused: active platform owner required');}
 else{
 const [mfa]=await db.select({enabled:userMfa.enabled}).from(userMfa).where(eq(userMfa.userId,owner.id));
 if(mode==='check'){
 const initial=process.env.SUPERADMIN_INITIAL_PASSWORD;
 const match=initial?await verifyPassword(initial,owner.passwordHash):null;
 console.log('Owner check: active platform account exists; initial password '+(match===null?'not configured':match?'matches stored hash':'does not match stored hash')+'; first-login change '+(owner.mustChange?'required':'not required')+'; MFA '+(mfa?.enabled?'enabled':'not enabled'));
 }else{
 const next=process.env.SUPERADMIN_RECOVERY_PASSWORD;
 if(!next||next.length<16||next.length>256||!next.trim())throw new Error('Recovery refused: configure a fresh SUPERADMIN_RECOVERY_PASSWORD (16–256 characters)');
 if(next===process.env.SUPERADMIN_INITIAL_PASSWORD)throw new Error('Recovery refused: use a different, fresh password');
 if(await verifyPassword(next,owner.passwordHash)){console.log('Owner recovery: password already matches; no changes made');}
 else{
 const passwordHash=await hashPassword(next);
 await db.transaction(async tx=>{
 const [fresh]=await tx.select().from(users).where(eq(users.id,owner.id));
 if(!fresh||!fresh.active||fresh.role!=='SUPERADMIN'||fresh.schoolId!==null||fresh.passwordHash!==owner.passwordHash||fresh.email!==email)throw new Error('Recovery refused: owner changed');
 const update=await tx.update(users).set({passwordHash,mustChange:true}).where(and(eq(users.id,owner.id),eq(users.passwordHash,owner.passwordHash)));
 if(update.rowsAffected!==1)throw new Error('Recovery refused: concurrent change');
 await tx.delete(sessions).where(eq(sessions.userId,owner.id));
 await tx.insert(audit).values({id:randomUUID(),actorId:owner.id,schoolId:null,action:'SUPERADMIN_PASSWORD_RECOVERED',createdAt:Date.now()});
 });
 console.log('Owner recovery: password updated, sessions revoked, MFA preserved. Remove recovery secret; change password at next login.');
 }
 }
 }
}finally{client.close();}
