/**
 * Modul Portal Siswa (?siswa=SUB-X) — Aplikasi Ujian Sekolah Anti-Curang.
 * Menampilkan:
 * - Login Siswa (Nama Lengkap, NISN/No. Absen, dan Pilihan Kelas)
 * - Daftar mata pelajaran yang harus dikerjakan hari ini sesuai jadwal Operator Sekolah
 * - Penguncian 1 ujian aktif dalam satu waktu & peluncuran mode anti-curang via StudentExam
 */
window.StudentPortal = (function () {
  let schoolCode = '';
  let schoolName = '';
  let currentStudent = null;
  let todayExams = [];
  let otherExams = [];
  let pendingTokenScheduleId = null;

  const el = {
    headerAppTitle: document.getElementById('header-app-title'),
    headerAppSubtitle: document.getElementById('header-app-subtitle'),
    studentPill: document.getElementById('student-pill'),
    studentPillText: document.getElementById('student-pill-text'),

    viewStudentPortal: document.getElementById('view-student-portal'),
    spLoginWrap: document.getElementById('sp-login-wrap'),
    spSchoolBadge: document.getElementById('sp-school-badge'),
    spSchoolTitle: document.getElementById('sp-school-title'),
    spPortalErrorBox: document.getElementById('sp-portal-error-box'),
    spPortalErrorText: document.getElementById('sp-portal-error-text'),
    spLoginForm: document.getElementById('sp-login-form'),
    spInputName: document.getElementById('sp-input-name'),
    spInputNisn: document.getElementById('sp-input-nisn'),
    spSelectGrade: document.getElementById('sp-select-grade'),
    btnSpLogin: document.getElementById('btn-sp-login'),

    spDashboard: document.getElementById('sp-dashboard'),
    spDashBadge: document.getElementById('sp-dash-badge'),
    spDashWelcome: document.getElementById('sp-dash-welcome'),
    spDashDateInfo: document.getElementById('sp-dash-date-info'),
    btnSpRefreshDash: document.getElementById('btn-sp-refresh-dash'),
    btnSpLogout: document.getElementById('btn-sp-logout'),
    spActiveLockBanner: document.getElementById('sp-active-lock-banner'),
    spBannerActiveSubj: document.getElementById('sp-banner-active-subj'),
    btnSpResumeActive: document.getElementById('btn-sp-resume-active'),
    spTodayExamsGrid: document.getElementById('sp-today-exams-grid'),
    spOtherSection: document.getElementById('sp-other-section'),
    spOtherExamsGrid: document.getElementById('sp-other-exams-grid'),

    modalStudentToken: document.getElementById('modal-student-token'),
    spTokenSubjLabel: document.getElementById('sp-token-subj-label'),
    spTokenForm: document.getElementById('sp-token-form'),
    spTokenInput: document.getElementById('sp-token-input'),
    spTokenError: document.getElementById('sp-token-error'),
    btnSpTokenClose: document.getElementById('btn-sp-token-close'),
    btnSpTokenCancel: document.getElementById('btn-sp-token-cancel'),
    btnSpTokenSubmit: document.getElementById('btn-sp-token-submit')
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function clientDateStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function clientTimeStr() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function formatDateIndo(dateStr) {
    if (!dateStr || dateStr.length !== 10) return dateStr || '-';
    try {
      const [y, m, d] = dateStr.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return dt.toLocaleDateString('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC'
      });
    } catch (e) {
      return dateStr;
    }
  }

  function studentStorageKey() {
    return `sas_sp_student_${schoolCode}`;
  }

  function showPortalView() {
    document.querySelectorAll('.view-section').forEach(v => v.classList.remove('active'));
    el.viewStudentPortal.classList.add('active');
    document.getElementById('global-header').classList.remove('hidden');
    document.body.classList.remove('exam-lock-mode');
  }

  function findActiveScheduleId() {
    if (!currentStudent) return null;
    for (const ex of todayExams) {
      if (!ex.completed && window.StudentExam.hasLocalActiveExam(ex.id, currentStudent.nisn, currentStudent.name)) {
        return ex.id;
      }
    }
    return null;
  }

  function renderExamCard(ex, isToday, activeSchedId) {
    const isCompleted = Boolean(ex.completed);
    const isCurrentActive = activeSchedId === ex.id;
    const isLockedByOther = Boolean(activeSchedId && !isCurrentActive && !isCompleted);

    let statusClass = 'status-available';
    let badgeClass = 'badge-available';
    let badgeText = `Tersedia • ${ex.startTime}–${ex.endTime}`;
    let actionHtml = `<button type="button" class="btn btn-primary btn-block" data-sp-action="start" data-sched-id="${ex.id}">${ex.requiresToken ? '🔑 Masukkan Token & Kerjakan →' : 'Kerjakan Ujian (Anti-Curang) →'}</button>`;

    if (isCompleted) {
      statusClass = 'status-done';
      badgeClass = 'badge-done';
      badgeText = `Selesai • Nilai ${ex.completed.score}`;
      actionHtml = `<button type="button" class="btn btn-outline btn-block" data-sp-action="view-result" data-sched-id="${ex.id}">✅ Lihat Hasil &amp; Log</button>`;
    } else if (isCurrentActive) {
      statusClass = 'status-active';
      badgeClass = 'badge-active';
      badgeText = 'Sedang Dikerjakan';
      actionHtml = `<button type="button" class="btn btn-warning btn-block" data-sp-action="start" data-sched-id="${ex.id}">▶ Lanjutkan Ujian Aktif</button>`;
    } else if (!isToday || ex.windowStatus !== 'open') {
      statusClass = 'status-locked';
      badgeClass = 'badge-locked';
      badgeText = '🔒 Terkunci';
      actionHtml = `<button type="button" class="btn btn-secondary btn-block" disabled>🔒 ${escapeHtml(ex.windowReason || 'Belum Jadwalnya')}</button>`;
    } else if (Number(ex.questionCount || 0) === 0) {
      statusClass = 'status-locked';
      badgeClass = 'badge-locked';
      badgeText = '⏳ Soal Belum Diisi Guru';
      actionHtml = `<button type="button" class="btn btn-secondary btn-block" disabled>⏳ Guru belum memasukkan soal</button>`;
    } else if (isLockedByOther) {
      statusClass = 'status-locked';
      badgeClass = 'badge-locked';
      badgeText = '🔒 Terkunci';
      actionHtml = `<button type="button" class="btn btn-secondary btn-block" disabled>🔒 Selesaikan ujian aktif terlebih dahulu</button>`;
    }

    const subjMeta = (window.SAS_SUBJECTS || []).find(s => s.name.toLowerCase() === ex.subjectName.toLowerCase());
    const color = subjMeta ? subjMeta.color : '#2563eb';
    const icon = subjMeta ? subjMeta.icon : '📘';

    const card = document.createElement('div');
    card.className = `subject-card ${statusClass}`;
    card.innerHTML = `
      <div>
        <div class="subject-card-top">
          <div class="subject-icon" style="background:${escapeHtml(color)}">${escapeHtml(icon)}</div>
          <span class="status-badge ${badgeClass}">${escapeHtml(badgeText)}</span>
        </div>
        <div class="subject-info" style="margin-top:12px;">
          <h4>${escapeHtml(ex.examTitle || ex.subjectName)}</h4>
          ${ex.examTitle ? `<p class="muted" style="margin-bottom:2px;">Mapel: <strong>${escapeHtml(ex.subjectName)}</strong></p>` : ''}
          <p class="muted">Guru: <strong>${escapeHtml(ex.teacherName)}</strong>${ex.teacherNip ? ' (' + escapeHtml(ex.teacherNip) + ')' : ''}</p>
          <p class="subject-meta-line">${escapeHtml(ex.grade)} • ${escapeHtml(formatDateIndo(ex.examDate))} • Pukul ${escapeHtml(ex.startTime)}–${escapeHtml(ex.endTime)} • ${ex.questionCount} Soal • ${ex.durationMinutes} Menit</p>
        </div>
      </div>
      <div>${actionHtml}</div>
    `;
    return card;
  }

  async function fetchJsonResilient(url, opts) {
    const fetchOpts = Object.assign({ cache: 'no-store' }, opts || {});
    const timeoutMs = Number(fetchOpts.timeoutMs || 20000);
    delete fetchOpts.timeoutMs;
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      try {
        const res = await fetch(url, ctrl ? Object.assign({}, fetchOpts, { signal: ctrl.signal }) : fetchOpts);
        if (timer) clearTimeout(timer);
        if (attempt < 2 && (res.status === 502 || res.status === 503 || res.status === 504)) {
          await new Promise(r => setTimeout(r, 350 + attempt * 400 + Math.floor(Math.random() * 250)));
          continue;
        }
        const data = await res.json().catch(() => ({}));
        return { res, data };
      } catch (err) {
        if (timer) clearTimeout(timer);
        lastErr = err && err.name === 'AbortError'
          ? new Error('Koneksi lambat / timeout. Coba muat ulang.')
          : err;
        if (attempt < 2) {
          await new Promise(r => setTimeout(r, 350 + attempt * 400 + Math.floor(Math.random() * 250)));
          continue;
        }
        throw lastErr;
      }
    }
    throw lastErr || new Error('Gagal menghubungi server sekolah.');
  }

  async function loadAndRenderDashboard() {
    if (!currentStudent) return;
    showPortalView();
    el.spLoginWrap.classList.add('hidden');
    el.spDashboard.classList.remove('hidden');
    el.studentPill.classList.remove('hidden');
    el.studentPillText.textContent = `${currentStudent.name} (${currentStudent.nisn}) • ${currentStudent.grade}`;

    el.spTodayExamsGrid.innerHTML = '<p class="muted">Memuat jadwal pelajaran hari ini...</p>';
    try {
      const url = `/api/portal/student-exams?schoolCode=${encodeURIComponent(schoolCode)}&grade=${encodeURIComponent(currentStudent.grade)}&nisn=${encodeURIComponent(currentStudent.nisn)}&studentName=${encodeURIComponent(currentStudent.name)}&clientDate=${encodeURIComponent(clientDateStr())}&clientTime=${encodeURIComponent(clientTimeStr())}`;
      const { res, data } = await fetchJsonResilient(url);
      if (!res.ok) {
        el.spTodayExamsGrid.innerHTML = `<p class="error-text">${escapeHtml(data.error || 'Gagal memuat jadwal.')}</p>`;
        return;
      }

      todayExams = data.todayExams || [];
      otherExams = data.otherExams || [];

      el.spDashBadge.textContent = `${schoolName} • ${currentStudent.grade}`;
      el.spDashWelcome.textContent = `Halo, ${currentStudent.name}!`;
      el.spDashDateInfo.textContent = `Jadwal Ujian Hari Ini (${formatDateIndo(data.todayDate || clientDateStr())})`;

      const activeSchedId = findActiveScheduleId();
      if (activeSchedId) {
        const activeObj = todayExams.find(x => x.id === activeSchedId);
        el.spActiveLockBanner.classList.remove('hidden');
        el.spBannerActiveSubj.textContent = activeObj ? activeObj.subjectName : '';
      } else {
        el.spActiveLockBanner.classList.add('hidden');
      }

      el.spTodayExamsGrid.innerHTML = '';
      if (todayExams.length === 0) {
        el.spTodayExamsGrid.innerHTML = `
          <div class="card" style="grid-column:1 / -1;text-align:center;">
            <p class="muted">Belum ada jadwal ujian untuk <strong>${escapeHtml(currentStudent.grade)}</strong> pada hari ini (${escapeHtml(formatDateIndo(data.todayDate || clientDateStr()))}).</p>
          </div>
        `;
      } else {
        todayExams.forEach(ex => el.spTodayExamsGrid.appendChild(renderExamCard(ex, true, activeSchedId)));
      }

      el.spOtherExamsGrid.innerHTML = '';
      if (otherExams.length > 0) {
        el.spOtherSection.classList.remove('hidden');
        otherExams.forEach(ex => el.spOtherExamsGrid.appendChild(renderExamCard(ex, false, activeSchedId)));
      } else {
        el.spOtherSection.classList.add('hidden');
      }
    } catch (err) {
      el.spTodayExamsGrid.innerHTML = '<p class="error-text">Gagal menghubungi server sekolah.</p>';
    }
  }

  function openStudentTokenModal(schedObj, errorMsg = '') {
    pendingTokenScheduleId = schedObj ? schedObj.id : pendingTokenScheduleId;
    if (el.spTokenSubjLabel && schedObj) {
      el.spTokenSubjLabel.textContent = `${schedObj.examTitle ? schedObj.examTitle + ' — ' + schedObj.subjectName : schedObj.subjectName} • ${schedObj.grade}`;
    }
    if (errorMsg) {
      el.spTokenError.textContent = errorMsg;
      el.spTokenError.classList.remove('hidden');
    } else {
      el.spTokenError.classList.add('hidden');
      el.spTokenInput.value = '';
    }
    el.modalStudentToken.classList.remove('hidden');
    setTimeout(() => {
      if (el.spTokenInput) el.spTokenInput.focus();
    }, 50);
  }

  function closeStudentTokenModal() {
    pendingTokenScheduleId = null;
    if (el.modalStudentToken) el.modalStudentToken.classList.add('hidden');
    if (el.spTokenError) el.spTokenError.classList.add('hidden');
  }

  async function startExamSchedule(scheduleId, tokenCode = '') {
    if (!currentStudent) return;
    const schedObj = todayExams.find(x => x.id === Number(scheduleId));
    const cleanToken = String(tokenCode || '').replace(/\s+/g, '').toUpperCase();
    if (schedObj && schedObj.requiresToken && !cleanToken) {
      openStudentTokenModal(schedObj);
      return;
    }

    try {
      const url = `/api/portal/student-exam-start?schoolCode=${encodeURIComponent(schoolCode)}&scheduleId=${encodeURIComponent(scheduleId)}&nisn=${encodeURIComponent(currentStudent.nisn)}&studentName=${encodeURIComponent(currentStudent.name)}&studentGrade=${encodeURIComponent(currentStudent.grade)}&clientDate=${encodeURIComponent(clientDateStr())}&clientTime=${encodeURIComponent(clientTimeStr())}&token=${encodeURIComponent(cleanToken)}`;
      const { res, data } = await fetchJsonResilient(url);
      if (!res.ok) {
        if (res.status === 403 && data.requiresToken) {
          openStudentTokenModal(schedObj, '❌ ' + (data.error || 'Token ujian tidak valid.'));
          return;
        }
        closeStudentTokenModal();
        alert(data.error || 'Tidak dapat memulai ujian.');
        await loadAndRenderDashboard();
        return;
      }
      closeStudentTokenModal();
      window.StudentExam.startScheduledExam({
        schoolCode,
        student: currentStudent,
        schedule: data.schedule,
        questions: data.questions,
        onSubmitted: () => {},
        onBack: () => {
          loadAndRenderDashboard();
        },
        onLogout: () => {
          logoutStudentSession(true);
        }
      });
    } catch (err) {
      alert('Gagal mengambil soal ujian dari server.');
    }
  }

  async function init(code) {
    schoolCode = String(code || '').trim().toUpperCase();
    const navLinksEl = document.getElementById('topbar-nav-links');
    if (navLinksEl) navLinksEl.classList.add('hidden');
    const contactAdminEl = document.getElementById('topbar-contact-admin');
    if (contactAdminEl) contactAdminEl.classList.add('hidden');
    const guideBtnEl = document.getElementById('topbar-guide-btn');
    if (guideBtnEl) guideBtnEl.classList.add('hidden');
    showPortalView();
    el.spLoginWrap.classList.remove('hidden');
    el.spDashboard.classList.add('hidden');

    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(studentStorageKey()) || 'null');
    } catch (e) {}
    const hasSavedStudent = Boolean(saved && saved.name && saved.nisn && saved.grade);
    if (hasSavedStudent) {
      currentStudent = saved;
    }

    try {
      const infoPromise = fetchJsonResilient(`/api/portal/student-info?schoolCode=${encodeURIComponent(schoolCode)}`);
      const dashPromise = hasSavedStudent ? loadAndRenderDashboard().catch(() => {}) : Promise.resolve();
      const { res, data } = await infoPromise;
      if (!res.ok) {
        el.spSchoolTitle.textContent = 'Portal Siswa Tidak Ditemukan';
        el.spPortalErrorBox.classList.remove('hidden');
        el.spPortalErrorText.textContent = data.error || 'Link Portal Siswa tidak valid.';
        el.btnSpLogin.disabled = true;
        return;
      }
      schoolCode = data.schoolCode;
      schoolName = data.schoolName;
      if (typeof window.applySchoolHeaderBranding === 'function') {
        window.applySchoolHeaderBranding(schoolName);
      }
      el.headerAppTitle.textContent = `Portal Ujian Siswa — ${schoolName}`;
      el.headerAppSubtitle.textContent = 'Aplikasi Ujian Anti Cheating • Login Sesuai Nama & Kelas';
      el.spSchoolBadge.textContent = `🏫 ${schoolName.toUpperCase()}`;
      el.spSchoolTitle.textContent = `Portal Ujian Siswa — ${schoolName}`;

      const classes = data.classes || ['Kelas 7', 'Kelas 8', 'Kelas 9'];
      el.spSelectGrade.innerHTML = classes.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
      await dashPromise;
    } catch (err) {
      el.spPortalErrorBox.classList.remove('hidden');
      el.spPortalErrorText.textContent = 'Tidak dapat terhubung ke server sekolah.';
      el.btnSpLogin.disabled = true;
    }
  }

  // Event listeners
  el.spLoginForm.addEventListener('submit', async e => {
    e.preventDefault();
    const name = el.spInputName.value.trim();
    const nisn = el.spInputNisn.value.trim();
    const grade = el.spSelectGrade.value;
    if (!name || !nisn || !grade) return;

    currentStudent = { name, nisn, grade };
    try { localStorage.setItem(studentStorageKey(), JSON.stringify(currentStudent)); } catch (err) {}
    await loadAndRenderDashboard();
  });

  el.btnSpRefreshDash.addEventListener('click', loadAndRenderDashboard);

  function logoutStudentSession(skipConfirm = false) {
    const activeId = findActiveScheduleId();
    if (activeId && !skipConfirm) {
      if (!confirm('Anda masih memiliki ujian aktif yang sedang dikerjakan. Yakin ingin keluar & ganti siswa?')) {
        return;
      }
      if (currentStudent && window.StudentExam && typeof window.StudentExam.clearLocalExamDraft === 'function') {
        window.StudentExam.clearLocalExamDraft(activeId, currentStudent.nisn, currentStudent.name);
      }
    }
    currentStudent = null;
    todayExams = [];
    otherExams = [];
    closeStudentTokenModal();
    try { localStorage.removeItem(studentStorageKey()); } catch (err) {}
    try {
      if (window.StudentExam && typeof window.StudentExam.resetClientState === 'function') {
        window.StudentExam.resetClientState();
      }
    } catch (err) {}
    if (el.studentPill) el.studentPill.classList.add('hidden');
    if (el.studentPillText) el.studentPillText.textContent = '';
    if (el.spActiveLockBanner) el.spActiveLockBanner.classList.add('hidden');
    if (el.spOtherSection) el.spOtherSection.classList.add('hidden');
    if (el.spTodayExamsGrid) el.spTodayExamsGrid.innerHTML = '';
    if (el.spOtherExamsGrid) el.spOtherExamsGrid.innerHTML = '';
    if (el.spInputName) el.spInputName.value = '';
    if (el.spInputNisn) el.spInputNisn.value = '';
    if (el.spSelectGrade && el.spSelectGrade.options && el.spSelectGrade.options.length > 0) {
      el.spSelectGrade.selectedIndex = 0;
    }
    showPortalView();
    if (el.spDashboard) el.spDashboard.classList.add('hidden');
    if (el.spLoginWrap) el.spLoginWrap.classList.remove('hidden');
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {}
    setTimeout(() => {
      if (el.spInputName) el.spInputName.focus();
    }, 50);
  }

  el.btnSpLogout.addEventListener('click', () => logoutStudentSession(false));

  el.spTodayExamsGrid.addEventListener('click', e => {
    const btn = e.target.closest('button[data-sp-action]');
    if (!btn) return;
    const action = btn.dataset.spAction;
    const schedId = Number(btn.dataset.schedId);
    if (action === 'start') {
      if (window.AlarmSystem && window.AlarmSystem.unlock) window.AlarmSystem.unlock();
      startExamSchedule(schedId);
    } else if (action === 'view-result') {
      const ex = todayExams.find(x => x.id === schedId);
      if (ex && ex.completed) {
        window.StudentExam.showSubmittedReport(
          ex.completed,
          () => loadAndRenderDashboard(),
          () => logoutStudentSession(true)
        );
      }
    }
  });

  el.btnSpResumeActive.addEventListener('click', () => {
    const activeId = findActiveScheduleId();
    if (activeId) {
      if (window.AlarmSystem && window.AlarmSystem.unlock) window.AlarmSystem.unlock();
      startExamSchedule(activeId);
    }
  });

  if (el.btnSpTokenClose) el.btnSpTokenClose.addEventListener('click', closeStudentTokenModal);
  if (el.btnSpTokenCancel) el.btnSpTokenCancel.addEventListener('click', closeStudentTokenModal);
  if (el.spTokenForm) {
    el.spTokenForm.addEventListener('submit', async e => {
      e.preventDefault();
      if (!pendingTokenScheduleId) return;
      if (window.AlarmSystem && window.AlarmSystem.unlock) window.AlarmSystem.unlock();
      const entered = String(el.spTokenInput.value || '').replace(/\s+/g, '').toUpperCase();
      if (!entered) {
        el.spTokenError.textContent = '❌ Masukkan token ujian terlebih dahulu.';
        el.spTokenError.classList.remove('hidden');
        return;
      }
      el.btnSpTokenSubmit.disabled = true;
      try {
        await startExamSchedule(pendingTokenScheduleId, entered);
      } finally {
        el.btnSpTokenSubmit.disabled = false;
      }
    });
  }

  return { init };
})();
