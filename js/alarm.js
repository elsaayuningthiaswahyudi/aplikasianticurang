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
  let voiceRepeatInterval = null;
  let voiceStartTimeout = null;
  let speechRestoreTimeout = null;
  let currentAlertState = null;
  let cachedIndonesianVoice = null;

  function pickIndonesianVoice() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    try {
      const voices = window.speechSynthesis.getVoices() || [];
      if (voices.length === 0) return cachedIndonesianVoice;
      const exact = voices.find(v => (v.lang || '').toLowerCase() === 'id-id' || (v.lang || '').toLowerCase() === 'id_id');
      const partial = voices.find(v => (v.lang || '').toLowerCase().startsWith('id'));
      cachedIndonesianVoice = exact || partial || cachedIndonesianVoice || null;
      return cachedIndonesianVoice;
    } catch (e) {
      return null;
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      pickIndonesianVoice();
      if (typeof window.speechSynthesis.addEventListener === 'function') {
        window.speechSynthesis.addEventListener('voiceschanged', pickIndonesianVoice);
      }
    } catch (e) {}
  }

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
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          pickIndonesianVoice();
          if (!window.speechSynthesis.speaking && typeof SpeechSynthesisUtterance !== 'undefined') {
            const warm = new SpeechSynthesisUtterance(' ');
            warm.lang = 'id-ID';
            warm.volume = 0;
            warm.rate = 2;
            window.speechSynthesis.speak(warm);
          }
        } catch (e) {}
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function duckSiren(ducked) {
    if (!ctx || !activeGain) return;
    try {
      const target = ducked ? 0.05 : 0.35;
      activeGain.gain.setTargetAtTime(target, ctx.currentTime, 0.04);
    } catch (e) {}
  }

  function clearVoiceTimers(cancelSpeech = true) {
    if (voiceStartTimeout) {
      clearTimeout(voiceStartTimeout);
      voiceStartTimeout = null;
    }
    if (voiceRepeatInterval) {
      clearInterval(voiceRepeatInterval);
      voiceRepeatInterval = null;
    }
    if (speechRestoreTimeout) {
      clearTimeout(speechRestoreTimeout);
      speechRestoreTimeout = null;
    }
    if (cancelSpeech && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {}
    }
  }

  function buildViolationSpeechText(exitCount, maxAllowed = 3, isAutoSubmit = false) {
    const count = Number(exitCount || 1);
    const maxVal = Number(maxAllowed || 3);
    if (isAutoSubmit) {
      return `Peringatan! Pelanggaran ke ${count}. Batas keluar ujian telah habis. Ujian dihentikan dan jawaban Anda otomatis disubmit.`;
    }
    if (maxVal > 0 && count >= maxVal) {
      return `Peringatan terakhir! Anda keluar dari halaman ujian. Ini adalah pelanggaran ke ${count} dari maksimal ${maxVal} kali. Jika keluar satu kali lagi, jawaban langsung tersubmit otomatis.`;
    }
    return `Peringatan! Anda keluar dari halaman ujian. Ini adalah pelanggaran ke ${count} dari maksimal ${maxVal} kali. Segera kembali ke layar penuh ujian.`;
  }

  function speakText(text) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      return false;
    }
    try {
      if (speechRestoreTimeout) {
        clearTimeout(speechRestoreTimeout);
        speechRestoreTimeout = null;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'id-ID';
      const voice = pickIndonesianVoice();
      if (voice) utter.voice = voice;
      utter.rate = 1.0;
      utter.pitch = 1.0;
      utter.volume = 1.0;

      duckSiren(true);
      const restoreGain = () => {
        if (speechRestoreTimeout) {
          clearTimeout(speechRestoreTimeout);
          speechRestoreTimeout = null;
        }
        duckSiren(false);
      };
      utter.onend = restoreGain;
      utter.onerror = restoreGain;
      speechRestoreTimeout = setTimeout(restoreGain, 6500);

      window.speechSynthesis.speak(utter);
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      return true;
    } catch (e) {
      duckSiren(false);
      return false;
    }
  }

  function speakViolationWarning(exitCount, maxAllowed = 3, isAutoSubmit = false) {
    const text = buildViolationSpeechText(exitCount, maxAllowed, isAutoSubmit);
    return speakText(text);
  }

  function stopSiren(opts) {
    if (burstTimeout) {
      clearTimeout(burstTimeout);
      burstTimeout = null;
    }
    const keepSpeech = Boolean(opts && opts.keepSpeech);
    clearVoiceTimers(!keepSpeech);
    if (!keepSpeech) {
      currentAlertState = null;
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

  function startExitAlert(exitCount, maxAllowed = 3) {
    clearVoiceTimers(true);
    currentAlertState = {
      exitCount: Number(exitCount || 1),
      maxAllowed: Number(maxAllowed || 3),
      isAutoSubmit: false
    };
    startSiren();
    voiceStartTimeout = setTimeout(() => {
      if (!currentAlertState) return;
      speakViolationWarning(currentAlertState.exitCount, currentAlertState.maxAllowed, false);
    }, 250);
    voiceRepeatInterval = setInterval(() => {
      if (!isSirenPlaying || !currentAlertState || currentAlertState.isAutoSubmit) return;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) {
        return;
      }
      speakViolationWarning(currentAlertState.exitCount, currentAlertState.maxAllowed, false);
    }, 6500);
  }

  function replayAlertVoiceIfActive() {
    if (!isSirenPlaying || !currentAlertState || currentAlertState.isAutoSubmit) return;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) {
      return;
    }
    speakViolationWarning(currentAlertState.exitCount, currentAlertState.maxAllowed, false);
  }

  function playAutoSubmitAlert(exitCount, maxAllowed = 3) {
    stopSiren();
    currentAlertState = {
      exitCount: Number(exitCount || 1),
      maxAllowed: Number(maxAllowed || 3),
      isAutoSubmit: true
    };
    startSiren();
    burstTimeout = setTimeout(() => {
      stopSiren({ keepSpeech: true });
    }, 5500);
    voiceStartTimeout = setTimeout(() => {
      speakViolationWarning(exitCount, maxAllowed, true);
    }, 250);
  }

  function testAlarm() {
    unlock();
    playSirenBurst(2200);
    setTimeout(() => {
      speakText('Tes alarm dan suara peringatan pelanggaran ujian aktif. Ini adalah contoh peringatan pelanggaran ke 1.');
    }, 220);
  }

  function isPlaying() {
    return isSirenPlaying;
  }

  return {
    unlock,
    startSiren,
    stopSiren,
    playSirenBurst,
    startExitAlert,
    replayAlertVoiceIfActive,
    playAutoSubmitAlert,
    speakViolationWarning,
    playCameraWarningBeep,
    testAlarm,
    isPlaying
  };
})();
