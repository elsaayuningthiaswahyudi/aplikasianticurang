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
  let speechPendingTimer = null;
  let speechWatchdogTimer = null;
  let speechRestoreTimeout = null;
  let currentAlertState = null;
  let cachedIndonesianVoice = null;
  let isSpeechInFlight = false;
  let lastSpeakRequestedAt = 0;
  let speechSeq = 0;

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
          if (window.speechSynthesis.paused) {
            window.speechSynthesis.resume();
          }
          if (!isSpeechInFlight && !window.speechSynthesis.speaking && typeof SpeechSynthesisUtterance !== 'undefined') {
            const warm = new SpeechSynthesisUtterance('');
            warm.lang = 'id-ID';
            warm.volume = 0;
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
      const target = ducked ? 0.0001 : 0.35;
      activeGain.gain.setTargetAtTime(target, ctx.currentTime, 0.03);
    } catch (e) {}
  }

  function clearSpeechPendingTimers() {
    if (speechPendingTimer) {
      clearTimeout(speechPendingTimer);
      speechPendingTimer = null;
    }
    if (speechWatchdogTimer) {
      clearTimeout(speechWatchdogTimer);
      speechWatchdogTimer = null;
    }
    if (speechRestoreTimeout) {
      clearTimeout(speechRestoreTimeout);
      speechRestoreTimeout = null;
    }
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
    clearSpeechPendingTimers();
    isSpeechInFlight = false;
    if (cancelSpeech && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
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

  function triggerVibrationAndFallbackChimes(count) {
    try {
      if (navigator && typeof navigator.vibrate === 'function') {
        navigator.vibrate([260, 120, 260, 120, 360]);
      }
    } catch (e) {}
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    const pulses = Math.max(1, Math.min(5, Number(count || 1)));
    try {
      const now = audioCtx.currentTime;
      for (let i = 0; i < pulses; i++) {
        const start = now + i * 0.24;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1180, start);
        gain.gain.setValueAtTime(0.28, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(start);
        osc.stop(start + 0.17);
      }
    } catch (e) {}
  }

  function speakText(text, opts) {
    const options = opts || {};
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      return false;
    }
    try {
      clearSpeechPendingTimers();
      speechSeq += 1;
      const mySeq = speechSeq;
      lastSpeakRequestedAt = Date.now();
      isSpeechInFlight = true;

      const synth = window.speechSynthesis;
      const wasBusy = Boolean(synth.speaking || synth.pending);
      if (wasBusy) {
        try {
          synth.cancel();
        } catch (e) {}
      }

      const dispatchUtterance = () => {
        if (mySeq !== speechSeq) return;
        let started = false;
        let finished = false;
        const utter = new SpeechSynthesisUtterance(text);
        if (!options.retryBare) {
          utter.lang = 'id-ID';
        }
        if (!options.retryWithoutVoice && !options.retryBare) {
          const voice = pickIndonesianVoice();
          if (voice) utter.voice = voice;
        }
        utter.rate = 0.98;
        utter.pitch = 1.0;
        utter.volume = 1.0;

        duckSiren(true);

        const cleanupSpeak = () => {
          if (finished) return;
          finished = true;
          clearSpeechPendingTimers();
          if (mySeq === speechSeq) {
            isSpeechInFlight = false;
          }
          duckSiren(false);
        };

        utter.onstart = () => {
          if (mySeq !== speechSeq) return;
          started = true;
          if (currentAlertState) {
            currentAlertState.hasSpoken = true;
          }
          if (speechWatchdogTimer) {
            clearTimeout(speechWatchdogTimer);
            speechWatchdogTimer = null;
          }
        };

        utter.onend = cleanupSpeak;

        utter.onerror = () => {
          if (mySeq !== speechSeq) return;
          cleanupSpeak();
          if (!options.retryWithoutVoice) {
            speakText(text, { retryWithoutVoice: true });
          } else if (!options.retryBare) {
            speakText(text, { retryWithoutVoice: true, retryBare: true });
          }
        };

        // Android WebView / Chrome kadang gagal memicu onstart jika engine TTS lambat atau voice tidak tersedia
        speechWatchdogTimer = setTimeout(() => {
          if (mySeq !== speechSeq || started || finished) return;
          cleanupSpeak();
          if (!options.retryWithoutVoice) {
            speakText(text, { retryWithoutVoice: true });
          } else if (!options.retryBare) {
            speakText(text, { retryWithoutVoice: true, retryBare: true });
          } else if (currentAlertState) {
            triggerVibrationAndFallbackChimes(currentAlertState.exitCount);
          }
        }, 1100);

        speechRestoreTimeout = setTimeout(cleanupSpeak, 8500);

        try {
          if (synth.paused) synth.resume();
          synth.speak(utter);
          if (synth.paused) synth.resume();
        } catch (err) {
          cleanupSpeak();
        }
      };

      // Android Chromium membatalkan speak() bila dipanggil bersamaan tanpa jeda setelah cancel()
      if (wasBusy) {
        speechPendingTimer = setTimeout(dispatchUtterance, 110);
      } else {
        dispatchUtterance();
      }
      return true;
    } catch (e) {
      isSpeechInFlight = false;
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
      isAutoSubmit: false,
      hasSpoken: false
    };
    startSiren();
    if (!document.hidden) {
      voiceStartTimeout = setTimeout(() => {
        if (!currentAlertState) return;
        speakViolationWarning(currentAlertState.exitCount, currentAlertState.maxAllowed, false);
      }, 650);
    }
    voiceRepeatInterval = setInterval(() => {
      if (!isSirenPlaying || !currentAlertState || currentAlertState.isAutoSubmit) return;
      if (document.hidden) return;
      if (isSpeechInFlight || Date.now() - lastSpeakRequestedAt < 2500) return;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) {
        return;
      }
      speakViolationWarning(currentAlertState.exitCount, currentAlertState.maxAllowed, false);
    }, 7500);
  }

  function replayAlertVoiceIfActive() {
    if (!currentAlertState) return;
    if (currentAlertState.isAutoSubmit && currentAlertState.hasSpoken) return;
    if (!currentAlertState.isAutoSubmit && !isSirenPlaying) return;
    if (document.hidden) return;
    if (isSpeechInFlight || Date.now() - lastSpeakRequestedAt < 1800) {
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) {
      return;
    }
    speakViolationWarning(currentAlertState.exitCount, currentAlertState.maxAllowed, Boolean(currentAlertState.isAutoSubmit));
  }

  function playAutoSubmitAlert(exitCount, maxAllowed = 3) {
    stopSiren();
    currentAlertState = {
      exitCount: Number(exitCount || 1),
      maxAllowed: Number(maxAllowed || 3),
      isAutoSubmit: true,
      hasSpoken: false
    };
    startSiren();
    burstTimeout = setTimeout(() => {
      stopSiren({ keepSpeech: true });
    }, 6000);
    voiceStartTimeout = setTimeout(() => {
      if (!currentAlertState) return;
      speakViolationWarning(exitCount, maxAllowed, true);
    }, 450);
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

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) replayAlertVoiceIfActive();
    });
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', replayAlertVoiceIfActive);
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
