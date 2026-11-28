import {randomUUID} from 'node:crypto';
import {schools,users,students,moduleStates,audit} from './schema.js';
import {hashPassword,initialPassword} from './security.js';
export const planQuotas={Starter:150,Pro:500,Enterprise:2000};
export const moduleKeys=['teachers','staff','admissions','payments','attendance','lesson_plans','exams','grades','p5','schedule','articles','letters','student_cards','alumni','facilities','calendar','library','counseling','settings'];
export async function provision(tx,input,actorId,passwordHash,ids){
 const now=Date.now(),schoolId=ids.schoolId;
 const school={id:schoolId,slug:input.slug,name:input.name,level:input.level,address:input.address,email:input.email,accent:input.accent,plan:input.plan,quota:input.quota??planQuotas[input.plan],status:input.status??'TRIAL',createdAt:now};
 await tx.insert(schools).values(school);
 if(input.adminEmail)await tx.insert(users).values({id:ids.adminId,schoolId,name:input.adminName,email:input.adminEmail,passwordHash,role:'SCHOOL_ADMIN',createdAt:now});
 await tx.insert(moduleStates).values(moduleKeys.map(key=>({schoolId,key,state:{items:[],demo:true},version:1,updatedAt:now})));
 if(input.demo!==false) await tx.insert(students).values({id:randomUUID(),schoolId,number:'DEMO-001',name:'Siswa Contoh',className:'X-A',createdAt:now});
 await tx.insert(audit).values({id:randomUUID(),actorId,schoolId,action:'SCHOOL_CREATED',createdAt:now});
 return school;
}
export async function prepareTenant(input){
 const password=initialPassword();
 return {password,passwordHash:await hashPassword(password),ids:{schoolId:randomUUID(),adminId:randomUUID()}};
}
