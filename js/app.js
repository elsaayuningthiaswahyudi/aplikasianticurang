/**
 * Aplikasi Utama SAS SMP Anti-Curang (Kelas 7, 8, 9 - Semua Mapel).
 * Mengatur:
 * - Identitas siswa & kelas (7, 8, 9)
 * - Penguncian mapel: hanya 1 ujian dapat aktif/dikerjakan, mapel lain terkunci hingga ujian aktif tersubmit
 * - Integrasi Kamera Anti-Curang, Alarm Keluar Web, Batas 3x Keluar -> Auto-Submit pada keluar ke-4
 * - Penyimpanan state & laporan pengawas (localStorage)
 */
(function () {
  const STORAGE_KEY = 'sas_smp_anticheat_state_v1';
  const PROCTOR_PIN = '123456';

  let state = loadState();
  let timerInterval = null;
  let preExamTargetSubjectId = null;
  let inlineAlertTimeout = null;
  let proctorUnlocked = false;

  // DOM References
  const el = {
    globalHeader: document.getElementById('global-header'),
    studentPill: document.getElementById('student-pill'),
    studentPillText: document.getElementById('student-pill-text'),
    btnLogout: document.getElementById('btn-logout'),

    viewLogin: document.getElementById('view-login'),
    viewDashboard: document.getElementById('view-dashboard'),
    viewExam: document.getElementById('view-exam'),
    viewResult: document.getElementById('view-result'),

    loginForm: document.getElementById('login-form'),
    inputName: document.getElementById('input-name'),
    inputNisn: document.getElementById('input-nisn'),

    dashGradeBadge: document.getElementById('dash-grade-badge'),
    dashWelcome: document.getElementById('dash-welcome'),
    statCompleted: document.getElementById('stat-completed'),
    statAvg: document.getElementById('stat-avg'),
    statActiveName: document.getElementById('stat-active-name'),
    scheduleBannerTitle: document.getElementById('schedule-banner-title'),
    scheduleBannerDesc: document.getElementById('schedule-banner-desc'),
    btnOpenScheduleProctor: document.getElementById('btn-open-schedule-proctor'),
    activeLockBanner: document.getElementById('active-lock-banner'),
    bannerActiveSubject: document.getElementById('banner-active-subject'),
    btnResumeActive: document.getElementById('btn-resume-active'),
    subjectsGrid: document.getElementById('subjects-grid'),

    // Pre-exam modal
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
    resSubmitType: document.getElementById('res-submit-type'),
    resExitCount: document.getElementById('res-exit-count'),
    resCamCount: document.getElementById('res-cam-count'),
    resultLogsList: document.getElementById('result-logs-list'),
    btnBackDashboard: document.getElementById('btn-back-dashboard'),

    // Proctor panel
    btnOpenProctor: document.getElementById('btn-open-proctor'),
    modalProctor: document.getElementById('modal-proctor'),
    btnCloseProctor: document.getElementById('btn-close-proctor'),
    proctorPinBox: document.getElementById('proctor-pin-box'),
    inputProctorPin: document.getElementById('input-proctor-pin'),
    btnVerifyPin: document.getElementById('btn-verify-pin'),
    pinError: document.getElementById('pin-error'),
    proctorContent: document.getElementById('proctor-content'),
    proctorGradeFilter: document.getElementById('proctor-grade-filter'),
    proctorScheduleMode: document.getElementById('proctor-schedule-mode'),
    proctorManualDayWrap: document.getElementById('proctor-manual-day-wrap'),
    proctorActiveDay: document.getElementById('proctor-active-day'),
    proctorAllowMakeup: document.getElementById('proctor-allow-makeup'),
    proctorSubjectDayGrid: document.getElementById('proctor-subject-day-grid'),
    btnResetSchedule: document.getElementById('btn-reset-schedule'),
    btnExportCsv: document.getElementById('btn-export-csv'),
    btnResetAllData: document.getElementById('btn-reset-all-data'),
    proctorTableBody: document.getElementById('proctor-table-body'),
    proctorEvidenceGrid: document.getElementById('proctor-evidence-grid')
  };

  function defaultSchedule() {
    const subjectDays = {};
    (window.SAS_SUBJECTS || []).forEach(s => {
      subjectDays[s.id] = s.defaultDay || 1;
    });
    return {
      mode: 'manual', // 'manual' | 'calendar'
      activeDay: 1,   // 1 (Senin) s.d. 6 (Sabtu)
      allowMakeup: false,
      subjectDays
    };
  }

  function defaultState() {
    return {
      student: null, // { name, nisn, grade: '7'|'8'|'9' }
      activeExamsByStudent: {}, // key: `${nisn}_${grade}` -> active exam object
      results: [], // array of submitted exam reports
      schedule: defaultSchedule()
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const merged = Object.assign(defaultState(), parsed);
      merged.schedule = Object.assign(defaultSchedule(), parsed.schedule || {});
      return merged;
    } catch (e) {
      return defaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  function getStudentKey() {
    if (!state.student) return null;
    return `${state.student.nisn}__${state.student.grade}`;
  }

  function getActiveExam() {
    const key = getStudentKey();
    if (!key) return null;
    return state.activeExamsByStudent[key] || null;
  }

  function setActiveExam(examObj) {
    const key = getStudentKey();
    if (!key) return;
    if (examObj) {
      state.activeExamsByStudent[key] = examObj;
    } else {
      delete state.activeExamsByStudent[key];
    }
    saveState();
  }

  function getSubjectById(subjectId) {
    return window.SAS_SUBJECTS.find(s => s.id === subjectId);
  }

  function getDayInfo(dayNum) {
    return (window.SAS_DAYS || []).find(d => d.day === Number(dayNum)) || {
      day: Number(dayNum),
      label: `Hari ${dayNum}`,
      shortLabel: `Hari ${dayNum}`
    };
  }

  function getEffectiveActiveDay() {
    const sched = state.schedule || defaultSchedule();
    if (sched.mode === 'calendar') {
      const jsDay = new Date().getDay(); // 0=Minggu, 1=Senin..6=Sabtu
      return jsDay; // 0 berarti hari Minggu (libur ujian)
    }
    return Number(sched.activeDay || 1);
  }

  function getSubjectDay(subjectId) {
    const sched = state.schedule || defaultSchedule();
    if (sched.subjectDays && sched.subjectDays[subjectId]) {
      return Number(sched.subjectDays[subjectId]);
    }
    const subj = getSubjectById(subjectId);
    return subj ? Number(subj.defaultDay || 1) : 1;
  }

  function getSubjectScheduleAccess(subjectId) {
    const activeDay = getEffectiveActiveDay();
    const subjDay = getSubjectDay(subjectId);
    const dayInfo = getDayInfo(subjDay);
    const allowMakeup = Boolean(state.schedule && state.schedule.allowMakeup);

    if (activeDay === 0) {
      return {
        allowed: false,
        relation: 'holiday',
        subjDay,
        dayInfo,
        reason: 'Hari Minggu (Tidak ada jadwal ujian hari ini)'
      };
    }
    if (subjDay > activeDay) {
      return {
        allowed: false,
        relation: 'future',
        subjDay,
        dayInfo,
        reason: `Belum jadwalnya (Jadwal: ${dayInfo.shortLabel})`
      };
    }
    if (subjDay < activeDay && !allowMakeup) {
      return {
        allowed: false,
        relation: 'past',
        subjDay,
        dayInfo,
        reason: `Jadwal ${dayInfo.shortLabel} sudah lewat (Hubungi pengawas untuk susulan)`
      };
    }
    return {
      allowed: true,
      relation: subjDay < activeDay ? 'makeup' : 'today',
      subjDay,
      dayInfo,
      reason: ''
    };
  }

  function getStudentCompletedMap() {
    const map = {};
    if (!state.student) return map;
    state.results.forEach(r => {
      if (r.nisn === state.student.nisn && r.grade === state.student.grade) {
        map[r.subjectId] = r;
      }
    });
    return map;
  }

  function switchView(viewName) {
    [el.viewLogin, el.viewDashboard, el.viewExam, el.viewResult].forEach(v => v.classList.remove('active'));
    if (viewName === 'login') {
      el.viewLogin.classList.add('active');
      el.globalHeader.classList.remove('hidden');
      document.body.classList.remove('exam-lock-mode');
    } else if (viewName === 'dashboard') {
      el.viewDashboard.classList.add('active');
      el.globalHeader.classList.remove('hidden');
      document.body.classList.remove('exam-lock-mode');
    } else if (viewName === 'exam') {
      el.viewExam.classList.add('active');
      el.globalHeader.classList.add('hidden');
      document.body.classList.add('exam-lock-mode');
    } else if (viewName === 'result') {
      el.viewResult.classList.add('active');
      el.globalHeader.classList.remove('hidden');
      document.body.classList.remove('exam-lock-mode');
    }
  }

  function updateHeaderStudentPill() {
    if (state.student) {
      el.studentPill.classList.remove('hidden');
      el.studentPillText.textContent = `${state.student.name} (${state.student.nisn}) • Kelas ${state.student.grade}`;
    } else {
      el.studentPill.classList.add('hidden');
    }
  }

  // ==================== DASHBOARD & SEQUENTIAL LOCKING ====================
  function renderDashboard() {
    if (!state.student) {
      switchView('login');
      return;
    }

    updateHeaderStudentPill();
    switchView('dashboard');

    const grade = state.student.grade;
    const completedMap = getStudentCompletedMap();
    const activeExam = getActiveExam();
    const totalSubjects = window.SAS_SUBJECTS.length;
    const completedList = Object.values(completedMap);

    el.dashGradeBadge.textContent = `SMP KELAS ${grade}`;
    el.dashWelcome.textContent = `Selamat Datang, ${state.student.name}`;
    el.statCompleted.textContent = `${completedList.length} / ${totalSubjects}`;

    if (completedList.length > 0) {
      const avg = Math.round(completedList.reduce((sum, r) => sum + r.score, 0) / completedList.length);
      el.statAvg.textContent = avg;
    } else {
      el.statAvg.textContent = '-';
    }

    if (activeExam) {
      const activeSubj = getSubjectById(activeExam.subjectId);
      el.statActiveName.textContent = activeSubj ? activeSubj.shortName : '-';
      el.activeLockBanner.classList.remove('hidden');
      el.bannerActiveSubject.textContent = activeSubj ? activeSubj.name : '';
    } else {
      el.statActiveName.textContent = 'Belum dipilih';
      el.activeLockBanner.classList.add('hidden');
    }

    const activeDay = getEffectiveActiveDay();
    const activeDayInfo = getDayInfo(activeDay);
    const todaySubjects = window.SAS_SUBJECTS.filter(s => getSubjectDay(s.id) === activeDay);
    const todayNames = todaySubjects.map(s => s.shortName).join(' & ');

    if (activeDay === 0) {
      el.scheduleBannerTitle.textContent = '📅 Jadwal SAS Aktif: Hari Minggu (Libur Ujian)';
      el.scheduleBannerDesc.textContent = 'Tidak ada ujian yang dijadwalkan hari ini. Semua mata pelajaran terkunci.';
    } else {
      el.scheduleBannerTitle.textContent = `📅 Jadwal SAS Aktif: ${activeDayInfo.label} (${todayNames || 'Tidak ada mapel'})`;
      el.scheduleBannerDesc.textContent = `Pada ${activeDayInfo.shortLabel}, hanya mata pelajaran jadwal hari ini yang dapat dikerjakan. Pelajaran hari berikutnya belum bisa diakses / terkunci.`;
    }

    // Render 11 Mapel SMP dikelompokkan berdasarkan Hari Jadwal SAS (Hari 1 s.d. Hari 6)
    el.subjectsGrid.innerHTML = '';
    (window.SAS_DAYS || []).forEach(dayObj => {
      const daySubjects = window.SAS_SUBJECTS.filter(s => getSubjectDay(s.id) === dayObj.day);
      if (daySubjects.length === 0) return;

      const isToday = dayObj.day === activeDay;
      const isFuture = activeDay === 0 || dayObj.day > activeDay;
      const isPast = activeDay > 0 && dayObj.day < activeDay;
      const allowMakeup = Boolean(state.schedule && state.schedule.allowMakeup);

      const daySection = document.createElement('div');
      daySection.className = `day-section ${isToday ? 'day-current' : isFuture ? 'day-future' : 'day-past'}`;

      let dayPillClass = 'future';
      let dayPillText = '🔒 Belum Jadwalnya — Terkunci';
      if (isToday) {
        dayPillClass = 'today';
        dayPillText = '✅ Jadwal Hari Ini — Terbuka';
      } else if (isPast) {
        dayPillClass = 'past';
        dayPillText = allowMakeup ? '⏳ Hari Sebelumnya (Susulan Terbuka)' : '🔒 Jadwal Sudah Lewat';
      }

      daySection.innerHTML = `
        <div class="day-section-header">
          <h4>📅 ${dayObj.label}</h4>
          <span class="day-pill ${dayPillClass}">${dayPillText}</span>
        </div>
        <div class="subjects-grid"></div>
      `;

      const innerGrid = daySection.querySelector('.subjects-grid');

      daySubjects.forEach(subj => {
        const result = completedMap[subj.id];
        const isCurrentActive = activeExam && activeExam.subjectId === subj.id;
        const schedAccess = getSubjectScheduleAccess(subj.id);
        const isLockedByOtherActive = Boolean(activeExam && !isCurrentActive && !result);

        let statusClass = 'status-available';
        let badgeClass = 'badge-available';
        let badgeText = schedAccess.relation === 'makeup' ? 'Tersedia (Susulan)' : 'Tersedia Hari Ini';
        let actionHtml = `<button class="btn btn-primary btn-block" data-action="start" data-id="${subj.id}">Pilih &amp; Kerjakan Ujian →</button>`;

        if (result) {
          statusClass = 'status-done';
          badgeClass = 'badge-done';
          badgeText = `Selesai • Nilai ${result.score}`;
          actionHtml = `<button class="btn btn-outline btn-block" data-action="view-result" data-id="${subj.id}">✅ Lihat Hasil &amp; Log</button>`;
        } else if (isCurrentActive) {
          statusClass = 'status-active';
          badgeClass = 'badge-active';
          badgeText = 'Sedang Dikerjakan';
          actionHtml = `<button class="btn btn-warning btn-block" data-action="resume" data-id="${subj.id}">▶ Lanjutkan Ujian Aktif</button>`;
        } else if (!schedAccess.allowed) {
          statusClass = 'status-locked';
          badgeClass = 'badge-locked';
          badgeText = '🔒 Belum Bisa Diakses';
          actionHtml = `<button class="btn btn-secondary btn-block" disabled title="${schedAccess.reason}">🔒 ${schedAccess.reason}</button>`;
        } else if (isLockedByOtherActive) {
          const activeSubj = getSubjectById(activeExam.subjectId);
          statusClass = 'status-locked';
          badgeClass = 'badge-locked';
          badgeText = '🔒 Terkunci';
          actionHtml = `<button class="btn btn-secondary btn-block" disabled title="Selesaikan ujian ${activeSubj.name} terlebih dahulu">🔒 Terkunci (Selesaikan ${activeSubj.shortName})</button>`;
        }

        const questions = (window.SAS_QUESTIONS[grade] && window.SAS_QUESTIONS[grade][subj.id]) || [];

        const card = document.createElement('div');
        card.className = `subject-card ${statusClass}`;
        card.innerHTML = `
          <div>
            <div class="subject-card-top">
              <div class="subject-icon" style="background:${subj.color}">${subj.icon}</div>
              <span class="status-badge ${badgeClass}">${badgeText}</span>
            </div>
            <div class="subject-info" style="margin-top:12px;">
              <h4>${subj.name}</h4>
              <p class="muted">${subj.description}</p>
              <p class="subject-meta-line">Kelas ${grade} • Jadwal: ${dayObj.shortLabel} • ${questions.length} Soal • ${subj.durationMinutes} Menit</p>
            </div>
          </div>
          <div>${actionHtml}</div>
        `;
        innerGrid.appendChild(card);
      });

      el.subjectsGrid.appendChild(daySection);
    });
  }

  // ==================== PRE-EXAM CAMERA & RULES MODAL ====================
  function openPreExamModal(subjectId) {
    const activeExam = getActiveExam();
    if (activeExam && activeExam.subjectId !== subjectId) {
      alert('Anda masih memiliki ujian aktif yang belum disubmit. Selesaikan ujian pertama terlebih dahulu!');
      return;
    }

    const schedAccess = getSubjectScheduleAccess(subjectId);
    if (!schedAccess.allowed && !(activeExam && activeExam.subjectId === subjectId)) {
      alert(`Ujian ini belum dapat diakses: ${schedAccess.reason}`);
      return;
    }

    const subj = getSubjectById(subjectId);
    const grade = state.student.grade;
    const questions = window.SAS_QUESTIONS[grade][subjectId] || [];

    preExamTargetSubjectId = subjectId;
    el.preGradeBadge.textContent = `SMP KELAS ${grade}`;
    el.preSubjectName.textContent = subj.name;
    el.preSubjectMeta.textContent = `${questions.length} Soal Pilihan Ganda • Durasi ${subj.durationMinutes} Menit`;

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

  function closePreExamModal() {
    el.modalPreexam.classList.add('hidden');
    preExamTargetSubjectId = null;
  }

  async function handleEnableCameraClick() {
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
  }

  function handleSimulationCameraClick() {
    window.CameraProctor.enableSimulationMode();
    el.preexamCamPlaceholder.classList.remove('hidden');
    el.preexamCamPlaceholder.innerHTML = '<span>🖥️</span><p>Mode Simulasi Kamera Aktif</p>';
    el.preexamCamMsg.textContent = 'ℹ️ Mode Simulasi diaktifkan (tercatat di laporan pengawas). Fitur anti-curang keluar web & alarm tetap aktif penuh.';
    el.preexamCamMsg.style.color = '#0284c7';
    el.btnStartExamConfirmed.disabled = false;
  }

  // ==================== EXAM EXECUTION ====================
  async function beginOrResumeExam(subjectId) {
    const grade = state.student.grade;
    const subj = getSubjectById(subjectId);
    const questions = window.SAS_QUESTIONS[grade][subjectId] || [];

    // Unlock Web Audio untuk alarm sirine
    window.AlarmSystem.unlock();

    let exam = getActiveExam();
    if (!exam || exam.subjectId !== subjectId) {
      exam = {
        subjectId,
        grade,
        startedAt: new Date().toISOString(),
        remainingSeconds: subj.durationMinutes * 60,
        currentIndex: 0,
        answers: Array(questions.length).fill(null),
        flagged: Array(questions.length).fill(false),
        exitCount: 0,
        cameraViolations: 0,
        logs: [
          {
            time: formatClock(new Date()),
            level: 'ok',
            message: `Ujian ${subj.name} (Kelas ${grade}) dimulai. Mapel lain dikunci.`
          }
        ],
        snapshots: []
      };
      setActiveExam(exam);
    } else {
      exam.logs.unshift({
        time: formatClock(new Date()),
        level: 'warn',
        message: 'Siswa melanjutkan sesi ujian yang sempat tertunda.'
      });
      setActiveExam(exam);
    }

    closePreExamModal();
    switchView('exam');

    // Masuk mode Fullscreen
    await window.AntiCheatGuard.enterFullscreen();

    // Render UI ujian
    el.examGradeTag.textContent = `KELAS ${grade}`;
    el.examSubjectTitle.textContent = subj.name;
    el.examStudentMeta.textContent = `${state.student.name} • NISN: ${state.student.nisn}`;

    renderExitChip(exam.exitCount);
    el.camViolationCount.textContent = exam.cameraViolations;
    renderLiveLogs(exam.logs);
    renderQuestion();
    renderQuestionNav();
    startExamTimer();

    // Mulai Pengawas Browser (3x exit limit + alarm)
    window.AntiCheatGuard.start({
      initialExitCount: exam.exitCount,
      onExitViolation: handleExitViolation,
      onAutoSubmit: handleAutoSubmitDueToExit,
      onBlockedAction: showInlineAlert
    });

    // Mulai Kamera Pengawas AI
    window.CameraProctor.startMonitoring({
      videoEl: el.examVideo,
      overlayCanvas: el.examOverlayCanvas,
      onStatus: handleCameraStatus,
      onSuspicious: handleCameraSuspicious
    });
  }

  function formatClock(date) {
    return date.toTimeString().slice(0, 8);
  }

  function formatDuration(totalSec) {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function startExamTimer() {
    if (timerInterval) clearInterval(timerInterval);
    const exam = getActiveExam();
    if (!exam) return;
    el.examTimer.textContent = formatDuration(exam.remainingSeconds);

    timerInterval = setInterval(() => {
      const current = getActiveExam();
      if (!current) {
        clearInterval(timerInterval);
        return;
      }
      current.remainingSeconds = Math.max(0, current.remainingSeconds - 1);
      el.examTimer.textContent = formatDuration(current.remainingSeconds);

      if (current.remainingSeconds % 5 === 0) {
        saveState();
      }
      if (current.remainingSeconds <= 0) {
        clearInterval(timerInterval);
        finalizeExamSubmit('TIMEOUT', 'Waktu ujian habis — jawaban disubmit otomatis.');
      }
    }, 1000);
  }

  function renderExitChip(exitCount) {
    const max = window.AntiCheatGuard.getMaxExits();
    el.examExitCount.textContent = `${exitCount} / ${max}`;
    el.examExitPill.classList.remove('safe', 'warn', 'danger');
    if (exitCount === 0) {
      el.examExitPill.classList.add('safe');
    } else if (exitCount < max) {
      el.examExitPill.classList.add('warn');
    } else {
      el.examExitPill.classList.add('danger');
    }
    el.fsStatusLabel.textContent = window.AntiCheatGuard.isFullscreen() ? 'Aktif' : 'Nonaktif';
  }

  function showInlineAlert(message) {
    el.examInlineAlertText.textContent = message;
    el.examInlineAlert.classList.remove('hidden');
    if (inlineAlertTimeout) clearTimeout(inlineAlertTimeout);
    inlineAlertTimeout = setTimeout(() => {
      el.examInlineAlert.classList.add('hidden');
    }, 4500);
  }

  function addExamLog(level, message, snapshot) {
    const exam = getActiveExam();
    if (!exam) return;
    const entry = {
      time: formatClock(new Date()),
      level,
      message
    };
    exam.logs.unshift(entry);
    if (snapshot) {
      exam.snapshots.unshift({
        time: entry.time,
        reason: message,
        subjectId: exam.subjectId,
        grade: exam.grade,
        studentName: state.student.name,
        nisn: state.student.nisn,
        dataUrl: snapshot
      });
      if (exam.snapshots.length > 15) exam.snapshots.pop();
    }
    setActiveExam(exam);
    renderLiveLogs(exam.logs);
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
    const exam = getActiveExam();
    if (!exam) return;
    exam.cameraViolations += 1;
    el.camViolationCount.textContent = exam.cameraViolations;
    setActiveExam(exam);

    window.AlarmSystem.playCameraWarningBeep();
    showInlineAlert(`📷 Deteksi Kamera (#${exam.cameraViolations}): ${event.message}`);
    addExamLog('warn', `Kamera: ${event.message}`, event.snapshot);
  }

  function handleExitViolation(info) {
    const exam = getActiveExam();
    if (!exam) return;
    exam.exitCount = info.exitCount;
    setActiveExam(exam);
    renderExitChip(info.exitCount);

    addExamLog('danger', `Keluar web (${info.exitCount}/${info.maxAllowed}): ${info.reason}`);

    // Tampilkan overlay darurat alarm
    el.alarmReasonText.textContent = info.reason;
    el.alarmExitBadge.textContent = `${info.exitCount} / ${info.maxAllowed}`;
    if (info.exitCount === info.maxAllowed) {
      el.alarmWarningNote.innerHTML =
        '<strong>PERINGATAN TERAKHIR!</strong> Ini adalah pelanggaran ke-3. Jika Anda keluar 1 kali lagi, <strong>seluruh jawaban langsung tersubmit otomatis!</strong>';
    } else {
      const sisa = info.maxAllowed - info.exitCount;
      el.alarmWarningNote.textContent = `Sisa toleransi keluar tinggal ${sisa} kali. Melebihi 3 kali keluar, ujian langsung tersubmit otomatis!`;
    }
    el.overlayAlarm.classList.remove('hidden');
  }

  function handleAutoSubmitDueToExit(info) {
    const exam = getActiveExam();
    if (!exam) return;
    exam.exitCount = info.exitCount;
    setActiveExam(exam);
    addExamLog('danger', `AUTO-SUBMIT! Pelanggaran keluar ke-${info.exitCount} (melebihi batas 3x): ${info.reason}`);
    el.overlayAlarm.classList.add('hidden');
    finalizeExamSubmit(
      'AUTO_EXIT_LIMIT',
      `Melebihi batas 3x keluar dari web ujian (keluar ke-${info.exitCount}). Jawaban disubmit otomatis!`
    );
  }

  async function handleDismissAlarm() {
    window.AlarmSystem.stopSiren();
    el.overlayAlarm.classList.add('hidden');
    window.AntiCheatGuard.setIgnoreBlurWindow(1200);
    await window.AntiCheatGuard.enterFullscreen();
    const exam = getActiveExam();
    if (exam) renderExitChip(exam.exitCount);
  }

  // ==================== QUESTION RENDERING & NAVIGATION ====================
  function renderQuestion() {
    const exam = getActiveExam();
    if (!exam) return;
    const questions = window.SAS_QUESTIONS[exam.grade][exam.subjectId] || [];
    const idx = exam.currentIndex;
    const qObj = questions[idx];
    if (!qObj) return;

    const answeredTotal = exam.answers.filter(a => a !== null).length;
    el.qNumberLabel.textContent = `Soal ${idx + 1} dari ${questions.length}`;
    el.qAnsweredCount.textContent = `Terjawab: ${answeredTotal}/${questions.length}`;
    el.questionText.textContent = qObj.q;

    const letters = ['A', 'B', 'C', 'D'];
    el.optionsContainer.innerHTML = '';
    qObj.options.forEach((optText, optIdx) => {
      const btn = document.createElement('div');
      btn.className = 'option-item' + (exam.answers[idx] === optIdx ? ' selected' : '');
      btn.innerHTML = `
        <div class="option-letter">${letters[optIdx]}</div>
        <div>${optText}</div>
      `;
      btn.addEventListener('click', () => {
        exam.answers[idx] = optIdx;
        setActiveExam(exam);
        renderQuestion();
        renderQuestionNav();
      });
      el.optionsContainer.appendChild(btn);
    });

    el.btnPrevQ.disabled = idx === 0;
    el.btnNextQ.textContent = idx === questions.length - 1 ? 'Cek Soal Terakhir ✓' : 'Selanjutnya →';
    el.btnFlagQ.textContent = exam.flagged[idx] ? '🚩 Hapus Tanda Ragu' : '🚩 Tandai Ragu';
  }

  function renderQuestionNav() {
    const exam = getActiveExam();
    if (!exam) return;
    const questions = window.SAS_QUESTIONS[exam.grade][exam.subjectId] || [];
    el.questionNavGrid.innerHTML = '';

    questions.forEach((_, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'q-nav-btn';
      if (exam.answers[i] !== null) btn.classList.add('answered');
      if (exam.flagged[i]) btn.classList.add('flagged');
      if (i === exam.currentIndex) btn.classList.add('current');
      btn.textContent = i + 1;
      btn.addEventListener('click', () => {
        exam.currentIndex = i;
        setActiveExam(exam);
        renderQuestion();
        renderQuestionNav();
      });
      el.questionNavGrid.appendChild(btn);
    });
  }

  function finalizeExamSubmit(submitMode, reasonText) {
    const exam = getActiveExam();
    if (!exam) return;

    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }

    // Hentikan pengawasan & kamera, tapi untuk auto-submit biarkan burst alarm selesai alami
    if (submitMode === 'AUTO_EXIT_LIMIT') {
      window.AntiCheatGuard.stop({ keepAlarm: true });
    } else {
      window.AntiCheatGuard.stop();
    }
    window.CameraProctor.stopMonitoring();
    window.CameraProctor.stopStream();
    window.AntiCheatGuard.exitFullscreenSafe();

    const questions = window.SAS_QUESTIONS[exam.grade][exam.subjectId] || [];
    let correctCount = 0;
    questions.forEach((q, idx) => {
      if (exam.answers[idx] === q.answer) correctCount++;
    });

    const score = questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;
    const subj = getSubjectById(exam.subjectId);

    const report = {
      id: `${exam.grade}_${exam.subjectId}_${Date.now()}`,
      submittedAt: new Date().toISOString(),
      studentName: state.student.name,
      nisn: state.student.nisn,
      grade: exam.grade,
      subjectId: exam.subjectId,
      subjectName: subj.name,
      score,
      correctCount,
      totalQuestions: questions.length,
      submitMode, // 'MANUAL' | 'TIMEOUT' | 'AUTO_EXIT_LIMIT'
      submitLabel:
        submitMode === 'AUTO_EXIT_LIMIT'
          ? 'AUTO-SUBMIT (Melebihi 3x Keluar)'
          : submitMode === 'TIMEOUT'
          ? 'Auto-Submit (Waktu Habis)'
          : 'Submit Normal oleh Siswa',
      reasonText,
      exitCount: exam.exitCount,
      cameraViolations: exam.cameraViolations,
      cameraSimulated: window.CameraProctor.isSimulated(),
      logs: exam.logs,
      snapshots: exam.snapshots || []
    };

    // Simpan hasil & hapus ujian aktif (sehingga kunci mapel lain terbuka!)
    state.results = state.results.filter(
      r => !(r.nisn === report.nisn && r.grade === report.grade && r.subjectId === report.subjectId)
    );
    state.results.unshift(report);
    setActiveExam(null);

    showResultView(report);
  }

  function showResultView(report) {
    switchView('result');

    el.resultStatusBanner.classList.remove('success', 'auto-danger');
    if (report.submitMode === 'AUTO_EXIT_LIMIT') {
      el.resultStatusBanner.classList.add('auto-danger');
      el.resultIcon.textContent = '🚨';
      el.resultHeading.textContent = 'Ujian Dihentikan & Otomatis Tersubmit!';
      el.resultSubheading.textContent = report.reasonText;
    } else {
      el.resultStatusBanner.classList.add('success');
      el.resultIcon.textContent = '✅';
      el.resultHeading.textContent = 'Ujian Berhasil Disubmit!';
      el.resultSubheading.textContent = 'Kunci mata pelajaran lainnya kini terbuka. Anda dapat memilih ujian berikutnya.';
    }

    el.resultScore.textContent = report.score;
    el.resultCorrectDetail.textContent = `${report.correctCount} dari ${report.totalQuestions} soal benar`;
    el.resStudent.textContent = `${report.studentName} (${report.nisn})`;
    el.resSubject.textContent = `Kelas ${report.grade} • ${report.subjectName}`;
    el.resSubmitType.textContent = report.submitLabel;
    el.resExitCount.textContent = `${report.exitCount} / 3`;
    el.resCamCount.textContent = `${report.cameraViolations} kali` + (report.cameraSimulated ? ' (Simulasi)' : '');

    el.resultLogsList.innerHTML = '';
    (report.logs || []).forEach(l => {
      const div = document.createElement('div');
      div.className = 'result-log-item';
      div.textContent = `[${l.time}] ${l.message}`;
      el.resultLogsList.appendChild(div);
    });
  }

  // ==================== PROCTOR PANEL & CSV EXPORT ====================
  function renderProctorScheduleControls() {
    const sched = state.schedule || defaultSchedule();
    el.proctorScheduleMode.value = sched.mode || 'manual';
    el.proctorActiveDay.value = String(sched.activeDay || 1);
    el.proctorAllowMakeup.checked = Boolean(sched.allowMakeup);
    el.proctorManualDayWrap.style.display = sched.mode === 'calendar' ? 'none' : 'flex';

    el.proctorSubjectDayGrid.innerHTML = '';
    window.SAS_SUBJECTS.forEach(subj => {
      const currentDay = getSubjectDay(subj.id);
      const item = document.createElement('div');
      item.className = 'subject-day-item';
      const optionsHtml = (window.SAS_DAYS || []).map(d =>
        `<option value="${d.day}" ${d.day === currentDay ? 'selected' : ''}>${d.shortLabel} (H${d.day})</option>`
      ).join('');
      item.innerHTML = `
        <span>${subj.icon} <strong>${subj.shortName}</strong></span>
        <select data-subject-day="${subj.id}">${optionsHtml}</select>
      `;
      el.proctorSubjectDayGrid.appendChild(item);
    });
  }

  function renderProctorPanel() {
    renderProctorScheduleControls();
    const gradeFilter = el.proctorGradeFilter.value;
    const rows = state.results.filter(r => gradeFilter === 'all' || r.grade === gradeFilter);

    el.proctorTableBody.innerHTML = '';
    if (rows.length === 0) {
      el.proctorTableBody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:#64748b;">Belum ada data hasil ujian yang tersubmit.</td></tr>`;
    } else {
      rows.forEach(r => {
        const tr = document.createElement('tr');
        const dt = new Date(r.submittedAt).toLocaleString('id-ID');
        tr.innerHTML = `
          <td>${dt}</td>
          <td><strong>${r.studentName}</strong><br><small>${r.nisn}</small></td>
          <td>Kelas ${r.grade}</td>
          <td>${r.subjectName}</td>
          <td><strong>${r.score}</strong> (${r.correctCount}/${r.totalQuestions})</td>
          <td>${r.exitCount} / 3</td>
          <td>${r.cameraViolations}x</td>
          <td>${r.submitLabel}</td>
        `;
        el.proctorTableBody.appendChild(tr);
      });
    }

    // Render evidence snapshots
    const allSnaps = [];
    rows.forEach(r => {
      (r.snapshots || []).forEach(s => {
        allSnaps.push(Object.assign({}, s, { subjectName: r.subjectName }));
      });
    });

    el.proctorEvidenceGrid.innerHTML = '';
    if (allSnaps.length === 0) {
      el.proctorEvidenceGrid.innerHTML = '<p class="muted">Belum ada tangkapan pelanggaran kamera.</p>';
    } else {
      allSnaps.slice(0, 12).forEach(snap => {
        const card = document.createElement('div');
        card.className = 'evidence-card';
        card.innerHTML = `
          <img src="${snap.dataUrl}" alt="Bukti Kamera" />
          <div class="ev-body">
            <strong>${snap.studentName} (Kls ${snap.grade})</strong>
            <div>${snap.subjectName} • ${snap.time}</div>
            <div style="color:#b91c1c;margin-top:3px;">${snap.reason}</div>
          </div>
        `;
        el.proctorEvidenceGrid.appendChild(card);
      });
    }
  }

  function exportProctorCsv() {
    if (state.results.length === 0) {
      alert('Belum ada hasil ujian untuk diekspor.');
      return;
    }
    const headers = ['Waktu Submit', 'Nama Siswa', 'NISN', 'Kelas', 'Mata Pelajaran', 'Nilai', 'Benar', 'Total Soal', 'Keluar Web', 'Deteksi Kamera', 'Status Submit'];
    const lines = [headers.join(',')];
    state.results.forEach(r => {
      const vals = [
        `"${new Date(r.submittedAt).toLocaleString('id-ID')}"`,
        `"${r.studentName.replace(/"/g, '""')}"`,
        `"${r.nisn}"`,
        `"Kelas ${r.grade}"`,
        `"${r.subjectName}"`,
        r.score,
        r.correctCount,
        r.totalQuestions,
        r.exitCount,
        r.cameraViolations,
        `"${r.submitLabel}"`
      ];
      lines.push(vals.join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laporan-sas-smp-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ==================== EVENT LISTENERS ====================
  el.loginForm.addEventListener('submit', e => {
    e.preventDefault();
    const name = el.inputName.value.trim();
    const nisn = el.inputNisn.value.trim();
    const gradeInput = document.querySelector('input[name="grade"]:checked');
    if (!name || !nisn || !gradeInput) return;

    state.student = { name, nisn, grade: gradeInput.value };
    saveState();
    renderDashboard();
  });

  el.btnLogout.addEventListener('click', () => {
    const active = getActiveExam();
    if (active) {
      const ok = confirm('Anda masih memiliki ujian aktif yang terkunci. Ganti akun tetap menyimpan progres ujian aktif tersebut. Lanjutkan?');
      if (!ok) return;
    }
    state.student = null;
    saveState();
    updateHeaderStudentPill();
    switchView('login');
  });

  el.subjectsGrid.addEventListener('click', e => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const subjectId = btn.dataset.id;

    if (action === 'start' || action === 'resume') {
      openPreExamModal(subjectId);
    } else if (action === 'view-result') {
      const completedMap = getStudentCompletedMap();
      if (completedMap[subjectId]) {
        showResultView(completedMap[subjectId]);
      }
    }
  });

  el.btnResumeActive.addEventListener('click', () => {
    const active = getActiveExam();
    if (active) openPreExamModal(active.subjectId);
  });

  el.btnClosePreexam.addEventListener('click', closePreExamModal);
  el.btnEnableCam.addEventListener('click', handleEnableCameraClick);
  el.btnUseSimCam.addEventListener('click', handleSimulationCameraClick);
  el.btnTestAlarm.addEventListener('click', () => window.AlarmSystem.testAlarm());

  el.btnStartExamConfirmed.addEventListener('click', () => {
    if (preExamTargetSubjectId) {
      beginOrResumeExam(preExamTargetSubjectId);
    }
  });

  el.btnPrevQ.addEventListener('click', () => {
    const exam = getActiveExam();
    if (!exam || exam.currentIndex <= 0) return;
    exam.currentIndex -= 1;
    setActiveExam(exam);
    renderQuestion();
    renderQuestionNav();
  });

  el.btnNextQ.addEventListener('click', () => {
    const exam = getActiveExam();
    if (!exam) return;
    const questions = window.SAS_QUESTIONS[exam.grade][exam.subjectId] || [];
    if (exam.currentIndex < questions.length - 1) {
      exam.currentIndex += 1;
      setActiveExam(exam);
      renderQuestion();
      renderQuestionNav();
    } else {
      showInlineAlert('Anda sudah berada di soal terakhir. Klik "Selesai & Submit" jika sudah yakin.');
    }
  });

  el.btnFlagQ.addEventListener('click', () => {
    const exam = getActiveExam();
    if (!exam) return;
    exam.flagged[exam.currentIndex] = !exam.flagged[exam.currentIndex];
    setActiveExam(exam);
    renderQuestion();
    renderQuestionNav();
  });

  el.btnFinishExam.addEventListener('click', () => {
    const exam = getActiveExam();
    if (!exam) return;
    const unanswered = exam.answers.filter(a => a === null).length;
    window.AntiCheatGuard.setIgnoreBlurWindow(1500);
    const msg = unanswered > 0
      ? `Masih ada ${unanswered} soal belum terjawab. Yakin ingin mengakhiri & submit ujian sekarang?`
      : 'Semua soal sudah terjawab. Submit ujian ini dan buka kunci mata pelajaran berikutnya?';
    if (confirm(msg)) {
      finalizeExamSubmit('MANUAL', 'Disubmit oleh siswa secara normal.');
    }
  });

  el.btnDismissAlarm.addEventListener('click', handleDismissAlarm);

  el.btnBackDashboard.addEventListener('click', () => {
    renderDashboard();
  });

  // Proctor panel events
  function openProctorModal() {
    el.modalProctor.classList.remove('hidden');
    if (proctorUnlocked) {
      el.proctorPinBox.classList.add('hidden');
      el.proctorContent.classList.remove('hidden');
      renderProctorPanel();
    } else {
      el.proctorPinBox.classList.remove('hidden');
      el.proctorContent.classList.add('hidden');
      el.pinError.classList.add('hidden');
      el.inputProctorPin.value = '';
    }
  }

  el.btnOpenProctor.addEventListener('click', openProctorModal);
  el.btnOpenScheduleProctor.addEventListener('click', openProctorModal);

  el.proctorScheduleMode.addEventListener('change', () => {
    state.schedule.mode = el.proctorScheduleMode.value;
    saveState();
    renderProctorScheduleControls();
    if (state.student) renderDashboard();
  });

  el.proctorActiveDay.addEventListener('change', () => {
    state.schedule.activeDay = Number(el.proctorActiveDay.value);
    saveState();
    if (state.student) renderDashboard();
  });

  el.proctorAllowMakeup.addEventListener('change', () => {
    state.schedule.allowMakeup = el.proctorAllowMakeup.checked;
    saveState();
    if (state.student) renderDashboard();
  });

  el.proctorSubjectDayGrid.addEventListener('change', e => {
    const sel = e.target.closest('select[data-subject-day]');
    if (!sel) return;
    const subjId = sel.dataset.subjectDay;
    state.schedule.subjectDays[subjId] = Number(sel.value);
    saveState();
    if (state.student) renderDashboard();
  });

  el.btnResetSchedule.addEventListener('click', () => {
    state.schedule = defaultSchedule();
    saveState();
    renderProctorScheduleControls();
    if (state.student) renderDashboard();
  });

  el.btnCloseProctor.addEventListener('click', () => {
    el.modalProctor.classList.add('hidden');
  });

  el.btnVerifyPin.addEventListener('click', () => {
    if (el.inputProctorPin.value.trim() === PROCTOR_PIN) {
      proctorUnlocked = true;
      el.proctorPinBox.classList.add('hidden');
      el.proctorContent.classList.remove('hidden');
      renderProctorPanel();
    } else {
      el.pinError.classList.remove('hidden');
    }
  });

  el.proctorGradeFilter.addEventListener('change', renderProctorPanel);
  el.btnExportCsv.addEventListener('click', exportProctorCsv);

  el.btnResetAllData.addEventListener('click', () => {
    if (confirm('Hapus seluruh data progres ujian dan riwayat hasil di browser ini?')) {
      localStorage.removeItem(STORAGE_KEY);
      state = defaultState();
      renderProctorPanel();
      updateHeaderStudentPill();
      switchView('login');
      el.modalProctor.classList.add('hidden');
    }
  });

  // Expose init function to be called ONLY after paid subscription check passes in billing.js
  window.SASAppInit = function () {
    if (state.student) {
      renderDashboard();
    } else {
      switchView('login');
    }
  };
})();
