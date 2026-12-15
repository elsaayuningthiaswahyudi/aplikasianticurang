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
  // Efek cahaya spotlight lembut + ekor cahaya mengikuti arah gerakan kursor & spotlight interaktif di banner hero
  const cursorLayer = document.getElementById('cursor-light-layer');
  const cursorSpotlight = document.getElementById('cursor-light-spotlight');
  const cursorGlow = document.getElementById('cursor-light-glow');
  const cursorStreak = document.getElementById('cursor-light-streak');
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
    let spotX = -300;
    let spotY = -300;
    let lastAngle = 0;
    let streakFade = 0;
    let rafId = null;
    let idleTimer = null;
    const tailStates = tailDots.map(() => ({ x: -300, y: -300 }));
    const tailBaseOpacities = [0.42, 0.34, 0.27, 0.21, 0.16, 0.12, 0.08, 0.05];
    const tailRadii = [6.5, 5.5, 4.75, 4, 3.25, 2.75, 2.25, 1.75];

    function hideCursorLight() {
      if (cursorLayer) cursorLayer.classList.remove('active');
      cursorGlow.classList.remove('active', 'moving');
      if (cursorStreak) cursorStreak.style.opacity = '0';
      tailDots.forEach(dot => {
        dot.style.opacity = '0';
      });
    }

    function tickCursorGlow() {
      const dx = targetX - curX;
      const dy = targetY - curY;
      curX += dx * 0.20;
      curY += dy * 0.20;
      spotX += (targetX - spotX) * 0.10;
      spotY += (targetY - spotY) * 0.10;
      const speed = Math.hypot(dx, dy);

      cursorGlow.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;
      if (cursorSpotlight) {
        cursorSpotlight.style.transform = `translate3d(${(spotX - 110).toFixed(1)}px, ${(spotY - 110).toFixed(1)}px, 0)`;
      }

      if (speed > 0.5) {
        const nextAngle = Math.atan2(dy, dx);
        let diff = nextAngle - lastAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        lastAngle += diff * 0.24;
        streakFade = Math.min(1, streakFade + 0.18);
      } else {
        streakFade = Math.max(0, streakFade - 0.045);
      }

      if (cursorStreak) {
        const stretch = Math.min(1.5, 0.44 + speed * 0.024);
        const deg = (lastAngle * 180) / Math.PI;
        cursorStreak.style.transform = `translate3d(${(curX - 78).toFixed(1)}px, ${(curY - 4.5).toFixed(1)}px, 0) rotate(${deg.toFixed(1)}deg) scaleX(${stretch.toFixed(2)})`;
        cursorStreak.style.opacity = (streakFade * 0.56).toFixed(3);
      }

      let maxTailDist = 0;
      let prevX = curX;
      let prevY = curY;
      for (let i = 0; i < tailStates.length; i++) {
        const st = tailStates[i];
        const pull = Math.max(0.06, 0.14 - i * 0.011);
        st.x += (prevX - st.x) * pull;
        st.y += (prevY - st.y) * pull;
        const dist = Math.hypot(prevX - st.x, prevY - st.y);
        if (dist > maxTailDist) maxTailDist = dist;
        const dotEl = tailDots[i];
        const r = tailRadii[i] || 3;
        dotEl.style.transform = `translate3d(${(st.x - r).toFixed(1)}px, ${(st.y - r).toFixed(1)}px, 0)`;
        const moveBoost = Math.min(1, dist / 6 + streakFade * 0.6);
        dotEl.style.opacity = (tailBaseOpacities[i] * moveBoost).toFixed(3);
        prevX = st.x;
        prevY = st.y;
      }

      const spotDist = Math.hypot(targetX - spotX, targetY - spotY);
      if (speed > 0.25 || spotDist > 0.4 || maxTailDist > 0.3 || streakFade > 0.02) {
        rafId = requestAnimationFrame(tickCursorGlow);
      } else {
        rafId = null;
        if (cursorStreak) cursorStreak.style.opacity = '0';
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
        spotX = e.clientX;
        spotY = e.clientY;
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
