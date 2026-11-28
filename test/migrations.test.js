import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,copyFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createClient} from '@libsql/client';
import {drizzle} from 'drizzle-orm/libsql';
import {migrate} from 'drizzle-orm/libsql/migrator';
test('additive security migration preserves foundation data and is repeatable',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'edu-migrate-'));const client=createClient({url:'file:'+path.join(dir,'test.db')});
 try{const first=path.join(dir,'initial');await mkdir(path.join(first,'meta'),{recursive:true});const journal=JSON.parse(await readFile('drizzle/meta/_journal.json','utf8'));await writeFile(path.join(first,'meta','_journal.json'),JSON.stringify({...journal,entries:journal.entries.slice(0,1)}));await copyFile('drizzle/0000_foundation.sql',path.join(first,'0000_foundation.sql'));
 await migrate(drizzle(client),{migrationsFolder:first});
 await client.execute({sql:"insert into schools(id,slug,name,level,address,email,accent,plan,student_quota,status,created_at) values(?,?,?,?,?,?,?,?,?,?,?)",args:['test-school','test-slug','Test School','SMA','Test address','test@example.test','#1E3A8A','Starter',150,'TRIAL',1]});
 await migrate(drizzle(client),{migrationsFolder:'drizzle'});await migrate(drizzle(client),{migrationsFolder:'drizzle'});
 const row=await client.execute('select name from schools where id=\'test-school\'');assert.equal(row.rows[0].name,'Test School');
 const tables=(await client.execute("select name from sqlite_master where type='table'")).rows.map(r=>r.name);assert.ok(tables.includes('user_mfa'));assert.ok(tables.includes('auth_throttle'));
 assert.equal((await client.execute('select hash from __drizzle_migrations')).rows.length,2);
 }finally{client.close();await rm(dir,{recursive:true,force:true});}
});
