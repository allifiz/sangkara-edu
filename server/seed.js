import {randomUUID} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {db,client} from './db.js';
import {users,schools} from './schema.js';
import {hashPassword} from './security.js';
import {provision} from './tenants.js';
const email=process.env.SUPERADMIN_EMAIL?.trim().toLowerCase(),name=process.env.SUPERADMIN_NAME,password=process.env.SUPERADMIN_INITIAL_PASSWORD;
try{
 if(!email||!name||!password||password.length<16)throw new Error('Set superadmin name, email, password (min 16 chars)');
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
