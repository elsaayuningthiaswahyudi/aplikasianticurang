/**
 * Entry point Aplikasi Ujian Anti-Curang:
 * - Jika URL memiliki parameter ?ujian=KODE -> buka halaman Ujian Siswa Anti-Curang untuk ujian tersebut.
 * - Jika dibuka langsung tanpa parameter ?ujian -> buka Portal Guru / Pengawas.
 */
(function () {
  const params = new URLSearchParams(window.location.search);
  const examCode = (params.get('ujian') || params.get('exam') || '').trim();
  if (examCode) {
    window.StudentExam.init(examCode);
  } else {
    window.TeacherPortal.init();
  }
})();
