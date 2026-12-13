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
  // Efek cahaya kursor mengikuti gerakan penunjuk & spotlight interaktif di banner hero
  const cursorGlow = document.getElementById('cursor-light-glow');
  const heroArt = document.getElementById('lampung-hero-art');
  const canHoverFine = typeof window.matchMedia === 'function'
    ? window.matchMedia('(hover: hover) and (pointer: fine)').matches
    : true;
  const reduceMotion = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

  if (cursorGlow && canHoverFine && !reduceMotion) {
    let targetX = -300;
    let targetY = -300;
    let curX = -300;
    let curY = -300;
    let rafId = null;
    let idleTimer = null;

    function tickCursorGlow() {
      curX += (targetX - curX) * 0.24;
      curY += (targetY - curY) * 0.24;
      cursorGlow.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;
      if (Math.abs(targetX - curX) > 0.35 || Math.abs(targetY - curY) > 0.35) {
        rafId = requestAnimationFrame(tickCursorGlow);
      } else {
        rafId = null;
      }
    }

    document.addEventListener('pointermove', e => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      if (document.body.classList.contains('exam-lock-mode')) {
        cursorGlow.classList.remove('active', 'moving');
        return;
      }
      if (curX < -100) {
        curX = e.clientX;
        curY = e.clientY;
      }
      targetX = e.clientX;
      targetY = e.clientY;
      cursorGlow.classList.add('active', 'moving');
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        cursorGlow.classList.remove('moving');
      }, 260);
      if (!rafId) {
        rafId = requestAnimationFrame(tickCursorGlow);
      }
    }, { passive: true });

    document.addEventListener('mouseleave', () => {
      cursorGlow.classList.remove('active', 'moving');
    });
  }

  if (heroArt && canHoverFine && !reduceMotion) {
    heroArt.addEventListener('pointermove', e => {
      const rect = heroArt.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const rx = (e.clientX - rect.left) / rect.width;
      const ry = (e.clientY - rect.top) / rect.height;
      heroArt.style.setProperty('--spot-x', `${(rx * 100).toFixed(1)}%`);
      heroArt.style.setProperty('--spot-y', `${(ry * 100).toFixed(1)}%`);
      heroArt.style.setProperty('--spot-opacity', '1');
      heroArt.style.setProperty('--px', `${((rx - 0.5) * 10).toFixed(1)}px`);
      heroArt.style.setProperty('--py', `${((ry - 0.5) * 8).toFixed(1)}px`);
    }, { passive: true });

    heroArt.addEventListener('pointerleave', () => {
      heroArt.style.setProperty('--spot-opacity', '0');
      heroArt.style.setProperty('--px', '0px');
      heroArt.style.setProperty('--py', '0px');
    });
  }
})();
