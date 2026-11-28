import {randomUUID} from 'node:crypto';
import {and,eq,count,desc} from 'drizzle-orm';
import {z} from 'zod';
import {rateLimit} from 'express-rate-limit';
import {db} from './db.js';
import {schools,users,students,moduleStates,audit,sessions} from './schema.js';
import {initialPassword,hashPassword} from './security.js';
import {provision,prepareTenant,planQuotas} from './tenants.js';
import {buildPersonalizedSchoolWorkspace} from './generated/workspaceSeed.js';
const prefix='edu:';
const keys=['academicCycle','articles','students','teachers','staff','attendance','lessonPlans','modules','assignments','submissions','grades','p5Assessments','scheduleConstraints','schedule','ppdbApplicants','tuitionBills','libraryBooks','bookLoans','announcements','counselingRecords','teachingJournals','academicEvents','auditLogs','cbtExams','cbtAttempts','extracurricularClubs','extracurricularMembers','uksVisits','officialLetters','facilityAssets','roomReservations','alumniRecords'];
const objects=new Set(['academicCycle','scheduleConstraints','schedule']);
const statusLabel={ACTIVE:'Aktif',TRIAL:'Trial',SUSPENDED:'Suspended'};
const statusMap={Aktif:'ACTIVE',Trial:'TRIAL',Suspended:'SUSPENDED'};
const monthlyPlanPrice={Starter:350000,Pro:750000,Enterprise:1500000};
const err=(status,message)=>Object.assign(new Error(message),{status});
const str=(max=150)=>z.string().trim().min(1).max(max);
const email=z.string().trim().email().max(254).transform(v=>v.toLowerCase());
const id=z.string().uuid();
const metaSchema=z.object({accreditation:z.string().max(100).default(''),phone:z.string().max(50).default(''),principalName:z.string().max(150).default('')});
const profileSchema=z.object({name:str(),slug:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(63),level:str(30),address:str(500),email,accentColor:z.string().regex(/^#[0-9a-fA-F]{6}$/),planTier:z.enum(['Starter','Pro','Enterprise']),studentQuota:z.number().int().min(1).max(100000),status:z.enum(['Aktif','Trial','Suspended'])}).merge(metaSchema);
const studentShape=z.object({id:str(100),nisn:str(50),name:str(),classGroup:str(50),gender:z.enum(['L','P']),parentName:z.string().max(150),parentPhone:z.string().max(50),email:z.string().max(254),status:z.enum(['Aktif','Cuti','Alumni']),attendanceRate:z.number().min(0).max(100),gpa:z.number().min(0).max(100)}).strict();
const rowWhere=(schoolId,key)=>and(eq(moduleStates.schoolId,schoolId),eq(moduleStates.key,key));
async function row(tx,schoolId,key){return (await tx.select().from(moduleStates).where(rowWhere(schoolId,key)))[0];}
async function save(tx,schoolId,key,state,version){
 const now=Date.now();
 if(version===undefined){await tx.insert(moduleStates).values({schoolId,key,state,version:1,updatedAt:now});return 1;}
 const result=await tx.update(moduleStates).set({state,version:version+1,updatedAt:now}).where(and(rowWhere(schoolId,key),eq(moduleStates.version,version)));
 if(result.rowsAffected!==1)throw err(409,'Data telah berubah. Muat ulang sebelum menyimpan.');
 return version+1;
}
async function put(tx,schoolId,key,state){const old=await row(tx,schoolId,key);return save(tx,schoolId,key,state,old?.version);}
async function getSchool(tx,schoolId){const [s]=await tx.select().from(schools).where(eq(schools.id,schoolId));if(!s)throw err(404,'Sekolah tidak ditemukan');return s;}
function available(s){if(s.status==='SUSPENDED')throw err(403,'Layanan sekolah ditangguhkan');return s;}
async function reconcileStudents(tx,schoolId,oldList,newList,quota){
 const list=z.array(studentShape).max(quota).parse(newList);
 if(new Set(list.map(s=>s.id)).size!==list.length||new Set(list.map(s=>s.nisn)).size!==list.length)throw err(400,'ID/NISN siswa harus unik');
 const oldById=new Map(oldList.map(s=>[s.id,s])),nextById=new Map(list.map(s=>[s.id,s]));
 const relational=await tx.select().from(students).where(eq(students.schoolId,schoolId));
 const existingByNumber=new Map(relational.map(s=>[s.number,s]));
 for(const r of relational){if(!oldList.some(s=>s.nisn===r.number))throw err(409,'Direktori siswa telah berubah. Hubungi administrator.');}
 for(const old of oldList){const next=nextById.get(old.id);if(!next||next.nisn!==old.nisn){const r=existingByNumber.get(old.nisn);if(r)await tx.delete(students).where(and(eq(students.schoolId,schoolId),eq(students.id,r.id)));}}
 for(const next of list){const old=oldById.get(next.id);const existing=old&&old.nisn===next.nisn?existingByNumber.get(old.nisn):null;
 if(existing)await tx.update(students).set({name:next.name,className:next.classGroup}).where(and(eq(students.schoolId,schoolId),eq(students.id,existing.id)));
 else await tx.insert(students).values({id:schoolId+':'+next.id,schoolId,number:next.nisn,name:next.name,className:next.classGroup,createdAt:Date.now()});
 }
}
const mapLegacy=r=>({id:r.id,nisn:r.number,name:r.name,classGroup:r.className,gender:'L',parentName:'',parentPhone:'',email:'',status:'Aktif',attendanceRate:0,gpa:0});
async function init(tx,s,meta,demo){
 if(await row(tx,s.id,prefix+'students'))return;
 const original=buildPersonalizedSchoolWorkspace({name:s.name,slug:s.slug,principalName:meta.principalName||'Kepala Sekolah',address:s.address,email:s.email});
 const legacy=await tx.select().from(students).where(eq(students.schoolId,s.id));
 const base=Object.fromEntries(keys.map(k=>[k,objects.has(k)?original[k]:[]]));
 const useDemo=demo&&legacy.every(r=>r.number==='DEMO-001')&&original.students.length+legacy.length<=s.quota;
 const state=useDemo?original:base;
 if(!useDemo)state.schedule={...original.schedule,slots:[],teacherConflicts:0,roomConflicts:0,morningExactRate:0};
 const legacyStudents=legacy.map(mapLegacy);
 state.students=[...legacyStudents,...(useDemo?original.students.filter(x=>!legacyStudents.some(y=>y.nisn===x.nisn)):[])];
 await reconcileStudents(tx,s.id,legacyStudents,state.students,s.quota);
 for(const k of keys)await save(tx,s.id,prefix+k,state[k]);
 await put(tx,s.id,'platform:profile',meta);
 await put(tx,s.id,'platform:demo',{enabled:useDemo});
}
async function stateRows(tx,schoolId){return new Map((await tx.select().from(moduleStates).where(eq(moduleStates.schoolId,schoolId))).map(r=>[r.key,r]));}
async function profile(tx,s,includeAccounts=false){
 const all=await stateRows(tx,s.id),meta=all.get('platform:profile')?.state??{},stats=await tx.select({n:count()}).from(students).where(eq(students.schoolId,s.id));
 const result={id:s.id,slug:s.slug,name:s.name,level:s.level,address:s.address,email:s.email,accentColor:s.accent,planTier:s.plan,studentQuota:s.quota,status:statusLabel[s.status],phone:meta.phone||'',principalName:meta.principalName||'',accreditation:meta.accreditation||'',studentCount:stats[0].n,teacherCount:all.get(prefix+'teachers')?.state?.length??0,articleCount:all.get(prefix+'articles')?.state?.length??0,createdAt:new Date(s.createdAt).toISOString(),updatedAt:new Date(Math.max(s.createdAt,...[...all.values()].map(r=>r.updatedAt))).toISOString(),demo:all.get('platform:demo')?.state?.enabled??false};
 if(includeAccounts)result.admins=(await tx.select({id:users.id,schoolId:users.schoolId,fullName:users.name,email:users.email,role:users.role,isActive:users.active,lastLoginAt:users.lastLogin,createdAt:users.createdAt}).from(users).where(eq(users.schoolId,s.id))).map(u=>({...u,role:({SCHOOL_ADMIN:'admin',TEACHER:'teacher',STUDENT:'student',PARENT:'parent',STAFF:'staff'})[u.role],personId:all.get('account:'+u.id)?.state?.personId??null,createdAt:new Date(u.createdAt).toISOString(),lastLoginAt:u.lastLoginAt?new Date(u.lastLoginAt).toISOString():null}));
 return result;
}
const handoff=(s,u,password,isReset=false)=>({schoolName:s.name,schoolSlug:s.slug,adminName:u.name,adminEmail:u.email,plainPassword:password,isReset});
const userInput=z.object({fullName:str(),email,role:z.enum(['SCHOOL_ADMIN','TEACHER','STUDENT','PARENT','STAFF']).default('SCHOOL_ADMIN'),personId:z.string().max(100).optional()});
async function issueAccount(tx,s,input,passwordHash){
 if((await tx.select({id:users.id}).from(users).where(eq(users.email,input.email))).length)throw err(409,'Email sudah digunakan');
 const all=await stateRows(tx,s.id);
 if(input.role!=='SCHOOL_ADMIN'){
 const data=all.get(prefix+({TEACHER:'teachers',STAFF:'staff',STUDENT:'students',PARENT:'students'})[input.role])?.state??[];
 if(!input.personId||!data.some(x=>x.id===input.personId))throw err(400,'Pilih identitas yang ada di sekolah ini');
 const existing=await tx.select({id:users.id}).from(users).where(and(eq(users.schoolId,s.id),eq(users.role,input.role)));
 if(existing.some(u=>all.get('account:'+u.id)?.state?.personId===input.personId))throw err(409,'Identitas ini sudah memiliki akun untuk peran tersebut');
 }
 const u={id:randomUUID(),schoolId:s.id,name:input.fullName,email:input.email,role:input.role,passwordHash,createdAt:Date.now()};
 await tx.insert(users).values(u);
 if(input.role!=='SCHOOL_ADMIN'&&input.personId)await put(tx,s.id,'account:'+u.id,{personId:input.personId});
 return u;
}
const directoryShapes={
 students:studentShape.omit({id:true,attendanceRate:true,gpa:true}),
 teachers:z.object({nip:str(50),name:str(),subject:str(),education:str(),email:z.string().max(254),phone:z.string().max(50),weeklyHours:z.number().int().min(0).max(168),status:z.enum(['Tetap','Honorer'])}).strict(),
 staff:z.object({employeeId:str(50),name:str(),division:z.enum(['Tata Usaha','Perpustakaan','Laboratorium','Bimbingan Konseling','Sarana Prasarana','Keuangan']),position:str(),email:z.string().max(254),phone:z.string().max(50),shift:z.enum(['Pagi (07.00–15.00)','Siang (09.00–17.00)']),status:z.enum(['Aktif','Cuti'])}).strict()
};
const directoryAccount=z.object({role:z.enum(['TEACHER','STUDENT','PARENT','STAFF']),email,fullName:str()}).strict();
const directoryRoles={students:['STUDENT','PARENT'],teachers:['TEACHER'],staff:['STAFF']};
const limited=rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:true,legacyHeaders:false});
const publicArticle=a=>({id:a.id,slug:a.slug,title:a.title,subtitle:a.subtitle,category:a.category,author:a.author,publishedAt:a.publishedAt,imageUrl:a.imageUrl,body:Array.isArray(a.body)?a.body.filter(x=>typeof x==='string'):[],comments:Array.isArray(a.comments)?a.comments.map(c=>({id:c.id,author:c.author,content:c.content,createdAt:c.createdAt})):[]});
function publicProfile(s){return {id:s.id,slug:s.slug,name:s.name,level:s.level,address:s.address,email:s.email,accentColor:s.accentColor,status:s.status,phone:s.phone,principalName:s.principalName,accreditation:s.accreditation,demo:s.demo};}
async function actorScope(tx,u,roles){
 if(!roles.includes(u.role)||!u.schoolId)throw err(403,'Peran tidak diizinkan');
 const s=available(await getSchool(tx,u.schoolId)),all=await stateRows(tx,s.id),personId=all.get('account:'+u.id)?.state?.personId;
 const get=k=>all.get(prefix+k)?.state??[],getRow=k=>all.get(prefix+k);
 const key=u.role==='TEACHER'?'teachers':u.role==='STAFF'?'staff':'students';
 const person=get(key).find(x=>x.id===personId);if(!person)throw err(403,'Identitas akun belum terhubung');
 return {s,person,get,getRow,all};
}
function teacherClasses(scope){return new Set([scope.person.homeroomClass,...(scope.get('schedule').slots??[]).filter(x=>x.teacherId===scope.person.id).map(x=>x.classGroup)].filter(Boolean));}
function isoDate(){return new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jakarta'});}
async function replaceRows(tx,scope,key,next){const r=scope.getRow(key);if(!r)throw err(409,'Modul belum tersedia');return save(tx,scope.s.id,r.key,next,r.version);}
export function registerSuite(app,{auth,ready,superadmin,tenant,log}){
 const admin=[auth,ready,superadmin],schoolAdmin=[auth,ready,tenant];
 app.get('/api/suite/config',(_req,res)=>res.json({tenantBaseDomain:process.env.TENANT_BASE_DOMAIN||null}));
 app.get('/api/suite/directory',async(req,res)=>{const list=await db.select().from(schools).where(eq(schools.status,'ACTIVE'));res.json(await Promise.all(list.map(async s=>publicProfile(await profile(db,s)))));});
 app.get('/api/suite/public/:slug',async(req,res)=>{
 const [s]=await db.select().from(schools).where(eq(schools.slug,req.params.slug));if(!s||s.status==='SUSPENDED')throw err(404,'Sekolah tidak tersedia');
 const all=await stateRows(db,s.id),items=k=>all.get(prefix+k)?.state??[],p=await profile(db,s);
 res.json({school:publicProfile(p),articles:items('articles').map(publicArticle),teachers:items('teachers').map(t=>({id:t.id,name:t.name,subject:t.subject,education:t.education})),events:items('academicEvents').map(x=>({id:x.id,title:x.title,dateIso:x.dateIso,dateLabel:x.dateLabel,location:x.location})),facilities:items('facilityAssets').map(x=>({id:x.id,name:x.name,category:x.category})),studentCount:p.studentCount});
 });
 app.post('/api/suite/public/:slug/ppdb',limited,async(req,res)=>{
 const input=z.object({fullName:str(),nisn:z.string().regex(/^\d{10}$/),gender:z.enum(['L','P']),originSchool:str(),track:z.enum(['Prestasi Akademik','Zonasi','Afirmasi & Riset']),averageScore:z.number().min(0).max(100),parentName:str(),parentPhone:z.string().regex(/^[+0-9 ()-]{8,25}$/)}).strict().parse(req.body);
 const applicant=await db.transaction(async tx=>{
 const [s]=await tx.select().from(schools).where(eq(schools.slug,req.params.slug));if(!s||s.status!=='ACTIVE')throw err(404,'PPDB belum tersedia');
 const r=await row(tx,s.id,prefix+'ppdbApplicants');if(!r)throw err(409,'PPDB belum disiapkan');
 if(r.state.some(x=>x.nisn===input.nisn))throw err(409,'Pendaftaran sudah diterima');
 const record={...input,id:randomUUID(),regNumber:'PPDB-'+randomUUID().slice(0,12).toUpperCase(),submittedAt:new Date().toISOString().slice(0,10),status:'Menunggu Verifikasi',verifierNote:''};
 await save(tx,s.id,r.key,[record,...r.state],r.version);return record;
 });res.status(201).json({regNumber:applicant.regNumber});
 });
 app.post('/api/suite/public/:slug/comments',limited,async(req,res)=>{
 const input=z.object({articleId:str(100),author:str(100),content:str(1000)}).strict().parse(req.body);
 await db.transaction(async tx=>{const [s]=await tx.select().from(schools).where(eq(schools.slug,req.params.slug));if(!s||s.status!=='ACTIVE')throw err(404,'Komentar belum tersedia');const r=await row(tx,s.id,prefix+'articles');if(!r?.state.some(x=>x.id===input.articleId))throw err(404,'Artikel tidak ditemukan');
 const next=r.state.map(x=>x.id===input.articleId?{...x,comments:[...(x.comments??[]),{id:randomUUID(),author:input.author,roleLabel:'Pengunjung',content:input.content,createdAt:new Date().toISOString(),likes:0,replies:[]}]}:x);await save(tx,s.id,r.key,next,r.version);
 });res.status(201).json({ok:true});
 });
 app.get('/api/suite/overview',...admin,async(req,res)=>{
 const list=await db.select().from(schools);const profiles=await Promise.all(list.map(s=>profile(db,s,true)));
 const logs=await db.select({id:audit.id,actorEmail:users.email,action:audit.action,targetSchoolName:schools.name,createdAt:audit.createdAt}).from(audit).innerJoin(users,eq(audit.actorId,users.id)).leftJoin(schools,eq(audit.schoolId,schools.id)).orderBy(desc(audit.createdAt)).limit(200);
 res.json({schools:profiles,auditLogs:logs.map(l=>({...l,targetSchoolName:l.targetSchoolName??'Platform',detail:l.action,createdAt:new Date(l.createdAt).toISOString()}))});
 });
 app.post('/api/suite/schools',...admin,async(req,res)=>{
 const input=profileSchema.extend({adminFullName:str(),adminEmail:email,demo:z.boolean().default(true)}).strict().parse(req.body);
 const prepared=await prepareTenant(input);
 const s=await db.transaction(async tx=>{
 if((await tx.select({id:schools.id}).from(schools).where(eq(schools.slug,input.slug))).length)throw err(409,'Slug sudah digunakan');
 if((await tx.select({id:users.id}).from(users).where(eq(users.email,input.adminEmail))).length)throw err(409,'Email sudah digunakan');
 const school=await provision(tx,{name:input.name,slug:input.slug,level:input.level,address:input.address,email:input.email,accent:input.accentColor,plan:input.planTier,quota:input.studentQuota,status:statusMap[input.status],adminName:input.adminFullName,adminEmail:input.adminEmail,demo:false},req.identity.user.id,prepared.passwordHash,prepared.ids);
 await init(tx,school,metaSchema.parse(input),input.demo);return school;
 });res.status(201).json({credential:handoff(s,{name:input.adminFullName,email:input.adminEmail},prepared.password)});
 });
 app.patch('/api/suite/schools/:id',...admin,async(req,res)=>{
 const schoolId=id.parse(req.params.id),input=profileSchema.partial().strict().parse(req.body);
 await db.transaction(async tx=>{
 const s=await getSchool(tx,schoolId),quota=input.studentQuota??(input.planTier?planQuotas[input.planTier]:s.quota);
 const [{n}]=await tx.select({n:count()}).from(students).where(eq(students.schoolId,schoolId));if(n>quota)throw err(409,'Kuota di bawah jumlah siswa');
 if(input.slug&&input.slug!==s.slug&&(await tx.select().from(schools).where(eq(schools.slug,input.slug))).length)throw err(409,'Slug sudah digunakan');
 const {name,slug,level,address,email,accentColor,planTier,status}=input;
 const changes=Object.fromEntries(Object.entries({name,slug,level,address,email,accent:accentColor,plan:planTier,status:status?statusMap[status]:undefined,quota}).filter(([,v])=>v!==undefined));
 await tx.update(schools).set(changes).where(eq(schools.id,schoolId));
 const old=await row(tx,schoolId,'platform:profile'),meta={...old?.state};for(const k of ['accreditation','phone','principalName'])if(input[k]!==undefined)meta[k]=input[k];await put(tx,schoolId,'platform:profile',meta);
 await log(tx,req.identity.user.id,schoolId,'SCHOOL_UPDATED');
 });res.json({ok:true});
 });
 app.post('/api/suite/schools/:id/accounts',...admin,async(req,res)=>{
 const schoolId=id.parse(req.params.id),input=userInput.parse(req.body),password=initialPassword(),hash=await hashPassword(password);
 const credential=await db.transaction(async tx=>{const s=await getSchool(tx,schoolId),u=await issueAccount(tx,s,input,hash);await log(tx,req.identity.user.id,schoolId,'ACCOUNT_CREATED');return handoff(s,u,password);});res.status(201).json({credential});
 });
 app.post('/api/suite/schools/:id/accounts/:uid/reset',...admin,async(req,res)=>{
 const sid=id.parse(req.params.id),uid=id.parse(req.params.uid),password=initialPassword(),hash=await hashPassword(password);
 const credential=await db.transaction(async tx=>{const s=await getSchool(tx,sid);const [u]=await tx.select().from(users).where(and(eq(users.id,uid),eq(users.schoolId,sid)));if(!u)throw err(404,'Akun tidak ditemukan');await tx.update(users).set({passwordHash:hash,mustChange:true}).where(eq(users.id,uid));await tx.delete(sessions).where(eq(sessions.userId,uid));await log(tx,req.identity.user.id,sid,'ACCOUNT_RESET');return handoff(s,u,password,true);});res.json({credential});
 });
 app.get('/api/suite/tenant/accounts',...schoolAdmin,async(req,res)=>res.json((await profile(db,req.school,true)).admins));
 app.post('/api/suite/tenant/accounts',...schoolAdmin,async(req,res)=>{
 const input=userInput.extend({schoolId:id.optional()}).strict().parse(req.body);if(input.schoolId&&input.schoolId!==req.school.id)throw err(403,'Sesi tenant telah berubah');if(input.role==='SCHOOL_ADMIN')throw err(403,'Hanya Superadmin dapat menerbitkan admin sekolah');
 const password=initialPassword(),hash=await hashPassword(password);
 const credential=await db.transaction(async tx=>{const s=available(await getSchool(tx,req.school.id)),u=await issueAccount(tx,s,input,hash);await log(tx,req.identity.user.id,s.id,'ACCOUNT_CREATED');return handoff(s,u,password);});res.status(201).json({credential});
 });
 app.post('/api/suite/tenant/directory/:kind',...schoolAdmin,async(req,res)=>{
 const kind=z.enum(['students','teachers','staff']).parse(req.params.kind);
 const input=z.object({schoolId:id,version:z.number().int().positive(),record:z.unknown(),accounts:z.array(directoryAccount).max(2).default([])}).strict().parse(req.body);
 if(input.schoolId!==req.school.id)throw err(403,'Sesi tenant telah berubah');
 if(input.accounts.some(a=>!directoryRoles[kind].includes(a.role))||new Set(input.accounts.map(a=>a.role)).size!==input.accounts.length||new Set(input.accounts.map(a=>a.email)).size!==input.accounts.length)throw err(400,'Peran atau email akun tidak valid');
 const data=directoryShapes[kind].parse(input.record);
 const prepared=await Promise.all(input.accounts.map(async a=>{const password=initialPassword();return {...a,password,hash:await hashPassword(password)};}));
 const result=await db.transaction(async tx=>{
 const school=available(await getSchool(tx,req.school.id)),r=await row(tx,school.id,prefix+kind);
 if(!r||r.version!==input.version)throw err(409,'Direktori berubah. Muat ulang sebelum menyimpan.');
 const identifier=kind==='students'?'nisn':kind==='teachers'?'nip':'employeeId';
 if(r.state.some(x=>x[identifier]===data[identifier]))throw err(409,'Nomor identitas sudah digunakan');
 if(kind==='students'&&r.state.length>=school.quota)throw err(409,'Kuota siswa penuh');
 if(r.state.length>=10000&&kind!=='students')throw err(409,'Kapasitas direktori tercapai');
 const record={...data,id:randomUUID(),...(kind==='students'?{attendanceRate:0,gpa:0}:{})};
 const next=[record,...r.state];
 if(kind==='students')await reconcileStudents(tx,school.id,r.state,next,school.quota);
 const version=await save(tx,school.id,r.key,next,r.version),credentials=[];
 for(const a of prepared){const u=await issueAccount(tx,school,{role:a.role,fullName:a.fullName,email:a.email,personId:record.id},a.hash);credentials.push({...handoff(school,u,a.password),role:a.role});await log(tx,req.identity.user.id,school.id,'ACCOUNT_CREATED');}
 await log(tx,req.identity.user.id,school.id,'DIRECTORY_PERSON_CREATED');
 return {state:next,version,record,credentials};
 });res.status(201).json(result);
 });
 app.post('/api/suite/tenant/accounts/:uid/reset',...schoolAdmin,async(req,res)=>{
 const uid=id.parse(req.params.uid),{schoolId}=z.object({schoolId:id}).strict().parse(req.body);
 if(schoolId!==req.school.id)throw err(403,'Sesi tenant telah berubah');
 const password=initialPassword(),hash=await hashPassword(password);
 const credential=await db.transaction(async tx=>{const s=available(await getSchool(tx,schoolId));const [u]=await tx.select().from(users).where(and(eq(users.id,uid),eq(users.schoolId,s.id)));if(!u||!['TEACHER','STUDENT','PARENT','STAFF'].includes(u.role))throw err(404,'Akun tidak ditemukan');await tx.update(users).set({passwordHash:hash,mustChange:true}).where(eq(users.id,u.id));await tx.delete(sessions).where(eq(sessions.userId,u.id));await log(tx,req.identity.user.id,s.id,'ACCOUNT_RESET');return {...handoff(s,u,password,true),role:u.role};});res.json({credential});
 });
 app.patch('/api/suite/tenant/accounts/:uid',...schoolAdmin,async(req,res)=>{
 const uid=id.parse(req.params.uid),{schoolId,active}=z.object({schoolId:id,active:z.boolean()}).strict().parse(req.body);
 if(schoolId!==req.school.id)throw err(403,'Sesi tenant telah berubah');
 await db.transaction(async tx=>{const s=available(await getSchool(tx,schoolId));const [u]=await tx.select().from(users).where(and(eq(users.id,uid),eq(users.schoolId,s.id)));if(!u||!['TEACHER','STUDENT','PARENT','STAFF'].includes(u.role))throw err(404,'Akun tidak ditemukan');
 if(active){const all=await stateRows(tx,s.id),personId=all.get('account:'+u.id)?.state?.personId,kind=u.role==='TEACHER'?'teachers':u.role==='STAFF'?'staff':'students';if(!personId||!all.get(prefix+kind)?.state?.some(x=>x.id===personId))throw err(409,'Identitas akun tidak tersedia');}
 await tx.update(users).set({active}).where(eq(users.id,u.id));await tx.delete(sessions).where(eq(sessions.userId,u.id));await log(tx,req.identity.user.id,s.id,active?'ACCOUNT_ACTIVATED':'ACCOUNT_DEACTIVATED');});res.json({ok:true});
 });
 app.post('/api/suite/tenant/initialize',...schoolAdmin,async(req,res)=>{
 await db.transaction(async tx=>{const s=available(await getSchool(tx,req.school.id)),meta=(await row(tx,s.id,'platform:profile'))?.state??{};await init(tx,s,meta,s.slug==='sma-cendekia');});res.json({ok:true});
 });
 app.get('/api/suite/tenant/workspace',...schoolAdmin,async(req,res)=>{
 const all=await stateRows(db,req.school.id);if(!all.has(prefix+'students'))throw err(409,'Workspace belum diinisialisasi');
 res.json({school:await profile(db,req.school),workspace:Object.fromEntries(keys.map(k=>[k,all.get(prefix+k)?.state])),versions:Object.fromEntries(keys.map(k=>[k,all.get(prefix+k)?.version]))});
 });
 app.put('/api/suite/tenant/workspace',...schoolAdmin,async(req,res)=>{
 const input=z.object({schoolId:id,changes:z.record(z.object({version:z.number().int().positive(),state:z.unknown()}).strict())}).strict().parse(req.body);
 if(input.schoolId!==req.school.id)throw err(403,'Sesi tenant telah berubah');
 const entries=Object.entries(input.changes);if(entries.length>keys.length||entries.some(([k])=>!keys.includes(k)))throw err(400,'Modul tidak valid');
 const versions=await db.transaction(async tx=>{
 const s=available(await getSchool(tx,req.school.id)),out={};
 for(const [key,change] of entries){
 const r=await row(tx,s.id,prefix+key);if(!r||r.version!==change.version)throw err(409,'Data diperbarui oleh pengguna lain. Muat ulang.');
 if(key==='students'){if(!Array.isArray(change.state)||change.state.length>s.quota)throw err(409,'Kuota siswa penuh');await reconcileStudents(tx,s.id,r.state,change.state,s.quota);}
 else if(objects.has(key)?(!change.state||typeof change.state!=='object'||Array.isArray(change.state)):(!Array.isArray(change.state)||change.state.length>10000||change.state.some(x=>!x||typeof x!=='object'||Array.isArray(x))))throw err(400,'Format modul tidak valid: '+key);
 out[key]=await save(tx,s.id,r.key,change.state,r.version);
 }
 if(entries.length)await log(tx,req.identity.user.id,s.id,'WORKSPACE_UPDATED');return out;
 });res.json({versions});
 });
 app.get('/api/suite/portal/me',auth,ready,async(req,res)=>{
 const u=req.identity.user;if(!['TEACHER','STUDENT','PARENT','STAFF'].includes(u.role)||!u.schoolId)throw err(403,'Portal peran tidak tersedia');
 const s=available(await getSchool(db,u.schoolId)),all=await stateRows(db,s.id),link=all.get('account:'+u.id)?.state?.personId;
 const get=k=>all.get(prefix+k)?.state??[];
 if(!link)throw err(403,'Identitas akun belum terhubung');
 const out={school:publicProfile(await profile(db,s)),role:u.role,person:null,sections:{}},announcements=get('announcements');
 if(u.role==='STUDENT'||u.role==='PARENT'){
 const student=get('students').find(x=>x.id===link);if(!student)throw err(403,'Data siswa tidak tersedia');
 out.person={name:student.name,nisn:student.nisn,classGroup:student.classGroup};
 for(const k of ['attendance','grades','p5Assessments','tuitionBills','submissions','officialLetters'])out.sections[k]=get(k).filter(x=>x.studentId===student.id);
 out.sections.assignments=get('assignments').filter(x=>x.classGroup===student.classGroup);
 if(u.role==='STUDENT')out.exams=get('cbtExams').filter(x=>x.status==='Aktif'&&x.classGroup===student.classGroup).map(x=>({id:x.id,title:x.title,subject:x.subject,durationMinutes:x.durationMinutes,completed:get('cbtAttempts').some(a=>a.examId===x.id&&a.studentId===student.id)}));
 out.sections.cbtAttempts=get('cbtAttempts').filter(x=>x.studentId===student.id);
 out.sections.schedule=(get('schedule').slots??[]).filter(x=>x.classGroup===student.classGroup);
 out.sections.announcements=announcements.filter(x=>['Seluruh Civitas','Siswa & Orang Tua',student.classGroup].includes(x.audience));
 }else if(u.role==='TEACHER'){
 const teacher=get('teachers').find(x=>x.id===link);if(!teacher)throw err(403,'Data guru tidak tersedia');
 out.person={name:teacher.name,subject:teacher.subject};const assigned=teacherClasses({person:teacher,get});out.assignedStudents=get('students').filter(x=>assigned.has(x.classGroup)&&x.status==='Aktif').map(x=>({id:x.id,name:x.name,classGroup:x.classGroup}));out.sections.schedule=(get('schedule').slots??[]).filter(x=>x.teacherId===link);out.sections.assignments=get('assignments').filter(x=>x.teacherName===teacher.name&&x.subject===teacher.subject);out.sections.lessonPlans=get('lessonPlans').filter(x=>x.teacherName===teacher.name&&x.subject===teacher.subject);out.sections.announcements=announcements.filter(x=>['Seluruh Civitas','Khusus Guru & Staf'].includes(x.audience));
 }else{const staff=get('staff').find(x=>x.id===link);if(!staff)throw err(403,'Data staf tidak tersedia');out.person={name:staff.name,division:staff.division};out.sections.announcements=announcements.filter(x=>['Seluruh Civitas','Khusus Guru & Staf'].includes(x.audience));}
 res.json(out);
 });
 app.post('/api/suite/portal/attendance',auth,ready,async(req,res)=>{
 const input=z.object({studentId:str(100),date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),status:z.enum(['Hadir','Izin','Sakit','Alpa']),note:z.string().max(500).default('')}).strict().parse(req.body);
 if(input.date>isoDate())throw err(400,'Tanggal presensi tidak boleh di masa depan');
 await db.transaction(async tx=>{
 const sc=await actorScope(tx,req.identity.user,['TEACHER']),student=sc.get('students').find(x=>x.id===input.studentId&&x.status==='Aktif');
 if(!student||!teacherClasses(sc).has(student.classGroup))throw err(403,'Siswa bukan kelas yang ditugaskan');
 const list=sc.get('attendance'),match=x=>x.studentId===student.id&&x.date===input.date;
 const existing=list.find(match),record={id:existing?.id??randomUUID(),date:input.date,studentId:student.id,classGroup:student.classGroup,status:input.status,note:input.note,updatedAt:new Date().toISOString()};
 await replaceRows(tx,sc,'attendance',[...list.filter(x=>!match(x)),record]);await log(tx,req.identity.user.id,sc.s.id,'TEACHER_ATTENDANCE_UPDATED');
 });res.json({ok:true});
 });
 app.post('/api/suite/portal/grades',auth,ready,async(req,res)=>{
 const input=z.object({studentId:str(100),component:z.enum(['tugas','uts','uas']),value:z.number().min(0).max(100)}).strict().parse(req.body);
 await db.transaction(async tx=>{
 const sc=await actorScope(tx,req.identity.user,['TEACHER']),student=sc.get('students').find(x=>x.id===input.studentId&&x.status==='Aktif');
 if(!student||!teacherClasses(sc).has(student.classGroup)||!sc.person.subject)throw err(403,'Siswa bukan kelas yang ditugaskan');
 const list=sc.get('grades'),match=x=>x.studentId===student.id&&x.subject===sc.person.subject;
 const old=list.find(match),record={id:old?.id??randomUUID(),studentId:student.id,classGroup:student.classGroup,subject:sc.person.subject,tugas:old?.tugas??0,uts:old?.uts??0,uas:old?.uas??0,[input.component]:input.value};
 await replaceRows(tx,sc,'grades',[...list.filter(x=>!match(x)),record]);await log(tx,req.identity.user.id,sc.s.id,'TEACHER_GRADE_UPDATED');
 });res.json({ok:true});
 });
 app.post('/api/suite/portal/submissions',auth,ready,async(req,res)=>{
 const input=z.object({assignmentId:str(100),fileName:str(150),referenceLink:z.string().url().max(1000).refine(x=>x.startsWith('https://')),notes:z.string().max(1000).default('')}).strict().parse(req.body);
 await db.transaction(async tx=>{
 const sc=await actorScope(tx,req.identity.user,['STUDENT']),assignment=sc.get('assignments').find(x=>x.id===input.assignmentId&&x.classGroup===sc.person.classGroup);
 if(!assignment)throw err(403,'Tugas tidak tersedia untuk akun ini');
 const list=sc.get('submissions'),match=x=>x.assignmentId===input.assignmentId&&x.studentId===sc.person.id;
 const old=list.find(match);if(old?.status==='Dinilai')throw err(409,'Tugas sudah dinilai');
 const record={...input,id:old?.id??randomUUID(),studentId:sc.person.id,studentName:sc.person.name,classGroup:sc.person.classGroup,submittedAt:new Date().toISOString(),status:'Terkumpul'};
 await replaceRows(tx,sc,'submissions',[...list.filter(x=>!match(x)),record]);await log(tx,req.identity.user.id,sc.s.id,'STUDENT_ASSIGNMENT_SUBMITTED');
 });res.status(201).json({ok:true});
 });
 app.post('/api/suite/portal/letters',auth,ready,async(req,res)=>{
 const input=z.object({type:z.enum(['Surat Keterangan Siswa Aktif','Surat Pengantar Lomba','Surat Izin Orang Tua','Surat Keterangan Lulus (SKL)']),purpose:str(500)}).strict().parse(req.body);
 await db.transaction(async tx=>{
 const sc=await actorScope(tx,req.identity.user,['STUDENT','PARENT']),list=sc.get('officialLetters');
 const record={...input,id:randomUUID(),letterNumber:'REQ-'+randomUUID().slice(0,12).toUpperCase(),studentId:sc.person.id,studentName:sc.person.name,classGroup:sc.person.classGroup,requestedBy:req.identity.user.name,requestedAt:new Date().toISOString(),status:'Menunggu Persetujuan',signedBy:''};
 await replaceRows(tx,sc,'officialLetters',[record,...list]);await log(tx,req.identity.user.id,sc.s.id,'LETTER_REQUESTED');
 });res.status(201).json({ok:true});
 });
 app.post('/api/suite/portal/exams/:id/start',auth,ready,async(req,res)=>{
 const examId=str(100).parse(req.params.id);
 const result=await db.transaction(async tx=>{
 const sc=await actorScope(tx,req.identity.user,['STUDENT']),exam=sc.get('cbtExams').find(x=>x.id===examId&&x.status==='Aktif'&&x.classGroup===sc.person.classGroup);
 if(!exam||!Array.isArray(exam.questions)||!exam.questions.length||!Number.isFinite(exam.durationMinutes)||exam.durationMinutes<1||exam.durationMinutes>180)throw err(403,'Ujian tidak tersedia');
 if(sc.get('cbtAttempts').some(x=>x.examId===examId&&x.studentId===sc.person.id))throw err(409,'Ujian telah dikerjakan');
 const key='exam-run:'+examId+':'+sc.person.id;const existing=sc.all.get(key);
 const now=Date.now(),run=existing?.state??{startedAt:now,deadline:now+exam.durationMinutes*60000,examVersion:sc.getRow('cbtExams').version};
 if(now>run.deadline)throw err(409,'Waktu ujian telah habis');
 if(run.examVersion!==sc.getRow('cbtExams').version)throw err(409,'Soal telah berubah; hubungi guru');
 if(!existing)await save(tx,sc.s.id,key,run);
 return {examId,title:exam.title,deadline:run.deadline,questions:exam.questions.map(q=>({id:q.id,prompt:q.prompt,options:q.options}))};
 });res.json(result);
 });
 app.post('/api/suite/portal/exams/:id/submit',auth,ready,async(req,res)=>{
 const examId=str(100).parse(req.params.id),input=z.object({answers:z.array(z.number().int().min(0)).min(1).max(200)}).strict().parse(req.body);
 const result=await db.transaction(async tx=>{
 const sc=await actorScope(tx,req.identity.user,['STUDENT']),exam=sc.get('cbtExams').find(x=>x.id===examId&&x.status==='Aktif'&&x.classGroup===sc.person.classGroup);
 const run=sc.all.get('exam-run:'+examId+':'+sc.person.id)?.state;
 if(!exam||!run||Date.now()>run.deadline||run.examVersion!==sc.getRow('cbtExams').version)throw err(409,'Sesi ujian tidak berlaku');
 const list=sc.get('cbtAttempts');if(list.some(x=>x.examId===examId&&x.studentId===sc.person.id))throw err(409,'Ujian telah dikumpulkan');
 if(input.answers.length!==exam.questions.length||input.answers.some((x,i)=>x>=exam.questions[i].options.length))throw err(400,'Jawaban tidak valid');
 const correctCount=input.answers.filter((x,i)=>x===exam.questions[i].correctIndex).length,totalQuestions=exam.questions.length,score=Math.round(correctCount/totalQuestions*100);
 const record={id:randomUUID(),examId,studentId:sc.person.id,studentName:sc.person.name,classGroup:sc.person.classGroup,score,correctCount,totalQuestions,submittedAt:new Date().toISOString()};
 await replaceRows(tx,sc,'cbtAttempts',[record,...list]);const grades=sc.get('grades'),match=x=>x.studentId===sc.person.id&&x.subject===exam.subject,old=grades.find(match);
 if(['tugas','uts','uas'].includes(exam.targetGradeComponent)){const grade={id:old?.id??randomUUID(),studentId:sc.person.id,classGroup:sc.person.classGroup,subject:exam.subject,tugas:old?.tugas??0,uts:old?.uts??0,uas:old?.uas??0,[exam.targetGradeComponent]:score};await replaceRows(tx,sc,'grades',[...grades.filter(x=>!match(x)),grade]);}
 await log(tx,req.identity.user.id,sc.s.id,'CBT_SUBMITTED');return {score,totalQuestions};
 });res.json(result);
 });
 app.get('/api/suite/billing',...admin,async(req,res)=>{const list=await db.select().from(schools);res.json(await Promise.all(list.map(async s=>({schoolId:s.id,name:s.name,plan:s.plan,monthlyPrice:monthlyPlanPrice[s.plan],status:statusLabel[s.status],subscription:(await row(db,s.id,'platform:subscription'))?.state??{billingCycle:'monthly',renewalAt:'',trialEndsAt:''},invoices:(await row(db,s.id,'platform:invoices'))?.state??[]}))));});
 app.put('/api/suite/billing/:id/subscription',...admin,async(req,res)=>{
 const sid=id.parse(req.params.id),input=z.object({billingCycle:z.enum(['monthly','yearly']),renewalAt:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),trialEndsAt:z.string().regex(/^(?:\d{4}-\d{2}-\d{2})?$/)}).strict().parse(req.body);
 await db.transaction(async tx=>{await getSchool(tx,sid);await put(tx,sid,'platform:subscription',input);await log(tx,req.identity.user.id,sid,'SUBSCRIPTION_UPDATED');});res.json({ok:true});
 });
 app.post('/api/suite/billing/:id',...admin,async(req,res)=>{
 const sid=id.parse(req.params.id),input=z.object({period:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),amount:z.number().int().positive().max(1000000000),dueDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/)}).strict().parse(req.body);
 await db.transaction(async tx=>{await getSchool(tx,sid);const r=await row(tx,sid,'platform:invoices'),list=r?.state??[];if(list.some(x=>x.period===input.period))throw err(409,'Tagihan periode sudah ada');await put(tx,sid,'platform:invoices',[{...input,id:randomUUID(),status:'UNPAID',createdAt:Date.now()},...list]);await log(tx,req.identity.user.id,sid,'INVOICE_CREATED');});res.status(201).json({ok:true});
 });
 app.post('/api/suite/billing/:id/:invoiceId/paid',...admin,async(req,res)=>{
 const sid=id.parse(req.params.id),invoiceId=id.parse(req.params.invoiceId),{reference}=z.object({reference:str(200)}).strict().parse(req.body);
 await db.transaction(async tx=>{const r=await row(tx,sid,'platform:invoices');if(!r?.state.some(x=>x.id===invoiceId&&x.status==='UNPAID'))throw err(409,'Tagihan tidak tersedia atau sudah lunas');await save(tx,sid,r.key,r.state.map(x=>x.id===invoiceId?{...x,status:'PAID',reference,paidAt:Date.now()}:x),r.version);await log(tx,req.identity.user.id,sid,'INVOICE_PAID_MANUAL');});res.json({ok:true});
 });
}
