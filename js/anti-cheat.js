/**
 * Modul Anti-Curang Browser (Lockdown, Deteksi Keluar Web Ujian, Alarm, & Batas 3x Keluar).
 * Aturan:
 * - Setiap keluar dari web ujian (pindah tab, minimize, pindah window/app, keluar fullscreen):
 *   -> Alarm berbunyi!
 * - Batas keluar maksimal: 3 kali (pelanggaran 1/3, 2/3, 3/3).
 * - Melebihi 3x keluar (pelanggaran ke-4):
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
  let callbacks = {
    onExitViolation: function () {},
    onAutoSubmit: function () {},
    onBlockedAction: function () {}
  };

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
    ignoreBlurUntil = Date.now() + 1000;
    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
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
    exitCount += 1;

    if (exitCount > MAX_ALLOWED_EXITS) {
      // Melebihi batas keluar -> bunyikan alarm + suara peringatan ke-X & langsung auto-submit!
      window.AlarmSystem.playAutoSubmitAlert(exitCount, MAX_ALLOWED_EXITS);
      callbacks.onAutoSubmit({
        exitCount,
        maxAllowed: MAX_ALLOWED_EXITS,
        reason,
        timestamp: new Date().toISOString()
      });
    } else {
      // Keluar 1..MAX -> alarm + suara peringatan ke-X terus berbunyi sampai siswa kembali & menutup peringatan!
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
    if (document.hidden || document.visibilityState === 'hidden') {
      recordExitViolation('Berpindah tab atau meminimalkan jendela browser ujian');
    } else if (window.AlarmSystem && window.AlarmSystem.isPlaying()) {
      window.AlarmSystem.replayAlertVoiceIfActive();
    }
  }

  function handleWindowBlur() {
    if (!active || paused) return;
    if (Date.now() < ignoreBlurUntil) return;
    // Jika fokus keluar ke aplikasi lain atau jendela lain
    recordExitViolation('Keluar dari jendela web ujian (berpindah jendela/aplikasi)');
  }

  function handleWindowFocus() {
    if (!active || paused) return;
    if (window.AlarmSystem && window.AlarmSystem.isPlaying()) {
      window.AlarmSystem.replayAlertVoiceIfActive();
    }
  }

  function handleFullscreenChange() {
    if (!active || paused) return;
    if (!isFullscreen()) {
      recordExitViolation('Keluar dari mode layar penuh (Fullscreen) ujian');
    }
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
    ignoreBlurUntil = Date.now() + 1500;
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

  function setIgnoreBlurWindow(ms = 1000) {
    ignoreBlurUntil = Date.now() + ms;
  }

  function setPaused(val) {
    paused = Boolean(val);
    if (!paused) {
      ignoreBlurUntil = Date.now() + 800;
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
