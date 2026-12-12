/**
 * Entry point Sistem Ujian Sekolah Anti-Curang:
 * - ?siswa=SUB-X  -> Buka Portal Siswa (Login Nama & Kelas -> Pelajaran Hari Ini -> Mode Anti-Curang)
 * - ?guru=SUB-X   -> Buka Portal Guru (Login NIP -> Tambah/Simpan Soal & Rekap)
 * - ?ujian=KODE   -> Buka link ujian satuan langsung (kompatibilitas)
 * - Tanpa parameter -> Tampilkan Penjelasan & Payment Rp 300.000/bulan; setelah aktif, masuk ke Portal Operator & Portal Guru.
 */
(function () {
  const params = new URLSearchParams(window.location.search);
  const siswaCode = (params.get('siswa') || '').trim();
  const guruCode = (params.get('guru') || '').trim();
  const examCode = (params.get('ujian') || params.get('exam') || '').trim();

  if (siswaCode) {
    window.StudentPortal.init(siswaCode);
  } else if (guruCode) {
    window.SchoolPortal.initGuruLink(guruCode);
  } else if (examCode) {
    window.StudentExam.init(examCode);
  } else {
    window.BillingGate.boot(sub => {
      window.SchoolPortal.initOperator(sub);
    });
  }
})();
