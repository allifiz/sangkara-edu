import {test,expect} from '@playwright/test';
import {buildPersonalizedSchoolWorkspace} from '../server/generated/workspaceSeed.js';
const school={id:'test-school',slug:'sma-cendekia',name:'SMA Cendekia Nusantara',level:'SMA',address:'Alamat demo',email:'demo@example.test',accentColor:'#1e3a8a',status:'Trial',demo:true,studentCount:1};
const owner={user:{id:'owner',name:'Demo Owner',email:'owner@example.test',role:'SUPERADMIN',mustChange:false,schoolId:null},impersonatedSchoolId:null};
async function mockApi(page){
 let signedIn=false;
 await page.route('**/api/**',async route=>{
 const path=new URL(route.request().url()).pathname;
 if(path==='/api/auth/me')return route.fulfill({status:signedIn?200:401,json:signedIn?owner:{error:'Silakan masuk'}});
 if(path==='/api/suite/config')return route.fulfill({json:{tenantBaseDomain:null}});
 if(path==='/api/suite/directory')return route.fulfill({json:[{...school,slug:'sekolah-uji',name:'Sekolah Uji Aktif',status:'Aktif'}]});
 if(path==='/api/suite/public/sma-cendekia')return route.fulfill({json:{school,articles:[],teachers:[],events:[],facilities:[],studentCount:1}});
 if(path==='/api/auth/login'){const body=route.request().postDataJSON();if(body.email!=='owner@example.test'||body.password!=='test-only-password')return route.fulfill({status:401,json:{error:'Email atau kata sandi salah'}});signedIn=true;return route.fulfill({json:owner});}
 if(path==='/api/suite/overview')return route.fulfill({json:{schools:[{...school,studentQuota:150,planTier:'Starter',teacherCount:0,articleCount:0,admins:[],createdAt:'2026-11-28T00:00:00Z',updatedAt:'2026-11-28T00:00:00Z'}],auditLogs:[]}});
 if(path==='/api/auth/logout'){signedIn=false;return route.fulfill({json:{ok:true}});}
 return route.fulfill({status:404,json:{error:'Not mocked'}});
 });
}
async function noOverflow(page){expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBeTruthy();}
test('landing navigation, directory filter and public demo',async({page})=>{
 await mockApi(page);await page.goto('/');await expect(page.getByRole('heading',{name:/Sekolah tumbuh/})).toBeVisible();
 await noOverflow(page);await expect(page.getByRole('button',{name:/Sekolah Uji Aktif/})).toBeVisible();await page.getByRole('textbox',{name:'Cari sekolah'}).fill('tidak ditemukan');await expect(page.getByText('Tidak ada sekolah yang cocok dengan pencarian.')).toBeVisible();await page.getByRole('textbox',{name:'Cari sekolah'}).clear();
 await page.getByRole('button',{name:'Jelajahi portal demo'}).click();await expect(page.getByRole('heading',{name:'SMA Cendekia Nusantara'})).toBeVisible();const ppdb=page.getByRole('link',{name:'Informasi PPDB'});await expect(ppdb).toBeVisible();await expect(ppdb).toHaveCSS('color','rgb(255, 255, 255)');await expect(ppdb).toHaveCSS('background-color','rgb(30, 58, 138)');await expect(page.getByText('Pendaftaran belum dibuka',{exact:true})).toBeVisible();await noOverflow(page);await page.getByRole('button',{name:'Portal internal'}).click();await expect(page.getByRole('heading',{name:'Selamat datang.'})).toBeVisible();await expect(page).toHaveURL(/login=1/);
});
test('dedicated login, password visibility, MFA input, and superadmin navigation',async({page})=>{
 await mockApi(page);await page.goto('/?login=1');await expect(page.getByRole('heading',{name:'Selamat datang.'})).toBeVisible();await noOverflow(page);
 await page.getByLabel('Alamat email').fill('owner@example.test');await page.getByLabel('Kata sandi',{exact:true}).fill('incorrect-password');await page.getByRole('button',{name:'Masuk ke ruang kerja'}).click();await expect(page.getByRole('alert')).toHaveText('Email atau kata sandi salah');await expect(page.locator('.sk-login-form').getByRole('alert')).toBeVisible();await page.getByLabel('Kata sandi',{exact:true}).fill('test-only-password');await page.getByRole('button',{name:'Tampilkan sandi'}).click();await expect(page.locator('#sk-password')).toHaveAttribute('type','text');await page.getByRole('button',{name:'Sembunyikan sandi'}).click();await page.getByText('Kode MFA atau pemulihan',{exact:true}).click();await expect(page.getByLabel('Kode autentikator atau pemulihan')).toBeVisible();await page.getByRole('button',{name:'Masuk ke ruang kerja'}).click();await expect(page.getByRole('heading',{name:'Ruang kerja platform',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Distribusi sekolah'})).toBeVisible();await expect(page.getByRole('heading',{name:'Penggunaan kuota'})).toBeVisible();await expect(page.getByRole('heading',{name:'Direktori sekolah'})).toBeVisible();await noOverflow(page);
});
test('student portal separates data and actions',async({page})=>{
 await page.route('**/api/**',async route=>{
 const path=new URL(route.request().url()).pathname;
 if(path==='/api/auth/me')return route.fulfill({json:{user:{id:'student',name:'Siswa Demo',role:'STUDENT',mustChange:false,schoolId:'test-school'},impersonatedSchoolId:null}});
 if(path==='/api/suite/config')return route.fulfill({json:{tenantBaseDomain:null}});
 if(path==='/api/suite/portal/me')return route.fulfill({json:{school,role:'STUDENT',person:{name:'Siswa Demo',classGroup:'XI MIPA 1'},sections:{attendance:[],grades:[],assignments:[],announcements:[]},exams:[]}});
 return route.fulfill({status:404,json:{error:'Not mocked'}});
 });
 await page.goto('/');await expect(page.getByRole('heading',{name:'Siswa Demo'})).toBeVisible();await expect(page.getByRole('button',{name:'Ringkasan & data'})).toHaveAttribute('aria-pressed','true');await page.getByRole('button',{name:'Tugas & ujian',exact:true}).click();await expect(page.getByRole('heading',{name:'Kumpulkan tugas'})).toBeVisible();await expect(page.getByRole('heading',{name:'Ujian berbasis komputer'})).toBeVisible();await noOverflow(page);await page.getByRole('button',{name:'Ringkasan & data'}).click();await expect(page.getByRole('heading',{name:'Presensi',exact:true})).toBeVisible();
});
test('product explorer switches illustrative roles',async({page})=>{
 await mockApi(page);await page.goto('/');const explorer=page.getByRole('region',{name:'Jelajahi antarmuka produk'});await expect(explorer.getByRole('heading',{name:'Ringkasan operasional'})).toBeVisible();await explorer.getByRole('button',{name:'Guru',exact:true}).click();await expect(explorer.getByRole('heading',{name:'Ruang kerja pengajaran'})).toBeVisible();await explorer.getByRole('button',{name:'Orang tua',exact:true}).click();await expect(explorer.getByRole('heading',{name:'Perkembangan anak',exact:true})).toBeVisible();await noOverflow(page);
});
test('workspace module search navigates real module shell',async({page})=>{
 const profile={...school,status:'Aktif',studentQuota:150,planTier:'Starter',principalName:'Kepala Demo',teacherCount:0,articleCount:0};
 const workspace=buildPersonalizedSchoolWorkspace(profile);const versions=Object.fromEntries(Object.keys(workspace).map(k=>[k,1]));
 await page.route('**/api/**',async route=>{
 const path=new URL(route.request().url()).pathname;
 if(path==='/api/auth/me')return route.fulfill({json:{user:{id:'school-admin',name:'Admin Demo',email:'admin@example.test',role:'SCHOOL_ADMIN',mustChange:false,schoolId:'test-school'},impersonatedSchoolId:null}});
 if(path==='/api/suite/config')return route.fulfill({json:{tenantBaseDomain:null}});
 if(path==='/api/suite/tenant/initialize')return route.fulfill({json:{ok:true}});
 if(path==='/api/suite/tenant/workspace')return route.fulfill({json:route.request().method()==='PUT'?{versions}:{school:profile,workspace,versions}});
 return route.fulfill({status:404,json:{error:'Not mocked'}});
 });
 await page.goto('/');await expect(page.locator('[data-module=dashboard]')).toBeVisible();
 const search=page.getByRole('textbox',{name:'Cari modul'});
 if(!await search.isVisible())await page.getByRole('button',{name:'Buka navigasi',exact:true}).click();
 await search.fill('perpustakaan');await page.getByRole('navigation',{name:'Navigasi sistem manajemen sekolah'}).getByRole('button',{name:/perpustakaan/i}).click();await expect(page.locator('[data-module=library]')).toBeVisible();await expect(page.getByText('Judul koleksi',{exact:true})).toBeVisible();await noOverflow(page);
});