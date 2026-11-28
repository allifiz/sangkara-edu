import 'dotenv/config';
import {createClient} from '@libsql/client';
import {drizzle} from 'drizzle-orm/libsql';
import * as schema from './schema.js';
const url=process.env.TURSO_DATABASE_URL;
if (!url) throw new Error('TURSO_DATABASE_URL required');
if (process.env.NODE_ENV==='production' && (!url.startsWith('libsql://') || !process.env.TURSO_AUTH_TOKEN)) throw new Error('Production requires remote Turso credentials');
export const client=createClient({url,authToken:process.env.TURSO_AUTH_TOKEN || undefined});
export const db=drizzle(client,{schema});
