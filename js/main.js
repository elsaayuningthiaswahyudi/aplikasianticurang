/**
 * Entry point Aplikasi Ujian Anti-Curang:
 * - Jika URL memiliki parameter ?ujian=KODE -> buka halaman Ujian Siswa Anti-Curang untuk ujian tersebut.
 * - Jika dibuka langsung tanpa parameter ?ujian -> tampilkan halaman penjelasan & pembayaran sekolah;
 *   setelah pembayaran/lisensi aktif, masuk ke Portal Guru/Pengawas (jadwal, nama guru, soal, link, & rekap).
 */
(function () {
  const params = new URLSearchParams(window.location.search);
  const examCode = (params.get('ujian') || params.get('exam') || '').trim();
  if (examCode) {
    window.StudentExam.init(examCode);
  } else {
    window.BillingGate.boot(sub => {
      window.TeacherPortal.init(sub);
    });
  }
})();
