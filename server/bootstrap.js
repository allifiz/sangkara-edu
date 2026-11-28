import 'dotenv/config';
import {createClient} from '@libsql/client';
import {migrate} from 'drizzle-orm/libsql/migrator';
import {drizzle} from 'drizzle-orm/libsql';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const expected='libsql://sangkara-edu-zhusyren7.aws-ap-southeast-1.turso.io';
if(process.env.VERCEL_ENV!=='preview'||process.env.TURSO_DATABASE_URL!==expected||!process.env.TURSO_AUTH_TOKEN)throw new Error('Unexpected migration target or missing credential');
const client=createClient({url:expected,authToken:process.env.TURSO_AUTH_TOKEN});
const foundation=['schools','users','sessions','students','school_module_states','platform_audit_logs'];
const security=['user_mfa','auth_throttle'];
const migrations=['0000_foundation','0001_security'];
const hashes=await Promise.all(migrations.map(async x=>createHash('sha256').update(await readFile('drizzle/'+x+'.sql','utf8')).digest('hex')));
const names=async()=>(await client.execute("select name from sqlite_master where type='table' and name not like 'sqlite_%'")).rows.map(r=>r.name);
try{
 const before=await names(),known=[...foundation,...security,'__drizzle_migrations'];
 if(before.some(n=>!known.includes(n))||(!before.includes('__drizzle_migrations')&&before.length))throw new Error('Unknown existing schema; refusing migration');
 if(before.includes('__drizzle_migrations')){
 const applied=(await client.execute('select hash from __drizzle_migrations order by created_at')).rows;
 if(applied.length>hashes.length||applied.some((x,i)=>x.hash!==hashes[i]))throw new Error('Unexpected migration history');
 const expectedTables=applied.length===2?[...foundation,...security]:applied.length===1?foundation:[];
 if(expectedTables.some(n=>!before.includes(n))||before.some(n=>n!=='__drizzle_migrations'&&!expectedTables.includes(n)))throw new Error('Schema does not match migration history');
 }
 await migrate(drizzle(client),{migrationsFolder:'drizzle'});
 const after=await names(),applied=(await client.execute('select hash from __drizzle_migrations order by created_at')).rows;
 if([...foundation,...security].some(n=>!after.includes(n))||applied.length!==hashes.length||applied.some((x,i)=>x.hash!==hashes[i]))throw new Error('Schema verification failed');
 console.log('Verified Sangkara Edu cloud schema: '+[...foundation,...security].join(', '));
}finally{client.close();}
