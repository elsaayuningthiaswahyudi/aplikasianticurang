/**
 * Modul Anti-Curang Browser (Lockdown, Deteksi Keluar Web Ujian, Alarm, & Batas 3x Keluar).
 * Aturan:
 * - Setiap keluar dari web ujian (pindah tab, minimize, pindah window/app, keluar fullscreen):
 *   -> Alarm berbunyi!
 * - Batas pelanggaran mengikuti pengaturan operator (default: 3 kali).
 * - Saat jumlah pelanggaran mencapai batas operator (mis. 1/1, 2/2, atau 3/3):
 *   -> Jawaban LANGSUNG TERSUBMIT otomatis!
 */
window.AntiCheatGuard = (function () {
  let MAX_ALLOWED_EXITS = 3;
  const DEBOUNCE_MS = 1200;
  const VISIBILITY_CONFIRM_MS = 650;
  const DESKTOP_BLUR_TOLERANCE_MS = 4500;
  const DESKTOP_FULLSCREEN_CONFIRM_MS = 850;

  function isMobileOrTabletDevice() {
    try {
      const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
      const coarse = (typeof window !== 'undefined' && typeof window.matchMedia === 'function')
        ? window.matchMedia('(pointer: coarse)').matches
        : false;
      return /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(ua) || (coarse && ('ontouchstart' in window));
    } catch (e) {
      return false;
    }
  }

  let active = false;
  let paused = false;
  let exitCount = 0;
  let lastExitTimestamp = 0;
  let ignoreBlurUntil = 0;
  let startupGraceUntil = 0;
  let startupVisibilityGraceUntil = 0;
  let hasEnteredFullscreen = false;
  let pendingVisibilityTimer = null;
  let pendingBlurTimer = null;
  let pendingFsTimer = null;
  let returnSettleTimer = null;
  let hiddenStartedAt = 0;
  let blurStartedAt = 0;
  let inLeaveEpisode = false;
  let episodeCounted = false;
  let callbacks = {
    onExitViolation: function () {},
    onAutoSubmit: function () {},
    onBlockedAction: function () {}
  };

  function clearPendingTimersOnly() {
    if (pendingVisibilityTimer) {
      clearTimeout(pendingVisibilityTimer);
      pendingVisibilityTimer = null;
    }
    if (pendingBlurTimer) {
      clearTimeout(pendingBlurTimer);
      pendingBlurTimer = null;
    }
    if (pendingFsTimer) {
      clearTimeout(pendingFsTimer);
      pendingFsTimer = null;
    }
    if (returnSettleTimer) {
      clearTimeout(returnSettleTimer);
      returnSettleTimer = null;
    }
  }

  function clearPendingChecks() {
    hiddenStartedAt = 0;
    blurStartedAt = 0;
    inLeaveEpisode = false;
    episodeCounted = false;
    clearPendingTimersOnly();
  }

  function scheduleReturnReset() {
    if (!active || paused) return;
    if (returnSettleTimer) {
      clearTimeout(returnSettleTimer);
      returnSettleTimer = null;
    }
    returnSettleTimer = setTimeout(() => {
      returnSettleTimer = null;
      if (!active || paused) return;
      const focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
      if (!document.hidden && document.visibilityState !== 'hidden' && focused) {
        inLeaveEpisode = false;
        episodeCounted = false;
        hiddenStartedAt = 0;
        blurStartedAt = 0;
        // Sinkronkan status fullscreen terkini agar sisa keluar fullscreen episode sebelumnya tidak memicu pelanggaran ganda
        hasEnteredFullscreen = isFullscreen();
      }
    }, 800);
  }

  function isFullscreen() {
    return Boolean(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement
    );
  }

  async function enterFullscreen() {
    const el = document.documentElement;
    ignoreBlurUntil = Math.max(ignoreBlurUntil, Date.now() + 3000);
    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
      if (isFullscreen()) hasEnteredFullscreen = true;
      return true;
    } catch (e) {
      return false;
    }
  }

  async function exitFullscreenSafe() {
    try {
      if (isFullscreen()) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
          await document.webkitExitFullscreen();
        }
      }
    } catch (e) {}
  }

  function recordExitViolation(reason) {
    if (!active || paused) return;
    // Setiap 1 kali episode keluar tab/jendela hanya boleh dihitung maksimal 1x pelanggaran (anti double-count)
    if (episodeCounted) return;
    const now = Date.now();
    if (now - lastExitTimestamp < DEBOUNCE_MS) {
      return;
    }
    inLeaveEpisode = true;
    episodeCounted = true;
    lastExitTimestamp = now;
    exitCount += 1;
    clearPendingTimersOnly();

    if (exitCount >= MAX_ALLOWED_EXITS) {
      // Mencapai batas pelanggaran yang ditentukan operator -> hentikan deteksi lanjutan, bunyikan alarm + suara peringatan ke-X & langsung auto-submit!
      active = false;
      clearPendingChecks();
      window.AlarmSystem.playAutoSubmitAlert(exitCount, MAX_ALLOWED_EXITS);
      callbacks.onAutoSubmit({
        exitCount,
        maxAllowed: MAX_ALLOWED_EXITS,
        reason,
        timestamp: new Date().toISOString()
      });
    } else {
      // Masih di bawah batas operator -> alarm + suara peringatan ke-X terus berbunyi sampai siswa kembali & menutup peringatan!
      window.AlarmSystem.startExitAlert(exitCount, MAX_ALLOWED_EXITS);
      callbacks.onExitViolation({
        exitCount,
        maxAllowed: MAX_ALLOWED_EXITS,
        reason,
        timestamp: new Date().toISOString()
      });
    }
  }

  function handleVisibilityChange() {
    if (!active || paused) return;
    const now = Date.now();
    if (document.hidden || document.visibilityState === 'hidden') {
      if (returnSettleTimer) {
        clearTimeout(returnSettleTimer);
        returnSettleTimer = null;
      }
      inLeaveEpisode = true;
      hiddenStartedAt = now;
      if (episodeCounted) return;

      // Abaikan kedipan singkat < 650ms akibat notif chat / overlay panggilan masuk
      if (pendingVisibilityTimer) return;
      const delayMs = Math.max(VISIBILITY_CONFIRM_MS, startupVisibilityGraceUntil - now);
      pendingVisibilityTimer = setTimeout(() => {
        pendingVisibilityTimer = null;
        if (!active || paused || episodeCounted) return;
        if (document.hidden || document.visibilityState === 'hidden') {
          recordExitViolation('Berpindah tab atau meminimalkan jendela browser ujian');
        }
      }, delayMs);
    } else {
      const hiddenDuration = hiddenStartedAt > 0 ? (now - hiddenStartedAt) : 0;
      const wasAfterGrace = hiddenStartedAt >= startupVisibilityGraceUntil;
      const neededFallbackTrigger = !episodeCounted && wasAfterGrace && hiddenDuration >= VISIBILITY_CONFIRM_MS && (now - lastExitTimestamp) > DEBOUNCE_MS;
      clearPendingTimersOnly();
      hiddenStartedAt = 0;
      blurStartedAt = 0;
      if (neededFallbackTrigger) {
        recordExitViolation('Berpindah tab atau meminimalkan jendela browser ujian');
      }
      scheduleReturnReset();
      if (window.AlarmSystem && window.AlarmSystem.isPlaying()) {
        window.AlarmSystem.replayAlertVoiceIfActive({ force: true });
      }
    }
  }

  function handleWindowBlur() {
    if (!active || paused) return;
    const now = Date.now();
    if (now < ignoreBlurUntil || now < startupGraceUntil) return;
    if (returnSettleTimer) {
      clearTimeout(returnSettleTimer);
      returnSettleTimer = null;
    }
    // Pada HP/tablet, notif chat atau banner panggilan telepon masuk memicu window.blur tanpa menyembunyikan tab ujian (document.hidden tetap false)
    if (isMobileOrTabletDevice() && !document.hidden) {
      blurStartedAt = now;
      return;
    }
    inLeaveEpisode = true;
    blurStartedAt = now;
    if (episodeCounted || pendingBlurTimer) return;
    pendingBlurTimer = setTimeout(() => {
      pendingBlurTimer = null;
      if (!active || paused || episodeCounted) return;
      const t = Date.now();
      if (t < ignoreBlurUntil || t < startupGraceUntil) return;
      const stillFocused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
      if (!document.hidden && !stillFocused) {
        recordExitViolation('Keluar dari jendela web ujian (berpindah jendela/aplikasi)');
      }
    }, DESKTOP_BLUR_TOLERANCE_MS);
  }

  function handleWindowFocus() {
    if (!active || paused) return;
    const now = Date.now();
    const blurDuration = blurStartedAt > 0 ? (now - blurStartedAt) : 0;
    const wasAfterGrace = blurStartedAt >= startupGraceUntil && blurStartedAt >= ignoreBlurUntil;
    const neededFallbackTrigger = !isMobileOrTabletDevice() && !episodeCounted && wasAfterGrace && blurDuration >= DESKTOP_BLUR_TOLERANCE_MS && (now - lastExitTimestamp) > DEBOUNCE_MS;
    clearPendingTimersOnly();
    blurStartedAt = 0;
    if (neededFallbackTrigger) {
      recordExitViolation('Keluar dari jendela web ujian (berpindah jendela/aplikasi)');
    }
    scheduleReturnReset();
    if (window.AlarmSystem && window.AlarmSystem.isPlaying()) {
      window.AlarmSystem.replayAlertVoiceIfActive({ force: true });
    }
  }

  function handleFullscreenChange() {
    if (!active || paused) return;
    if (isFullscreen()) {
      hasEnteredFullscreen = true;
      if (pendingFsTimer) {
        clearTimeout(pendingFsTimer);
        pendingFsTimer = null;
      }
      return;
    }
    if (!hasEnteredFullscreen || episodeCounted || inLeaveEpisode) return;
    // Pada HP/tablet, popup notif chat atau panggilan masuk sering menghentikan fullscreen sementara tanpa keluar dari ujian
    if (isMobileOrTabletDevice() && !document.hidden) {
      hasEnteredFullscreen = false;
      callbacks.onBlockedAction('Layar penuh terhenti sementara akibat notifikasi/panggilan. Tetap lanjutkan ujian di halaman ini.');
      return;
    }
    const now = Date.now();
    if (now < ignoreBlurUntil || now < startupGraceUntil) return;
    if (pendingFsTimer) return;
    pendingFsTimer = setTimeout(() => {
      pendingFsTimer = null;
      if (!active || paused || episodeCounted || inLeaveEpisode || document.hidden) return;
      const focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
      if (!focused) return;
      if (hasEnteredFullscreen && !isFullscreen() && Date.now() >= ignoreBlurUntil && Date.now() >= startupGraceUntil) {
        recordExitViolation('Keluar dari mode layar penuh (Fullscreen) ujian');
      }
    }, DESKTOP_FULLSCREEN_CONFIRM_MS);
  }

  function handleContextMenu(e) {
    if (!active) return;
    e.preventDefault();
    callbacks.onBlockedAction('Klik kanan dinonaktifkan selama ujian berlangsung.');
  }

  function handleClipboard(e) {
    if (!active) return;
    e.preventDefault();
    callbacks.onBlockedAction('Aksi salin/tempel (Copy/Paste) dilarang selama ujian.');
  }

  function handleKeyDown(e) {
    if (!active) return;
    const key = (e.key || '').toLowerCase();
    const ctrlOrMeta = e.ctrlKey || e.metaKey;

    if (
      e.key === 'F12' ||
      (ctrlOrMeta && e.shiftKey && ['i', 'j', 'c', 'k'].includes(key)) ||
      (ctrlOrMeta && ['c', 'v', 'x', 'u', 's', 'p', 'a'].includes(key))
    ) {
      e.preventDefault();
      e.stopPropagation();
      callbacks.onBlockedAction('Pintasan keyboard (' + e.key.toUpperCase() + ') diblokir oleh sistem anti-curang.');
    }

    if (e.key === 'PrintScreen') {
      callbacks.onBlockedAction('Tangkapan layar (PrintScreen) terdeteksi & dilarang selama ujian.');
    }
  }

  function start(opts) {
    stop();
    callbacks = {
      onExitViolation: (opts && opts.onExitViolation) || function () {},
      onAutoSubmit: (opts && opts.onAutoSubmit) || function () {},
      onBlockedAction: (opts && opts.onBlockedAction) || function () {}
    };
    exitCount = (opts && typeof opts.initialExitCount === 'number') ? opts.initialExitCount : 0;
    MAX_ALLOWED_EXITS = (opts && typeof opts.maxAllowedExits === 'number' && opts.maxAllowedExits >= 1)
      ? opts.maxAllowedExits
      : 3;
    lastExitTimestamp = 0;
    const now = Date.now();
    ignoreBlurUntil = Math.max(ignoreBlurUntil, now + 3500);
    startupGraceUntil = now + 3500;
    startupVisibilityGraceUntil = now + 1800;
    hasEnteredFullscreen = isFullscreen();
    clearPendingChecks();
    paused = false;
    active = true;

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleClipboard);
    document.addEventListener('cut', handleClipboard);
    document.addEventListener('paste', handleClipboard);
    document.addEventListener('keydown', handleKeyDown, true);
  }

  function stop(opts) {
    active = false;
    paused = false;
    clearPendingChecks();
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('blur', handleWindowBlur);
    window.removeEventListener('focus', handleWindowFocus);
    document.removeEventListener('fullscreenchange', handleFullscreenChange);
    document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.removeEventListener('contextmenu', handleContextMenu);
    document.removeEventListener('copy', handleClipboard);
    document.removeEventListener('cut', handleClipboard);
    document.removeEventListener('paste', handleClipboard);
    document.removeEventListener('keydown', handleKeyDown, true);
    if (!opts || !opts.keepAlarm) {
      window.AlarmSystem.stopSiren();
    }
  }

  function setIgnoreBlurWindow(ms = 1500) {
    ignoreBlurUntil = Math.max(ignoreBlurUntil, Date.now() + ms);
    clearPendingChecks();
  }

  function setPaused(val) {
    paused = Boolean(val);
    clearPendingChecks();
    if (!paused) {
      ignoreBlurUntil = Math.max(ignoreBlurUntil, Date.now() + 1200);
    }
  }

  function getExitCount() {
    return exitCount;
  }

  function getMaxExits() {
    return MAX_ALLOWED_EXITS;
  }

  return {
    start,
    stop,
    enterFullscreen,
    exitFullscreenSafe,
    isFullscreen,
    setIgnoreBlurWindow,
    setPaused,
    getExitCount,
    getMaxExits
  };
})();
