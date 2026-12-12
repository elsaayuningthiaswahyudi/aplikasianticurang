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
  const guideBtn = document.getElementById('topbar-guide-btn');
  const guideModal = document.getElementById('modal-usage-guide');
  const guideBackdrop = document.getElementById('usage-guide-backdrop');
  const guideCloseBtn = document.getElementById('btn-close-usage-guide');
  const guideOkBtn = document.getElementById('btn-ok-usage-guide');

  function closeUsageGuide() {
    if (guideModal) guideModal.classList.add('hidden');
  }

  if (guideBtn && guideModal) {
    guideBtn.addEventListener('click', () => guideModal.classList.remove('hidden'));
  }
  if (guideBackdrop) guideBackdrop.addEventListener('click', closeUsageGuide);
  if (guideCloseBtn) guideCloseBtn.addEventListener('click', closeUsageGuide);
  if (guideOkBtn) guideOkBtn.addEventListener('click', closeUsageGuide);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && guideModal && !guideModal.classList.contains('hidden')) {
      closeUsageGuide();
    }
  });
  const navHomeBtn = document.getElementById('topbar-nav-home');
  const navFeaturesBtn = document.getElementById('topbar-nav-features');
  const footerTermsBtn = document.getElementById('footer-btn-terms');
  const footerPrivacyBtn = document.getElementById('footer-btn-privacy');
  const footerFaqBtn = document.getElementById('footer-btn-faq');

  if (navHomeBtn) {
    navHomeBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
  if (navFeaturesBtn) {
    navFeaturesBtn.addEventListener('click', () => {
      const feat = document.querySelector('#view-paywall .feature-list') || document.querySelector('.view-section.active');
      if (feat && typeof feat.scrollIntoView === 'function') {
        feat.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  }
  if (footerFaqBtn && guideModal) {
    footerFaqBtn.addEventListener('click', () => guideModal.classList.remove('hidden'));
  }
  if (footerTermsBtn) {
    footerTermsBtn.addEventListener('click', () => {
      if (guideModal) guideModal.classList.remove('hidden');
    });
  }
  if (footerPrivacyBtn) {
    footerPrivacyBtn.addEventListener('click', () => {
      if (guideModal) guideModal.classList.remove('hidden');
    });
  }
})();
