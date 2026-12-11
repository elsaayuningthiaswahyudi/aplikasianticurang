/**
 * Modul Alarm Anti-Curang berbasis Web Audio API.
 * Menghasilkan sirine keras tanpa bergantung pada file audio eksternal.
 */
window.AlarmSystem = (function () {
  let ctx = null;
  let sirenInterval = null;
  let activeOsc = null;
  let activeGain = null;
  let isSirenPlaying = false;
  let burstTimeout = null;

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        ctx = new AudioCtx();
      }
    }
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function unlock() {
    const audioCtx = ensureContext();
    if (!audioCtx) return false;
    try {
      // Mainkan pulse hening 1ms agar browser mengizinkan audio otomatis setelah interaksi user
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.02);
      return true;
    } catch (e) {
      return false;
    }
  }

  function stopSiren() {
    if (burstTimeout) {
      clearTimeout(burstTimeout);
      burstTimeout = null;
    }
    if (sirenInterval) {
      clearInterval(sirenInterval);
      sirenInterval = null;
    }
    if (activeOsc) {
      try {
        activeOsc.stop();
        activeOsc.disconnect();
      } catch (e) {}
      activeOsc = null;
    }
    if (activeGain) {
      try {
        activeGain.disconnect();
      } catch (e) {}
      activeGain = null;
    }
    isSirenPlaying = false;
  }

  function startSiren() {
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    if (isSirenPlaying) return;

    isSirenPlaying = true;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(920, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.35, audioCtx.currentTime);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();

      activeOsc = osc;
      activeGain = gain;

      let high = true;
      sirenInterval = setInterval(() => {
        if (!ctx || !activeOsc) return;
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        high = !high;
        const targetFreq = high ? 960 : 660;
        try {
          activeOsc.frequency.setTargetAtTime(targetFreq, ctx.currentTime, 0.03);
        } catch (e) {}
      }, 220);
    } catch (e) {
      isSirenPlaying = false;
    }
  }

  function playSirenBurst(durationMs = 3500) {
    stopSiren();
    startSiren();
    burstTimeout = setTimeout(() => {
      stopSiren();
    }, durationMs);
  }

  function playCameraWarningBeep() {
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    try {
      const now = audioCtx.currentTime;
      [0, 0.16].forEach((offset, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(idx === 0 ? 780 : 1040, now + offset);
        gain.gain.setValueAtTime(0.16, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.12);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.13);
      });
    } catch (e) {}
  }

  function testAlarm() {
    unlock();
    playSirenBurst(1400);
  }

  function isPlaying() {
    return isSirenPlaying;
  }

  return {
    unlock,
    startSiren,
    stopSiren,
    playSirenBurst,
    playCameraWarningBeep,
    testAlarm,
    isPlaying
  };
})();
