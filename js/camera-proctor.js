/**
 * Modul Kamera Anti-Curang (Real-Time Computer Vision Proctoring).
 * Mendeteksi:
 * 1. Pergerakan berlebihan / mencurigakan di area kamera (motion energy grid).
 * 2. Siswa meninggalkan kamera atau kamera ditutup (absence / occlusion).
 * 3. Pergerakan menoleh tajam / pergeseran asimetris & multi-wajah (jika FaceDetector tersedia).
 */
window.CameraProctor = (function () {
  let stream = null;
  let videoEl = null;
  let overlayCanvas = null;
  let overlayCtx = null;
  let procCanvas = null;
  let procCtx = null;
  let snapCanvas = null;
  let snapCtx = null;
  let liveThumbCanvas = null;
  let liveThumbCtx = null;
  let lastCamStatus = { state: 'ok', text: 'Kamera Siap' };
  let simOverlayDrawn = false;
  let loopTimer = null;
  let isMonitoring = false;
  let simulationMode = false;

  const PROC_W = 160;
  const PROC_H = 120;
  const GRID_COLS = 8;
  const GRID_ROWS = 6;

  let prevGray = null;
  let baselineLuma = null;
  let calibrationFrames = 0;
  let monitoringStartedAt = 0;
  let absenceStreak = 0;
  let motionStreak = 0;
  let lastAlertAt = 0;
  let faceDetector = null;
  let latestFaceBoxes = [];
  let onSuspiciousCallback = null;
  let onStatusCallback = null;

  if ('FaceDetector' in window) {
    try {
      faceDetector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 4 });
    } catch (e) {
      faceDetector = null;
    }
  }

  async function requestCamera(targetVideoEl) {
    simulationMode = false;
    stopStream();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Browser tidak mendukung akses kamera (getUserMedia). Gunakan Chrome/Edge/Firefox modern melalui localhost.');
    }
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 640, max: 1280 },
        height: { ideal: 480, max: 720 },
        frameRate: { ideal: 24, max: 30 },
        facingMode: 'user'
      },
      audio: false
    });
    if (targetVideoEl) {
      targetVideoEl.srcObject = stream;
      await targetVideoEl.play().catch(() => {});
    }
    return stream;
  }

  function attachStream(targetVideoEl) {
    if (!targetVideoEl || !stream) return;
    targetVideoEl.srcObject = stream;
    targetVideoEl.play().catch(() => {});
  }

  function enableSimulationMode() {
    simulationMode = true;
    stopStream();
  }

  function isSimulated() {
    return simulationMode;
  }

  function hasActiveCamera() {
    return Boolean(stream && stream.getVideoTracks().some(t => t.readyState === 'live'));
  }

  function hasMutedCameraTrack() {
    return Boolean(stream && stream.getVideoTracks().some(t => t.readyState === 'live' && t.muted));
  }

  function stopStream() {
    if (stream) {
      stream.getTracks().forEach(track => {
        try { track.stop(); } catch (e) {}
      });
      stream = null;
    }
  }

  function startMonitoring(options) {
    stopMonitoring();
    videoEl = options.videoEl;
    overlayCanvas = options.overlayCanvas;
    overlayCtx = overlayCanvas ? overlayCanvas.getContext('2d') : null;
    onSuspiciousCallback = options.onSuspicious || function () {};
    const rawOnStatus = options.onStatus || function () {};
    onStatusCallback = st => {
      if (st && st.text) lastCamStatus = { state: st.state || 'ok', text: st.text };
      rawOnStatus(st);
    };

    if (!procCanvas) {
      procCanvas = document.createElement('canvas');
      procCanvas.width = PROC_W;
      procCanvas.height = PROC_H;
      procCtx = procCanvas.getContext('2d', { willReadFrequently: true });
    }

    prevGray = null;
    baselineLuma = null;
    calibrationFrames = 0;
    monitoringStartedAt = Date.now();
    absenceStreak = 0;
    motionStreak = 0;
    latestFaceBoxes = [];
    simOverlayDrawn = false;
    isMonitoring = true;

    if (!simulationMode && videoEl && stream) {
      attachStream(videoEl);
    }

    loopTimer = setInterval(analyzeFrame, 320);
  }

  function stopMonitoring() {
    isMonitoring = false;
    if (loopTimer) {
      clearInterval(loopTimer);
      loopTimer = null;
    }
    if (overlayCtx && overlayCanvas) {
      overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    }
  }

  function captureSnapshot() {
    if (simulationMode || !videoEl || videoEl.readyState < 2) {
      return null;
    }
    try {
      if (!snapCanvas) {
        snapCanvas = document.createElement('canvas');
        snapCanvas.width = 240;
        snapCanvas.height = 180;
        snapCtx = snapCanvas.getContext('2d');
      }
      if (!snapCtx) return null;
      snapCtx.drawImage(videoEl, 0, 0, 240, 180);
      return snapCanvas.toDataURL('image/jpeg', 0.62);
    } catch (e) {
      return null;
    }
  }

  function getLiveStream() {
    if (simulationMode || !hasActiveCamera()) return null;
    return stream;
  }

  function captureLiveThumbnail() {
    if (simulationMode || !videoEl || videoEl.readyState < 2) {
      return null;
    }
    try {
      const vw = Number(videoEl.videoWidth || 640);
      const vh = Number(videoEl.videoHeight || 480);
      const targetW = 400;
      const targetH = Math.max(225, Math.round((vh / Math.max(1, vw)) * targetW));
      if (!liveThumbCanvas) {
        liveThumbCanvas = document.createElement('canvas');
        liveThumbCtx = liveThumbCanvas.getContext('2d');
      }
      if (liveThumbCanvas.width !== targetW || liveThumbCanvas.height !== targetH) {
        liveThumbCanvas.width = targetW;
        liveThumbCanvas.height = targetH;
      }
      if (!liveThumbCtx) return null;
      liveThumbCtx.drawImage(videoEl, 0, 0, targetW, targetH);
      return liveThumbCanvas.toDataURL('image/jpeg', 0.72);
    } catch (e) {
      return null;
    }
  }

  function getLastStatus() {
    return lastCamStatus;
  }

  async function runFaceDetectIfSupported() {
    if (!faceDetector || !videoEl || videoEl.readyState < 2) return;
    try {
      const faces = await faceDetector.detect(videoEl);
      latestFaceBoxes = faces || [];
    } catch (e) {
      latestFaceBoxes = [];
    }
  }

  function triggerSuspicious(type, message, severity) {
    const now = Date.now();
    if (now - monitoringStartedAt < 4000) return;
    // Cooldown 3.5 detik agar log tidak menumpuk berlebihan untuk satu gerakan
    if (now - lastAlertAt < 3500) return;
    lastAlertAt = now;

    const snapshot = captureSnapshot();
    onSuspiciousCallback({
      type,
      message,
      severity: severity || 'warning',
      timestamp: new Date().toISOString(),
      snapshot
    });
  }

  function drawOverlay(statusState, hotCells, reasonText) {
    if (!overlayCtx || !overlayCanvas) return;
    const w = overlayCanvas.width;
    const h = overlayCanvas.height;
    overlayCtx.clearRect(0, 0, w, h);

    if (simulationMode) {
      overlayCtx.fillStyle = '#0f172a';
      overlayCtx.fillRect(0, 0, w, h);
      overlayCtx.strokeStyle = '#38bdf8';
      overlayCtx.lineWidth = 2;
      overlayCtx.strokeRect(8, 8, w - 16, h - 16);
      overlayCtx.fillStyle = '#94a3b8';
      overlayCtx.font = 'bold 12px sans-serif';
      overlayCtx.textAlign = 'center';
      overlayCtx.fillText('MODE SIMULASI KAMERA', w / 2, h / 2 - 6);
      overlayCtx.font = '11px sans-serif';
      overlayCtx.fillText('(Perangkat tanpa webcam aktif)', w / 2, h / 2 + 12);
      return;
    }

    // Kotak zona aman tengah wajah siswa
    const boxW = w * 0.46;
    const boxH = h * 0.68;
    const boxX = (w - boxW) / 2;
    const boxY = (h - boxH) / 2;

    overlayCtx.strokeStyle = statusState === 'alert' ? '#ef4444' : '#10b981';
    overlayCtx.lineWidth = statusState === 'alert' ? 3 : 2;
    overlayCtx.setLineDash([6, 4]);
    overlayCtx.strokeRect(boxX, boxY, boxW, boxH);
    overlayCtx.setLineDash([]);

    // Sorot zona sel yang memiliki pergerakan tinggi
    if (hotCells && hotCells.length > 0) {
      const cellW = w / GRID_COLS;
      const cellH = h / GRID_ROWS;
      overlayCtx.fillStyle = 'rgba(239, 68, 68, 0.25)';
      overlayCtx.strokeStyle = 'rgba(248, 113, 113, 0.85)';
      overlayCtx.lineWidth = 1;
      hotCells.forEach(cell => {
        overlayCtx.fillRect(cell.c * cellW, cell.r * cellH, cellW, cellH);
        overlayCtx.strokeRect(cell.c * cellW, cell.r * cellH, cellW, cellH);
      });
    }

    // Jika FaceDetector mendeteksi wajah, gambar bounding box
    if (latestFaceBoxes && latestFaceBoxes.length > 0 && videoEl && videoEl.videoWidth > 0) {
      const scaleX = w / videoEl.videoWidth;
      const scaleY = h / videoEl.videoHeight;
      overlayCtx.strokeStyle = latestFaceBoxes.length > 1 ? '#ef4444' : '#34d399';
      overlayCtx.lineWidth = 2;
      latestFaceBoxes.forEach(face => {
        const b = face.boundingBox;
        overlayCtx.strokeRect(b.x * scaleX, b.y * scaleY, b.width * scaleX, b.height * scaleY);
      });
    }

    if (statusState === 'alert' && reasonText) {
      overlayCtx.fillStyle = 'rgba(185, 28, 28, 0.85)';
      overlayCtx.fillRect(0, h - 24, w, 24);
      overlayCtx.fillStyle = '#ffffff';
      overlayCtx.font = 'bold 11px sans-serif';
      overlayCtx.textAlign = 'center';
      overlayCtx.fillText(reasonText.slice(0, 38), w / 2, h - 8);
    }
  }

  function analyzeFrame() {
    if (!isMonitoring) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    if (simulationMode) {
      if (!simOverlayDrawn) {
        simOverlayDrawn = true;
        drawOverlay('ok', [], '');
        onStatusCallback({ state: 'ok', text: 'Simulasi Kamera Aktif' });
      }
      return;
    }

    if (!videoEl || videoEl.readyState < 2 || !procCtx) {
      onStatusCallback({ state: 'warn', text: 'Menunggu sinyal kamera...' });
      return;
    }

    // Jika track kamera dimatikan paksa oleh pengguna saat ujian berlangsung
    if (!hasActiveCamera()) {
      drawOverlay('alert', [], 'Kamera Terputus!');
      onStatusCallback({ state: 'alert', text: 'Kamera Terputus!' });
      triggerSuspicious('CAMERA_OFF', 'Kamera dimatikan atau terputus saat ujian berlangsung!', 'high');
      return;
    }

    // Jika OS menjeda kamera sementara (misalnya ada panggilan telepon/notifikasi masuk)
    if (hasMutedCameraTrack()) {
      absenceStreak = 0;
      motionStreak = 0;
      drawOverlay('ok', [], '');
      onStatusCallback({ state: 'warn', text: 'Kamera dijeda sistem (panggilan/notifikasi)' });
      return;
    }

    procCtx.drawImage(videoEl, 0, 0, PROC_W, PROC_H);
    const frame = procCtx.getImageData(0, 0, PROC_W, PROC_H).data;

    const totalPixels = PROC_W * PROC_H;
    const gray = new Uint8Array(totalPixels);
    let lumaSum = 0;
    let centerLumaSum = 0;
    let centerLumaSqSum = 0;
    let centerCount = 0;
    let skinCenterCount = 0;

    for (let y = 0; y < PROC_H; y++) {
      for (let x = 0; x < PROC_W; x++) {
        const i = (y * PROC_W + x) * 4;
        const r = frame[i];
        const g = frame[i + 1];
        const b = frame[i + 2];
        const yVal = (r * 0.299 + g * 0.587 + b * 0.114) | 0;
        const idx = y * PROC_W + x;
        gray[idx] = yVal;
        lumaSum += yVal;

        // Area tengah wajah/tubuh (ROI)
        if (x >= 40 && x <= 120 && y >= 18 && y <= 102) {
          centerLumaSum += yVal;
          centerLumaSqSum += yVal * yVal;
          centerCount++;
          // Heuristik rentang warna kulit sederhana untuk deteksi kehadiran wajah di depan kamera
          if (r > 60 && g > 40 && b > 20 && r > g && r > b && (r - Math.min(g, b)) > 12) {
            skinCenterCount++;
          }
        }
      }
    }

    const avgLuma = lumaSum / totalPixels;
    const centerMean = centerLumaSum / Math.max(1, centerCount);
    const centerVariance = (centerLumaSqSum / Math.max(1, centerCount)) - (centerMean * centerMean);
    const skinRatio = skinCenterCount / Math.max(1, centerCount);

    // Kalibrasi 14 frame awal (~3.4 detik) agar kamera stabil dari auto-exposure saat mulai
    if (calibrationFrames < 14) {
      baselineLuma = baselineLuma === null ? avgLuma : (baselineLuma + avgLuma) / 2;
      calibrationFrames++;
      prevGray = gray;
      drawOverlay('ok', [], '');
      onStatusCallback({ state: 'ok', text: 'Kamera Aktif • Kalibrasi Fokus...' });
      return;
    }

    // Jalankan FaceDetector secara asinkron jika tersedia
    if (faceDetector) {
      runFaceDetectIfSupported();
    }

    // 1. Cek kamera ditutup / terlalu gelap / homogen
    if (avgLuma < 14 || centerVariance < 28) {
      absenceStreak++;
      if (absenceStreak >= 3) {
        drawOverlay('alert', [], 'Kamera Tertutup / Gelap');
        onStatusCallback({ state: 'alert', text: 'Kamera Tertutup / Terhalang!' });
        triggerSuspicious('CAMERA_COVERED', 'Lensa kamera terhalang atau kondisi terlalu gelap!', 'high');
        prevGray = gray;
        return;
      }
    } else if (faceDetector && latestFaceBoxes.length > 1) {
      drawOverlay('alert', [], 'Terdeteksi > 1 Wajah!');
      onStatusCallback({ state: 'alert', text: 'Terdeteksi Orang Lain di Kamera!' });
      triggerSuspicious('MULTI_PERSON', 'Terdeteksi lebih dari satu orang di area kamera ujian!', 'high');
      prevGray = gray;
      return;
    } else if (faceDetector && latestFaceBoxes.length === 0 && skinRatio < 0.04) {
      absenceStreak++;
      if (absenceStreak >= 6) {
        drawOverlay('alert', [], 'Wajah Tidak Terlihat!');
        onStatusCallback({ state: 'alert', text: 'Wajah Siswa Tidak Terdeteksi!' });
        triggerSuspicious('NO_FACE', 'Siswa tidak terlihat di depan kamera pengawas!', 'high');
        prevGray = gray;
        return;
      }
    } else {
      absenceStreak = 0;
    }

    // 2. Analisis energi gerakan per grid (6x8)
    const hotCells = [];
    if (prevGray) {
      const cellW = PROC_W / GRID_COLS;
      const cellH = PROC_H / GRID_ROWS;
      let totalChanged = 0;
      let leftMotion = 0;
      let rightMotion = 0;
      let edgeMotion = 0;

      for (let r = 0; r < GRID_ROWS; r++) {
        for (let c = 0; c < GRID_COLS; c++) {
          let cellChanged = 0;
          const xStart = (c * cellW) | 0;
          const xEnd = ((c + 1) * cellW) | 0;
          const yStart = (r * cellH) | 0;
          const yEnd = ((r + 1) * cellH) | 0;
          const cellPixels = (xEnd - xStart) * (yEnd - yStart);

          for (let y = yStart; y < yEnd; y++) {
            for (let x = xStart; x < xEnd; x++) {
              const idx = y * PROC_W + x;
              const diff = Math.abs(gray[idx] - prevGray[idx]);
              if (diff > 24) {
                cellChanged++;
              }
            }
          }

          const cellRatio = cellChanged / Math.max(1, cellPixels);
          totalChanged += cellChanged;

          if (c < GRID_COLS / 2) leftMotion += cellChanged;
          else rightMotion += cellChanged;

          if (c === 0 || c === GRID_COLS - 1) edgeMotion += cellChanged;

          if (cellRatio > 0.24) {
            hotCells.push({ r, c, ratio: cellRatio });
          }
        }
      }

      const overallMotionRatio = totalChanged / totalPixels;
      const edgeMotionRatio = edgeMotion / (totalPixels * 0.25);
      const asymmetryRatio = Math.abs(leftMotion - rightMotion) / Math.max(1, leftMotion + rightMotion);

      // Cek apakah wajah pada FaceDetector bergeser terlalu jauh ke pinggir (menoleh/melirik jauh)
      let faceOffCenter = false;
      if (latestFaceBoxes && latestFaceBoxes.length === 1 && videoEl.videoWidth > 0) {
        const b = latestFaceBoxes[0].boundingBox;
        const faceCenterX = (b.x + b.width / 2) / videoEl.videoWidth;
        if (faceCenterX < 0.22 || faceCenterX > 0.78) {
          faceOffCenter = true;
        }
      }

      if (overallMotionRatio > 0.22 || edgeMotionRatio > 0.28 || hotCells.length >= 10) {
        motionStreak++;
        if (motionStreak >= 3) {
          drawOverlay('alert', hotCells, 'Gerakan Mencurigakan!');
          onStatusCallback({ state: 'alert', text: 'Pergerakan Berlebihan Terdeteksi!' });
          triggerSuspicious(
            'EXCESSIVE_MOTION',
            'Terdeteksi pergerakan mencurigakan atau aktivitas berlebih di depan kamera!',
            'medium'
          );
          prevGray = gray;
          return;
        }
      } else if (faceOffCenter || (overallMotionRatio > 0.09 && asymmetryRatio > 0.62 && hotCells.length >= 4)) {
        motionStreak++;
        if (motionStreak >= 3) {
          drawOverlay('alert', hotCells, 'Menoleh / Melirik!');
          onStatusCallback({ state: 'alert', text: 'Terdeteksi Menoleh ke Samping!' });
          triggerSuspicious(
            'HEAD_TURN',
            'Siswa terdeteksi menoleh atau melihat ke arah samping secara mencurigakan!',
            'medium'
          );
          prevGray = gray;
          return;
        }
      } else {
        motionStreak = Math.max(0, motionStreak - 1);
      }
    }

    prevGray = gray;
    drawOverlay('ok', hotCells, '');
    onStatusCallback({ state: 'ok', text: 'Kamera Aktif • Posisi Aman' });
  }

  return {
    requestCamera,
    attachStream,
    enableSimulationMode,
    isSimulated,
    hasActiveCamera,
    getLiveStream,
    stopStream,
    startMonitoring,
    stopMonitoring,
    captureSnapshot,
    captureLiveThumbnail,
    getLastStatus
  };
})();
