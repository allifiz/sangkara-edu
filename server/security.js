import {randomBytes,createHash,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const derive=promisify(scrypt);
const params={N:32768,r:8,p:3,maxmem:64*1024*1024};
export const token=()=>randomBytes(32).toString('base64url');
export const digest=value=>createHash('sha256').update(value).digest('hex');
export const initialPassword=()=>randomBytes(24).toString('base64url');
export async function hashPassword(password){
 const salt=randomBytes(16).toString('hex');
 const hash=await derive(password,salt,64,params);
 return 'scrypt:'+salt+':'+hash.toString('hex');
}
export async function verifyPassword(password,stored){
 const [alg,salt,hex]=stored.split(':');
 if(alg!=='scrypt'||! /^[a-f0-9]{32}$/.test(salt)||! /^[a-f0-9]{128}$/.test(hex))return false;
 const hash=await derive(password,salt,64,params);
 return timingSafeEqual(hash,Buffer.from(hex,'hex'));
}
export const dummyHash='scrypt:'+'0'.repeat(32)+':'+'0'.repeat(128);
