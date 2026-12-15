/**
 * Modul Alarm Anti-Curang berbasis Web Audio API.
 * Menghasilkan sirine keras tanpa bergantung pada file audio eksternal.
 */
window.AlarmSystem = (function () {
  let ctx = null;
  let sirenInterval = null;
  let activeOsc = null;
  let activeLfo = null;
  let activeLfoGain = null;
  let activeGain = null;
  let keepaliveOsc = null;
  let keepaliveGain = null;
  let examKeepaliveWanted = false;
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
  let preloadedMax = 4;
  const rawAudioCache = {};
  const decodedBufferCache = {};
  const blobUrlCache = {};
  const inflightRaw = {};
  const inflightDecode = {};
  let activeVoiceSource = null;
  let activeHtmlAudio = null;
  let sirenHtmlAudio = null;
  let sharedVoiceAudio = null;
  let sirenWavDataUrl = '';
  let htmlAudioUnlocked = false;

  const SILENT_WAV_DATA_URL = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

  function buildSirenWavDataUrl() {
    if (sirenWavDataUrl) return sirenWavDataUrl;
    try {
      const sampleRate = 11025;
      const durationSec = 1.2;
      const numSamples = Math.floor(sampleRate * durationSec);
      const buffer = new ArrayBuffer(44 + numSamples * 2);
      const view = new DataView(buffer);
      function writeStr(off, s) {
        for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
      }
      writeStr(0, 'RIFF');
      view.setUint32(4, 36 + numSamples * 2, true);
      writeStr(8, 'WAVE');
      writeStr(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeStr(36, 'data');
      view.setUint32(40, numSamples * 2, true);

      let phase = 0;
      for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const lfo = Math.sin(2 * Math.PI * 3.0 * t);
        const freq = 800 + 170 * lfo;
        phase += (2 * Math.PI * freq) / sampleRate;
        // Gelombang sawtooth lembut agar sirine nyaring tanpa pecah
        const normPhase = (phase / (2 * Math.PI)) % 1;
        const saw = 2 * normPhase - 1;
        const sample = Math.max(-1, Math.min(1, saw * 0.65));
        view.setInt16(44 + i * 2, Math.floor(sample * 32767), true);
      }
      const bytes = new Uint8Array(buffer);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      sirenWavDataUrl = 'data:audio/wav;base64,' + btoa(bin);
    } catch (e) {
      sirenWavDataUrl = SILENT_WAV_DATA_URL;
    }
    return sirenWavDataUrl;
  }

  function ensureHtmlAudioElements() {
    if (typeof Audio === 'undefined') return;
    if (!sirenHtmlAudio) {
      try {
        sirenHtmlAudio = new Audio(buildSirenWavDataUrl());
        sirenHtmlAudio.loop = true;
        sirenHtmlAudio.preload = 'auto';
        sirenHtmlAudio.volume = 0.85;
      } catch (e) {
        sirenHtmlAudio = null;
      }
    }
    if (!sharedVoiceAudio) {
      try {
        sharedVoiceAudio = new Audio(SILENT_WAV_DATA_URL);
        sharedVoiceAudio.preload = 'auto';
        sharedVoiceAudio.volume = 1.0;
      } catch (e) {
        sharedVoiceAudio = null;
      }
    }
  }

  function getClipUrl(clipKey) {
    return `assets/audio/${clipKey}.wav`;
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
        if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
          try {
            if (!blobUrlCache[clipKey]) {
              blobUrlCache[clipKey] = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
            }
          } catch (e) {}
        }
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
    preloadedMax = Math.max(preloadedMax, maxN);
    const keys = ['test'];
    for (let i = 1; i <= maxN; i++) keys.push(`warn-${i}`);
    for (let i = 1; i <= Math.min(11, maxN + 1); i++) keys.push(`auto-${i}`);
    keys.forEach(k => {
      fetchClipBytes(k)
        .then(() => {
          if (ctx) return ensureClipDecoded(k);
        })
        .catch(() => {});
    });
  }

  function startKeepaliveNode() {
    if (!examKeepaliveWanted) return;
    const audioCtx = ensureContext();
    if (!audioCtx || keepaliveOsc) return;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(32, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.00005, audioCtx.currentTime);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      keepaliveOsc = osc;
      keepaliveGain = gain;
    } catch (e) {}
  }

  function stopKeepaliveNode() {
    if (keepaliveOsc) {
      try {
        keepaliveOsc.stop();
        keepaliveOsc.disconnect();
      } catch (e) {}
      keepaliveOsc = null;
    }
    if (keepaliveGain) {
      try {
        keepaliveGain.disconnect();
      } catch (e) {}
      keepaliveGain = null;
    }
  }

  function setExamKeepalive(enabled, maxAllowed = 3) {
    examKeepaliveWanted = Boolean(enabled);
    if (examKeepaliveWanted) {
      unlock();
      preloadClips(maxAllowed);
      startKeepaliveNode();
    } else {
      stopKeepaliveNode();
    }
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
        activeHtmlAudio.onerror = null;
        activeHtmlAudio.pause();
        activeHtmlAudio.currentTime = 0;
      } catch (e) {}
      activeHtmlAudio = null;
    }
    if (sharedVoiceAudio) {
      try {
        sharedVoiceAudio.onended = null;
        sharedVoiceAudio.onerror = null;
        sharedVoiceAudio.pause();
      } catch (e) {}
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
    if (!ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        ctx = new AudioCtx();
      }
    }
    if (ctx && ctx.state !== 'running') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function primeHtmlAudioElement(elAudio, resetSrcUrl) {
    if (!elAudio) return;
    try {
      const prevVol = elAudio.volume;
      elAudio.muted = true;
      elAudio.volume = 0;
      const p = elAudio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          try {
            elAudio.pause();
            elAudio.currentTime = 0;
            elAudio.muted = false;
            elAudio.volume = prevVol || 1.0;
            if (resetSrcUrl) elAudio.src = resetSrcUrl;
            htmlAudioUnlocked = true;
          } catch (err) {}
        }).catch(() => {
          try {
            elAudio.muted = false;
            elAudio.volume = prevVol || 1.0;
          } catch (err) {}
        });
      }
    } catch (e) {}
  }

  function unlock() {
    ensureHtmlAudioElements();
    const audioCtx = ensureContext();
    if (!audioCtx) return htmlAudioUnlocked;
    try {
      // Mainkan pulse hening 1ms agar browser mengizinkan audio otomatis setelah interaksi user
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.02);
      if (examKeepaliveWanted) {
        startKeepaliveNode();
      }
      if (!htmlAudioUnlocked) {
        primeHtmlAudioElement(sirenHtmlAudio);
        primeHtmlAudioElement(sharedVoiceAudio);
      }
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
      preloadClips(preloadedMax);
      Object.keys(rawAudioCache).forEach(k => {
        ensureClipDecoded(k).catch(() => {});
      });
      return true;
    } catch (e) {
      return false;
    }
  }

  function duckSiren(ducked) {
    if (ctx && activeGain) {
      try {
        const target = ducked ? 0.20 : 0.48;
        activeGain.gain.setTargetAtTime(target, ctx.currentTime, 0.03);
      } catch (e) {}
    }
    if (sirenHtmlAudio) {
      try {
        sirenHtmlAudio.volume = ducked ? 0.35 : 0.90;
      } catch (e) {}
    }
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

  function playAudioBufferClip(decoded, mySeq, playOpts) {
    const options = playOpts || {};
    const audioCtx = ensureContext();
    if (!audioCtx || !decoded) return false;

    const startPlayback = () => {
      if (mySeq !== speechSeq) return false;
      try {
        stopVoiceBuffers();
        const src = audioCtx.createBufferSource();
        const vGain = audioCtx.createGain();
        src.buffer = decoded;
        vGain.gain.setValueAtTime(1.85, audioCtx.currentTime);
        src.connect(vGain);
        vGain.connect(audioCtx.destination);
        activeVoiceSource = src;

        // Kecilkan sirine sementara agar suara peringatan pelanggaran terdengar jelas, lalu besarkan lagi setelah selesai
        duckSiren(true);

        let cleaned = false;
        const done = () => {
          if (cleaned) return;
          cleaned = true;
          clearSpeechPendingTimers();
          if (activeVoiceSource === src) activeVoiceSource = null;
          if (mySeq === speechSeq) isSpeechInFlight = false;
          duckSiren(false);
        };

        src.onended = done;
        speechRestoreTimeout = setTimeout(done, Math.max(4000, Math.ceil((decoded.duration || 4) * 1000) + 1200));
        if (currentAlertState && audioCtx.state === 'running') {
          currentAlertState.hasSpoken = true;
        }
        src.start(0);
        return true;
      } catch (e) {
        isSpeechInFlight = false;
        duckSiren(false);
        return false;
      }
    };

    if (audioCtx.state !== 'running' && typeof audioCtx.resume === 'function') {
      // Jangan tunggu idle: coba resume Web Audio SEKALIGUS jalankan fallback HTMLAudio agar langsung bunyi!
      audioCtx.resume().then(() => {
        if (audioCtx.state === 'running') {
          startPlayback();
        } else {
          if (mySeq === speechSeq) isSpeechInFlight = false;
          if (currentAlertState) currentAlertState.hasSpoken = false;
          duckSiren(false);
        }
      }).catch(() => {
        if (mySeq === speechSeq) isSpeechInFlight = false;
        if (currentAlertState) currentAlertState.hasSpoken = false;
        duckSiren(false);
      });
      return false;
    }
    return startPlayback();
  }

  function playHtmlAudioClip(clipKey, fallbackText, mySeq) {
    if (typeof Audio === 'undefined') {
      return speakText(fallbackText);
    }
    try {
      stopVoiceBuffers();
      ensureHtmlAudioElements();
      const clipSrc = blobUrlCache[clipKey] || getClipUrl(clipKey);
      const audioEl = sharedVoiceAudio || new Audio(clipSrc);
      audioEl.src = clipSrc;
      audioEl.muted = false;
      audioEl.volume = 1.0;
      try {
        if (audioEl.readyState > 0) audioEl.currentTime = 0;
      } catch (e) {}
      activeHtmlAudio = audioEl;
      let cleaned = false;
      const done = () => {
        if (cleaned) return;
        cleaned = true;
        clearSpeechPendingTimers();
        if (activeHtmlAudio === audioEl) activeHtmlAudio = null;
        if (mySeq === speechSeq) isSpeechInFlight = false;
        duckSiren(false);
      };
      audioEl.onended = done;
      audioEl.onerror = () => {
        done();
        speakText(fallbackText);
      };
      speechRestoreTimeout = setTimeout(done, 8000);
      duckSiren(true);
      const p = audioEl.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (currentAlertState) currentAlertState.hasSpoken = true;
        }).catch(() => {
          done();
          speakText(fallbackText);
        });
      }
      return true;
    } catch (e) {
      return speakText(fallbackText);
    }
  }

  function speakViolationWarning(exitCount, maxAllowed = 3, isAutoSubmit = false) {
    const count = Math.max(1, Number(exitCount || 1));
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
    const audioCtx = ensureContext();
    if (cached && audioCtx && audioCtx.state === 'running') {
      if (playAudioBufferClip(cached, mySeq)) {
        return true;
      }
    }

    if (audioCtx && audioCtx.state !== 'running') {
      // Pada iOS/Android atau bila AudioContext terjeda di background, mainkan langsung lewat elemen <audio> ter-unlock!
      return playHtmlAudioClip(clipKey, text, mySeq);
    }

    // Jika buffer WAV belum selesai di-decode saat siswa cepat keluar tab, segera bunyikan HTMLAudio/TTS tanpa menunggu!
    playHtmlAudioClip(clipKey, text, mySeq);
    ensureClipDecoded(clipKey).catch(() => {});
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
    if (activeLfo) {
      try {
        activeLfo.stop();
        activeLfo.disconnect();
      } catch (e) {}
      activeLfo = null;
    }
    if (activeLfoGain) {
      try {
        activeLfoGain.disconnect();
      } catch (e) {}
      activeLfoGain = null;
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
    if (sirenHtmlAudio) {
      try {
        sirenHtmlAudio.pause();
        sirenHtmlAudio.currentTime = 0;
      } catch (e) {}
    }
    isSirenPlaying = false;
  }

  function startSirenAudioFallback() {
    ensureHtmlAudioElements();
    if (!sirenHtmlAudio) return;
    try {
      sirenHtmlAudio.muted = false;
      sirenHtmlAudio.volume = 0.90;
      if (sirenHtmlAudio.paused) {
        const p = sirenHtmlAudio.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (e) {}
  }

  function startSiren() {
    const audioCtx = ensureContext();
    if (isSirenPlaying) return;

    isSirenPlaying = true;
    if (!audioCtx || audioCtx.state !== 'running') {
      startSirenAudioFallback();
    }
    if (!audioCtx) return;

    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const lfo = audioCtx.createOscillator();
      const lfoGain = audioCtx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(810, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.48, audioCtx.currentTime);

      // Modulasi LFO native Web Audio agar sirine terus naik-turun penuh meski tab berada di background
      lfo.type = 'triangle';
      lfo.frequency.setValueAtTime(3.2, audioCtx.currentTime);
      lfoGain.gain.setValueAtTime(170, audioCtx.currentTime);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      lfo.start();

      activeOsc = osc;
      activeGain = gain;
      activeLfo = lfo;
      activeLfoGain = lfoGain;

      sirenInterval = setInterval(() => {
        if (!isSirenPlaying) return;
        if (ctx && ctx.state !== 'running') {
          ctx.resume().catch(() => {});
          startSirenAudioFallback();
        }
      }, 400);
    } catch (e) {
      startSirenAudioFallback();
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
    clearVoiceTimers(true);
    const count = Math.max(1, Number(exitCount || 1));
    currentAlertState = {
      exitCount: count,
      maxAllowed: Number(maxAllowed || 3),
      isAutoSubmit: false,
      hasSpoken: false,
      needsRestartOnVisible: true
    };
    // Nyalakan sirine & suara peringatan pelanggaran secara bersamaan saat siswa keluar ujian
    startSiren();
    speakViolationWarning(currentAlertState.exitCount, currentAlertState.maxAllowed, false);

    voiceRepeatInterval = setInterval(() => {
      if (!isSirenPlaying || !currentAlertState || currentAlertState.isAutoSubmit) return;
      if (isSpeechInFlight || Date.now() - lastSpeakRequestedAt < 2500) return;
      speakViolationWarning(currentAlertState.exitCount, currentAlertState.maxAllowed, false);
    }, 5800);
  }

  function replayAlertVoiceIfActive(opts) {
    const force = Boolean(opts && opts.force);
    const audioCtx = ensureContext();
    if (!currentAlertState) return;
    if (currentAlertState.isAutoSubmit && currentAlertState.hasSpoken && !force) return;
    if (!currentAlertState.isAutoSubmit && !isSirenPlaying) return;
    if (document.hidden) return;
    if (!force && isSpeechInFlight && Date.now() - lastSpeakRequestedAt < 3500) return;
    if (!force && currentAlertState.hasSpoken && Date.now() - lastSpeakRequestedAt < 2500) {
      return;
    }
    if (audioCtx && audioCtx.state !== 'running') {
      audioCtx.resume().catch(() => {});
    }
    if (isSirenPlaying && (!audioCtx || audioCtx.state !== 'running')) {
      startSirenAudioFallback();
    }
    currentAlertState.needsRestartOnVisible = false;
    speakViolationWarning(
      currentAlertState.exitCount,
      currentAlertState.maxAllowed,
      Boolean(currentAlertState.isAutoSubmit)
    );
  }

  function playAutoSubmitAlert(exitCount, maxAllowed = 3) {
    stopSiren();
    const count = Math.max(1, Number(exitCount || 1));
    currentAlertState = {
      exitCount: count,
      maxAllowed: Number(maxAllowed || 3),
      isAutoSubmit: true,
      hasSpoken: false,
      needsRestartOnVisible: true
    };
    startSiren();
    speakViolationWarning(count, maxAllowed, true);
    burstTimeout = setTimeout(() => {
      stopSiren({ keepSpeech: true });
    }, 6500);
  }

  function testAlarm() {
    unlock();
    playSirenBurst(4000, { keepSpeech: true });
    const testText = 'Tes alarm dan suara peringatan pelanggaran ujian aktif. Ini adalah contoh peringatan pelanggaran ke satu.';
    clearSpeechPendingTimers();
    speechSeq += 1;
    const mySeq = speechSeq;
    lastSpeakRequestedAt = Date.now();
    isSpeechInFlight = true;
    const cached = decodedBufferCache['test'];
    if (cached) {
      playAudioBufferClip(cached, mySeq);
    } else {
      ensureClipDecoded('test')
        .then(decoded => {
          if (mySeq === speechSeq) playAudioBufferClip(decoded, mySeq);
        })
        .catch(() => {
          if (mySeq === speechSeq) playHtmlAudioClip('test', testText, mySeq);
        });
    }
  }

  function isPlaying() {
    return isSirenPlaying;
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        if (ctx && ctx.state !== 'running') {
          ctx.resume().then(() => replayAlertVoiceIfActive({ force: true })).catch(() => {
            replayAlertVoiceIfActive({ force: true });
          });
        } else {
          replayAlertVoiceIfActive({ force: !currentAlertState || !currentAlertState.hasSpoken });
        }
      }
    });
    const onGestureWake = () => {
      if (examKeepaliveWanted || isSirenPlaying || currentAlertState) {
        unlock();
      }
      if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
      if (isSirenPlaying && (!ctx || ctx.state !== 'running')) startSirenAudioFallback();
      if (isSirenPlaying || (currentAlertState && !currentAlertState.hasSpoken)) {
        replayAlertVoiceIfActive();
      }
    };
    document.addEventListener('touchstart', onGestureWake, { passive: true });
    document.addEventListener('pointerdown', onGestureWake, { passive: true });
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', () => {
      replayAlertVoiceIfActive({ force: !currentAlertState || !currentAlertState.hasSpoken });
    });
    window.addEventListener('pageshow', () => {
      replayAlertVoiceIfActive({ force: !currentAlertState || !currentAlertState.hasSpoken });
    });
  }

  return {
    unlock,
    preloadClips,
    setExamKeepalive,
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
