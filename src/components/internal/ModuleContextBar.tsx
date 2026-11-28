import React from 'react';
import {ChevronRight,LayoutDashboard} from 'lucide-react';
import {useSchool} from '../../context/SchoolContext';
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
export function ModuleContextBar({tab,title,academicYear,onHome}:{tab:InternalTab;title:string;academicYear:string;onHome:()=>void}){const [group,desc]=descriptions[tab]??['WORKSPACE','Kelola aktivitas sekolah.'];const w=useSchool();const entries:Partial<Record<InternalTab,Array<[string,number]>>>={
 calendar:[['Agenda',w.academicEvents.length],['Audit',w.auditLogs.length]],
 ppdb:[['Pendaftar',w.ppdbApplicants.length],['Menunggu verifikasi',w.ppdbApplicants.filter(x=>x.status==='Menunggu Verifikasi').length]],
 students:[['Siswa',w.students.length],['Aktif',w.students.filter(x=>x.status==='Aktif').length]],
 teachers:[['Pengajar',w.teachers.length],['Guru tetap',w.teachers.filter(x=>x.status==='Tetap').length]],
 staff:[['Staf',w.staff.length],['Aktif',w.staff.filter(x=>x.status==='Aktif').length]],
 alumni:[['Alumni tercatat',w.alumniRecords.length]],
 attendance:[['Catatan presensi',w.attendance.length],['Jurnal mengajar',w.teachingJournals.length]],
 curriculum:[['Rencana ajar',w.lessonPlans.length],['Modul ajar',w.modules.length]],
 assignments:[['Tugas',w.assignments.length],['Menunggu penilaian',w.submissions.filter(x=>x.status==='Terkumpul').length]],
 cbt:[['Ujian',w.cbtExams.length],['Hasil ujian',w.cbtAttempts.length]],
 grading:[['Catatan nilai',w.grades.length],['Asesmen P5',w.p5Assessments.length]],
 schedule:[['Slot pelajaran',w.schedule.slots.length],['Bentrok guru',w.schedule.teacherConflicts]],
 extracurricular:[['Klub',w.extracurricularClubs.length],['Catatan UKS',w.uksVisits.length]],
 letters:[['Surat tercatat',w.officialLetters.length]],
 facilities:[['Aset',w.facilityAssets.length],['Reservasi',w.roomReservations.length]],
 finance:[['Tagihan',w.tuitionBills.length],['Belum lunas',w.tuitionBills.filter(x=>x.status!=='Lunas').length]],
 library:[['Judul koleksi',w.libraryBooks.length],['Pinjaman aktif',w.bookLoans.filter(x=>x.status!=='Dikembalikan').length]],
 announcements:[['Pengumuman',w.announcements.length],['Catatan BK',w.counselingRecords.length]],
 cms:[['Artikel',w.articles.length]]
 };return <div className="se-module-context"><div className="se-module-crumb"><button onClick={onHome}><LayoutDashboard size={14}/> Ringkasan</button><ChevronRight size={13}/><span>{group}</span></div><div className="se-module-context-row"><div><strong>{title}</strong><p>{desc}</p></div><div className="se-module-context-stats">{(entries[tab]??[]).map(([label,value])=><div key={label}><b>{value}</b><small>{label}</small></div>)}<span>TA {academicYear}</span></div></div></div>}
