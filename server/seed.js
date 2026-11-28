import {randomUUID} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {db,client} from './db.js';
import {users,schools} from './schema.js';
import {hashPassword} from './security.js';
import {provision} from './tenants.js';
const email=process.env.SUPERADMIN_EMAIL?.trim().toLowerCase(),name=process.env.SUPERADMIN_NAME?.trim(),password=process.env.SUPERADMIN_INITIAL_PASSWORD;
try{
 const issues=[];
 if(!name)issues.push('SUPERADMIN_NAME is missing or blank');
 if(!email)issues.push('SUPERADMIN_EMAIL is missing or blank');
 else if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)issues.push('SUPERADMIN_EMAIL is invalid');
 if(!password||!password.trim())issues.push('SUPERADMIN_INITIAL_PASSWORD is missing or blank');
 else if(password.length<16||password.length>256)issues.push('SUPERADMIN_INITIAL_PASSWORD must be 16–256 characters');
 if(issues.length)throw new Error('Seed configuration: '+issues.join('; '));
 console.log('Superadmin seed configuration validated');
 const passwordHash=await hashPassword(password);
 await db.transaction(async tx=>{
  let [owner]=await tx.select().from(users).where(eq(users.email,email));
  if(owner && owner.role!=='SUPERADMIN')throw new Error('Email already used');
  if(!owner){owner={id:randomUUID(),name,email,passwordHash,role:'SUPERADMIN',createdAt:Date.now()};await tx.insert(users).values(owner);}
  const [school]=await tx.select().from(schools).where(eq(schools.slug,'sma-cendekia'));
  if(!school)await provision(tx,{slug:'sma-cendekia',name:'SMA Cendekia Nusantara',level:'SMA',address:'Alamat contoh',email:'demo@example.invalid',accent:'#1E3A8A',plan:'Starter',status:'TRIAL'},owner.id,null,{schoolId:randomUUID()});
 });
 console.log('Seed complete. Remove initial password from environment.');
}finally{client.close();}
