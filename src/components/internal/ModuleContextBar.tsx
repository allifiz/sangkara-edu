import React from 'react';
import {ChevronRight,LayoutDashboard} from 'lucide-react';
import type {InternalTab} from '../../types/school';
const descriptions:Partial<Record<InternalTab,[string,string]>>={
 calendar:['OPERASIONAL','Tinjau kalender akademik dan riwayat aktivitas sekolah.'],
 ppdb:['PENERIMAAN SISWA','Verifikasi pendaftar dan kelola proses penerimaan siswa.'],
 students:['DIREKTORI','Kelola identitas siswa dan siklus akademik.'],
 teachers:['DIREKTORI','Kelola data tenaga pengajar dan penugasan.'],
 staff:['DIREKTORI','Kelola personel dan informasi staf sekolah.'],
 alumni:['DIREKTORI','Pantau alumni dan informasi tracer study.'],
 attendance:['AKADEMIK','Catat kehadiran dan tinjau jurnal mengajar.'],
 curriculum:['AKADEMIK','Atur rencana pembelajaran serta materi ajar.'],
 assignments:['AKADEMIK','Kelola tugas, pengumpulan, dan evaluasi.'],
 cbt:['ASESMEN','Kelola ujian, bank soal dan hasil pengerjaan.'],
 grading:['ASESMEN','Kelola komponen nilai dan penerbitan rapor.'],
 schedule:['AKADEMIK','Susun jadwal dan periksa konflik penugasan.'],
 extracurricular:['LAYANAN SISWA','Kelola kegiatan ekstrakurikuler dan catatan UKS.'],
 letters:['ADMINISTRASI','Tinjau permohonan dan penerbitan surat.'],
 facilities:['OPERASIONAL','Kelola aset serta reservasi ruang sekolah.'],
 finance:['KEUANGAN','Tinjau tagihan, pembayaran SPP dan kuitansi.'],
 library:['LAYANAN SISWA','Kelola koleksi dan sirkulasi peminjaman buku.'],
 announcements:['KOMUNIKASI','Kelola pengumuman dan catatan bimbingan konseling.'],
 cms:['PUBLIKASI','Kelola artikel, redaksi, dan moderasi komentar.']
};
export function ModuleContextBar({tab,title,academicYear,onHome}:{tab:InternalTab;title:string;academicYear:string;onHome:()=>void}){const [group,desc]=descriptions[tab]??['WORKSPACE','Kelola aktivitas sekolah.'];return <div className="se-module-context"><div className="se-module-crumb"><button onClick={onHome}><LayoutDashboard size={14}/> Ringkasan</button><ChevronRight size={13}/><span>{group}</span></div><div className="se-module-context-row"><div><strong>{title}</strong><p>{desc}</p></div><span>TA {academicYear}</span></div></div>}
