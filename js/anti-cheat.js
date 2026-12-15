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

  let active = false;
  let paused = false;
  let exitCount = 0;
  let lastExitTimestamp = 0;
  let ignoreBlurUntil = 0;
  let startupGraceUntil = 0;
  let hasEnteredFullscreen = false;
  let pendingVisibilityTimer = null;
  let pendingBlurTimer = null;
  let pendingFsTimer = null;
  let hiddenStartedAt = 0;
  let blurStartedAt = 0;
  let violationRecordedDuringLeave = false;
  let callbacks = {
    onExitViolation: function () {},
    onAutoSubmit: function () {},
    onBlockedAction: function () {}
  };

  function clearPendingChecks() {
    hiddenStartedAt = 0;
    blurStartedAt = 0;
    violationRecordedDuringLeave = false;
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
    ignoreBlurUntil = Date.now() + 2500;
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
    const now = Date.now();
    if (now - lastExitTimestamp < DEBOUNCE_MS) {
      return;
    }
    lastExitTimestamp = now;
    violationRecordedDuringLeave = true;
    exitCount += 1;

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
      hiddenStartedAt = now;
      // Jika masa jeda awal masuk ujian sudah selesai, picu SEGERA secara sinkron saat pindah tab
      // agar browser tidak menunda/mematikan timer di tab background dan alarm langsung berbunyi!
      if (now >= startupGraceUntil && now >= ignoreBlurUntil) {
        recordExitViolation('Berpindah tab atau meminimalkan jendela browser ujian');
        return;
      }
      if (pendingVisibilityTimer) return;
      const delayMs = Math.max(450, startupGraceUntil - now, ignoreBlurUntil - now);
      pendingVisibilityTimer = setTimeout(() => {
        pendingVisibilityTimer = null;
        if (!active || paused) return;
        if (document.hidden || document.visibilityState === 'hidden') {
          recordExitViolation('Berpindah tab atau meminimalkan jendela browser ujian');
        }
      }, delayMs);
    } else {
      const hiddenDuration = hiddenStartedAt > 0 ? (now - hiddenStartedAt) : 0;
      const wasAfterGrace = hiddenStartedAt >= startupGraceUntil && hiddenStartedAt >= ignoreBlurUntil;
      const neededFallbackTrigger = !violationRecordedDuringLeave && wasAfterGrace && hiddenDuration >= 200 && (now - lastExitTimestamp) > DEBOUNCE_MS;
      clearPendingChecks();
      if (neededFallbackTrigger) {
        recordExitViolation('Berpindah tab atau meminimalkan jendela browser ujian');
      }
      if (window.AlarmSystem && window.AlarmSystem.isPlaying()) {
        window.AlarmSystem.replayAlertVoiceIfActive({ force: true });
      }
    }
  }

  function handleWindowBlur() {
    if (!active || paused) return;
    const now = Date.now();
    if (now < ignoreBlurUntil || now < startupGraceUntil) return;
    blurStartedAt = now;
    if (pendingBlurTimer) return;
    pendingBlurTimer = setTimeout(() => {
      pendingBlurTimer = null;
      if (!active || paused) return;
      const t = Date.now();
      if (t < ignoreBlurUntil || t < startupGraceUntil) return;
      const stillFocused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
      if (!document.hidden && !stillFocused) {
        recordExitViolation('Keluar dari jendela web ujian (berpindah jendela/aplikasi)');
      }
    }, 300);
  }

  function handleWindowFocus() {
    if (!active || paused) return;
    const now = Date.now();
    const blurDuration = blurStartedAt > 0 ? (now - blurStartedAt) : 0;
    const wasAfterGrace = blurStartedAt >= startupGraceUntil && blurStartedAt >= ignoreBlurUntil;
    const neededFallbackTrigger = !violationRecordedDuringLeave && wasAfterGrace && blurDuration >= 350 && (now - lastExitTimestamp) > DEBOUNCE_MS;
    clearPendingChecks();
    if (neededFallbackTrigger) {
      recordExitViolation('Keluar dari jendela web ujian (berpindah jendela/aplikasi)');
    }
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
    if (!hasEnteredFullscreen) return;
    const now = Date.now();
    if (now < ignoreBlurUntil || now < startupGraceUntil) return;
    if (pendingFsTimer) return;
    pendingFsTimer = setTimeout(() => {
      pendingFsTimer = null;
      if (!active || paused) return;
      if (hasEnteredFullscreen && !isFullscreen() && Date.now() >= ignoreBlurUntil && Date.now() >= startupGraceUntil) {
        recordExitViolation('Keluar dari mode layar penuh (Fullscreen) ujian');
      }
    }, 350);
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
    ignoreBlurUntil = Date.now() + 1200;
    startupGraceUntil = Date.now() + 1200;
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
    ignoreBlurUntil = Date.now() + ms;
    clearPendingChecks();
  }

  function setPaused(val) {
    paused = Boolean(val);
    clearPendingChecks();
    if (!paused) {
      ignoreBlurUntil = Date.now() + 1000;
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
