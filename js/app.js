/**
 * Aplikasi Utama SAS SMP Anti-Curang — Mode Akun Sekolah (Pegangan Sekolah & Siswa).
 * Mengatur:
 * - Sinkronisasi profil sekolah, jadwal ujian (tanggal tertentu / hari 1-6), dan bank soal dari server sekolah
 * - Identitas siswa & kelas (7, 8, 9) + kode ruang opsional
 * - Penguncian mapel: hanya 1 ujian dapat aktif/dikerjakan, mapel lain terkunci hingga ujian aktif tersubmit
 * - Integrasi Kamera Anti-Curang, Alarm Keluar Web, Batas Keluar -> Auto-Submit
 * - Pengiriman & penyimpanan jawaban siswa secara mandiri ke database server sekolah
 */
(function () {
  const STORAGE_KEY = 'sas_smp_anticheat_state_v2';
  const PENDING_SYNC_KEY = 'sas_smp_pending_sync_v1';

  let state = loadState();
  let schoolContext = null;
  let serverCompletedMap = {};
  let preExamLoadedPayload = null;
  let lastFailedSyncPayload = null;

  let timerInterval = null;
  let preExamTargetSubjectId = null;
  let inlineAlertTimeout = null;

  // DOM References
  const el = {
    globalHeader: document.getElementById('global-header'),
    headerSchoolName: document.getElementById('header-school-name'),
    headerSchoolSubtitle: document.getElementById('header-school-subtitle'),
    studentPill: document.getElementById('student-pill'),
    studentPillText: document.getElementById('student-pill-text'),
    btnLogout: document.getElementById('btn-logout'),

    viewLogin: document.getElementById('view-login'),
    viewDashboard: document.getElementById('view-dashboard'),
    viewExam: document.getElementById('view-exam'),
    viewResult: document.getElementById('view-result'),
    viewSchoolAdmin: document.getElementById('view-school-admin'),

    loginSchoolBadge: document.getElementById('login-school-badge'),
    loginSchoolHeading: document.getElementById('login-school-heading'),
    btnLoginTeacherPortal: document.getElementById('btn-login-teacher-portal'),
    loginForm: document.getElementById('login-form'),
    inputName: document.getElementById('input-name'),
    inputNisn: document.getElementById('input-nisn'),
    inputAccessCodeWrap: document.getElementById('input-access-code-wrap'),
    inputAccessCode: document.getElementById('input-access-code'),
    loginErrorMsg: document.getElementById('login-error-msg'),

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
    resServerSyncBox: document.getElementById('res-server-sync-box'),
    resServerSyncText: document.getElementById('res-server-sync-text'),
    btnRetrySyncResult: document.getElementById('btn-retry-sync-result'),
    resultLogsList: document.getElementById('result-logs-list'),
    btnBackDashboard: document.getElementById('btn-back-dashboard'),

    btnOpenProctor: document.getElementById('btn-open-proctor')
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function defaultState() {
    return {
      student: null, // { name, nisn, grade, accessCode }
      activeExamsByStudent: {},
      localResultsFallback: []
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      return Object.assign(defaultState(), JSON.parse(raw));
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

  function getSubjects() {
    if (schoolContext && schoolContext.schedule && Array.isArray(schoolContext.schedule.subjects)) {
      return schoolContext.schedule.subjects.filter(s => s.enabled !== false);
    }
    return window.SAS_SUBJECTS || [];
  }

  function getSubjectById(subjectId) {
    const list = (schoolContext && schoolContext.schedule && schoolContext.schedule.subjects) || window.SAS_SUBJECTS || [];
    return list.find(s => s.id === subjectId);
  }

  function getDayInfo(dayNum) {
    return (window.SAS_DAYS || []).find(d => d.day === Number(dayNum)) || {
      day: Number(dayNum),
      label: `Hari ${dayNum}`,
      shortLabel: `Hari ${dayNum}`
    };
  }

  function getTodayDateStr() {
    if (schoolContext && schoolContext.serverWibDate) return schoolContext.serverWibDate;
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function formatDateId(dateStr) {
    if (!dateStr || dateStr.length !== 10) return dateStr || '-';
    try {
      const [y, m, d] = dateStr.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return dt.toLocaleDateString('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC'
      });
    } catch (e) {
      return dateStr;
    }
  }

  function getScheduleObj() {
    return (schoolContext && schoolContext.schedule) || {
      mode: 'manual',
      activeDay: 1,
      allowMakeup: false,
      subjectDays: {},
      dateSchedules: {}
    };
  }

  function getEffectiveActiveDay() {
    const sched = getScheduleObj();
    if (sched.mode === 'calendar') {
      return new Date().getDay();
    }
    return Number(sched.activeDay || 1);
  }

  function getSubjectDay(subjectId) {
    const sched = getScheduleObj();
    if (sched.subjectDays && sched.subjectDays[subjectId]) {
      return Number(sched.subjectDays[subjectId]);
    }
    const subj = getSubjectById(subjectId);
    return subj ? Number(subj.defaultDay || 1) : 1;
  }

  function getSubjectScheduleAccess(subjectId) {
    const sched = getScheduleObj();
    const allowMakeup = Boolean(sched.allowMakeup);

    if (sched.mode === 'by_date') {
      const todayStr = getTodayDateStr();
      const dateSchedules = sched.dateSchedules || {};
      const todayList = dateSchedules[todayStr] || [];
      if (todayList.includes(subjectId)) {
        return { allowed: true, relation: 'today', reason: '', dateStr: todayStr };
      }
      const pastDates = Object.keys(dateSchedules).filter(d => d < todayStr && (dateSchedules[d] || []).includes(subjectId)).sort();
      if (pastDates.length > 0 && allowMakeup) {
        return { allowed: true, relation: 'makeup', reason: '', dateStr: pastDates[pastDates.length - 1] };
      }
      const futureDates = Object.keys(dateSchedules).filter(d => d > todayStr && (dateSchedules[d] || []).includes(subjectId)).sort();
      if (futureDates.length > 0) {
        return {
          allowed: false,
          relation: 'future',
          dateStr: futureDates[0],
          reason: `Jadwal: ${formatDateId(futureDates[0])}`
        };
      }
      if (pastDates.length > 0) {
        return {
          allowed: false,
          relation: 'past',
          dateStr: pastDates[pastDates.length - 1],
          reason: `Jadwal ${formatDateId(pastDates[pastDates.length - 1])} sudah lewat`
        };
      }
      return {
        allowed: false,
        relation: 'unscheduled',
        dateStr: '',
        reason: 'Belum dijadwalkan sekolah'
      };
    }

    const activeDay = getEffectiveActiveDay();
    const subjDay = getSubjectDay(subjectId);
    const dayInfo = getDayInfo(subjDay);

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
        reason: `Jadwal ${dayInfo.shortLabel} sudah lewat (Hubungi pengawas)`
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

  function applySchoolBranding() {
    if (!schoolContext || !schoolContext.profile) return;
    const p = schoolContext.profile;
    el.headerSchoolName.textContent = p.schoolName || 'SAS SMP Anti-Curang';
    const teacherPart = p.teacherName ? ` • Guru: ${p.teacherName}` : '';
    el.headerSchoolSubtitle.textContent = `Akun Sekolah${teacherPart} • Ujian Anti-Curang Kelas 7, 8 & 9`;
    el.loginSchoolBadge.textContent = `🏫 AKUN SEKOLAH: ${String(p.schoolName || '').toUpperCase()}`;
    el.loginSchoolHeading.textContent = `Portal Ujian Anti-Curang — ${p.schoolName}`;
    el.inputAccessCodeWrap.classList.toggle('hidden', !p.hasAccessCode);
    el.inputAccessCode.required = Boolean(p.hasAccessCode);
  }

  async function refreshBootstrap() {
    const res = await fetch('/api/school/bootstrap', { credentials: 'same-origin' });
    if (!res.ok) throw new Error('Gagal memuat konfigurasi akun sekolah.');
    schoolContext = await res.json();
    if (schoolContext.schedule && Array.isArray(schoolContext.schedule.subjects)) {
      window.SAS_SUBJECTS = schoolContext.schedule.subjects;
    }
    applySchoolBranding();
    if (window.SchoolAdmin) {
      window.SchoolAdmin.updateContext(schoolContext);
    }
  }

  async function syncStudentHistory() {
    serverCompletedMap = {};
    if (!state.student) return;
    try {
      const url = `/api/school/student-history?nisn=${encodeURIComponent(state.student.nisn)}&grade=${encodeURIComponent(state.student.grade)}`;
      const res = await fetch(url, { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        (data.results || []).forEach(r => {
          serverCompletedMap[r.subjectId] = r;
        });
      }
    } catch (e) {}

    // Gabungkan fallback lokal jika ada yang belum terkirim
    (state.localResultsFallback || []).forEach(r => {
      if (r.nisn === state.student.nisn && r.grade === state.student.grade && !serverCompletedMap[r.subjectId]) {
        serverCompletedMap[r.subjectId] = r;
      }
    });
  }

  function switchView(viewName) {
    [el.viewLogin, el.viewDashboard, el.viewExam, el.viewResult, el.viewSchoolAdmin].forEach(v => {
      if (v) v.classList.remove('active');
    });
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

  function buildSubjectCard(subj, grade, scheduleLabel) {
    const completedMap = serverCompletedMap;
    const activeExam = getActiveExam();
    const result = completedMap[subj.id];
    const isCurrentActive = activeExam && activeExam.subjectId === subj.id;
    const schedAccess = getSubjectScheduleAccess(subj.id);
    const isLockedByOtherActive = Boolean(activeExam && !isCurrentActive && !result);
    const qCounts = (schoolContext && schoolContext.questionCounts && schoolContext.questionCounts[grade]) || {};
    const qCount = Number(qCounts[subj.id] || 0);

    let statusClass = 'status-available';
    let badgeClass = 'badge-available';
    let badgeText = schedAccess.relation === 'makeup' ? 'Tersedia (Susulan)' : 'Tersedia Hari Ini';
    let actionHtml = `<button class="btn btn-primary btn-block" data-action="start" data-id="${escapeHtml(subj.id)}">Pilih &amp; Kerjakan Ujian →</button>`;

    if (result) {
      statusClass = 'status-done';
      badgeClass = 'badge-done';
      badgeText = `Selesai • Nilai ${result.score}`;
      actionHtml = `<button class="btn btn-outline btn-block" data-action="view-result" data-id="${escapeHtml(subj.id)}">✅ Lihat Hasil &amp; Log</button>`;
    } else if (isCurrentActive) {
      statusClass = 'status-active';
      badgeClass = 'badge-active';
      badgeText = 'Sedang Dikerjakan';
      actionHtml = `<button class="btn btn-warning btn-block" data-action="resume" data-id="${escapeHtml(subj.id)}">▶ Lanjutkan Ujian Aktif</button>`;
    } else if (!schedAccess.allowed) {
      statusClass = 'status-locked';
      badgeClass = 'badge-locked';
      badgeText = '🔒 Belum Bisa Diakses';
      actionHtml = `<button class="btn btn-secondary btn-block" disabled title="${escapeHtml(schedAccess.reason)}">🔒 ${escapeHtml(schedAccess.reason)}</button>`;
    } else if (qCount === 0) {
      statusClass = 'status-locked';
      badgeClass = 'badge-locked';
      badgeText = '⏳ Soal Belum Siap';
      actionHtml = `<button class="btn btn-secondary btn-block" disabled>⏳ Soal belum diisi guru</button>`;
    } else if (isLockedByOtherActive) {
      const activeSubj = getSubjectById(activeExam.subjectId);
      statusClass = 'status-locked';
      badgeClass = 'badge-locked';
      badgeText = '🔒 Terkunci';
      actionHtml = `<button class="btn btn-secondary btn-block" disabled>🔒 Terkunci (Selesaikan ${escapeHtml(activeSubj ? activeSubj.shortName : 'Ujian Aktif')})</button>`;
    }

    const card = document.createElement('div');
    card.className = `subject-card ${statusClass}`;
    card.innerHTML = `
      <div>
        <div class="subject-card-top">
          <div class="subject-icon" style="background:${escapeHtml(subj.color || '#2563eb')}">${escapeHtml(subj.icon || '📘')}</div>
          <span class="status-badge ${badgeClass}">${badgeText}</span>
        </div>
        <div class="subject-info" style="margin-top:12px;">
          <h4>${escapeHtml(subj.name)}</h4>
          <p class="muted">${escapeHtml(subj.description || '')}</p>
          <p class="subject-meta-line">Kelas ${escapeHtml(grade)} • ${escapeHtml(scheduleLabel)} • ${qCount} Soal • ${Number(subj.durationMinutes || 45)} Menit</p>
        </div>
      </div>
      <div>${actionHtml}</div>
    `;
    return card;
  }

  // ==================== DASHBOARD & SEQUENTIAL LOCKING ====================
  async function renderDashboard() {
    if (!state.student) {
      switchView('login');
      return;
    }

    try {
      await refreshBootstrap();
    } catch (e) {}
    await syncStudentHistory();

    updateHeaderStudentPill();
    switchView('dashboard');

    const grade = state.student.grade;
    const subjects = getSubjects();
    const activeExam = getActiveExam();
    const completedList = Object.values(serverCompletedMap);

    const schoolLabel = (schoolContext && schoolContext.profile && schoolContext.profile.schoolName) || 'SAS SMP';
    el.dashGradeBadge.textContent = `${schoolLabel} • KELAS ${grade}`;
    el.dashWelcome.textContent = `Selamat Datang, ${state.student.name}`;
    el.statCompleted.textContent = `${completedList.length} / ${subjects.length}`;

    if (completedList.length > 0) {
      const avg = Math.round(completedList.reduce((sum, r) => sum + Number(r.score || 0), 0) / completedList.length);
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

    const sched = getScheduleObj();
    el.subjectsGrid.innerHTML = '';

    if (sched.mode === 'by_date') {
      const todayStr = getTodayDateStr();
      const dateSchedules = sched.dateSchedules || {};
      const todayIds = dateSchedules[todayStr] || [];
      const todaySubjs = subjects.filter(s => todayIds.includes(s.id));
      const todayNames = todaySubjs.map(s => s.shortName).join(', ');

      el.scheduleBannerTitle.textContent = `📅 Jadwal Ujian Hari Ini: ${formatDateId(todayStr)}`;
      el.scheduleBannerDesc.textContent = todaySubjs.length > 0
        ? `Mata pelajaran yang dibuka hari ini: ${todayNames}. Pelajaran di tanggal lain terkunci otomatis.`
        : 'Belum ada mata pelajaran yang dijadwalkan sekolah untuk tanggal hari ini.';

      // Kelompokkan berdasarkan tanggal terjadwal + mapel belum terjadwal
      const dates = Object.keys(dateSchedules).sort();
      const scheduledSet = new Set();

      dates.forEach(dStr => {
        const ids = dateSchedules[dStr] || [];
        const list = subjects.filter(s => ids.includes(s.id));
        if (list.length === 0) return;
        list.forEach(s => scheduledSet.add(s.id));

        const isToday = dStr === todayStr;
        const isFuture = dStr > todayStr;
        const daySection = document.createElement('div');
        daySection.className = `day-section ${isToday ? 'day-current' : isFuture ? 'day-future' : 'day-past'}`;

        let pillClass = 'future';
        let pillText = '🔒 Belum Jadwalnya';
        if (isToday) {
          pillClass = 'today';
          pillText = '✅ Jadwal Hari Ini — Terbuka';
        } else if (!isFuture) {
          pillClass = 'past';
          pillText = sched.allowMakeup ? '⏳ Susulan Terbuka' : '🔒 Jadwal Sudah Lewat';
        }

        daySection.innerHTML = `
          <div class="day-section-header">
            <h4>📆 ${escapeHtml(formatDateId(dStr))}</h4>
            <span class="day-pill ${pillClass}">${pillText}</span>
          </div>
          <div class="subjects-grid"></div>
        `;
        const innerGrid = daySection.querySelector('.subjects-grid');
        list.forEach(subj => innerGrid.appendChild(buildSubjectCard(subj, grade, formatDateId(dStr))));
        el.subjectsGrid.appendChild(daySection);
      });

      const unscheduled = subjects.filter(s => !scheduledSet.has(s.id));
      if (unscheduled.length > 0) {
        const sec = document.createElement('div');
        sec.className = 'day-section day-future';
        sec.innerHTML = `
          <div class="day-section-header">
            <h4>📋 Mata Pelajaran Belum Dijadwalkan</h4>
            <span class="day-pill future">🔒 Menunggu Jadwal Guru</span>
          </div>
          <div class="subjects-grid"></div>
        `;
        const innerGrid = sec.querySelector('.subjects-grid');
        unscheduled.forEach(subj => innerGrid.appendChild(buildSubjectCard(subj, grade, 'Belum dijadwalkan')));
        el.subjectsGrid.appendChild(sec);
      }
      return;
    }

    // Mode manual atau calendar (Hari 1 s.d. Hari 6)
    const activeDay = getEffectiveActiveDay();
    const activeDayInfo = getDayInfo(activeDay);
    const todaySubjects = subjects.filter(s => getSubjectDay(s.id) === activeDay);
    const todayNames = todaySubjects.map(s => s.shortName).join(' & ');

    if (activeDay === 0) {
      el.scheduleBannerTitle.textContent = '📅 Jadwal SAS Aktif: Hari Minggu (Libur Ujian)';
      el.scheduleBannerDesc.textContent = 'Tidak ada ujian yang dijadwalkan hari ini. Semua mata pelajaran terkunci.';
    } else {
      el.scheduleBannerTitle.textContent = `📅 Jadwal SAS Aktif: ${activeDayInfo.label} (${todayNames || 'Tidak ada mapel'})`;
      el.scheduleBannerDesc.textContent = `Pada ${activeDayInfo.shortLabel}, hanya mata pelajaran jadwal hari ini yang dapat dikerjakan. Pelajaran hari berikutnya terkunci.`;
    }

    (window.SAS_DAYS || []).forEach(dayObj => {
      const daySubjects = subjects.filter(s => getSubjectDay(s.id) === dayObj.day);
      if (daySubjects.length === 0) return;

      const isToday = dayObj.day === activeDay;
      const isFuture = activeDay === 0 || dayObj.day > activeDay;
      const isPast = activeDay > 0 && dayObj.day < activeDay;

      const daySection = document.createElement('div');
      daySection.className = `day-section ${isToday ? 'day-current' : isFuture ? 'day-future' : 'day-past'}`;

      let dayPillClass = 'future';
      let dayPillText = '🔒 Belum Jadwalnya — Terkunci';
      if (isToday) {
        dayPillClass = 'today';
        dayPillText = '✅ Jadwal Hari Ini — Terbuka';
      } else if (isPast) {
        dayPillClass = 'past';
        dayPillText = sched.allowMakeup ? '⏳ Hari Sebelumnya (Susulan Terbuka)' : '🔒 Jadwal Sudah Lewat';
      }

      daySection.innerHTML = `
        <div class="day-section-header">
          <h4>📅 ${escapeHtml(dayObj.label)}</h4>
          <span class="day-pill ${dayPillClass}">${dayPillText}</span>
        </div>
        <div class="subjects-grid"></div>
      `;
      const innerGrid = daySection.querySelector('.subjects-grid');
      daySubjects.forEach(subj => innerGrid.appendChild(buildSubjectCard(subj, grade, `Jadwal: ${dayObj.shortLabel}`)));
      el.subjectsGrid.appendChild(daySection);
    });
  }

  // ==================== PRE-EXAM CAMERA & RULES MODAL ====================
  async function openPreExamModal(subjectId) {
    const activeExam = getActiveExam();
    if (activeExam && activeExam.subjectId !== subjectId) {
      alert('Anda masih memiliki ujian aktif yang belum disubmit. Selesaikan ujian pertama terlebih dahulu!');
      return;
    }

    const grade = state.student.grade;
    const subj = getSubjectById(subjectId);
    if (!subj) return;

    preExamLoadedPayload = null;
    if (activeExam && activeExam.subjectId === subjectId && Array.isArray(activeExam.questions) && activeExam.questions.length > 0) {
      preExamLoadedPayload = {
        subject: subj,
        maxExits: activeExam.maxExits || (schoolContext && schoolContext.profile && schoolContext.profile.maxExits) || 3,
        questions: activeExam.questions
      };
    } else {
      try {
        const url = `/api/school/student-exam?grade=${encodeURIComponent(grade)}&subjectId=${encodeURIComponent(subjectId)}&nisn=${encodeURIComponent(state.student.nisn)}&accessCode=${encodeURIComponent(state.student.accessCode || '')}&clientDate=${encodeURIComponent(getTodayDateStr())}`;
        const res = await fetch(url, { credentials: 'same-origin' });
        const data = await res.json();
        if (!res.ok) {
          alert(data.error || 'Gagal memuat soal ujian dari server sekolah.');
          return;
        }
        preExamLoadedPayload = data;
      } catch (err) {
        alert('Tidak dapat terhubung ke server sekolah untuk mengambil soal ujian.');
        return;
      }
    }

    preExamTargetSubjectId = subjectId;
    const qLen = (preExamLoadedPayload.questions || []).length;
    el.preGradeBadge.textContent = `SMP KELAS ${grade}`;
    el.preSubjectName.textContent = subj.name;
    el.preSubjectMeta.textContent = `${qLen} Soal Pilihan Ganda • Durasi ${subj.durationMinutes} Menit`;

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
    const payload = preExamLoadedPayload;
    if (!payload || !payload.questions || payload.questions.length === 0) {
      alert('Soal tidak tersedia.');
      return;
    }
    const subj = payload.subject || getSubjectById(subjectId);
    const questions = payload.questions;
    const maxExits = Number(payload.maxExits || 3);

    window.AlarmSystem.unlock();

    let exam = getActiveExam();
    if (!exam || exam.subjectId !== subjectId) {
      exam = {
        subjectId,
        grade,
        maxExits,
        questions,
        startedAt: new Date().toISOString(),
        remainingSeconds: Number(subj.durationMinutes || 45) * 60,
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
      exam.maxExits = maxExits;
      exam.logs.unshift({
        time: formatClock(new Date()),
        level: 'warn',
        message: 'Siswa melanjutkan sesi ujian yang sempat tertunda.'
      });
      setActiveExam(exam);
    }

    closePreExamModal();
    switchView('exam');

    await window.AntiCheatGuard.enterFullscreen();

    el.examGradeTag.textContent = `KELAS ${grade}`;
    el.examSubjectTitle.textContent = subj.name;
    el.examStudentMeta.textContent = `${state.student.name} • NISN: ${state.student.nisn}`;

    renderExitChip(exam.exitCount, maxExits);
    el.camViolationCount.textContent = exam.cameraViolations;
    renderLiveLogs(exam.logs);
    renderQuestion();
    renderQuestionNav();
    startExamTimer();

    window.AntiCheatGuard.start({
      initialExitCount: exam.exitCount,
      maxAllowedExits: maxExits,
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

  function renderExitChip(exitCount, maxOverride) {
    const max = maxOverride || window.AntiCheatGuard.getMaxExits();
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
    renderExitChip(info.exitCount, info.maxAllowed);

    addExamLog('danger', `Keluar web (${info.exitCount}/${info.maxAllowed}): ${info.reason}`);

    el.alarmReasonText.textContent = info.reason;
    el.alarmExitBadge.textContent = `${info.exitCount} / ${info.maxAllowed}`;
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
    const exam = getActiveExam();
    if (!exam) return;
    exam.exitCount = info.exitCount;
    setActiveExam(exam);
    addExamLog('danger', `AUTO-SUBMIT! Pelanggaran keluar ke-${info.exitCount} (mencapai batas ${info.maxAllowed}x): ${info.reason}`);
    el.overlayAlarm.classList.add('hidden');
    finalizeExamSubmit(
      'AUTO_EXIT_LIMIT',
      `Mencapai batas ${info.maxAllowed}x pelanggaran keluar dari web ujian (keluar ke-${info.exitCount}). Jawaban disubmit otomatis!`
    );
  }

  async function handleDismissAlarm() {
    window.AlarmSystem.stopSiren();
    el.overlayAlarm.classList.add('hidden');
    window.AntiCheatGuard.setIgnoreBlurWindow(1200);
    await window.AntiCheatGuard.enterFullscreen();
    const exam = getActiveExam();
    if (exam) renderExitChip(exam.exitCount, exam.maxExits);
  }

  // ==================== QUESTION RENDERING & NAVIGATION ====================
  function renderQuestion() {
    const exam = getActiveExam();
    if (!exam) return;
    const questions = exam.questions || [];
    const idx = exam.currentIndex;
    const qObj = questions[idx];
    if (!qObj) return;

    const answeredTotal = exam.answers.filter(a => a !== null).length;
    el.qNumberLabel.textContent = `Soal ${idx + 1} dari ${questions.length}`;
    el.qAnsweredCount.textContent = `Terjawab: ${answeredTotal}/${questions.length}`;
    el.questionText.textContent = qObj.q;

    const letters = ['A', 'B', 'C', 'D', 'E'];
    el.optionsContainer.innerHTML = '';
    (qObj.options || []).forEach((optText, optIdx) => {
      const btn = document.createElement('div');
      btn.className = 'option-item' + (exam.answers[idx] === optIdx ? ' selected' : '');
      btn.innerHTML = `
        <div class="option-letter">${letters[optIdx] || optIdx}</div>
        <div>${escapeHtml(optText)}</div>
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
    const questions = exam.questions || [];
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

  async function submitExamPayloadToServer(payload) {
    const res = await fetch('/api/school/submit-exam', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Gagal menyimpan jawaban ke server sekolah.');
    }
    return data.report;
  }

  async function finalizeExamSubmit(submitMode, reasonText) {
    const exam = getActiveExam();
    if (!exam) return;

    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }

    if (submitMode === 'AUTO_EXIT_LIMIT') {
      window.AntiCheatGuard.stop({ keepAlarm: true });
    } else {
      window.AntiCheatGuard.stop();
    }
    window.CameraProctor.stopMonitoring();
    window.CameraProctor.stopStream();
    window.AntiCheatGuard.exitFullscreenSafe();

    const questions = exam.questions || [];
    const subj = getSubjectById(exam.subjectId);
    const payload = {
      studentName: state.student.name,
      nisn: state.student.nisn,
      grade: exam.grade,
      subjectId: exam.subjectId,
      questionIds: questions.map(q => q.id),
      answers: exam.answers,
      submitMode,
      reasonText,
      exitCount: exam.exitCount,
      cameraViolations: exam.cameraViolations,
      cameraSimulated: window.CameraProctor.isSimulated(),
      logs: exam.logs,
      snapshots: exam.snapshots || []
    };

    setActiveExam(null);

    let report = null;
    let synced = false;
    try {
      report = await submitExamPayloadToServer(payload);
      synced = true;
      lastFailedSyncPayload = null;
      localStorage.removeItem(PENDING_SYNC_KEY);
    } catch (err) {
      lastFailedSyncPayload = payload;
      try { localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(payload)); } catch (e) {}
      report = {
        submittedAt: new Date().toISOString(),
        studentName: state.student.name,
        nisn: state.student.nisn,
        grade: exam.grade,
        subjectId: exam.subjectId,
        subjectName: subj ? subj.name : exam.subjectId,
        score: '-',
        correctCount: '-',
        totalQuestions: questions.length,
        submitMode,
        submitLabel:
          submitMode === 'AUTO_EXIT_LIMIT'
            ? 'AUTO-SUBMIT (Melebihi Batas Keluar)'
            : submitMode === 'TIMEOUT'
            ? 'Auto-Submit (Waktu Habis)'
            : 'Submit Normal oleh Siswa',
        reasonText,
        exitCount: exam.exitCount,
        cameraViolations: exam.cameraViolations,
        cameraSimulated: payload.cameraSimulated,
        logs: exam.logs
      };
    }

    serverCompletedMap[report.subjectId] = report;
    showResultView(report, synced);
  }

  function showResultView(report, synced = true) {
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
    const maxEx = (schoolContext && schoolContext.profile && schoolContext.profile.maxExits) || 3;
    el.resExitCount.textContent = `${report.exitCount} / ${maxEx}`;
    el.resCamCount.textContent = `${report.cameraViolations} kali` + (report.cameraSimulated ? ' (Simulasi)' : '');

    el.resServerSyncBox.classList.remove('info', 'warning');
    if (synced) {
      el.resServerSyncBox.classList.add('info');
      el.resServerSyncText.textContent = '✅ Jawaban siswa telah dinilai & tersimpan aman di database server sekolah.';
      el.btnRetrySyncResult.classList.add('hidden');
    } else {
      el.resServerSyncBox.classList.add('warning');
      el.resServerSyncText.textContent = '⚠️ Koneksi ke server sekolah terganggu saat mengirim jawaban. Klik "Kirim Ulang ke Server".';
      el.btnRetrySyncResult.classList.remove('hidden');
    }

    el.resultLogsList.innerHTML = '';
    (report.logs || []).forEach(l => {
      const div = document.createElement('div');
      div.className = 'result-log-item';
      div.textContent = `[${l.time}] ${l.message}`;
      el.resultLogsList.appendChild(div);
    });
  }

  // ==================== EVENT LISTENERS ====================
  el.loginForm.addEventListener('submit', async e => {
    e.preventDefault();
    el.loginErrorMsg.classList.add('hidden');
    const name = el.inputName.value.trim();
    const nisn = el.inputNisn.value.trim();
    const accessCode = el.inputAccessCode.value.trim();
    const gradeInput = document.querySelector('input[name="grade"]:checked');
    if (!name || !nisn || !gradeInput) return;

    if (schoolContext && schoolContext.profile && schoolContext.profile.hasAccessCode) {
      try {
        const res = await fetch('/api/school/verify-access-code', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accessCode })
        });
        const data = await res.json();
        if (!res.ok) {
          el.loginErrorMsg.textContent = data.error || 'Kode ruang salah.';
          el.loginErrorMsg.classList.remove('hidden');
          return;
        }
      } catch (err) {
        el.loginErrorMsg.textContent = 'Gagal memverifikasi kode ruang ke server.';
        el.loginErrorMsg.classList.remove('hidden');
        return;
      }
    }

    state.student = { name, nisn, grade: gradeInput.value, accessCode };
    saveState();
    await renderDashboard();
  });

  el.btnLogout.addEventListener('click', () => {
    const active = getActiveExam();
    if (active) {
      const ok = confirm('Anda masih memiliki ujian aktif yang terkunci. Ganti siswa tetap menyimpan progres ujian aktif tersebut. Lanjutkan?');
      if (!ok) return;
    }
    state.student = null;
    serverCompletedMap = {};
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
      if (serverCompletedMap[subjectId]) {
        showResultView(serverCompletedMap[subjectId], true);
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
    const questions = exam.questions || [];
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

  el.btnRetrySyncResult.addEventListener('click', async () => {
    const pendingRaw = localStorage.getItem(PENDING_SYNC_KEY);
    const payload = lastFailedSyncPayload || (pendingRaw ? JSON.parse(pendingRaw) : null);
    if (!payload) return;
    try {
      const report = await submitExamPayloadToServer(payload);
      localStorage.removeItem(PENDING_SYNC_KEY);
      lastFailedSyncPayload = null;
      serverCompletedMap[report.subjectId] = report;
      showResultView(report, true);
    } catch (err) {
      alert(err.message);
    }
  });

  // Portal Guru / Pengawas (Akun Sekolah)
  el.btnOpenProctor.addEventListener('click', () => {
    window.SchoolAdmin.openPortal('questions');
  });
  el.btnLoginTeacherPortal.addEventListener('click', () => {
    window.SchoolAdmin.openPortal('questions');
  });
  el.btnOpenScheduleProctor.addEventListener('click', () => {
    window.SchoolAdmin.openPortal('schedule');
  });

  // Dipanggil dari billing.js hanya setelah lisensi akun sekolah aktif
  window.SASAppInit = async function () {
    await refreshBootstrap();

    window.SchoolAdmin.init(schoolContext, {
      onContextUpdate: newCtx => {
        schoolContext = newCtx;
        if (schoolContext.schedule && Array.isArray(schoolContext.schedule.subjects)) {
          window.SAS_SUBJECTS = schoolContext.schedule.subjects;
        }
        applySchoolBranding();
      },
      onExitAdminView: () => {
        if (state.student) {
          renderDashboard();
        } else {
          switchView('login');
        }
      }
    });

    // Kirim ulang jawaban tertunda jika sebelumnya gagal sinkron
    try {
      const pendingRaw = localStorage.getItem(PENDING_SYNC_KEY);
      if (pendingRaw) {
        const pendingPayload = JSON.parse(pendingRaw);
        await submitExamPayloadToServer(pendingPayload);
        localStorage.removeItem(PENDING_SYNC_KEY);
      }
    } catch (e) {}

    if (state.student) {
      await renderDashboard();
    } else {
      switchView('login');
    }
  };
})();
