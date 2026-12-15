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
  // Efek cahaya kecil putih pudar dengan titik-titik cahaya lembut mengikuti gerakan kursor
  const cursorLayer = document.getElementById('cursor-light-layer');
  const cursorGlow = document.getElementById('cursor-light-glow');
  const tailDots = cursorLayer
    ? Array.from(cursorLayer.querySelectorAll('.cursor-light-tail-dot')).sort((a, b) => Number(a.dataset.tail) - Number(b.dataset.tail))
    : [];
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
    let moveFade = 0;
    let rafId = null;
    let idleTimer = null;
    const tailStates = tailDots.map(() => ({ x: -300, y: -300 }));
    const tailBaseOpacities = [0.46, 0.39, 0.32, 0.26, 0.21, 0.16, 0.12, 0.08];
    const tailRadii = [3.75, 3.25, 3, 2.75, 2.25, 2, 1.75, 1.5];

    function hideCursorLight() {
      if (cursorLayer) cursorLayer.classList.remove('active');
      cursorGlow.classList.remove('active', 'moving');
      tailDots.forEach(dot => {
        dot.style.opacity = '0';
      });
    }

    function tickCursorGlow() {
      const dx = targetX - curX;
      const dy = targetY - curY;
      curX += dx * 0.22;
      curY += dy * 0.22;
      const speed = Math.hypot(dx, dy);

      cursorGlow.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;

      if (speed > 0.4) {
        moveFade = Math.min(1, moveFade + 0.18);
      } else {
        moveFade = Math.max(0, moveFade - 0.04);
      }

      let maxTailDist = 0;
      let prevX = curX;
      let prevY = curY;
      for (let i = 0; i < tailStates.length; i++) {
        const st = tailStates[i];
        const pull = Math.max(0.06, 0.14 - i * 0.01);
        st.x += (prevX - st.x) * pull;
        st.y += (prevY - st.y) * pull;
        const dist = Math.hypot(prevX - st.x, prevY - st.y);
        if (dist > maxTailDist) maxTailDist = dist;
        const dotEl = tailDots[i];
        const r = tailRadii[i] || 2;
        dotEl.style.transform = `translate3d(${(st.x - r).toFixed(1)}px, ${(st.y - r).toFixed(1)}px, 0)`;
        const moveBoost = Math.min(1, dist / 6 + moveFade * 0.65);
        dotEl.style.opacity = (tailBaseOpacities[i] * moveBoost).toFixed(3);
        prevX = st.x;
        prevY = st.y;
      }

      if (speed > 0.25 || maxTailDist > 0.3 || moveFade > 0.02) {
        rafId = requestAnimationFrame(tickCursorGlow);
      } else {
        rafId = null;
        tailDots.forEach(dot => {
          dot.style.opacity = '0';
        });
      }
    }

    document.addEventListener('pointermove', e => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      if (document.body.classList.contains('exam-lock-mode')) {
        hideCursorLight();
        return;
      }
      if (curX < -100) {
        curX = e.clientX;
        curY = e.clientY;
        tailStates.forEach(st => {
          st.x = e.clientX;
          st.y = e.clientY;
        });
      }
      targetX = e.clientX;
      targetY = e.clientY;
      if (cursorLayer) cursorLayer.classList.add('active');
      cursorGlow.classList.add('active', 'moving');
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        cursorGlow.classList.remove('moving');
      }, 240);
      if (!rafId) {
        rafId = requestAnimationFrame(tickCursorGlow);
      }
    }, { passive: true });

    document.addEventListener('mouseleave', hideCursorLight);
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
