import 'dotenv/config';
import {createClient} from '@libsql/client';
import {migrate} from 'drizzle-orm/libsql/migrator';
import {drizzle} from 'drizzle-orm/libsql';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const expected='libsql://sangkara-edu-zhusyren7.aws-ap-southeast-1.turso.io';
if(process.env.VERCEL_ENV!=='preview'||process.env.TURSO_DATABASE_URL!==expected||!process.env.TURSO_AUTH_TOKEN)throw new Error('Unexpected migration target or missing credential');
const client=createClient({url:expected,authToken:process.env.TURSO_AUTH_TOKEN});
try{
 const tables=['schools','users','sessions','students','school_module_states','platform_audit_logs'];
 const names=async()=>(await client.execute("select name from sqlite_master where type='table' and name not like 'sqlite_%'")).rows.map(r=>r.name);
 const before=await names();
 if(before.some(n=>![...tables,'__drizzle_migrations'].includes(n))||(!before.includes('__drizzle_migrations')&&before.length))throw new Error('Unknown existing schema; refusing migration');
 if(before.includes('__drizzle_migrations')){
  const hash=createHash('sha256').update(await readFile('drizzle/0000_foundation.sql','utf8')).digest('hex');
  const applied=await client.execute('select hash from __drizzle_migrations');
  if(applied.rows.length!==1||applied.rows[0].hash!==hash||tables.some(n=>!before.includes(n)))throw new Error('Unexpected migration state');
 }else await migrate(drizzle(client),{migrationsFolder:'drizzle'});
 const after=await names();
 if(tables.some(n=>!after.includes(n)))throw new Error('Schema verification failed');
 console.log('Verified Sangkara Edu cloud schema: '+tables.join(', '));
}finally{client.close();}
