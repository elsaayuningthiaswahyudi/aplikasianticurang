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
  const rawAudioCache = {};
  const decodedBufferCache = {};
  const inflightRaw = {};
  const inflightDecode = {};
  let activeVoiceSource = null;
  let activeHtmlAudio = null;

  function getClipUrl(clipKey) {
    return `assets/audio/${clipKey}.m4a`;
  }

  function decodeAudioCompat(audioCtx, arrayBuf) {
    return new Promise((resolve, reject) => {
      try {
        const cloned = arrayBuf.slice(0);
        const maybePromise = audioCtx.decodeAudioData(
          cloned,
          decoded => resolve(decoded),
          err => reject(err || new Error('decodeAudioData error'))
        );
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(resolve, reject);
        }
      } catch (e) {
        reject(e);
      }
    });
  }

  function fetchClipBytes(clipKey) {
    if (rawAudioCache[clipKey]) return Promise.resolve(rawAudioCache[clipKey]);
    if (inflightRaw[clipKey]) return inflightRaw[clipKey];
    if (typeof fetch !== 'function') return Promise.reject(new Error('fetch unavailable'));
    inflightRaw[clipKey] = fetch(getClipUrl(clipKey), { cache: 'force-cache' })
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then(buf => {
        rawAudioCache[clipKey] = buf;
        delete inflightRaw[clipKey];
        return buf;
      })
      .catch(err => {
        delete inflightRaw[clipKey];
        throw err;
      });
    return inflightRaw[clipKey];
  }

  function ensureClipDecoded(clipKey) {
    if (decodedBufferCache[clipKey]) return Promise.resolve(decodedBufferCache[clipKey]);
    if (inflightDecode[clipKey]) return inflightDecode[clipKey];
    const audioCtx = ensureContext();
    if (!audioCtx) return Promise.reject(new Error('AudioContext unavailable'));
    inflightDecode[clipKey] = fetchClipBytes(clipKey)
      .then(buf => decodeAudioCompat(audioCtx, buf))
      .then(decoded => {
        decodedBufferCache[clipKey] = decoded;
        delete inflightDecode[clipKey];
        return decoded;
      })
      .catch(err => {
        delete inflightDecode[clipKey];
        throw err;
      });
    return inflightDecode[clipKey];
  }

  function preloadClips(maxAllowed = 3) {
    const maxN = Math.max(1, Math.min(10, Number(maxAllowed || 3)));
    const keys = ['test'];
    for (let i = 1; i <= maxN; i++) keys.push(`warn-${i}`);
    keys.push(`auto-${Math.min(11, maxN + 1)}`);
    keys.forEach(k => {
      fetchClipBytes(k)
        .then(() => {
          if (ctx) return ensureClipDecoded(k);
        })
        .catch(() => {});
    });
  }

  function stopVoiceBuffers() {
    if (activeVoiceSource) {
      try {
        activeVoiceSource.onended = null;
        activeVoiceSource.stop();
        activeVoiceSource.disconnect();
      } catch (e) {}
      activeVoiceSource = null;
    }
    if (activeHtmlAudio) {
      try {
        activeHtmlAudio.onended = null;
        activeHtmlAudio.pause();
        activeHtmlAudio.currentTime = 0;
      } catch (e) {}
      activeHtmlAudio = null;
    }
  }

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
      // Decode berkas suara yang sudah terunduh ke RAM AudioContext
      preloadClips(4);
      Object.keys(rawAudioCache).forEach(k => {
        ensureClipDecoded(k).catch(() => {});
      });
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
    stopVoiceBuffers();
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

  function stopRawOscillatorOnly() {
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
  }

  function playAudioBufferClip(decoded, mySeq, playOpts) {
    const options = playOpts || {};
    const shouldLoop = Boolean(options.loop);
    const audioCtx = ensureContext();
    if (!audioCtx || !decoded) return false;

    const startPlayback = () => {
      if (mySeq !== speechSeq) return false;
      try {
        stopVoiceBuffers();
        const src = audioCtx.createBufferSource();
        const vGain = audioCtx.createGain();
        src.buffer = decoded;
        src.loop = shouldLoop;
        vGain.gain.setValueAtTime(1.4, audioCtx.currentTime);
        src.connect(vGain);
        vGain.connect(audioCtx.destination);
        activeVoiceSource = src;
        isSirenPlaying = true;

        // Hentikan oscillator sementara hanya setelah konteks audio aktif dan sumber gabungan siap berbunyi
        stopRawOscillatorOnly();

        let cleaned = false;
        const done = () => {
          if (cleaned) return;
          cleaned = true;
          clearSpeechPendingTimers();
          if (activeVoiceSource === src) activeVoiceSource = null;
          if (mySeq === speechSeq) isSpeechInFlight = false;
          if (!shouldLoop && !options.keepSirenFlag) {
            isSirenPlaying = false;
          }
          duckSiren(false);
        };

        src.onended = done;
        if (!shouldLoop) {
          speechRestoreTimeout = setTimeout(done, Math.max(4500, Math.ceil((decoded.duration || 6) * 1000) + 1200));
        }
        if (currentAlertState) currentAlertState.hasSpoken = true;
        src.start(0);
        return true;
      } catch (e) {
        isSpeechInFlight = false;
        duckSiren(false);
        return false;
      }
    };

    if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      audioCtx.resume().then(startPlayback).catch(() => {
        isSpeechInFlight = false;
        if (!activeOsc && options.keepSirenFlag) startSiren();
      });
      return true;
    }
    return startPlayback();
  }

  function playHtmlAudioClip(clipKey, fallbackText, mySeq, playOpts) {
    const options = playOpts || {};
    const shouldLoop = Boolean(options.loop);
    if (typeof Audio === 'undefined') {
      return speakText(fallbackText);
    }
    try {
      stopVoiceBuffers();
      const audioEl = new Audio(getClipUrl(clipKey));
      audioEl.volume = 1.0;
      audioEl.loop = shouldLoop;
      activeHtmlAudio = audioEl;
      let cleaned = false;
      const done = keepSirenOnFail => {
        if (cleaned) return;
        cleaned = true;
        clearSpeechPendingTimers();
        if (activeHtmlAudio === audioEl) activeHtmlAudio = null;
        if (mySeq === speechSeq) isSpeechInFlight = false;
        if (!keepSirenOnFail && !shouldLoop && !options.keepSirenFlag && !activeOsc) {
          isSirenPlaying = false;
        }
        duckSiren(false);
      };
      audioEl.onended = () => done(false);
      audioEl.onerror = () => {
        done(true);
        speakText(fallbackText);
      };
      if (!shouldLoop) {
        speechRestoreTimeout = setTimeout(() => done(false), 10000);
      }
      const p = audioEl.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          isSirenPlaying = true;
          stopRawOscillatorOnly();
          if (currentAlertState) currentAlertState.hasSpoken = true;
        }).catch(() => {
          done(true);
          speakText(fallbackText);
        });
      }
      return true;
    } catch (e) {
      return speakText(fallbackText);
    }
  }

  function speakViolationWarning(exitCount, maxAllowed = 3, isAutoSubmit = false, playOpts) {
    const count = Math.max(1, Number(exitCount || 1));
    const options = playOpts || {};
    const text = buildViolationSpeechText(count, maxAllowed, isAutoSubmit);
    const clipKey = isAutoSubmit
      ? (count <= 11 ? `auto-${count}` : null)
      : (count <= 10 ? `warn-${count}` : null);

    if (!clipKey) {
      return speakText(text);
    }

    clearSpeechPendingTimers();
    speechSeq += 1;
    const mySeq = speechSeq;
    lastSpeakRequestedAt = Date.now();
    isSpeechInFlight = true;

    const cached = decodedBufferCache[clipKey];
    if (cached) {
      return playAudioBufferClip(cached, mySeq, options);
    }

    ensureClipDecoded(clipKey)
      .then(decoded => {
        if (mySeq !== speechSeq) return;
        if (document.hidden && currentAlertState) {
          isSpeechInFlight = false;
          duckSiren(false);
          return;
        }
        playAudioBufferClip(decoded, mySeq, options);
      })
      .catch(() => {
        if (mySeq !== speechSeq) return;
        playHtmlAudioClip(clipKey, text, mySeq, options);
      });
    return true;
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

  function playSirenBurst(durationMs = 3500, opts) {
    stopSiren();
    startSiren();
    burstTimeout = setTimeout(() => {
      stopSiren(opts);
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
    stopVoiceBuffers();
    clearVoiceTimers(true);
    const count = Math.max(1, Number(exitCount || 1));
    const clipKey = count <= 10 ? `warn-${count}` : null;
    currentAlertState = {
      exitCount: count,
      maxAllowed: Number(maxAllowed || 3),
      isAutoSubmit: false,
      hasSpoken: false,
      needsRestartOnVisible: Boolean(document.hidden)
    };

    // Jika trek gabungan sirine+suara sudah ter-cache & AudioContext siap, langsung putar berulang
    if (clipKey && decodedBufferCache[clipKey] && ctx && ctx.state === 'running') {
      speakViolationWarning(count, currentAlertState.maxAllowed, false, { loop: true, keepSirenFlag: true });
      return;
    }

    // Nyalakan sirine WebAudio segera agar tidak pernah hening sambil memuat/mendecode trek gabungan
    startSiren();
    if (clipKey) {
      speakViolationWarning(count, currentAlertState.maxAllowed, false, { loop: true, keepSirenFlag: true });
    } else if (!document.hidden) {
      voiceStartTimeout = setTimeout(() => {
        if (!currentAlertState) return;
        speakViolationWarning(currentAlertState.exitCount, currentAlertState.maxAllowed, false);
      }, 450);
      voiceRepeatInterval = setInterval(() => {
        if (!isSirenPlaying || !currentAlertState || currentAlertState.isAutoSubmit) return;
        if (document.hidden) return;
        if (isSpeechInFlight || Date.now() - lastSpeakRequestedAt < 2500) return;
        speakViolationWarning(currentAlertState.exitCount, currentAlertState.maxAllowed, false);
      }, 7500);
    }
  }

  function replayAlertVoiceIfActive() {
    if (!currentAlertState) return;
    if (currentAlertState.isAutoSubmit && currentAlertState.hasSpoken) return;
    if (!currentAlertState.isAutoSubmit && !isSirenPlaying) return;
    if (document.hidden) return;

    const clipKey = currentAlertState.isAutoSubmit
      ? (currentAlertState.exitCount <= 11 ? `auto-${currentAlertState.exitCount}` : null)
      : (currentAlertState.exitCount <= 10 ? `warn-${currentAlertState.exitCount}` : null);

    // Jika trek gabungan loop sudah aktif dan bukan baru kembali dari background, tidak perlu restart
    if (!currentAlertState.isAutoSubmit && clipKey && (activeVoiceSource || activeHtmlAudio) && !currentAlertState.needsRestartOnVisible) {
      return;
    }
    if (Date.now() - lastSpeakRequestedAt < 1200 && !currentAlertState.needsRestartOnVisible) {
      return;
    }
    currentAlertState.needsRestartOnVisible = false;
    speakViolationWarning(
      currentAlertState.exitCount,
      currentAlertState.maxAllowed,
      Boolean(currentAlertState.isAutoSubmit),
      { loop: !currentAlertState.isAutoSubmit, keepSirenFlag: !currentAlertState.isAutoSubmit }
    );
  }

  function playAutoSubmitAlert(exitCount, maxAllowed = 3) {
    stopSiren();
    const count = Math.max(1, Number(exitCount || 1));
    const clipKey = count <= 11 ? `auto-${count}` : null;
    currentAlertState = {
      exitCount: count,
      maxAllowed: Number(maxAllowed || 3),
      isAutoSubmit: true,
      hasSpoken: false,
      needsRestartOnVisible: Boolean(document.hidden)
    };
    if (clipKey && decodedBufferCache[clipKey] && ctx && ctx.state === 'running') {
      speakViolationWarning(count, maxAllowed, true, { loop: false });
      return;
    }
    startSiren();
    burstTimeout = setTimeout(() => {
      stopSiren({ keepSpeech: true });
    }, 7000);
    speakViolationWarning(count, maxAllowed, true, { loop: false });
  }

  function testAlarm() {
    unlock();
    stopSiren();
    const testText = 'Tes alarm dan suara peringatan pelanggaran ujian aktif. Ini adalah contoh peringatan pelanggaran ke satu.';
    clearSpeechPendingTimers();
    speechSeq += 1;
    const mySeq = speechSeq;
    lastSpeakRequestedAt = Date.now();
    isSpeechInFlight = true;
    const cached = decodedBufferCache['test'];
    if (cached && ctx && ctx.state === 'running') {
      playAudioBufferClip(cached, mySeq, { loop: false });
    } else {
      startSiren();
      burstTimeout = setTimeout(() => {
        stopSiren({ keepSpeech: true });
      }, 2200);
      ensureClipDecoded('test')
        .then(decoded => {
          if (mySeq === speechSeq) playAudioBufferClip(decoded, mySeq, { loop: false });
        })
        .catch(() => {
          if (mySeq === speechSeq) playHtmlAudioClip('test', testText, mySeq, { loop: false });
        });
    }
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
    preloadClips,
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
