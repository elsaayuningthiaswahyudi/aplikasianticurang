/**
 * Modul Ujian Siswa via Link Akses Guru (?ujian=KODE) — Mode Anti-Curang.
 * Mengelola:
 * - Tampilan identitas ujian dari link guru (Nama Guru, Pelajaran, Kelas, Durasi)
 * - Login siswa (Nama + NISN/Absen) & verifikasi apakah sudah pernah mengumpulkan
 * - Verifikasi kamera & aktivasi mode ujian anti-curang (Fullscreen, Kamera AI, Alarm, Batas Keluar -> Auto-Submit)
 * - Pengiriman jawaban langsung ke server agar masuk ke Rekapitulasi Guru
 */
window.StudentExam = (function () {
  const ACTIVE_STORAGE_PREFIX = 'sas_student_active_exam_';
  const PENDING_SUBMIT_KEY = 'sas_student_pending_submit_v1';

  let currentExamCode = null;
  let publicExamInfo = null;
  let currentStudent = null;
  let activeExam = null;
  let timerInterval = null;
  let livePingInterval = null;
  let livePingInFlight = false;
  let lastLivePingAt = 0;
  let lastThumbSentAt = 0;
  let lastLiveStatus = 'WORKING';
  let lastLiveEventText = '';
  let studentRtcPeers = new Map();
  let rtcSinceSignalId = 0;
  let rtcFastPollTimer = null;
  let rtcFastPollUntil = 0;
  const RTC_ICE_SERVERS = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }
  ];
  let inlineAlertTimeout = null;
  let lastFailedPayload = null;
  let portalSubmitEndpoint = '/api/exam/submit';
  let onPortalBackCallback = null;
  let onPortalLogoutCallback = null;
  let onPortalSubmittedCallback = null;

  const el = {
    headerAppTitle: document.getElementById('header-app-title'),
    headerAppSubtitle: document.getElementById('header-app-subtitle'),
    studentPill: document.getElementById('student-pill'),
    studentPillText: document.getElementById('student-pill-text'),
    globalHeader: document.getElementById('global-header'),

    viewStudentLanding: document.getElementById('view-student-landing'),
    viewExam: document.getElementById('view-exam'),
    viewResult: document.getElementById('view-result'),

    sExamCodeBadge: document.getElementById('s-exam-code-badge'),
    sExamTitle: document.getElementById('s-exam-title'),
    sExamMetaDesc: document.getElementById('s-exam-meta-desc'),
    sInfoTeacher: document.getElementById('s-info-teacher'),
    sInfoSubject: document.getElementById('s-info-subject'),
    sInfoGrade: document.getElementById('s-info-grade'),
    sInfoDuration: document.getElementById('s-info-duration'),
    sInfoMaxExits: document.getElementById('s-info-max-exits'),
    sExamBlockedBox: document.getElementById('s-exam-blocked-box'),
    sExamBlockedText: document.getElementById('s-exam-blocked-text'),
    sLoginForm: document.getElementById('s-login-form'),
    sInputName: document.getElementById('s-input-name'),
    sInputNisn: document.getElementById('s-input-nisn'),
    sLoginError: document.getElementById('s-login-error'),
    btnSStartPrep: document.getElementById('btn-s-start-prep'),

    // Modal pra-ujian
    modalPreexam: document.getElementById('modal-preexam'),
    btnClosePreexam: document.getElementById('btn-close-preexam'),
    preexamVideo: document.getElementById('preexam-video'),
    preexamCamPlaceholder: document.getElementById('preexam-cam-placeholder'),
    btnEnableCam: document.getElementById('btn-enable-cam'),
    btnTestAlarm: document.getElementById('btn-test-alarm'),
    preexamCamMsg: document.getElementById('preexam-cam-msg'),
    btnUseSimCam: document.getElementById('btn-use-sim-cam'),
    preGradeBadge: document.getElementById('pre-grade-badge'),
    preSubjectName: document.getElementById('pre-subject-name'),
    preSubjectMeta: document.getElementById('pre-subject-meta'),
    preMaxExits: document.getElementById('pre-max-exits'),
    preMaxExits2: document.getElementById('pre-max-exits-2'),
    btnStartExamConfirmed: document.getElementById('btn-start-exam-confirmed'),

    // Exam UI
    examGradeTag: document.getElementById('exam-grade-tag'),
    examSubjectTitle: document.getElementById('exam-subject-title'),
    examStudentMeta: document.getElementById('exam-student-meta'),
    examExitPill: document.getElementById('exam-exit-pill'),
    examExitCount: document.getElementById('exam-exit-count'),
    examCamChip: document.getElementById('exam-cam-chip'),
    examCamChipText: document.getElementById('exam-cam-chip-text'),
    examTimer: document.getElementById('exam-timer'),
    btnFinishExam: document.getElementById('btn-finish-exam'),
    examInlineAlert: document.getElementById('exam-inline-alert'),
    examInlineAlertText: document.getElementById('exam-inline-alert-text'),

    qNumberLabel: document.getElementById('q-number-label'),
    qAnsweredCount: document.getElementById('q-answered-count'),
    questionText: document.getElementById('question-text'),
    questionImages: document.getElementById('question-images'),
    optionsContainer: document.getElementById('options-container'),
    btnPrevQ: document.getElementById('btn-prev-q'),
    btnFlagQ: document.getElementById('btn-flag-q'),
    btnNextQ: document.getElementById('btn-next-q'),

    examVideo: document.getElementById('exam-video'),
    examOverlayCanvas: document.getElementById('exam-overlay-canvas'),
    camDetectionStatus: document.getElementById('cam-detection-status'),
    camViolationCount: document.getElementById('cam-violation-count'),
    fsStatusLabel: document.getElementById('fs-status-label'),
    questionNavGrid: document.getElementById('question-nav-grid'),
    examLiveLog: document.getElementById('exam-live-log'),

    // Alarm overlay
    overlayAlarm: document.getElementById('overlay-alarm'),
    alarmReasonText: document.getElementById('alarm-reason-text'),
    alarmExitBadge: document.getElementById('alarm-exit-badge'),
    alarmWarningNote: document.getElementById('alarm-warning-note'),
    btnDismissAlarm: document.getElementById('btn-dismiss-alarm'),

    // Result view
    resultStatusBanner: document.getElementById('result-status-banner'),
    resultIcon: document.getElementById('result-icon'),
    resultHeading: document.getElementById('result-heading'),
    resultSubheading: document.getElementById('result-subheading'),
    resultScore: document.getElementById('result-score'),
    resultCorrectDetail: document.getElementById('result-correct-detail'),
    resStudent: document.getElementById('res-student'),
    resSubject: document.getElementById('res-subject'),
    resTeacher: document.getElementById('res-teacher'),
    resSubmitType: document.getElementById('res-submit-type'),
    resExitCount: document.getElementById('res-exit-count'),
    resCamCount: document.getElementById('res-cam-count'),
    resServerSyncBox: document.getElementById('res-server-sync-box'),
    resServerSyncText: document.getElementById('res-server-sync-text'),
    btnRetrySyncResult: document.getElementById('btn-retry-sync-result'),
    resultLogsList: document.getElementById('result-logs-list'),
    resBackPortalWrap: document.getElementById('res-back-portal-wrap'),
    btnSpBackDashboard: document.getElementById('btn-sp-back-dashboard')
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getTodayLocalStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function formatClock(date) {
    return date.toTimeString().slice(0, 8);
  }

  function formatDuration(totalSec) {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function switchView(name) {
    document.querySelectorAll('.view-section').forEach(v => v.classList.remove('active'));
    if (name === 'landing') {
      el.viewStudentLanding.classList.add('active');
      el.globalHeader.classList.remove('hidden');
      document.body.classList.remove('exam-lock-mode');
    } else if (name === 'exam') {
      el.viewExam.classList.add('active');
      el.globalHeader.classList.add('hidden');
      document.body.classList.add('exam-lock-mode');
    } else if (name === 'result') {
      el.viewResult.classList.add('active');
      el.globalHeader.classList.remove('hidden');
      document.body.classList.remove('exam-lock-mode');
    }
  }

  function normIdentityPart(val) {
    return String(val == null ? '' : val).trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function getActiveStorageKey(nisn, nameOverride) {
    const nm = nameOverride !== undefined ? nameOverride : (currentStudent ? currentStudent.name : '');
    return `${ACTIVE_STORAGE_PREFIX}${currentExamCode}__${encodeURIComponent(normIdentityPart(nm))}__${encodeURIComponent(normIdentityPart(nisn))}`;
  }

  function saveActiveExamLocal() {
    if (!activeExam || !currentStudent) return;
    try {
      localStorage.setItem(getActiveStorageKey(currentStudent.nisn), JSON.stringify(activeExam));
    } catch (e) {}
  }

  function clearActiveExamLocal() {
    if (!currentStudent) return;
    try {
      localStorage.removeItem(getActiveStorageKey(currentStudent.nisn));
    } catch (e) {}
  }

  async function init(examCode) {
    currentExamCode = String(examCode || '').trim().toUpperCase();
    switchView('landing');
    el.sExamCodeBadge.textContent = `UJIAN ANTI CHEATING • KODE: ${currentExamCode}`;

    try {
      const res = await fetch(`/api/exam/public?code=${encodeURIComponent(currentExamCode)}&clientDate=${encodeURIComponent(getTodayLocalStr())}`);
      const data = await res.json();
      if (!res.ok) {
        el.sExamTitle.textContent = 'Ujian Tidak Ditemukan';
        el.sExamMetaDesc.textContent = data.error || 'Periksa kembali link ujian dari Guru Anda.';
        el.sExamBlockedBox.classList.remove('hidden');
        el.sExamBlockedText.textContent = data.error || 'Link ujian tidak valid.';
        el.btnSStartPrep.disabled = true;
        return;
      }

      const ex = data.exam;
      publicExamInfo = ex;
      if (typeof window.applySchoolHeaderBranding === 'function') {
        window.applySchoolHeaderBranding(ex.schoolName || '');
      }
      el.headerAppTitle.textContent = `Aplikasi Ujian Anti Cheating — ${ex.subjectName}`;
      el.headerAppSubtitle.textContent = `${ex.schoolName ? ex.schoolName + ' • ' : ''}${ex.grade} • Pengawas: ${ex.teacherName}`;

      el.sExamTitle.textContent = `${ex.subjectName} (${ex.grade})`;
      el.sExamMetaDesc.textContent = ex.schoolName
        ? `Ujian resmi dari ${ex.schoolName} yang diawasi secara real-time.`
        : 'Ujian berbasis komputer dengan sistem pengawasan kamera & anti-curang.';
      el.sInfoTeacher.textContent = ex.teacherName;
      el.sInfoSubject.textContent = ex.subjectName;
      el.sInfoGrade.textContent = ex.grade;
      el.sInfoDuration.textContent = `${ex.questionCount} Soal • ${ex.durationMinutes} Menit`;
      el.sInfoMaxExits.textContent = String(ex.maxExits || 3);

      if (!ex.available) {
        el.sExamBlockedBox.classList.remove('hidden');
        el.sExamBlockedText.textContent = ex.blockedReason || 'Ujian sedang tidak dibuka.';
        el.btnSStartPrep.disabled = true;
      } else {
        el.sExamBlockedBox.classList.add('hidden');
        el.btnSStartPrep.disabled = false;
      }
    } catch (err) {
      el.sExamTitle.textContent = 'Gagal Memuat Ujian';
      el.sExamBlockedBox.classList.remove('hidden');
      el.sExamBlockedText.textContent = 'Tidak dapat terhubung ke server ujian.';
      el.btnSStartPrep.disabled = true;
    }
  }

  function openPreExamModal(examMeta, questions) {
    el.preGradeBadge.textContent = examMeta.grade;
    el.preSubjectName.textContent = examMeta.examTitle
      ? `${examMeta.examTitle} — ${examMeta.subjectName}`
      : examMeta.subjectName;
    el.preSubjectMeta.textContent = `${questions.length} Soal Pilihan Ganda • Durasi ${examMeta.durationMinutes} Menit`;
    const maxEx = Number(examMeta.maxExits || 3);
    el.preMaxExits.textContent = String(maxEx);
    el.preMaxExits2.textContent = String(maxEx);
    if (window.AlarmSystem && window.AlarmSystem.preloadClips) {
      window.AlarmSystem.preloadClips(maxEx);
    }

    el.btnStartExamConfirmed.disabled = true;
    el.preexamCamMsg.textContent = 'Klik "Aktifkan Kamera Pengawas" untuk mengizinkan akses kamera sebelum memulai ujian.';
    el.preexamCamMsg.style.color = '#64748b';
    el.btnUseSimCam.classList.add('hidden');
    el.preexamCamPlaceholder.classList.remove('hidden');

    if (window.CameraProctor.hasActiveCamera()) {
      window.CameraProctor.attachStream(el.preexamVideo);
      el.preexamCamPlaceholder.classList.add('hidden');
      el.btnStartExamConfirmed.disabled = false;
      el.preexamCamMsg.textContent = '✅ Kamera pengawas aktif & siap memantau ujian.';
      el.preexamCamMsg.style.color = '#059669';
    }
    el.modalPreexam.classList.remove('hidden');
  }

  async function beginExam() {
    if (!activeExam || !currentStudent) return;
    if (window.AlarmSystem && window.AlarmSystem.setExamKeepalive) {
      window.AlarmSystem.setExamKeepalive(true, activeExam.maxExits || 3);
    } else {
      window.AlarmSystem.unlock();
    }
    el.modalPreexam.classList.add('hidden');
    switchView('exam');

    await window.AntiCheatGuard.enterFullscreen();

    el.examGradeTag.textContent = activeExam.grade;
    el.examSubjectTitle.textContent = activeExam.examTitle
      ? `${activeExam.examTitle} (${activeExam.subjectName})`
      : activeExam.subjectName;
    el.examStudentMeta.textContent = `${currentStudent.name} • Nomor Ujian: ${currentStudent.nisn}`;

    renderExitChip(activeExam.exitCount, activeExam.maxExits);
    el.camViolationCount.textContent = String(activeExam.cameraViolations);
    renderLiveLogs(activeExam.logs);
    renderQuestion();
    renderQuestionNav();
    startExamTimer();

    window.AntiCheatGuard.start({
      initialExitCount: activeExam.exitCount,
      maxAllowedExits: activeExam.maxExits,
      onExitViolation: handleExitViolation,
      onAutoSubmit: handleAutoSubmitDueToExit,
      onBlockedAction: showInlineAlert
    });

    window.CameraProctor.startMonitoring({
      videoEl: el.examVideo,
      overlayCanvas: el.examOverlayCanvas,
      onStatus: handleCameraStatus,
      onSuspicious: handleCameraSuspicious
    });

    startLiveHeartbeat();

    setTimeout(() => {
      if (!activeExam || !window.CameraProctor) return;
      if ((activeExam.snapshots || []).length === 0) {
        const initSnap = window.CameraProctor.captureSnapshot();
        if (initSnap) {
          addExamLog('ok', 'Tangkapan Kamera Awal: Verifikasi wajah peserta saat ujian dimulai.', initSnap);
        }
      }
      sendLiveHeartbeat({
        status: 'WORKING',
        eventText: `Mulai mengerjakan (${activeExam.questions.length} soal)`,
        includeThumb: true,
        force: true
      });
    }, 1000);
  }

  function stopAllStudentRtc() {
    if (rtcFastPollTimer) {
      clearInterval(rtcFastPollTimer);
      rtcFastPollTimer = null;
    }
    rtcFastPollUntil = 0;
    studentRtcPeers.forEach(entry => {
      try { if (entry.disconnectTimer) clearTimeout(entry.disconnectTimer); } catch (e) {}
      try { entry.pc.close(); } catch (e) {}
    });
    studentRtcPeers.clear();
    rtcSinceSignalId = 0;
    lastThumbSentAt = 0;
  }

  function hasConnectedRtcViewer() {
    for (const entry of studentRtcPeers.values()) {
      const st = entry.pc && entry.pc.connectionState;
      const ice = entry.pc && entry.pc.iceConnectionState;
      if (st === 'connected' || ice === 'connected' || ice === 'completed') return true;
    }
    return false;
  }

  function closeStudentRtcPeer(viewerId) {
    const entry = studentRtcPeers.get(viewerId);
    if (!entry) return;
    try { if (entry.disconnectTimer) clearTimeout(entry.disconnectTimer); } catch (e) {}
    try { entry.pc.close(); } catch (e) {}
    studentRtcPeers.delete(viewerId);
  }

  async function sendStudentRtcSignal(viewerId, signalType, payload) {
    if (!activeExam || !currentStudent || !viewerId) return;
    if (activeExam.submitEndpoint !== '/api/portal/student-exam-submit' || !activeExam.schoolCode || !activeExam.scheduleId) return;
    try {
      await fetch('/api/portal/rtc-student-signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolCode: activeExam.schoolCode,
          scheduleId: activeExam.scheduleId,
          studentName: currentStudent.name,
          nisn: currentStudent.nisn,
          viewerId,
          signalType,
          payload: payload || {}
        })
      });
    } catch (e) {}
  }

  function startRtcFastPoll(durationMs) {
    rtcFastPollUntil = Math.max(rtcFastPollUntil, Date.now() + (durationMs || 10000));
    if (rtcFastPollTimer) return;
    rtcFastPollTimer = setInterval(async () => {
      if (!activeExam || !currentStudent || Date.now() > rtcFastPollUntil || studentRtcPeers.size === 0) {
        clearInterval(rtcFastPollTimer);
        rtcFastPollTimer = null;
        return;
      }
      const allConnected = Array.from(studentRtcPeers.values()).every(entry => {
        const st = entry.pc && entry.pc.connectionState;
        return st === 'connected' || st === 'failed' || st === 'closed';
      });
      if (allConnected && Date.now() + 5000 < rtcFastPollUntil) {
        rtcFastPollUntil = Date.now() + 2500;
      }
      try {
        const url = `/api/portal/rtc-student-poll?schoolCode=${encodeURIComponent(activeExam.schoolCode)}&scheduleId=${encodeURIComponent(activeExam.scheduleId)}&studentName=${encodeURIComponent(currentStudent.name)}&nisn=${encodeURIComponent(currentStudent.nisn)}&sinceId=${encodeURIComponent(rtcSinceSignalId)}`;
        const res = await fetch(url);
        if (!res.ok) return;
        const data = await res.json();
        if (data && Array.isArray(data.signals) && data.signals.length > 0) {
          handleIncomingRtcSignals(data.signals);
        }
      } catch (e) {}
    }, 450);
  }

  async function acceptTeacherRtcOffer(viewerId, offerPayload) {
    if (typeof RTCPeerConnection === 'undefined') return;
    const liveStream = window.CameraProctor && typeof window.CameraProctor.getLiveStream === 'function'
      ? window.CameraProctor.getLiveStream()
      : null;
    if (!liveStream) return;
    const videoTracks = liveStream.getVideoTracks();
    if (!videoTracks || videoTracks.length === 0) return;

    closeStudentRtcPeer(viewerId);
    const pc = new RTCPeerConnection({ iceServers: RTC_ICE_SERVERS });
    const entry = {
      viewerId,
      pc,
      remoteDescSet: false,
      pendingIce: [],
      disconnectTimer: null
    };
    studentRtcPeers.set(viewerId, entry);

    const sender = pc.addTrack(videoTracks[0], liveStream);
    try {
      if (sender && typeof sender.getParameters === 'function' && typeof sender.setParameters === 'function') {
        const params = sender.getParameters() || {};
        if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
        params.encodings[0].maxBitrate = 480000;
        params.encodings[0].maxFramerate = 25;
        params.degradationPreference = 'maintain-framerate';
        sender.setParameters(params).catch(() => {});
      }
    } catch (e) {}

    pc.onicecandidate = ev => {
      if (ev.candidate && studentRtcPeers.get(viewerId) === entry) {
        sendStudentRtcSignal(viewerId, 'ice', ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate);
      }
    };

    pc.onconnectionstatechange = () => {
      if (studentRtcPeers.get(viewerId) !== entry) return;
      const st = pc.connectionState;
      if (st === 'failed' || st === 'closed') {
        closeStudentRtcPeer(viewerId);
      } else if (st === 'disconnected') {
        if (!entry.disconnectTimer) {
          entry.disconnectTimer = setTimeout(() => {
            if (studentRtcPeers.get(viewerId) === entry && entry.pc.connectionState !== 'connected') {
              closeStudentRtcPeer(viewerId);
            }
          }, 5000);
        }
      } else if (st === 'connected' && entry.disconnectTimer) {
        clearTimeout(entry.disconnectTimer);
        entry.disconnectTimer = null;
      }
    };

    try {
      await pc.setRemoteDescription(new RTCSessionDescription(offerPayload));
      entry.remoteDescSet = true;
      for (const cand of entry.pendingIce) {
        try { await pc.addIceCandidate(new RTCIceCandidate(cand)); } catch (e) {}
      }
      entry.pendingIce = [];
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await sendStudentRtcSignal(viewerId, 'answer', { type: answer.type, sdp: answer.sdp });
      startRtcFastPoll(12000);
    } catch (e) {
      closeStudentRtcPeer(viewerId);
    }
  }

  async function handleIncomingRtcSignals(signals) {
    for (const sig of signals) {
      if (!sig || !sig.id) continue;
      if (sig.id <= rtcSinceSignalId) continue;
      rtcSinceSignalId = sig.id;
      const viewerId = String(sig.viewerId || '').trim();
      if (!viewerId) continue;
      if (sig.signalType === 'offer' && sig.payload && sig.payload.sdp) {
        acceptTeacherRtcOffer(viewerId, sig.payload);
      } else if (sig.signalType === 'ice' && sig.payload) {
        const entry = studentRtcPeers.get(viewerId);
        if (entry) {
          if (entry.remoteDescSet) {
            try { await entry.pc.addIceCandidate(new RTCIceCandidate(sig.payload)); } catch (e) {}
          } else {
            entry.pendingIce.push(sig.payload);
          }
        }
      } else if (sig.signalType === 'bye') {
        closeStudentRtcPeer(viewerId);
      }
    }
  }

  function stopLiveHeartbeat() {
    if (livePingInterval) {
      clearTimeout(livePingInterval);
      livePingInterval = null;
    }
    livePingInFlight = false;
    stopAllStudentRtc();
  }

  async function sendLiveHeartbeat(opts) {
    if (!activeExam || !currentStudent) return;
    if (activeExam.submitEndpoint !== '/api/portal/student-exam-submit' || !activeExam.schoolCode || !activeExam.scheduleId) {
      return;
    }
    const o = opts || {};
    const now = Date.now();
    if (!o.force && livePingInFlight) return;
    if (!o.force && now - lastLivePingAt < 1200) return;

    lastLivePingAt = now;
    if (o.status) lastLiveStatus = o.status;
    if (o.eventText) lastLiveEventText = o.eventText;

    const answeredCount = (activeExam.answers || []).filter(a => a !== null && a !== undefined).length;
    const flaggedCount = (activeExam.flagged || []).filter(Boolean).length;
    const camSim = window.CameraProctor ? window.CameraProctor.isSimulated() : false;
    const camInfo = (window.CameraProctor && typeof window.CameraProctor.getLastStatus === 'function')
      ? window.CameraProctor.getLastStatus()
      : { state: 'ok', text: 'Kamera Aktif' };
    const rtcLive = hasConnectedRtcViewer();
    const shouldCaptureThumb = Boolean(
      o.includeThumb && (!rtcLive || o.force || (now - lastThumbSentAt >= 12000))
    );
    const thumb = (shouldCaptureThumb && window.CameraProctor && typeof window.CameraProctor.captureLiveThumbnail === 'function')
      ? window.CameraProctor.captureLiveThumbnail()
      : null;
    if (thumb) lastThumbSentAt = now;

    const pingPayload = {
      schoolCode: activeExam.schoolCode,
      scheduleId: activeExam.scheduleId,
      studentName: currentStudent.name,
      nisn: currentStudent.nisn,
      grade: activeExam.studentGrade || activeExam.grade,
      status: lastLiveStatus || 'WORKING',
      currentQuestion: (activeExam.currentIndex || 0) + 1,
      answeredCount,
      flaggedCount,
      totalQuestions: (activeExam.questions || []).length,
      remainingSeconds: Number(activeExam.remainingSeconds || 0),
      exitCount: Number(activeExam.exitCount || 0),
      maxExits: Number(activeExam.maxExits || 3),
      cameraViolations: Number(activeExam.cameraViolations || 0),
      cameraSimulated: camSim,
      cameraState: camSim ? 'sim' : (camInfo.state || 'ok'),
      cameraStatusText: camSim ? 'Mode Simulasi Kamera' : (camInfo.text || 'Kamera Aktif'),
      lastEventText: lastLiveEventText || `Mengerjakan soal #${(activeExam.currentIndex || 0) + 1} (${answeredCount}/${(activeExam.questions || []).length} terjawab)`,
      latestSnapshot: thumb || '',
      sinceSignalId: rtcSinceSignalId
    };

    livePingInFlight = true;
    try {
      const res = await fetch('/api/portal/student-live-ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pingPayload),
        keepalive: Boolean(o.keepalive)
      });
      if (res && res.ok && !o.keepalive) {
        const data = await res.json().catch(() => null);
        if (data && Array.isArray(data.rtcSignals) && data.rtcSignals.length > 0) {
          handleIncomingRtcSignals(data.rtcSignals);
        }
      }
    } catch (e) {
    } finally {
      livePingInFlight = false;
    }
  }

  function startLiveHeartbeat() {
    stopLiveHeartbeat();
    lastLiveStatus = 'WORKING';
    lastLiveEventText = 'Baru masuk ruang ujian';
    const scheduleNext = () => {
      if (!activeExam || !currentStudent) return;
      const delay = hasConnectedRtcViewer() ? 2600 : 1500;
      livePingInterval = setTimeout(async () => {
        if (!activeExam || !currentStudent) {
          stopLiveHeartbeat();
          return;
        }
        if (typeof document === 'undefined' || !document.hidden) {
          await sendLiveHeartbeat({
            status: lastLiveStatus === 'ALARM' ? 'ALARM' : 'WORKING',
            includeThumb: true
          });
        }
        scheduleNext();
      }, delay);
    };
    scheduleNext();
  }

  function startExamTimer() {
    if (timerInterval) clearInterval(timerInterval);
    if (!activeExam) return;
    el.examTimer.textContent = formatDuration(activeExam.remainingSeconds);

    timerInterval = setInterval(() => {
      if (!activeExam) {
        clearInterval(timerInterval);
        return;
      }
      activeExam.remainingSeconds = Math.max(0, activeExam.remainingSeconds - 1);
      el.examTimer.textContent = formatDuration(activeExam.remainingSeconds);
      if (activeExam.remainingSeconds % 5 === 0) saveActiveExamLocal();
      if (activeExam.remainingSeconds <= 0) {
        clearInterval(timerInterval);
        finalizeExamSubmit('TIMEOUT', 'Waktu ujian habis — jawaban disubmit otomatis.');
      }
    }, 1000);
  }

  function renderExitChip(exitCount, maxAllowed) {
    const max = maxAllowed || window.AntiCheatGuard.getMaxExits();
    el.examExitCount.textContent = `${exitCount} / ${max}`;
    el.examExitPill.classList.remove('safe', 'warn', 'danger');
    if (exitCount === 0) el.examExitPill.classList.add('safe');
    else if (exitCount < max) el.examExitPill.classList.add('warn');
    else el.examExitPill.classList.add('danger');
    el.fsStatusLabel.textContent = window.AntiCheatGuard.isFullscreen() ? 'Aktif' : 'Nonaktif';
  }

  function showInlineAlert(message) {
    el.examInlineAlertText.textContent = message;
    el.examInlineAlert.classList.remove('hidden');
    if (inlineAlertTimeout) clearTimeout(inlineAlertTimeout);
    inlineAlertTimeout = setTimeout(() => el.examInlineAlert.classList.add('hidden'), 4500);
  }

  function addExamLog(level, message, snapshot) {
    if (!activeExam) return;
    const entry = { time: formatClock(new Date()), level, message };
    activeExam.logs.unshift(entry);
    if (snapshot) {
      activeExam.snapshots.unshift({
        time: entry.time,
        reason: message,
        grade: activeExam.grade,
        studentName: currentStudent.name,
        nisn: currentStudent.nisn,
        dataUrl: snapshot
      });
      if (activeExam.snapshots.length > 15) activeExam.snapshots.pop();
    }
    saveActiveExamLocal();
    renderLiveLogs(activeExam.logs);
  }

  function renderLiveLogs(logs) {
    el.examLiveLog.innerHTML = '';
    (logs || []).slice(0, 30).forEach(log => {
      const li = document.createElement('li');
      li.className = log.level === 'danger' ? 'log-danger' : log.level === 'warn' ? 'log-warn' : 'log-ok';
      li.textContent = `[${log.time}] ${log.message}`;
      el.examLiveLog.appendChild(li);
    });
  }

  function handleCameraStatus(status) {
    el.camDetectionStatus.textContent = status.text;
    el.camDetectionStatus.classList.remove('ok', 'warn', 'alert');
    el.camDetectionStatus.classList.add(status.state);
    el.examCamChip.classList.remove('cam-ok', 'cam-alert');
    if (status.state === 'alert') {
      el.examCamChip.classList.add('cam-alert');
      el.examCamChipText.textContent = 'Pergerakan Curang!';
    } else {
      el.examCamChip.classList.add('cam-ok');
      el.examCamChipText.textContent = 'Kamera Aman';
    }
    el.fsStatusLabel.textContent = window.AntiCheatGuard.isFullscreen() ? 'Aktif' : 'Keluar';
  }

  function handleCameraSuspicious(event) {
    if (!activeExam) return;
    activeExam.cameraViolations += 1;
    el.camViolationCount.textContent = String(activeExam.cameraViolations);
    saveActiveExamLocal();
    window.AlarmSystem.playCameraWarningBeep();
    showInlineAlert(`📷 Deteksi Kamera (#${activeExam.cameraViolations}): ${event.message}`);
    addExamLog('warn', `Kamera: ${event.message}`, event.snapshot);
    sendLiveHeartbeat({
      status: 'CAM_ALERT',
      eventText: `📷 Kamera (#${activeExam.cameraViolations}): ${event.message}`,
      includeThumb: true,
      force: true
    });
  }

  function handleExitViolation(info) {
    if (!activeExam) return;
    activeExam.exitCount = info.exitCount;
    saveActiveExamLocal();
    renderExitChip(info.exitCount, info.maxAllowed);
    const exitSnap = window.CameraProctor ? window.CameraProctor.captureSnapshot() : null;
    addExamLog('danger', `Keluar web (${info.exitCount}/${info.maxAllowed}): ${info.reason}`, exitSnap);
    sendLiveHeartbeat({
      status: 'ALARM',
      eventText: `🚨 Keluar web (${info.exitCount}/${info.maxAllowed}): ${info.reason}`,
      includeThumb: true,
      keepalive: true,
      force: true
    });

    el.alarmReasonText.textContent = info.reason;
    el.alarmExitBadge.textContent = `${info.exitCount} / ${info.maxAllowed}`;
    const alarmVoiceBadge = document.getElementById('alarm-voice-badge');
    if (alarmVoiceBadge) {
      alarmVoiceBadge.textContent = `🔊 Suara Peringatan Aktif: Pelanggaran ke-${info.exitCount} dari ${info.maxAllowed}`;
    }
    if (info.maxAllowed > 1 && info.exitCount === info.maxAllowed - 1) {
      el.alarmWarningNote.innerHTML =
        `<strong>PERINGATAN TERAKHIR!</strong> Ini adalah pelanggaran ke-${info.exitCount} dari batas ${info.maxAllowed}x. Jika Anda keluar 1 kali lagi (${info.maxAllowed}/${info.maxAllowed}), <strong>seluruh jawaban langsung tersubmit otomatis!</strong>`;
    } else {
      const sisa = Math.max(0, info.maxAllowed - info.exitCount);
      el.alarmWarningNote.textContent = `Sisa toleransi keluar tinggal ${sisa} kali. Pada pelanggaran ke-${info.maxAllowed}, ujian langsung tersubmit otomatis!`;
    }
    el.overlayAlarm.classList.remove('hidden');
  }

  function handleAutoSubmitDueToExit(info) {
    if (!activeExam) return;
    activeExam.exitCount = info.exitCount;
    saveActiveExamLocal();
    const autoSnap = window.CameraProctor ? window.CameraProctor.captureSnapshot() : null;
    addExamLog('danger', `AUTO-SUBMIT! Pelanggaran keluar ke-${info.exitCount} (mencapai batas ${info.maxAllowed}x): ${info.reason}`, autoSnap);
    el.overlayAlarm.classList.add('hidden');
    finalizeExamSubmit('AUTO_EXIT_LIMIT', `Pelanggaran keluar ke-${info.exitCount} (mencapai batas ${info.maxAllowed}x yang ditentukan operator). Jawaban disubmit otomatis!`);
  }

  function renderQuestion() {
    if (!activeExam) return;
    const questions = activeExam.questions || [];
    const idx = activeExam.currentIndex;
    const qObj = questions[idx];
    if (!qObj) return;

    const answeredTotal = activeExam.answers.filter(a => a !== null).length;
    el.qNumberLabel.textContent = `Soal ${idx + 1} dari ${questions.length}`;
    el.qAnsweredCount.textContent = `Terjawab: ${answeredTotal}/${questions.length}`;
    el.questionText.textContent = qObj.q;

    const imgs = Array.isArray(qObj.images) ? qObj.images : [];
    el.questionImages.innerHTML = '';
    if (imgs.length > 0) {
      el.questionImages.classList.remove('hidden');
      imgs.forEach((src, i) => {
        const img = document.createElement('img');
        img.src = src;
        img.alt = `Gambar Soal ${idx + 1}-${i + 1}`;
        el.questionImages.appendChild(img);
      });
    } else {
      el.questionImages.classList.add('hidden');
    }

    const letters = ['A', 'B', 'C', 'D', 'E'];
    el.optionsContainer.innerHTML = '';
    (qObj.options || []).forEach((optText, optIdx) => {
      const btn = document.createElement('div');
      btn.className = 'option-item' + (activeExam.answers[idx] === optIdx ? ' selected' : '');
      btn.innerHTML = `<div class="option-letter">${letters[optIdx] || optIdx}</div><div>${escapeHtml(optText)}</div>`;
      btn.addEventListener('click', () => {
        activeExam.answers[idx] = optIdx;
        saveActiveExamLocal();
        renderQuestion();
        renderQuestionNav();
        sendLiveHeartbeat({
          status: 'WORKING',
          eventText: `Menjawab soal #${idx + 1} (${activeExam.answers.filter(a => a !== null).length}/${questions.length} terjawab)`,
          includeThumb: false
        });
      });
      el.optionsContainer.appendChild(btn);
    });

    el.btnPrevQ.disabled = idx === 0;
    el.btnNextQ.textContent = idx === questions.length - 1 ? 'Cek Soal Terakhir ✓' : 'Selanjutnya →';
    el.btnFlagQ.textContent = activeExam.flagged[idx] ? '🚩 Hapus Tanda Ragu' : '🚩 Tandai Ragu';
  }

  function renderQuestionNav() {
    if (!activeExam) return;
    const questions = activeExam.questions || [];
    el.questionNavGrid.innerHTML = '';
    questions.forEach((_, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'q-nav-btn';
      const isFlagged = Boolean(activeExam.flagged[i]);
      const isAnswered = activeExam.answers[i] !== null && activeExam.answers[i] !== undefined;
      if (isFlagged) {
        btn.classList.add('flagged');
      } else if (isAnswered) {
        btn.classList.add('answered');
      } else {
        btn.classList.add('unanswered');
      }
      if (i === activeExam.currentIndex) btn.classList.add('current');
      btn.textContent = String(i + 1);
      btn.addEventListener('click', () => {
        activeExam.currentIndex = i;
        saveActiveExamLocal();
        renderQuestion();
        renderQuestionNav();
      });
      el.questionNavGrid.appendChild(btn);
    });
  }

  async function postSubmission(payload) {
    const endpoint = payload._endpoint || portalSubmitEndpoint || '/api/exam/submit';
    const cleanPayload = Object.assign({}, payload);
    delete cleanPayload._endpoint;
    const bodyStr = JSON.stringify(cleanPayload);
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 25000) : null;
      try {
        const reqOpts = {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: bodyStr
        };
        if (ctrl) reqOpts.signal = ctrl.signal;
        const res = await fetch(endpoint, reqOpts);
        if (timer) clearTimeout(timer);
        if (attempt < 2 && (res.status === 502 || res.status === 503 || res.status === 504)) {
          await new Promise(r => setTimeout(r, 450 + attempt * 500 + Math.floor(Math.random() * 300)));
          continue;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Gagal mengirim jawaban ke server.');
        return data.report;
      } catch (err) {
        if (timer) clearTimeout(timer);
        lastErr = err && err.name === 'AbortError'
          ? new Error('Pengiriman jawaban timeout. Gunakan tombol Kirim Ulang jika perlu.')
          : err;
        const isNetErr = !err || err.name === 'AbortError' || err.name === 'TypeError' || /fetch|network|timeout/i.test(String(err.message || ''));
        if (attempt < 2 && isNetErr) {
          await new Promise(r => setTimeout(r, 450 + attempt * 500 + Math.floor(Math.random() * 300)));
          continue;
        }
        throw lastErr;
      }
    }
    throw lastErr || new Error('Gagal mengirim jawaban ke server.');
  }

  async function finalizeExamSubmit(submitMode, reasonText) {
    if (!activeExam || !currentStudent) return;
    stopLiveHeartbeat();
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    el.overlayAlarm.classList.add('hidden');
    const finishConfirmModalEl = document.getElementById('modal-finish-confirm');
    if (finishConfirmModalEl) finishConfirmModalEl.classList.add('hidden');
    if (submitMode === 'MANUAL' || submitMode === 'TIMEOUT') {
      const endSnap = window.CameraProctor ? window.CameraProctor.captureSnapshot() : null;
      if (endSnap) {
        addExamLog(
          'ok',
          submitMode === 'TIMEOUT'
            ? 'Tangkapan Kamera Akhir (Waktu Ujian Habis).'
            : 'Tangkapan Kamera Akhir (Saat Siswa Menyelesaikan Ujian).',
          endSnap
        );
      }
    }

    if (window.AlarmSystem && window.AlarmSystem.setExamKeepalive) {
      window.AlarmSystem.setExamKeepalive(false, 3, { deferUntilAlarmEnds: submitMode === 'AUTO_EXIT_LIMIT' });
    }
    if (submitMode === 'AUTO_EXIT_LIMIT') {
      window.AntiCheatGuard.stop({ keepAlarm: true });
    } else {
      window.AntiCheatGuard.stop();
    }
    window.CameraProctor.stopMonitoring();
    window.CameraProctor.stopStream();
    window.AntiCheatGuard.exitFullscreenSafe();

    const payload = {
      _endpoint: activeExam.submitEndpoint || '/api/exam/submit',
      examCode: currentExamCode,
      schoolCode: activeExam.schoolCode || undefined,
      scheduleId: activeExam.scheduleId || undefined,
      studentName: currentStudent.name,
      nisn: currentStudent.nisn,
      grade: activeExam.studentGrade || activeExam.grade,
      questionIds: activeExam.questions.map(q => q.id),
      answers: activeExam.answers,
      submitMode,
      reasonText,
      exitCount: activeExam.exitCount,
      cameraViolations: activeExam.cameraViolations,
      cameraSimulated: window.CameraProctor.isSimulated(),
      logs: activeExam.logs,
      snapshots: activeExam.snapshots || []
    };

    const backupReport = {
      studentName: currentStudent.name,
      nisn: currentStudent.nisn,
      grade: activeExam.studentGrade || activeExam.grade,
      subjectName: activeExam.subjectName,
      teacherName: activeExam.teacherName,
      score: '-',
      correctCount: '-',
      totalQuestions: activeExam.questions.length,
      submitMode,
      submitLabel: submitMode === 'AUTO_EXIT_LIMIT' ? 'AUTO-SUBMIT (Mencapai Batas Keluar)' : submitMode === 'TIMEOUT' ? 'Auto-Submit (Waktu Habis)' : 'Submit Normal oleh Siswa',
      reasonText,
      exitCount: activeExam.exitCount,
      maxExits: activeExam.maxExits,
      cameraViolations: activeExam.cameraViolations,
      cameraSimulated: payload.cameraSimulated,
      logs: activeExam.logs
    };

    clearActiveExamLocal();
    activeExam = null;

    try {
      const report = await postSubmission(payload);
      lastFailedPayload = null;
      localStorage.removeItem(PENDING_SUBMIT_KEY);
      if (typeof onPortalSubmittedCallback === 'function') onPortalSubmittedCallback(report);
      showResultView(report, true);
    } catch (err) {
      lastFailedPayload = payload;
      try { localStorage.setItem(PENDING_SUBMIT_KEY, JSON.stringify(payload)); } catch (e) {}
      showResultView(backupReport, false);
    }
  }

  function showResultView(report, synced) {
    switchView('result');
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {}
    el.resultStatusBanner.classList.remove('success', 'auto-danger');
    if (report.submitMode === 'AUTO_EXIT_LIMIT') {
      el.resultStatusBanner.classList.add('auto-danger');
      el.resultIcon.textContent = '🚨';
      el.resultHeading.textContent = 'Ujian Dihentikan & Otomatis Tersubmit!';
      el.resultSubheading.textContent = report.reasonText;
    } else if (report.submitMode === 'TIMEOUT') {
      el.resultStatusBanner.classList.add('auto-danger');
      el.resultIcon.textContent = '⏱️';
      el.resultHeading.textContent = 'Waktu Ujian Telah Habis & Tersubmit!';
      el.resultSubheading.textContent = 'Nilai pengerjaan Anda ditampilkan di bawah ini dan hasil telah masuk ke rekapitulasi Guru/Pengawas.';
    } else {
      el.resultStatusBanner.classList.add('success');
      el.resultIcon.textContent = '✅';
      el.resultHeading.textContent = 'Ujian Berhasil Disubmit!';
      el.resultSubheading.textContent = 'Nilai pengerjaan Anda ditampilkan di bawah ini dan hasil telah masuk ke rekapitulasi Guru/Pengawas.';
    }
    const hasScore = report.score !== undefined && report.score !== null && report.score !== '-';
    el.resultScore.textContent = hasScore ? report.score : 'Menunggu';
    const correctTxt = `${report.correctCount} dari ${report.totalQuestions} soal benar`;
    el.resultCorrectDetail.textContent = correctTxt;
    const resCorrectRow = document.getElementById('res-correct-row');
    if (resCorrectRow) resCorrectRow.textContent = correctTxt;
    el.resStudent.textContent = `${report.studentName} (${report.nisn})`;
    el.resSubject.textContent = `${report.grade} • ${report.subjectName}`;
    el.resTeacher.textContent = report.teacherName || (publicExamInfo && publicExamInfo.teacherName) || '-';
    el.resSubmitType.textContent = report.submitLabel;
    el.resExitCount.textContent = `${report.exitCount} / ${report.maxExits || 3}`;
    el.resCamCount.textContent = `${report.cameraViolations} kali` + (report.cameraSimulated ? ' (Simulasi)' : '');

    el.resServerSyncBox.classList.remove('info', 'warning');
    if (synced) {
      el.resServerSyncBox.classList.add('info');
      el.resServerSyncText.textContent = '✅ Jawaban telah dinilai & tersimpan di rekapitulasi Guru/Pengawas.';
      el.btnRetrySyncResult.classList.add('hidden');
    } else {
      el.resServerSyncBox.classList.add('warning');
      el.resServerSyncText.textContent = '⚠️ Koneksi sempat terputus saat menyimpan jawaban. Klik "Kirim Ulang ke Server".';
      el.btnRetrySyncResult.classList.remove('hidden');
    }

    el.resultLogsList.innerHTML = '';
    (report.logs || []).forEach(l => {
      const div = document.createElement('div');
      div.className = 'result-log-item';
      div.textContent = `[${l.time}] ${l.message}`;
      el.resultLogsList.appendChild(div);
    });

    if (el.resBackPortalWrap) {
      el.resBackPortalWrap.classList.toggle('hidden', typeof onPortalBackCallback !== 'function');
    }
    const btnResultLogout = document.getElementById('btn-sp-result-logout');
    if (btnResultLogout) {
      btnResultLogout.classList.toggle('hidden', typeof onPortalLogoutCallback !== 'function');
    }
  }

  // ==================== EVENT LISTENERS ====================
  el.sLoginForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (window.AlarmSystem && window.AlarmSystem.unlock) window.AlarmSystem.unlock();
    el.sLoginError.classList.add('hidden');
    const name = el.sInputName.value.trim();
    const nisn = el.sInputNisn.value.trim();
    if (!name || !nisn || !currentExamCode) return;

    el.btnSStartPrep.disabled = true;
    try {
      const res = await fetch(`/api/exam/start?code=${encodeURIComponent(currentExamCode)}&nisn=${encodeURIComponent(nisn)}&studentName=${encodeURIComponent(name)}&clientDate=${encodeURIComponent(getTodayLocalStr())}`);
      const data = await res.json();
      if (!res.ok) {
        el.sLoginError.textContent = data.error || 'Gagal memulai ujian.';
        el.sLoginError.classList.remove('hidden');
        return;
      }

      currentStudent = { name, nisn };
      el.studentPill.classList.remove('hidden');
      el.studentPillText.textContent = `${name} (${nisn})`;

      if (data.alreadySubmitted && data.report) {
        showResultView(data.report, true);
        return;
      }

      const exMeta = data.exam;
      const questions = data.questions || [];
      let savedLocal = null;
      try {
        savedLocal = JSON.parse(localStorage.getItem(getActiveStorageKey(nisn)) || 'null');
      } catch (err) {}

      if (savedLocal && Array.isArray(savedLocal.questions) && savedLocal.questions.length === questions.length) {
        activeExam = savedLocal;
        activeExam.maxExits = Number(exMeta.maxExits || 3);
      } else {
        activeExam = {
          examCode: currentExamCode,
          subjectName: exMeta.subjectName,
          teacherName: exMeta.teacherName,
          grade: exMeta.grade,
          maxExits: Number(exMeta.maxExits || 3),
          questions,
          remainingSeconds: Number(exMeta.durationMinutes || 60) * 60,
          currentIndex: 0,
          answers: Array(questions.length).fill(null),
          flagged: Array(questions.length).fill(false),
          exitCount: 0,
          cameraViolations: 0,
          logs: [
            {
              time: formatClock(new Date()),
              level: 'ok',
              message: `Ujian ${exMeta.subjectName} (${exMeta.grade}) dimulai.`
            }
          ],
          snapshots: []
        };
        saveActiveExamLocal();
      }
      openPreExamModal(exMeta, questions);
    } catch (err) {
      el.sLoginError.textContent = 'Tidak dapat terhubung ke server ujian.';
      el.sLoginError.classList.remove('hidden');
    } finally {
      el.btnSStartPrep.disabled = false;
    }
  });

  el.btnClosePreexam.addEventListener('click', () => el.modalPreexam.classList.add('hidden'));

  el.btnEnableCam.addEventListener('click', async () => {
    window.AlarmSystem.unlock();
    el.preexamCamMsg.textContent = 'Meminta izin akses kamera...';
    try {
      await window.CameraProctor.requestCamera(el.preexamVideo);
      el.preexamCamPlaceholder.classList.add('hidden');
      el.preexamCamMsg.textContent = '✅ Kamera aktif! Wajah terlihat & detektor pergerakan curang siap.';
      el.preexamCamMsg.style.color = '#059669';
      el.btnUseSimCam.classList.add('hidden');
      el.btnStartExamConfirmed.disabled = false;
    } catch (err) {
      el.preexamCamMsg.textContent = `⚠️ Gagal membuka kamera: ${err.message}. Pastikan izin kamera diberikan di browser.`;
      el.preexamCamMsg.style.color = '#dc2626';
      el.btnUseSimCam.classList.remove('hidden');
    }
  });

  el.btnUseSimCam.addEventListener('click', () => {
    window.AlarmSystem.unlock();
    window.CameraProctor.enableSimulationMode();
    el.preexamCamPlaceholder.classList.remove('hidden');
    el.preexamCamPlaceholder.innerHTML = '<span>🖥️</span><p>Mode Simulasi Kamera Aktif</p>';
    el.preexamCamMsg.textContent = 'ℹ️ Mode Simulasi diaktifkan (tercatat di rekap guru). Alarm & anti-curang keluar web tetap aktif penuh.';
    el.preexamCamMsg.style.color = '#0284c7';
    el.btnStartExamConfirmed.disabled = false;
  });

  el.btnTestAlarm.addEventListener('click', () => window.AlarmSystem.testAlarm());
  el.btnStartExamConfirmed.addEventListener('click', beginExam);

  el.btnPrevQ.addEventListener('click', () => {
    if (!activeExam || activeExam.currentIndex <= 0) return;
    activeExam.currentIndex -= 1;
    saveActiveExamLocal();
    renderQuestion();
    renderQuestionNav();
  });

  el.btnNextQ.addEventListener('click', () => {
    if (!activeExam) return;
    if (activeExam.currentIndex < activeExam.questions.length - 1) {
      activeExam.currentIndex += 1;
      saveActiveExamLocal();
      renderQuestion();
      renderQuestionNav();
    } else {
      showInlineAlert('Anda sudah berada di soal terakhir. Klik "Selesai & Submit" jika sudah yakin.');
    }
  });

  el.btnFlagQ.addEventListener('click', () => {
    if (!activeExam) return;
    activeExam.flagged[activeExam.currentIndex] = !activeExam.flagged[activeExam.currentIndex];
    saveActiveExamLocal();
    renderQuestion();
    renderQuestionNav();
  });

  const modalFinishConfirm = document.getElementById('modal-finish-confirm');
  const finishConfirmMsg = document.getElementById('finish-confirm-msg');
  const btnFinishConfirmOk = document.getElementById('btn-finish-confirm-ok');
  const btnFinishConfirmCancel = document.getElementById('btn-finish-confirm-cancel');
  const btnFinishConfirmClose = document.getElementById('btn-finish-confirm-close');

  function closeFinishConfirmModal() {
    if (modalFinishConfirm) modalFinishConfirm.classList.add('hidden');
    window.AntiCheatGuard.setPaused(false);
  }

  if (btnFinishConfirmCancel) btnFinishConfirmCancel.addEventListener('click', closeFinishConfirmModal);
  if (btnFinishConfirmClose) btnFinishConfirmClose.addEventListener('click', closeFinishConfirmModal);
  if (btnFinishConfirmOk) {
    btnFinishConfirmOk.addEventListener('click', () => {
      if (modalFinishConfirm) modalFinishConfirm.classList.add('hidden');
      if (!activeExam) {
        window.AntiCheatGuard.setPaused(false);
        return;
      }
      finalizeExamSubmit('MANUAL', 'Disubmit oleh siswa secara normal.');
    });
  }

  el.btnFinishExam.addEventListener('click', () => {
    if (!activeExam) return;
    const total = activeExam.questions.length;
    const unanswered = activeExam.answers.filter(a => a === null).length;
    const answered = total - unanswered;
    const msg = unanswered > 0
      ? `Anda sudah menjawab ${answered} dari ${total} soal (masih ada ${unanswered} soal belum terjawab). Yakin ingin mengakhiri ujian & melihat nilai sekarang?`
      : `Semua ${total} soal sudah terjawab. Yakin ingin mengakhiri ujian & melihat nilai sekarang?`;
    window.AntiCheatGuard.setPaused(true);
    if (modalFinishConfirm && finishConfirmMsg) {
      finishConfirmMsg.textContent = msg;
      modalFinishConfirm.classList.remove('hidden');
    } else if (confirm(msg)) {
      finalizeExamSubmit('MANUAL', 'Disubmit oleh siswa secara normal.');
    } else {
      window.AntiCheatGuard.setPaused(false);
    }
  });

  if (el.overlayAlarm) {
    el.overlayAlarm.addEventListener('pointerdown', e => {
      if (e.target && e.target.closest('#btn-dismiss-alarm')) return;
      window.AlarmSystem.unlock();
      window.AlarmSystem.replayAlertVoiceIfActive();
    });
  }

  el.btnDismissAlarm.addEventListener('click', async () => {
    window.AlarmSystem.stopSiren();
    el.overlayAlarm.classList.add('hidden');
    window.AntiCheatGuard.setIgnoreBlurWindow(1200);
    await window.AntiCheatGuard.enterFullscreen();
    if (activeExam) {
      renderExitChip(activeExam.exitCount, activeExam.maxExits);
      sendLiveHeartbeat({
        status: 'WORKING',
        eventText: `Kembali mengerjakan soal #${(activeExam.currentIndex || 0) + 1}`,
        includeThumb: true,
        force: true
      });
    }
  });

  el.btnRetrySyncResult.addEventListener('click', async () => {
    const raw = localStorage.getItem(PENDING_SUBMIT_KEY);
    const payload = lastFailedPayload || (raw ? JSON.parse(raw) : null);
    if (!payload) return;
    try {
      const report = await postSubmission(payload);
      localStorage.removeItem(PENDING_SUBMIT_KEY);
      lastFailedPayload = null;
      if (typeof onPortalSubmittedCallback === 'function') onPortalSubmittedCallback(report);
      showResultView(report, true);
    } catch (err) {
      alert(err.message);
    }
  });

  if (el.btnSpBackDashboard) {
    el.btnSpBackDashboard.addEventListener('click', () => {
      if (typeof onPortalBackCallback === 'function') {
        onPortalBackCallback();
      }
    });
  }

  const btnSpResultLogout = document.getElementById('btn-sp-result-logout');
  if (btnSpResultLogout) {
    btnSpResultLogout.addEventListener('click', () => {
      if (typeof onPortalLogoutCallback === 'function') {
        onPortalLogoutCallback();
      }
    });
  }

  function startScheduledExam(opts) {
    currentExamCode = 'PORTAL_' + opts.schedule.id;
    currentStudent = opts.student;
    portalSubmitEndpoint = '/api/portal/student-exam-submit';
    onPortalBackCallback = opts.onBack || null;
    onPortalLogoutCallback = opts.onLogout || null;
    onPortalSubmittedCallback = opts.onSubmitted || null;

    const sched = opts.schedule;
    const questions = opts.questions || [];
    let savedLocal = null;
    try {
      savedLocal = JSON.parse(localStorage.getItem(getActiveStorageKey(currentStudent.nisn)) || 'null');
    } catch (e) {}

    if (savedLocal && Array.isArray(savedLocal.questions) && savedLocal.questions.length === questions.length) {
      activeExam = savedLocal;
      activeExam.maxExits = Number(sched.maxExits || 3);
      activeExam.submitEndpoint = '/api/portal/student-exam-submit';
      activeExam.schoolCode = opts.schoolCode;
      activeExam.scheduleId = sched.id;
      activeExam.studentGrade = currentStudent.grade || sched.grade;
    } else {
      activeExam = {
        submitEndpoint: '/api/portal/student-exam-submit',
        schoolCode: opts.schoolCode,
        scheduleId: sched.id,
        examTitle: sched.examTitle || '',
        subjectName: sched.subjectName,
        teacherName: sched.teacherName,
        grade: sched.grade,
        studentGrade: currentStudent.grade || sched.grade,
        maxExits: Number(sched.maxExits || 3),
        questions,
        remainingSeconds: Number(sched.durationMinutes || 60) * 60,
        currentIndex: 0,
        answers: Array(questions.length).fill(null),
        flagged: Array(questions.length).fill(false),
        exitCount: 0,
        cameraViolations: 0,
        logs: [
          {
            time: formatClock(new Date()),
            level: 'ok',
            message: `Ujian ${sched.subjectName} (${sched.grade}) dimulai.`
          }
        ],
        snapshots: []
      };
      saveActiveExamLocal();
    }
    openPreExamModal({
      grade: sched.grade,
      examTitle: sched.examTitle || '',
      subjectName: sched.subjectName,
      durationMinutes: sched.durationMinutes,
      maxExits: sched.maxExits
    }, questions);
  }

  function showSubmittedReport(report, onBack, onLogout) {
    onPortalBackCallback = onBack || null;
    onPortalLogoutCallback = onLogout || null;
    showResultView(report, true);
  }

  function buildPortalActiveKey(scheduleId, nisn, studentName) {
    return `${ACTIVE_STORAGE_PREFIX}PORTAL_${scheduleId}__${encodeURIComponent(normIdentityPart(studentName))}__${encodeURIComponent(normIdentityPart(nisn))}`;
  }

  function hasLocalActiveExam(scheduleId, nisn, studentName) {
    try {
      const raw = localStorage.getItem(buildPortalActiveKey(scheduleId, nisn, studentName));
      return Boolean(raw);
    } catch (e) {
      return false;
    }
  }

  function clearLocalExamDraft(scheduleId, nisn, studentName) {
    try {
      localStorage.removeItem(buildPortalActiveKey(scheduleId, nisn, studentName));
    } catch (e) {}
  }

  function resetClientState() {
    try { stopLiveHeartbeat(); } catch (e) {}
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    try {
      if (window.AlarmSystem && window.AlarmSystem.stopSiren) {
        window.AlarmSystem.stopSiren();
      }
      if (window.AlarmSystem && window.AlarmSystem.setExamKeepalive) {
        window.AlarmSystem.setExamKeepalive(false, 3, { deferUntilAlarmEnds: false });
      }
    } catch (e) {}
    try { window.AntiCheatGuard.stop(); } catch (e) {}
    try { window.CameraProctor.stopMonitoring(); } catch (e) {}
    try { window.CameraProctor.stopStream(); } catch (e) {}
    activeExam = null;
    currentStudent = null;
    lastFailedPayload = null;
    onPortalBackCallback = null;
    onPortalLogoutCallback = null;
    onPortalSubmittedCallback = null;
    if (el.overlayAlarm) el.overlayAlarm.classList.add('hidden');
    if (el.modalPreexam) el.modalPreexam.classList.add('hidden');
    const finishConfirmModalEl = document.getElementById('modal-finish-confirm');
    if (finishConfirmModalEl) finishConfirmModalEl.classList.add('hidden');
  }

  return {
    init,
    startScheduledExam,
    showSubmittedReport,
    hasLocalActiveExam,
    clearLocalExamDraft,
    resetClientState
  };
})();
