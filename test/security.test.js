import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hashPassword,verifyPassword,token,digest} from '../server/security.js';
test('salted password hashes and verification',async()=>{const p='example-long-password';const a=await hashPassword(p),b=await hashPassword(p);assert.notEqual(a,b);assert.equal(await verifyPassword(p,a),true);assert.equal(await verifyPassword('wrong',a),false);});
test('session tokens are random and hashed',()=>{const a=token();assert.notEqual(a,token());assert.equal(digest(a).length,64);assert.notEqual(a,digest(a));});
