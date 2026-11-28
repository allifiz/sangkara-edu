import React,{useEffect,useState,useRef,useCallback} from 'react';
import {createRoot} from 'react-dom/client';
import {SchoolProvider,useSchool} from './context/SchoolContext';
import {SaasContext} from './context/SaasContext';
import {SuperadminConsole} from './components/saas/SuperadminConsole';
import {InternalLayout} from './components/internal/InternalLayout';
import {ToastContainer} from './components/common/ToastContainer';
import {PublicSchool,RolePortal,Billing,AccountPanel,Gateway,PasswordForm,MfaPanel} from './suite-ui.jsx';
import {ProductLanding} from './components/saas/ProductLanding.jsx';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/newsreader';
import './index.css';
import './suite.css';
import './product.css';
import './refinement.css';
import './experience.css';
import './craft.css';
export async function api(path,method='GET',body){
 const res=await fetch('/api'+path,{method,credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
 const data=await res.json().catch(()=>({error:'Respons server tidak valid'}));if(!res.ok)throw Object.assign(new Error(data.error||'Permintaan gagal'),{status:res.status});return data;
}
const selectedSlug=(runtimeBase)=>{const q=new URLSearchParams(location.search).get('school');if(q)return q;const base=runtimeBase||import.meta.env.VITE_BASE_DOMAIN,host=location.hostname;if(base&&host.endsWith('.'+base)){const sub=host.slice(0,-base.length-1);if(/^[a-z0-9-]+$/.test(sub)&&!['www','app','api','admin'].includes(sub))return sub;}return null;};
function updateSlug(slug){const u=new URL(location.href);if(slug)u.searchParams.set('school',slug);else u.searchParams.delete('school');history.replaceState({},'',u);}
const workspaceRole=s=>s?.user.role==='SCHOOL_ADMIN'||(s?.user.role==='SUPERADMIN'&&!!s.impersonatedSchoolId);
const destination=s=>s?.user.role==='SUPERADMIN'&&!s.impersonatedSchoolId?'console':workspaceRole(s)?'tenant':s?'role':'gateway';
function App(){
 const [session,setSession]=useState(null),[view,setView]=useState('gateway'),[slug,setSlug]=useState(()=>selectedSlug()),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false),[overview,setOverview]=useState({schools:[],auditLogs:[]}),[overviewLoading,setOverviewLoading]=useState(false),[workspace,setWorkspace]=useState(null),[workspaceNonce,setWorkspaceNonce]=useState(0),[saveStatus,setSaveStatus]=useState('Tersimpan'),[conflict,setConflict]=useState(null),[accountsOpen,setAccountsOpen]=useState(false);
 const [directoryTab,setDirectoryTab]=useState('dashboard'),[issued,setIssued]=useState([]);
 const sync=useRef(null),mounted=useRef(true);
 const refreshSession=async()=>{try{const s=await api('/auth/me');setSession(s);return s;}catch(e){if(e.status!==401&&e.status!==403)throw e;setSession(null);return null;}};
 const refreshOverview=async()=>{setOverviewLoading(true);try{setOverview(await api('/suite/overview'));}catch(e){setError(e.message);}finally{setOverviewLoading(false);}};
 const move=(v)=>{setError('');setView(v);if(v!=='public')updateSlug(null);const url=new URL(location.href);if(v==='login')url.searchParams.set('login','1');else url.searchParams.delete('login');url.hash='';history.replaceState({},'',url);window.scrollTo({top:0,behavior:'instant'});};
 const openPublic=async(s)=>{if(!canLeave())return;setSlug(s);updateSlug(s);const url=new URL(location.href);url.searchParams.delete('login');url.hash='';history.replaceState({},'',url);setView('public');setError('');window.scrollTo({top:0,behavior:'instant'});};
 const canLeave=()=>{if(issued.length){setError('Simpan kredensial dan tutup dialog terlebih dahulu.');return false;}const x=sync.current;if(x?.running||x?.pending){setError('Penyimpanan masih berlangsung. Selesaikan sebelum berpindah halaman.');return false;}if(x?.blocked&&!confirm('Perubahan belum tersimpan. Tinggalkan halaman dan buang perubahan lokal?'))return false;return true;};
 const goGateway=()=>{if(canLeave())move('gateway');};
 const run=async(fn)=>{setBusy(true);setError('');try{return await fn();}catch(e){setError(e.message);return null;}finally{setBusy(false);}};
 const loadWorkspace=async()=>{
 setDirectoryTab('dashboard');setIssued([]);setWorkspace(null);setConflict(null);setSaveStatus('Memuat');sync.current=null;
 await api('/suite/tenant/initialize','POST');
 const data=await api('/suite/tenant/workspace');
 sync.current={id:data.school.id,baseline:data.workspace,latest:data.workspace,versions:data.versions,pending:null,running:false,blocked:false};
 setWorkspace(data);setWorkspaceNonce(n=>n+1);setSaveStatus('Tersimpan');
 };
 useEffect(()=>{(async()=>{try{const s=await refreshSession();const config=await api('/suite/config').catch(()=>({}));const tenantSlug=selectedSlug(config.tenantBaseDomain);setSlug(tenantSlug);if(s?.user.mustChange){setView(destination(s));}else if(tenantSlug){setView('public');}else if(new URLSearchParams(location.search).get('login')==='1'){setView('login');}else setView(destination(s));}catch(e){setError(e.message);}finally{setLoading(false);}})();return()=>{mounted.current=false;};},[]);
 useEffect(()=>{if(loading||!session||session.user.mustChange)return;if(view==='console'&&session.user.role==='SUPERADMIN'&&!session.impersonatedSchoolId)refreshOverview();if(view==='tenant'&&workspaceRole(session))loadWorkspace().catch(e=>setError(e.message));},[view,session?.user.id,session?.impersonatedSchoolId,session?.user.mustChange,loading]);
 const persist=useCallback(next=>{
 const x=sync.current;if(!x)return;x.latest=next;
 if(x.blocked)return;
 x.pending=next;if(x.running)return;
 x.running=true;setSaveStatus('Menyimpan…');
 (async()=>{try{while(x.pending&&!x.blocked){
 const current=x.pending;x.pending=null;
 const changes={};for(const key of Object.keys(x.versions)){if(JSON.stringify(current[key])!==JSON.stringify(x.baseline[key]))changes[key]={version:x.versions[key],state:current[key]};}
 if(!Object.keys(changes).length)continue;
 const result=await api('/suite/tenant/workspace','PUT',{schoolId:x.id,changes});
 x.versions={...x.versions,...result.versions};x.baseline={...x.baseline,...Object.fromEntries(Object.entries(changes).map(([k,v])=>[k,v.state]))};
 }if(sync.current===x)setSaveStatus('Tersimpan');}catch(e){x.blocked=true;x.pending=null;if(sync.current===x){setSaveStatus('Belum tersimpan');setConflict(e.message);}}finally{x.running=false;}})();
 },[]);
 useEffect(()=>{const handler=e=>{const x=sync.current;if(x?.running||x?.pending||x?.blocked){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',handler);return()=>window.removeEventListener('beforeunload',handler);},[]);
 const login=async(email,password,otp)=>run(async()=>{const s=await api('/auth/login','POST',{email,password,...(otp?{otp}:{})});setSession(s);move(destination(s));return s;});
 const changePassword=async(currentPassword,newPassword)=>{try{await api('/auth/change-password','POST',{currentPassword,newPassword});setSession(null);setWorkspace(null);move('gateway');return {ok:true};}catch(e){return {ok:false,error:e.message};}};
 const logout=async()=>{if(!canLeave())return;await run(async()=>{await api('/auth/logout','POST');setSession(null);setWorkspace(null);sync.current=null;move('gateway');});};
 const endImpersonation=async()=>{if(!canLeave())return;await run(async()=>{await api('/auth/end-impersonation','POST');setWorkspace(null);sync.current=null;const s=await refreshSession();move(destination(s));});};
 const mutate=async(fn)=>{try{const result=await fn();await refreshOverview();return {ok:true,...result};}catch(e){setError(e.message);return {ok:false,error:e.message};}};
 const impersonate=async(id)=>{try{await api('/superadmin/schools/'+id+'/impersonate','POST');setWorkspace(null);const s=await refreshSession();move(destination(s));return {ok:true};}catch(e){setError(e.message);return {ok:false,error:e.message};}};
 const createDirectoryRecord=async(kind,record,accounts)=>{
 const x=sync.current;
 if(!x||x.running||x.pending||x.blocked)throw new Error('Tunggu penyimpanan selesai atau muat ulang data.');
 x.running=true;setSaveStatus('Menyimpan…');
 try{
 const result=await api('/suite/tenant/directory/'+kind,'POST',{schoolId:x.id,version:x.versions[kind],record,accounts});
 if(sync.current!==x)throw new Error('Sesi telah berubah');
 const next={...x.latest,[kind]:result.state};
 x.latest=next;x.baseline={...x.baseline,[kind]:result.state};x.versions={...x.versions,[kind]:result.version};
 if(x.pending){x.pending={...x.pending,[kind]:result.state};x.blocked=true;setConflict('Data lain belum tersimpan. Muat ulang jika diperlukan.');setSaveStatus('Belum tersimpan');}else setSaveStatus('Tersimpan');
 setDirectoryTab(kind);setWorkspace(old=>({...old,workspace:next,versions:x.versions}));setWorkspaceNonce(n=>n+1);setIssued(result.credentials??[]);
 return result;
 }catch(e){if(!x.blocked)setSaveStatus('Tersimpan');throw e;}finally{x.running=false;}
 };
 const ctx={
 tenantApi:api,createDirectoryRecord,showIssuedCredentials:items=>setIssued(items),
 superadminUser:session?.user.role==='SUPERADMIN'?{uid:session.user.id,email:session.user.email,displayName:session.user.name,role:'superadmin',hasPassword:true}:null,
 superadminSchools:overview.schools,platformAuditLogs:overview.auditLogs,loadingSuperadminData:overviewLoading,
 refreshSuperadminOverview:refreshOverview,
 createSchool:payload=>mutate(()=>api('/suite/schools','POST',{...payload,demo:true})),
 updateSchool:(id,payload)=>mutate(()=>api('/suite/schools/'+id,'PATCH',payload)),
 deleteSchool:async()=>{const message='Penghapusan permanen dinonaktifkan. Gunakan Suspend untuk menjaga data sekolah.';setError(message);return {ok:false,error:message};},
 addSchoolAdmin:(id,fullName,email)=>mutate(()=>api('/suite/schools/'+id+'/accounts','POST',{fullName,email,role:'SCHOOL_ADMIN'})),
 resetAdminPassword:(id,uid)=>mutate(()=>api('/suite/schools/'+id+'/accounts/'+uid+'/reset','POST')),
 impersonateSchool:impersonate,openSchoolPublicPortal:openPublic,returnToGateway:goGateway,logoutSuperadmin:logout,changeSuperadminPassword:changePassword,
 tenantSession:session&&workspace?{mode:session.impersonatedSchoolId?'impersonation':'school_admin',role:'admin',schoolId:workspace.school.id,schoolSlug:workspace.school.slug,schoolName:workspace.school.name,adminName:session.user.name,adminEmail:session.user.email}:null,
 logoutTenantSession:target=>target==='superadmin'?endImpersonation():logout(),workspaceConflict:conflict,reloadLatestWorkspace:async()=>{if(sync.current?.running)return;if(sync.current?.blocked&&!confirm('Buang perubahan lokal yang gagal disimpan?'))return;await run(loadWorkspace);},changeMyPassword:changePassword
 };
 const admin=!!session&&session.user.role==='SUPERADMIN'&&!session.impersonatedSchoolId;
 return <SaasContext.Provider value={ctx}>
 {error&&view!=='login'&&<div className="se-alert" role="alert">{error}<button onClick={()=>setError('')}>Tutup</button></div>}
 {loading?<div className="se-app-loading" role="status"><span className="se-spinner"/><strong>Sangkara Edu</strong><p>Menyiapkan ruang digital Anda…</p></div>:session?.user.mustChange?<PasswordForm submit={changePassword} logout={logout}/>:view==='console'&&admin?<><div className="se-topbar no-print"><span><i className="se-context-dot"/> SANGKARA EDU / PLATFORM</span><div><button onClick={()=>move('billing')}>Tagihan & langganan</button><button onClick={()=>move('mfa')}>Keamanan akun</button><button onClick={goGateway}>Gerbang publik</button></div></div><SuperadminConsole/></>:view==='mfa'&&admin?<MfaPanel api={api} back={()=>move('console')} signedOut={()=>{setSession(null);setWorkspace(null);sync.current=null;move('gateway');}}/>:view==='billing'&&admin?<Billing api={api} back={()=>move('console')}/>:view==='tenant'&&workspaceRole(session)?workspace?<><div className="se-topbar no-print"><span aria-live="polite"><i className={'se-context-dot '+(saveStatus==='Tersimpan'?'':saveStatus==='Belum tersimpan'?'failed':'pending')}/>{workspace.school.demo?'MODE DEMO · ':''}{saveStatus}</span><div><button onClick={()=>setAccountsOpen(!accountsOpen)}>Akun pengguna</button><button onClick={()=>openPublic(workspace.school.slug)}>Portal publik</button></div></div>{accountsOpen&&<AccountPanel api={api} workspace={sync.current?.latest??workspace.workspace} schoolId={workspace.school.id} close={()=>setAccountsOpen(false)}/>}<SchoolProvider key={workspace.school.id+'-'+workspaceNonce} tenantSchool={workspace.school} initialWorkspace={workspace.workspace} initialPortalMode="internal" initialRole="admin" initialTab={directoryTab} isAuthenticatedTenant={true} onWorkspaceChange={persist} onResetWorkspace={async()=>null}><TenantLayout openPublic={()=>openPublic(workspace.school.slug)}/><ToastContainer/></SchoolProvider>{issued.length>0&&<div className="se-modal" role="dialog" aria-modal="true" aria-label="Kredensial akun baru"><div className="se-card max-h-[85vh] overflow-y-auto"><h2>Kredensial akun</h2><p>Salin sekarang dan berikan secara pribadi. Password awal hanya ditampilkan sekali.</p>{issued.map((item,i)=><div key={i} className="border-t border-slate-200 py-3"><strong>{item.adminName} · {item.role}</strong><p>{item.adminEmail}</p><code className="se-secret">{item.plainPassword}</code></div>)}<button className="se-outline" onClick={()=>navigator.clipboard.writeText(issued.map(x=>x.adminName+' ('+x.role+')\\nEmail: '+x.adminEmail+'\\nSandi: '+x.plainPassword).join('\\n\\n')).catch(()=>setError('Gagal menyalin; salin manual.'))}>Salin semua kredensial</button> <button className="se-primary" onClick={()=>setIssued([])}>Tutup</button></div></div>}</>:<div className="se-center"><p>Memuat ruang kerja sekolah…</p><button onClick={logout}>Keluar</button></div>:view==='role'&&session?<RolePortal api={api} session={session} logout={logout} changePassword={changePassword}/>:view==='public'&&slug?<PublicSchool key={slug} api={api} slug={slug} back={goGateway} login={()=>session?move(destination(session)):move('login')}/>:<ProductLanding loginError={view==='login'?error:''} api={api} login={login} busy={busy} session={session} resume={()=>move(destination(session))} logout={logout} openPublic={openPublic} loginOnly={view==='login'} onLoginPage={()=>move('login')} onHome={goGateway}/>}
 </SaasContext.Provider>;
}
function TenantLayout({openPublic}){const {portalMode,setPortalMode}=useSchool();useEffect(()=>{if(portalMode==='public'){setPortalMode('internal');openPublic();}},[portalMode]);return <InternalLayout/>;}
createRoot(document.getElementById('root')).render(<App/>);
