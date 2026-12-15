/**
 * Modul Portal Operator Sekolah, Portal Guru, & Rekapitulasi Hasil Siswa.
 * Mendukung:
 * - Mode penuh setelah login sekolah (Portal Operator + Portal Guru + Rekapitulasi)
 * - Mode Portal Guru mandiri melalui link ?guru=SUB-X dengan verifikasi NIP Guru
 */
window.SchoolPortal = (function () {
  let schoolCode = '';
  let schoolName = '';
  let guruName = '';
  let guruNip = '';
  let isGuruOnlyMode = false;

  let teachersList = [];
  let schedulesList = [];
  let classesList = [];
  let studentClasses = [];
  let questionCounts = {};
  let examTokens = {};
  let scheduleQuestionCounts = {};
  let scheduleExamTokens = {};
  let activeScheduleId = 0;
  let currentQuestions = [];
  let draftFormImages = [];
  let recapCache = [];
  let hasUnsavedChanges = false;
  let editingScheduleGrade = '';
  let customScheduleClasses = [];

  const el = {
    viewSchoolSystem: document.getElementById('view-school-system'),
    sysTabsBar: document.getElementById('sys-tabs-bar'),
    tabButtons: document.querySelectorAll('.admin-tab[data-sys-tab]'),
    tabBtnOperator: document.querySelector('.admin-tab[data-sys-tab="operator"]'),
    tabBtnLive: document.querySelector('.admin-tab[data-sys-tab="live"]'),
    guruLiveBadge: document.getElementById('guru-live-badge'),
    paneOperator: document.getElementById('sys-pane-operator'),
    paneGuru: document.getElementById('sys-pane-guru'),
    paneLive: document.getElementById('sys-pane-live'),
    paneRecap: document.getElementById('sys-pane-recap'),
    opNavItems: document.querySelectorAll('.op-nav-item[data-op-section]'),
    opSectionPanels: document.querySelectorAll('.op-section-panel'),
    opNavCountTeachers: document.getElementById('op-nav-count-teachers'),
    opNavCountClasses: document.getElementById('op-nav-count-classes'),
    opNavCountSchedules: document.getElementById('op-nav-count-schedules'),
    btnOpToggleGuide: document.getElementById('btn-op-toggle-guide'),
    opGuideBox: document.getElementById('op-operator-guide-box'),
    opGuideJumpButtons: document.querySelectorAll('button[data-op-guide-jump]'),

    // Operator links
    opSchoolHeading: document.getElementById('op-school-heading'),
    opSchoolCodeBadge: document.getElementById('op-school-code-badge'),
    opStudentPortalUrl: document.getElementById('op-student-portal-url'),
    btnOpCopyStudentLink: document.getElementById('btn-op-copy-student-link'),
    btnOpOpenStudentLink: document.getElementById('btn-op-open-student-link'),
    btnOpWaStudentLink: document.getElementById('btn-op-wa-student-link'),
    opGuruPortalUrl: document.getElementById('op-guru-portal-url'),
    btnOpCopyGuruLink: document.getElementById('btn-op-copy-guru-link'),
    btnOpOpenGuruLink: document.getElementById('btn-op-open-guru-link'),
    btnOpWaGuruLink: document.getElementById('btn-op-wa-guru-link'),

    // Operator Guru CRUD
    opTeacherForm: document.getElementById('op-teacher-form'),
    opTFormTitle: document.getElementById('op-t-form-title'),
    opTEditId: document.getElementById('op-t-edit-id'),
    opTName: document.getElementById('op-t-name'),
    opTNip: document.getElementById('op-t-nip'),
    opTSubjectSelect: document.getElementById('op-t-subject-select'),
    opTSubjectCustom: document.getElementById('op-t-subject-custom'),
    opTClassExtra: document.getElementById('op-t-class-extra'),
    btnOpSaveTeacher: document.getElementById('btn-op-save-teacher'),
    btnOpCancelTeacher: document.getElementById('btn-op-cancel-teacher'),
    opTeachersTbody: document.getElementById('op-teachers-tbody'),

    // Operator Pilihan Kelas Siswa
    opClassForm: document.getElementById('op-class-form'),
    opCName: document.getElementById('op-c-name'),
    btnOpSaveClass: document.getElementById('btn-op-save-class'),
    btnOpImportTeacherClasses: document.getElementById('btn-op-import-teacher-classes'),
    opClassesHint: document.getElementById('op-classes-hint'),
    opClassesList: document.getElementById('op-classes-list'),

    // Operator Jadwal CRUD
    opScheduleForm: document.getElementById('op-schedule-form'),
    opSFormTitle: document.getElementById('op-s-form-title'),
    opSEditId: document.getElementById('op-s-edit-id'),
    opSTitle: document.getElementById('op-s-title'),
    opSClassesChecks: document.getElementById('op-s-classes-checks'),
    opSCustomClassInput: document.getElementById('op-s-custom-class-input'),
    btnOpSAddClass: document.getElementById('btn-op-s-add-class'),
    opSClassesSummary: document.getElementById('op-s-classes-summary'),
    opSTeacherSelect: document.getElementById('op-s-teacher-select'),
    opSSubjectSelect: document.getElementById('op-s-subject-select'),
    opSSubjectCustom: document.getElementById('op-s-subject-custom'),
    opSDate: document.getElementById('op-s-date'),
    opSStartTime: document.getElementById('op-s-start-time'),
    opSEndTime: document.getElementById('op-s-end-time'),
    opSDuration: document.getElementById('op-s-duration'),
    opSMaxExits: document.getElementById('op-s-max-exits'),
    opSActive: document.getElementById('op-s-active'),
    btnOpSaveSchedule: document.getElementById('btn-op-save-schedule'),
    btnOpCancelSchedule: document.getElementById('btn-op-cancel-schedule'),
    opSchedulesTbody: document.getElementById('op-schedules-tbody'),

    // Portal Guru
    guruNipGate: document.getElementById('guru-nip-gate'),
    guruNipForm: document.getElementById('guru-nip-form'),
    guruNameInput: document.getElementById('guru-name-input'),
    guruNipInput: document.getElementById('guru-nip-input'),
    guruNipError: document.getElementById('guru-nip-error'),
    btnGuruLoginSubmit: document.getElementById('btn-guru-login-submit'),
    guruWorkspace: document.getElementById('guru-workspace'),
    guruLoggedBanner: document.getElementById('guru-logged-banner'),
    guruLoggedTitle: document.getElementById('guru-logged-title'),
    guruLoggedDesc: document.getElementById('guru-logged-desc'),
    btnGuruLogout: document.getElementById('btn-guru-logout'),
    guruNavItems: document.querySelectorAll('.op-nav-item[data-guru-section]'),
    guruSectionPanels: document.querySelectorAll('.guru-section-panel'),
    guruNavCountMapel: document.getElementById('guru-nav-count-mapel'),
    guruNavCountQuestions: document.getElementById('guru-nav-count-questions'),
    btnGuruToggleGuide: document.getElementById('btn-guru-toggle-guide'),
    guruGuideBox: document.getElementById('guru-guide-box'),
    guruGuideJumpButtons: document.querySelectorAll('button[data-guru-guide-jump]'),

    pgAssignedPills: document.getElementById('pg-assigned-pills'),
    pgGradeInput: document.getElementById('pg-grade-input'),
    pgSubjectSelect: document.getElementById('pg-subject-select'),
    pgSubjectCustom: document.getElementById('pg-subject-custom'),
    pgScheduleInfoBanner: document.getElementById('pg-schedule-info-banner'),
    pgScheduleInfoText: document.getElementById('pg-schedule-info-text'),
    pgTokenInput: document.getElementById('pg-token-input'),
    pgTokenStatusBadge: document.getElementById('pg-token-status-badge'),
    pgTokenStatusMsg: document.getElementById('pg-token-status-msg'),
    btnPgGenToken: document.getElementById('btn-pg-gen-token'),
    btnPgSaveToken: document.getElementById('btn-pg-save-token'),
    btnPgCopyToken: document.getElementById('btn-pg-copy-token'),
    btnPgClearToken: document.getElementById('btn-pg-clear-token'),

    btnTToggleFile: document.getElementById('btn-t-toggle-file'),
    btnTToggleImport: document.getElementById('btn-t-toggle-import'),
    btnTLoadSample: document.getElementById('btn-t-load-sample'),
    tFileImportBox: document.getElementById('t-file-import-box'),
    tFileInput: document.getElementById('t-file-input'),
    tFileReplace: document.getElementById('t-file-replace'),
    btnTRunFileImport: document.getElementById('btn-t-run-file-import'),
    btnTCancelFile: document.getElementById('btn-t-cancel-file'),
    tFileFeedback: document.getElementById('t-file-feedback'),
    tImportBox: document.getElementById('t-import-box'),
    tImportText: document.getElementById('t-import-text'),
    tImportReplace: document.getElementById('t-import-replace'),
    btnTRunImport: document.getElementById('btn-t-run-import'),
    btnTCancelImport: document.getElementById('btn-t-cancel-import'),

    tQuestionForm: document.getElementById('t-question-form'),
    tQFormTitle: document.getElementById('t-q-form-title'),
    tQEditIdx: document.getElementById('t-q-edit-idx'),
    tQText: document.getElementById('t-q-text'),
    tQImageInput: document.getElementById('t-q-image-input'),
    tQImagesPreview: document.getElementById('t-q-images-preview'),
    tOpt0: document.getElementById('t-opt-0'),
    tOpt1: document.getElementById('t-opt-1'),
    tOpt2: document.getElementById('t-opt-2'),
    tOpt3: document.getElementById('t-opt-3'),
    tQAnswer: document.getElementById('t-q-answer'),
    btnTSaveQ: document.getElementById('btn-t-save-q'),
    btnTCancelQEdit: document.getElementById('btn-t-cancel-q-edit'),
    tQSummaryTitle: document.getElementById('t-q-summary-title'),
    tQCountLabel: document.getElementById('t-q-count-label'),
    tQuestionsList: document.getElementById('t-questions-list'),
    btnTQuickSaveAll: document.getElementById('btn-t-quick-save-all'),
    tQuickSaveStatus: document.getElementById('t-quick-save-status'),

    btnPgSaveAll: document.getElementById('btn-pg-save-all'),
    pgSaveStatus: document.getElementById('pg-save-status'),
    pgStudentPortalUrl: document.getElementById('pg-student-portal-url'),
    btnPgCopyStudentLink: document.getElementById('btn-pg-copy-student-link'),
    btnPgOpenStudentLink: document.getElementById('btn-pg-open-student-link'),

    // Rekapitulasi
    recapGradeFilter: document.getElementById('recap-grade-filter'),
    recapSubjectFilter: document.getElementById('recap-subject-filter'),
    recapSortOrder: document.getElementById('recap-sort-order'),
    recapSearch: document.getElementById('recap-search'),
    btnRecapRefresh: document.getElementById('btn-recap-refresh'),
    btnExportCsv: document.getElementById('btn-export-csv'),
    btnResetAllData: document.getElementById('btn-reset-all-data'),
    recapStatTotal: document.getElementById('recap-stat-total'),
    recapStatAvg: document.getElementById('recap-stat-avg'),
    recapStatMax: document.getElementById('recap-stat-max'),
    recapStatViolations: document.getElementById('recap-stat-violations'),
    proctorTableBody: document.getElementById('proctor-table-body'),
    proctorEvidenceGrid: document.getElementById('proctor-evidence-grid'),

    // Modal Detail
    modalSubmDetail: document.getElementById('modal-submission-detail'),
    btnCloseSubmDetail: document.getElementById('btn-close-subm-detail'),
    submDetailTitle: document.getElementById('subm-detail-title'),
    submDetailBody: document.getElementById('subm-detail-body'),

    // Live Report
    liveGradeFilter: document.getElementById('live-grade-filter'),
    liveSubjectFilter: document.getElementById('live-subject-filter'),
    liveSearch: document.getElementById('live-search'),
    liveSyncStatus: document.getElementById('live-sync-status'),
    btnLiveRefresh: document.getElementById('btn-live-refresh'),
    liveStatActive: document.getElementById('live-stat-active'),
    liveStatAlerts: document.getElementById('live-stat-alerts'),
    liveStatCameras: document.getElementById('live-stat-cameras'),
    liveMonitorGrid: document.getElementById('live-monitor-grid')
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normKey(val) {
    return String(val || '').trim().replace(/\s+/g, ' ').toLowerCase();
  }

  function todayStrLocal() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function formatDateIndo(dateStr) {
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

  let lastRecapSignature = '';
  let lastSnapSignature = '';
  let lastOperatorSchedulesSig = '';

  async function apiJson(url, opts) {
    const fetchOpts = Object.assign({ credentials: 'same-origin' }, opts || {});
    const method = String(fetchOpts.method || 'GET').toUpperCase();
    const isIdempotent = method === 'GET' || method === 'HEAD';
    const maxAttempts = isIdempotent ? 3 : 2;
    const timeoutMs = Number(fetchOpts.timeoutMs || (method === 'POST' ? 35000 : 20000));
    delete fetchOpts.timeoutMs;

    let lastErr = null;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      try {
        const reqOpts = ctrl ? Object.assign({}, fetchOpts, { signal: ctrl.signal }) : fetchOpts;
        const res = await fetch(url, reqOpts);
        if (timer) clearTimeout(timer);
        if (attempt < maxAttempts - 1 && (res.status === 502 || res.status === 503 || res.status === 504)) {
          await new Promise(r => setTimeout(r, 350 + attempt * 400 + Math.floor(Math.random() * 250)));
          continue;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Permintaan gagal (' + res.status + ')');
        }
        return data;
      } catch (err) {
        if (timer) clearTimeout(timer);
        lastErr = err && err.name === 'AbortError'
          ? new Error('Koneksi ke server lambat / timeout. Silakan coba lagi.')
          : err;
        const isTransient = !err || err.name === 'AbortError' || err.name === 'TypeError' || /fetch|network|timeout/i.test(String(err.message || ''));
        if (attempt < maxAttempts - 1 && isTransient && isIdempotent) {
          await new Promise(r => setTimeout(r, 350 + attempt * 400 + Math.floor(Math.random() * 250)));
          continue;
        }
        throw lastErr;
      }
    }
    throw lastErr || new Error('Gagal terhubung ke server.');
  }

  function buildSubjectOptionsHtml(includeCustom) {
    const list = (window.SAS_SUBJECTS || []).map(s =>
      `<option value="${escapeHtml(s.name)}" data-sid="${escapeHtml(s.id)}">${escapeHtml(s.icon + ' ' + s.name)}</option>`
    );
    if (includeCustom) {
      list.push('<option value="__custom__" data-sid="custom">✏️ Lainnya (Ketik Nama Pelajaran)</option>');
    }
    return list.join('');
  }

  function populateAllSubjectSelects() {
    const html = buildSubjectOptionsHtml(true);
    el.opTSubjectSelect.innerHTML = html;
    el.opSSubjectSelect.innerHTML = html;
    el.pgSubjectSelect.innerHTML = html;

    const filterOpts = ['<option value="all">Semua Pelajaran</option>'];
    (window.SAS_SUBJECTS || []).forEach(s => {
      filterOpts.push(`<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`);
    });
    el.recapSubjectFilter.innerHTML = filterOpts.join('');
  }

  function getSubjectFromControls(selectEl, customEl) {
    if (selectEl.value === '__custom__') {
      return { subjectId: 'custom', subjectName: customEl.value.trim() };
    }
    const opt = selectEl.selectedOptions[0];
    return {
      subjectId: (opt && opt.dataset && opt.dataset.sid) || '',
      subjectName: selectEl.value
    };
  }

  function setSubjectControls(selectEl, customEl, subjectName) {
    const matched = Array.from(selectEl.options).find(o => normKey(o.value) === normKey(subjectName));
    if (matched) {
      selectEl.value = matched.value;
      customEl.classList.add('hidden');
      customEl.value = '';
    } else {
      selectEl.value = '__custom__';
      customEl.classList.remove('hidden');
      customEl.value = subjectName || '';
    }
  }

  function updatePortalLinksUI() {
    const studentUrl = `${window.location.origin}/?siswa=${encodeURIComponent(schoolCode)}`;
    const guruUrl = `${window.location.origin}/?guru=${encodeURIComponent(schoolCode)}`;

    el.opSchoolHeading.textContent = `🏫 Portal Operator — ${schoolName || 'Sekolah'}`;
    el.opSchoolCodeBadge.textContent = `KODE SEKOLAH: ${schoolCode}`;

    el.opStudentPortalUrl.value = studentUrl;
    el.btnOpOpenStudentLink.href = studentUrl;
    const waText = encodeURIComponent(
      `Assalamu'alaikum / Salam sejahtera.\nBerikut Link Portal Ujian Siswa untuk ${schoolName || 'Sekolah'}:\n${studentUrl}\n\nSilakan login menggunakan Nama Lengkap, Nomor Ujian, dan Kelas Anda untuk mengerjakan ujian hari ini.`
    );
    el.btnOpWaStudentLink.href = `https://wa.me/?text=${waText}`;

    el.opGuruPortalUrl.value = guruUrl;
    el.btnOpOpenGuruLink.href = guruUrl;
    const waGuruText = encodeURIComponent(
      `Assalamu'alaikum / Salam sejahtera Bapak/Ibu Guru.\nBerikut Link Portal Guru untuk ${schoolName || 'Sekolah'}:\n${guruUrl}\n\nSilakan login menggunakan Nama Guru dan NIP yang telah didaftarkan Operator Sekolah untuk mengisi soal ujian.`
    );
    if (el.btnOpWaGuruLink) el.btnOpWaGuruLink.href = `https://wa.me/?text=${waGuruText}`;

    el.pgStudentPortalUrl.value = studentUrl;
    el.btnPgOpenStudentLink.href = studentUrl;
  }

  // ==================== OPERATOR: DATA GURU & JADWAL ====================
  async function loadOperatorData() {
    const data = await apiJson('/api/portal/operator-data');
    schoolCode = data.schoolCode;
    schoolName = data.schoolName;
    if (typeof window.applySchoolHeaderBranding === 'function') {
      window.applySchoolHeaderBranding(schoolName);
    }
    teachersList = data.teachers || [];
    schedulesList = data.schedules || [];
    classesList = data.classesList || [];
    studentClasses = data.studentClasses || [];
    questionCounts = data.questionCounts || {};
    examTokens = data.examTokens || {};
    scheduleQuestionCounts = data.scheduleQuestionCounts || {};
    scheduleExamTokens = data.scheduleExamTokens || {};

    updatePortalLinksUI();
    renderTeachersTable();
    renderClassesList();
    renderScheduleClassPicker();
    refreshGradeDatalist();
    populateScheduleTeacherDropdown();
    renderSchedulesTable();
    renderGuruAssignedPills();
    updateGuruScheduleBanner();
  }

  function extractGradeLevel(name) {
    const s = normKey(name);
    if (!s) return '';
    if (/(?:^|\b)xii(?=$|[a-z\s\-])/.test(s)) return '12';
    if (/(?:^|\b)xi(?=$|[a-z\s\-])/.test(s)) return '11';
    if (/(?:^|\b)viii(?=$|[a-z\s\-])/.test(s)) return '8';
    if (/(?:^|\b)vii(?=$|[a-z\s\-])/.test(s)) return '7';
    if (/(?:^|\b)ix(?=$|[a-z\s\-])/.test(s)) return '9';
    if (/(?:^|\b)x(?=$|[a-z\s\-])/.test(s)) return '10';
    const m = s.match(/(?:^|\b)(1[0-2]|[1-9])(?=$|[a-z\s\-])/);
    return m ? m[1] : '';
  }

  function parseGradeTokens(gradeStr) {
    return String(gradeStr || '')
      .split(',')
      .map(x => x.trim())
      .filter(Boolean);
  }

  function scheduleMatchesGrade(schedGrade, targetGrade) {
    const tokens = parseGradeTokens(schedGrade);
    if (tokens.length === 0) return true;
    const targetNorm = normKey(targetGrade);
    const targetLvl = extractGradeLevel(targetGrade);
    return tokens.some(tok => {
      const nk = normKey(tok);
      if (!nk || nk === 'semua kelas' || nk === 'all') return true;
      const mLvl = nk.match(/^seluruh\s+kelas\s+(\d+)$/);
      if (mLvl) return targetLvl === mLvl[1];
      return nk === targetNorm;
    });
  }

  function getAvailableScheduleClasses() {
    const base = classesList.length > 0
      ? classesList.map(c => c.gradeName)
      : [];
    const seen = new Set();
    const merged = [];
    base.concat(customScheduleClasses).forEach(cls => {
      const clean = String(cls || '').trim();
      const nk = normKey(clean);
      if (!clean || !nk || seen.has(nk)) return;
      seen.add(nk);
      merged.push(clean);
    });
    return merged;
  }

  function getSelectedScheduleClasses(fallbackToAll = true) {
    if (!el.opSClassesChecks) {
      return editingScheduleGrade ? parseGradeTokens(editingScheduleGrade) : (fallbackToAll ? ['Semua Kelas'] : []);
    }
    const allCb = el.opSClassesChecks.querySelector('input[value="__ALL__"]');
    if (allCb && allCb.checked) return ['Semua Kelas'];

    const result = [];
    el.opSClassesChecks.querySelectorAll('input[name="op-s-class"]:checked').forEach(cb => {
      const val = cb.value;
      if (!val || val.startsWith('__ALL')) return;
      result.push(val);
    });
    if (result.length > 0) return result;
    return fallbackToAll ? ['Semua Kelas'] : [];
  }

  function updateSelectedClassesSummary() {
    if (!el.opSClassesSummary) return;
    const sel = getSelectedScheduleClasses(false);
    if (sel.length === 0) {
      el.opSClassesSummary.style.color = '#b91c1c';
      el.opSClassesSummary.textContent = '⚠️ Belum ada kelas dipilih — centang kelas di atas atau ketik kelas baru di bawah.';
      return;
    }
    el.opSClassesSummary.style.color = '#7c2d12';
    if (sel.length === 1 && normKey(sel[0]) === 'semua kelas') {
      el.opSClassesSummary.textContent = '✅ Dipilih: Semua Kelas';
      return;
    }
    el.opSClassesSummary.textContent = `✅ Dipilih (${sel.length} pilihan): ${sel.join(', ')}`;
  }

  function renderScheduleClassPicker(explicitSelected = null) {
    if (!el.opSClassesChecks) return;
    const hasRenderedBefore = el.opSClassesChecks.innerHTML.trim() !== '';
    const prevSelected = explicitSelected !== null
      ? explicitSelected
      : (hasRenderedBefore ? getSelectedScheduleClasses(false) : ['Semua Kelas']);
    const selSet = new Set(prevSelected.map(x => normKey(x)));
    const allChecked = selSet.has('semua kelas') || selSet.has('all') || selSet.has('__all__');

    const options = getAvailableScheduleClasses();
    const editTokens = editingScheduleGrade ? parseGradeTokens(editingScheduleGrade) : [];
    prevSelected.concat(editTokens).forEach(tok => {
      const nk = normKey(tok);
      if (!tok || nk === 'semua kelas' || nk === 'all' || nk === '__all__' || /^__all_\d+__$/.test(nk)) return;
      if (!options.some(o => normKey(o) === nk)) options.push(tok);
    });

    let html = `
      <label class="checkbox-label">
        <input type="checkbox" name="op-s-class" value="__ALL__" ${allChecked ? 'checked' : ''} />
        <span>Semua Kelas</span>
      </label>
    `;
    options.forEach(clsName => {
      const isChecked = !allChecked && selSet.has(normKey(clsName));
      html += `
        <span class="op-sched-class-item">
          <label class="checkbox-label">
            <input type="checkbox" name="op-s-class" value="${escapeHtml(clsName)}" ${isChecked ? 'checked' : ''} />
            <span>${escapeHtml(clsName)}</span>
          </label>
          <button type="button" class="op-sched-class-del" data-op-s-del-class="${escapeHtml(clsName)}" title="Hapus kelas ${escapeHtml(clsName)}" aria-label="Hapus kelas ${escapeHtml(clsName)}">&times;</button>
        </span>
      `;
    });
    el.opSClassesChecks.innerHTML = html;
    updateSelectedClassesSummary();
  }

  function renderClassesList() {
    if (el.opNavCountClasses) {
      el.opNavCountClasses.textContent = String(classesList.length);
    }
    if (!el.opClassesList) return;
    el.opClassesList.innerHTML = '';
    if (el.opClassesHint) {
      if (classesList.length > 0) {
        el.opClassesHint.textContent = `✅ Pilihan kelas aktif untuk login siswa (${classesList.length}):`;
      } else {
        el.opClassesHint.textContent = 'ℹ️ Belum ada pilihan kelas khusus ditambahkan (sementara Portal Siswa memakai kelas dari Data Guru / default Kelas 7, 8, 9).';
      }
    }
    classesList.forEach(c => {
      const chip = document.createElement('span');
      chip.className = 'op-class-chip';
      chip.innerHTML = `
        <strong>${escapeHtml(c.gradeName)}</strong>
        <button type="button" class="op-class-chip-del" data-op-c-delete="${c.id}" title="Hapus pilihan kelas">&times;</button>
      `;
      el.opClassesList.appendChild(chip);
    });
  }

  function refreshGradeDatalist() {
    const dl = document.getElementById('op-grade-datalist');
    if (!dl) return;
    const set = new Set(['Kelas 7', 'Kelas 8', 'Kelas 9', 'Kelas 10', 'Kelas 11', 'Kelas 12']);
    classesList.forEach(c => { if (c.gradeName && c.gradeName.trim()) set.add(c.gradeName.trim()); });
    teachersList.forEach(t => (t.classes || []).forEach(c => { if (String(c).trim()) set.add(String(c).trim()); }));
    schedulesList.forEach(s => {
      parseGradeTokens(s.grade).forEach(tok => {
        if (tok && normKey(tok) !== 'semua kelas') set.add(tok);
      });
    });
    dl.innerHTML = Array.from(set).map(g => `<option value="${escapeHtml(g)}"></option>`).join('');
  }

  function renderTeachersTable() {
    if (el.opNavCountTeachers) {
      el.opNavCountTeachers.textContent = String(teachersList.length);
    }
    el.opTeachersTbody.innerHTML = '';
    if (teachersList.length === 0) {
      el.opTeachersTbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#64748b;">Belum ada data guru. Tambahkan guru pengampu di form atas.</td></tr>';
      return;
    }
    teachersList.forEach(t => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${escapeHtml(t.teacherName)}</strong></td>
        <td><code>${escapeHtml(t.nip)}</code></td>
        <td>${escapeHtml(t.subjectName)}</td>
        <td>${(t.classes && t.classes.length) ? escapeHtml(t.classes.join(', ')) : '<span class="muted">-</span>'}</td>
        <td>
          <div class="proctor-btns">
            <button type="button" class="btn btn-outline btn-xs" data-op-t-action="edit" data-id="${t.id}">✏️ Ubah</button>
            <button type="button" class="btn btn-danger-outline btn-xs" data-op-t-action="delete" data-id="${t.id}">🗑️</button>
          </div>
        </td>
      `;
      el.opTeachersTbody.appendChild(tr);
    });
  }

  function populateScheduleTeacherDropdown() {
    const prev = el.opSTeacherSelect.value;
    if (teachersList.length === 0) {
      el.opSTeacherSelect.innerHTML = '<option value="">-- Tambahkan Data Guru Dahulu --</option>';
      return;
    }
    el.opSTeacherSelect.innerHTML = teachersList.map(t =>
      `<option value="${t.id}">${escapeHtml(t.teacherName)} (NIP: ${escapeHtml(t.nip)}) — ${escapeHtml(t.subjectName)}</option>`
    ).join('');
    if (prev && teachersList.some(t => String(t.id) === prev)) {
      el.opSTeacherSelect.value = prev;
    }
    syncScheduleFieldsFromSelectedTeacher();
  }

  function syncScheduleFieldsFromSelectedTeacher() {
    const tid = Number(el.opSTeacherSelect.value || 0);
    const t = teachersList.find(x => x.id === tid);
    if (!t) return;
    setSubjectControls(el.opSSubjectSelect, el.opSSubjectCustom, t.subjectName);
  }

  function renderSchedulesTable() {
    if (el.opNavCountSchedules) {
      el.opNavCountSchedules.textContent = String(schedulesList.length);
    }
    el.opSchedulesTbody.innerHTML = '';
    if (schedulesList.length === 0) {
      el.opSchedulesTbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#64748b;">Belum ada jadwal ujian siswa. Atur jadwal ujian pada form di atas.</td></tr>';
      return;
    }
    schedulesList.forEach(s => {
      const tr = document.createElement('tr');
      const statusBadge = s.isActive
        ? '<span class="inv-badge paid">🟢 Aktif</span>'
        : '<span class="inv-badge rejected">🔴 Nonaktif</span>';
      const qBadge = s.questionCount > 0
        ? `<span class="inv-badge paid">✅ ${s.questionCount} Soal</span>`
        : `<span class="inv-badge waiting">⏳ Belum dikirim guru (0 Soal)</span>`;
      const tokBadge = s.examToken
        ? `<br><small style="color:#7f1d1d;font-weight:700;">🔑 ${escapeHtml(s.examToken)}</small>`
        : '';
      const titleLine = s.examTitle
        ? `<strong>${escapeHtml(s.examTitle)}</strong><br><small class="muted">${escapeHtml(s.subjectName)}</small>`
        : `<strong>${escapeHtml(s.subjectName)}</strong>`;
      tr.innerHTML = `
        <td><strong>${escapeHtml(formatDateIndo(s.examDate))}</strong><br><small class="muted">${escapeHtml(s.examDate)}</small></td>
        <td><strong>${escapeHtml(s.startTime)} – ${escapeHtml(s.endTime)}</strong><br><small>${s.durationMinutes} mnt</small></td>
        <td><strong>${escapeHtml(s.grade)}</strong></td>
        <td>${titleLine}</td>
        <td>${escapeHtml(s.teacherName)}<br><small>${escapeHtml(s.teacherNip)}</small></td>
        <td>${qBadge}${tokBadge}</td>
        <td>${statusBadge}</td>
        <td>
          <div class="proctor-btns">
            <button type="button" class="btn btn-outline btn-xs" data-op-s-action="edit" data-id="${s.id}">✏️ Ubah</button>
            <button type="button" class="btn btn-danger-outline btn-xs" data-op-s-action="delete" data-id="${s.id}">🗑️</button>
          </div>
        </td>
      `;
      el.opSchedulesTbody.appendChild(tr);
    });
  }

  // ==================== PORTAL GURU: SOAL MANDIRI ====================
  async function loadGuruBootstrap() {
    const data = await apiJson(`/api/portal/guru-bootstrap?schoolCode=${encodeURIComponent(schoolCode)}&guruName=${encodeURIComponent(guruName)}&nip=${encodeURIComponent(guruNip)}`);
    schoolCode = data.schoolCode;
    schoolName = data.schoolName;
    if (typeof window.applySchoolHeaderBranding === 'function') {
      window.applySchoolHeaderBranding(schoolName);
    }
    teachersList = data.teachers || [];
    schedulesList = data.schedules || [];
    classesList = data.classesList || [];
    questionCounts = data.questionCounts || {};
    examTokens = data.examTokens || {};
    scheduleQuestionCounts = data.scheduleQuestionCounts || {};
    scheduleExamTokens = data.scheduleExamTokens || {};

    updatePortalLinksUI();
    refreshGradeDatalist();
    renderGuruAssignedPills();
    updateTokenBadgeUIForSelection();
    updateGuruScheduleBanner();
  }

  function resolveMatchingScheduleId(grade, subjectName) {
    const gKey = normKey(grade);
    const sKey = normKey(subjectName);
    if (!gKey || !sKey) return 0;
    const pool = guruNip
      ? schedulesList.filter(s => !s.teacherNip || normKey(s.teacherNip) === normKey(guruNip))
      : schedulesList;
    const matched = pool.find(s => normKey(s.grade) === gKey && normKey(s.subjectName) === sKey);
    return matched ? matched.id : 0;
  }

  function renderGuruAssignedPills() {
    el.pgAssignedPills.innerHTML = '';
    const seenScheds = new Set();
    const pairs = [];

    // Hanya tampilkan jadwal & kelas yang benar-benar didaftarkan Operator di menu "Atur Jadwal Ujian"
    schedulesList.forEach(s => {
      if (guruNip && s.teacherNip && normKey(s.teacherNip) !== normKey(guruNip)) return;
      if (seenScheds.has(s.id)) return;
      seenScheds.add(s.id);
      pairs.push({
        scheduleId: s.id,
        grade: s.grade,
        subjectName: s.subjectName,
        examTitle: s.examTitle || '',
        extra: `${s.examDate} ${s.startTime}`
      });
    });

    if (el.guruNavCountMapel) {
      el.guruNavCountMapel.textContent = String(pairs.length);
    }
    if (pairs.length === 0) {
      el.pgAssignedPills.innerHTML = '<span class="muted"><small>Belum ada kelas/jadwal yang didaftarkan Operator pada menu "Atur Jadwal Ujian". Anda tetap bisa memilih Kelas &amp; Mata Pelajaran secara manual di bawah.</small></span>';
      return;
    }

    const curG = normKey(el.pgGradeInput.value);
    const curS = normKey(getSubjectFromControls(el.pgSubjectSelect, el.pgSubjectCustom).subjectName);

    pairs.forEach(p => {
      const k = `${normKey(p.grade)}||${normKey(p.subjectName)}`;
      const cnt = p.scheduleId > 0
        ? (scheduleQuestionCounts[String(p.scheduleId)] || 0)
        : (questionCounts[k] || 0);
      const tok = p.scheduleId > 0
        ? (scheduleExamTokens[String(p.scheduleId)] || '')
        : (examTokens[k] || '');
      const isSelected = p.scheduleId > 0
        ? (activeScheduleId === p.scheduleId)
        : (activeScheduleId === 0 && curG === normKey(p.grade) && curS === normKey(p.subjectName));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = isSelected ? 'btn btn-primary btn-xs' : 'btn btn-outline btn-xs';
      btn.dataset.pickSchedId = String(p.scheduleId || 0);
      btn.dataset.pickPairGrade = p.grade;
      btn.dataset.pickPairSubj = p.subjectName;
      const titlePrefix = p.examTitle ? `${p.examTitle} • ` : '';
      const timeSuffix = p.scheduleId > 0 ? ` (${p.extra})` : '';
      btn.textContent = `${titlePrefix}${p.subjectName} — ${p.grade}${timeSuffix} • ${cnt} soal${tok ? ' • 🔑 ' + tok : ''}`;
      el.pgAssignedPills.appendChild(btn);
    });
  }

  function updateTokenBadgeUI(tokenVal) {
    const clean = String(tokenVal || '').trim().toUpperCase();
    if (el.pgTokenInput) el.pgTokenInput.value = clean;
    if (!el.pgTokenStatusBadge) return;
    if (clean) {
      el.pgTokenStatusBadge.className = 'inv-badge paid';
      el.pgTokenStatusBadge.textContent = `🔑 Token Aktif: ${clean}`;
    } else {
      el.pgTokenStatusBadge.className = 'inv-badge waiting';
      el.pgTokenStatusBadge.textContent = '🔓 Tanpa Token';
    }
  }

  function updateTokenBadgeUIForSelection() {
    const grade = el.pgGradeInput.value.trim();
    const { subjectName } = getSubjectFromControls(el.pgSubjectSelect, el.pgSubjectCustom);
    const k = `${normKey(grade)}||${normKey(subjectName)}`;
    const tok = activeScheduleId > 0
      ? (scheduleExamTokens[String(activeScheduleId)] || '')
      : (examTokens[k] || '');
    updateTokenBadgeUI(tok);
  }

  function generateRandomToken() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 6; i++) {
      out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
  }

  async function saveGuruTokenToServer(tokenValue) {
    const grade = el.pgGradeInput.value.trim();
    const { subjectName } = getSubjectFromControls(el.pgSubjectSelect, el.pgSubjectCustom);
    if (!grade || !subjectName) {
      alert('Pilih Kelas dan Mata Pelajaran terlebih dahulu.');
      return;
    }
    const clean = String(tokenValue || '').replace(/\s+/g, '').toUpperCase();
    el.btnPgSaveToken.disabled = true;
    el.pgTokenStatusMsg.textContent = '⏳ Menyimpan pengaturan token...';
    el.pgTokenStatusMsg.style.color = '#64748b';
    try {
      const res = await apiJson('/api/portal/guru-token-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolCode,
          guruName,
          nip: guruNip,
          scheduleId: activeScheduleId || 0,
          grade,
          subjectName,
          examToken: clean
        })
      });
      if (res.scheduleId > 0) {
        scheduleExamTokens[String(res.scheduleId)] = res.examToken || '';
      } else {
        examTokens[res.key] = res.examToken || '';
      }
      updateTokenBadgeUI(res.examToken || '');
      renderGuruAssignedPills();
      if (!isGuruOnlyMode) renderSchedulesTable();
      el.pgTokenStatusMsg.textContent = res.examToken
        ? `✅ Token ujian "${res.examToken}" berhasil disimpan! Bagikan token ini ke siswa untuk memulai ujian.`
        : '✅ Token dinonaktifkan. Siswa dapat langsung memulai ujian tanpa memasukkan token.';
      el.pgTokenStatusMsg.style.color = '#059669';
    } catch (err) {
      el.pgTokenStatusMsg.textContent = '❌ ' + err.message;
      el.pgTokenStatusMsg.style.color = '#dc2626';
    } finally {
      el.btnPgSaveToken.disabled = false;
    }
  }

  function updateGuruScheduleBanner() {
    const grade = el.pgGradeInput.value.trim();
    const { subjectName } = getSubjectFromControls(el.pgSubjectSelect, el.pgSubjectCustom);
    if (activeScheduleId > 0) {
      const exactSched = schedulesList.find(s => s.id === activeScheduleId);
      if (exactSched) {
        const desc = `${exactSched.examTitle ? '[' + exactSched.examTitle + '] ' : ''}${exactSched.subjectName} (${exactSched.grade}) — ${formatDateIndo(exactSched.examDate)} pukul ${exactSched.startTime}–${exactSched.endTime} (${exactSched.teacherName})`;
        el.pgScheduleInfoBanner.classList.remove('warning');
        el.pgScheduleInfoBanner.classList.add('info');
        el.pgScheduleInfoText.textContent = `📅 Jadwal Terpilih: ${desc}`;
        return;
      }
    }
    const matching = schedulesList.filter(s => {
      if (normKey(s.subjectName) !== normKey(subjectName)) return false;
      return scheduleMatchesGrade(s.grade, grade);
    });
    if (matching.length > 0) {
      const desc = matching.map(s => `${s.examTitle ? '[' + s.examTitle + '] ' : ''}${formatDateIndo(s.examDate)} pukul ${s.startTime}–${s.endTime} (${s.teacherName})`).join(' | ');
      el.pgScheduleInfoBanner.classList.remove('warning');
      el.pgScheduleInfoBanner.classList.add('info');
      el.pgScheduleInfoText.textContent = `📅 Terjadwal di Portal Operator: ${desc}`;
    } else {
      el.pgScheduleInfoBanner.classList.remove('info');
      el.pgScheduleInfoBanner.classList.add('warning');
      el.pgScheduleInfoText.textContent = `⚠️ Kombinasi "${subjectName} — ${grade}" belum dijadwalkan di Portal Operator. Soal tetap bisa disimpan dan akan muncul di Portal Siswa begitu Operator menjadwalkannya.`;
    }
  }

  async function loadGuruQuestionsForSelection() {
    const grade = el.pgGradeInput.value.trim();
    const { subjectName } = getSubjectFromControls(el.pgSubjectSelect, el.pgSubjectCustom);
    updateGuruScheduleBanner();
    renderGuruAssignedPills();
    if (!grade || !subjectName) return;

    el.tQuestionsList.innerHTML = '<p class="muted">Memuat soal tersimpan...</p>';
    try {
      const url = `/api/portal/guru-questions?schoolCode=${encodeURIComponent(schoolCode)}&guruName=${encodeURIComponent(guruName)}&nip=${encodeURIComponent(guruNip)}&scheduleId=${encodeURIComponent(activeScheduleId || 0)}&grade=${encodeURIComponent(grade)}&subjectName=${encodeURIComponent(subjectName)}`;
      const data = await apiJson(url);
      currentQuestions = data.questions || [];
      const k = `${normKey(grade)}||${normKey(subjectName)}`;
      if (activeScheduleId > 0) {
        scheduleExamTokens[String(activeScheduleId)] = data.examToken || '';
      } else {
        examTokens[k] = data.examToken || '';
      }
      updateTokenBadgeUI(data.examToken || '');
      if (el.pgTokenStatusMsg) el.pgTokenStatusMsg.textContent = '';
      hasUnsavedChanges = false;
      el.pgSaveStatus.textContent = '';
      resetQuestionForm();
      renderGuruQuestionsList();
    } catch (err) {
      el.tQuestionsList.innerHTML = `<p class="error-text">${escapeHtml(err.message)}</p>`;
    }
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Gagal membaca file ' + file.name));
      reader.readAsDataURL(file);
    });
  }

  function renderFormImagesPreview() {
    el.tQImagesPreview.innerHTML = '';
    if (!draftFormImages || draftFormImages.length === 0) {
      el.tQImagesPreview.classList.add('hidden');
      return;
    }
    el.tQImagesPreview.classList.remove('hidden');
    draftFormImages.forEach((src, idx) => {
      const wrap = document.createElement('div');
      wrap.className = 'q-img-thumb-wrap';
      wrap.innerHTML = `
        <img src="${escapeHtml(src)}" alt="Preview Gambar Soal ${idx + 1}" />
        <button type="button" class="q-img-remove-btn" data-remove-img="${idx}" title="Hapus gambar">&times;</button>
      `;
      el.tQImagesPreview.appendChild(wrap);
    });
  }

  function resetQuestionForm() {
    el.tQEditIdx.value = '-1';
    el.tQFormTitle.textContent = '➕ Tambah Soal Baru';
    el.btnTSaveQ.textContent = '➕ Tambahkan ke Daftar Soal';
    el.btnTCancelQEdit.classList.add('hidden');
    el.tQText.value = '';
    el.tOpt0.value = '';
    el.tOpt1.value = '';
    el.tOpt2.value = '';
    el.tOpt3.value = '';
    el.tQAnswer.value = '0';
    el.tQImageInput.value = '';
    draftFormImages = [];
    renderFormImagesPreview();
  }

  function renderGuruQuestionsList() {
    const grade = el.pgGradeInput.value.trim();
    const { subjectName } = getSubjectFromControls(el.pgSubjectSelect, el.pgSubjectCustom);
    el.tQSummaryTitle.textContent = `📚 Daftar Soal: ${subjectName} (${grade})`;
    el.tQCountLabel.innerHTML = `Total: <strong>${currentQuestions.length} Soal</strong>` + (hasUnsavedChanges ? ' • <span style="color:#d97706;">Belum disimpan</span>' : '');
    if (el.guruNavCountQuestions) {
      el.guruNavCountQuestions.textContent = String(currentQuestions.length);
    }

    if (currentQuestions.length === 0) {
      el.tQuestionsList.innerHTML = `
        <div class="adm-subpanel" style="text-align:center;">
          <p class="muted">Belum ada soal tersimpan untuk <strong>${escapeHtml(subjectName)} (${escapeHtml(grade)})</strong>. Tambahkan soal dari file dokumen, form di atas, atau isi contoh soal.</p>
        </div>
      `;
      return;
    }

    const letters = ['A', 'B', 'C', 'D', 'E'];
    el.tQuestionsList.innerHTML = '';
    currentQuestions.forEach((item, idx) => {
      const card = document.createElement('div');
      card.className = 'adm-q-card';
      const imgsHtml = (item.images && item.images.length > 0)
        ? `<div class="adm-q-images">${item.images.map((u, i) => `<img src="${escapeHtml(u)}" alt="Gambar Soal ${idx + 1}-${i + 1}" />`).join('')}</div>`
        : '';
      const optsHtml = (item.options || []).map((opt, oIdx) => {
        const isCorr = oIdx === item.answer;
        return `<div class="adm-q-opt ${isCorr ? 'is-correct' : ''}"><strong>${letters[oIdx] || oIdx}.</strong> ${escapeHtml(opt)} ${isCorr ? '✅' : ''}</div>`;
      }).join('');
      card.innerHTML = `
        <div class="adm-q-card-head">
          <span class="pill-badge">Soal #${idx + 1}${item.images && item.images.length > 0 ? ' • 🖼️ ' + item.images.length + ' Gambar' : ''}</span>
          <div class="proctor-btns">
            <button type="button" class="btn btn-outline btn-xs" data-tq-action="edit" data-tq-idx="${idx}">✏️ Ubah</button>
            <button type="button" class="btn btn-danger-outline btn-xs" data-tq-action="delete" data-tq-idx="${idx}">🗑️ Hapus</button>
          </div>
        </div>
        <div class="adm-q-card-text">${escapeHtml(item.q)}</div>
        ${imgsHtml}
        <div class="adm-q-opts">${optsHtml}</div>
      `;
      el.tQuestionsList.appendChild(card);
    });
  }

  function parseBulkQuestionsInput(rawText) {
    const trimmed = (rawText || '').trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed;
    }
    const lines = trimmed.split(/\r?\n/);
    const items = [];
    let cur = null;
    function pushCur() {
      if (cur && cur.q && cur.options.length >= 2 && cur.answer >= 0 && cur.answer < cur.options.length) {
        items.push(cur);
      }
      cur = null;
    }
    const optMap = { A: 0, B: 1, C: 2, D: 3, E: 4 };
    lines.forEach(rawLine => {
      const line = rawLine.trim();
      if (!line) {
        if (cur && cur.options.length >= 2 && cur.answer >= 0) pushCur();
        return;
      }
      const keyMatch = line.match(/^(?:kunci|jawaban)\s*[:=-]\s*([A-Ea-e])/i);
      if (keyMatch && cur) {
        const idx = optMap[keyMatch[1].toUpperCase()];
        if (typeof idx === 'number') cur.answer = idx;
        return;
      }
      const optMatch = line.match(/^([A-Ea-e])[.)]\s+(.+)$/);
      if (optMatch && cur) {
        cur.options.push(optMatch[2].trim());
        return;
      }
      const qNumMatch = line.match(/^\d+[.)]\s+(.+)$/);
      if (qNumMatch) {
        pushCur();
        cur = { q: qNumMatch[1].trim(), options: [], answer: -1, images: [] };
        return;
      }
      if (!cur) cur = { q: line, options: [], answer: -1, images: [] };
      else if (cur.options.length === 0) cur.q += ' ' + line;
    });
    pushCur();
    return items;
  }

  async function saveGuruQuestionsToServer() {
    const grade = el.pgGradeInput.value.trim();
    const { subjectName } = getSubjectFromControls(el.pgSubjectSelect, el.pgSubjectCustom);
    if (!grade || !subjectName) {
      alert('Pilih Kelas dan Mata Pelajaran terlebih dahulu.');
      return;
    }

    el.btnPgSaveAll.disabled = true;
    if (el.btnTQuickSaveAll) el.btnTQuickSaveAll.disabled = true;
    const origText = el.btnPgSaveAll.textContent;
    const setSaveMsg = (msg, color) => {
      el.pgSaveStatus.textContent = msg;
      el.pgSaveStatus.style.color = color;
      if (el.tQuickSaveStatus) {
        el.tQuickSaveStatus.textContent = msg;
        el.tQuickSaveStatus.style.color = color;
      }
    };
    setSaveMsg('⏳ Menyimpan soal ke server sekolah...', '#64748b');
    try {
      const fullPayload = JSON.stringify({
        schoolCode,
        guruName,
        nip: guruNip,
        scheduleId: activeScheduleId || 0,
        grade,
        subjectName,
        append: false,
        allowEmpty: currentQuestions.length === 0,
        questions: currentQuestions
      });

      if (fullPayload.length <= 1400000) {
        await apiJson('/api/portal/guru-questions-save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: fullPayload
        });
      } else {
        // Chunked batch save agar soal dengan banyak gambar bebas 413
        const chunks = [];
        let curChunk = [];
        let curSize = 0;
        for (const qItem of currentQuestions) {
          const itemLen = JSON.stringify(qItem).length;
          if (curChunk.length > 0 && curSize + itemLen > 1100000) {
            chunks.push(curChunk);
            curChunk = [];
            curSize = 0;
          }
          curChunk.push(qItem);
          curSize += itemLen;
        }
        if (curChunk.length > 0) chunks.push(curChunk);

        for (let i = 0; i < chunks.length; i++) {
          const progLabel = `⏳ Mengunggah (${i + 1}/${chunks.length})...`;
          el.btnPgSaveAll.textContent = progLabel;
          if (el.btnTQuickSaveAll) el.btnTQuickSaveAll.textContent = progLabel;
          await apiJson('/api/portal/guru-questions-save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              schoolCode,
              guruName,
              nip: guruNip,
              scheduleId: activeScheduleId || 0,
              grade,
              subjectName,
              append: i > 0,
              questions: chunks[i]
            })
          });
        }
      }

      hasUnsavedChanges = false;
      setSaveMsg(`✅ ${currentQuestions.length} soal untuk ${subjectName} (${grade}) berhasil disimpan ke server sekolah!`, '#059669');

      if (isGuruOnlyMode) await loadGuruBootstrap();
      else await loadOperatorData();
      renderGuruQuestionsList();
    } catch (err) {
      setSaveMsg('❌ ' + err.message, '#dc2626');
      alert(err.message);
    } finally {
      el.btnPgSaveAll.disabled = false;
      el.btnPgSaveAll.textContent = origText;
      if (el.btnTQuickSaveAll) {
        el.btnTQuickSaveAll.disabled = false;
        el.btnTQuickSaveAll.textContent = origText;
      }
    }
  }

  // ==================== REKAPITULASI HASIL SISWA ====================
  let recapPollInterval = null;
  let recapFetching = false;

  async function loadRecapData(opts) {
    if (recapFetching) return;
    const silent = Boolean(opts && opts.silent);
    const grade = el.recapGradeFilter.value || 'all';
    const subj = el.recapSubjectFilter.value || 'all';
    const q = el.recapSearch.value.trim();
    if (!silent) {
      el.proctorTableBody.innerHTML = '<tr><td colspan="10" style="text-align:center;color:#64748b;">Memuat hasil ujian siswa...</td></tr>';
    }

    recapFetching = true;
    try {
      const url = `/api/portal/submissions?schoolCode=${encodeURIComponent(schoolCode)}&guruName=${encodeURIComponent(guruName)}&nip=${encodeURIComponent(guruNip)}&grade=${encodeURIComponent(grade)}&subjectName=${encodeURIComponent(subj)}&q=${encodeURIComponent(q)}`;
      const data = await apiJson(url);
      const nextList = data.submissions || [];
      const nextSnaps = data.recentSnapshots || [];
      const recapSig = nextList.map(r => `${r.id}:${r.submittedAt}:${r.score}:${r.exitCount}`).join('|');
      const snapSig = nextSnaps.map(s => `${s.time}:${s.studentName}:${(s.dataUrl || '').length}`).join('|');

      recapCache = nextList;
      if (!silent || recapSig !== lastRecapSignature) {
        lastRecapSignature = recapSig;
        populateRecapFilters(data.availableGrades || [], data.availableSubjects || []);
        renderRecapStats();
        renderRecapTable();
      }
      if (!silent || snapSig !== lastSnapSignature) {
        lastSnapSignature = snapSig;
        renderEvidenceGrid(nextSnaps);
      }
      const syncEl = document.getElementById('recap-live-sync-status');
      if (syncEl) {
        syncEl.textContent = `🔄 Otomatis masuk (${new Date().toLocaleTimeString('id-ID')})`;
      }
    } catch (err) {
      if (!silent) {
        el.proctorTableBody.innerHTML = `<tr><td colspan="11" class="error-text">${escapeHtml(err.message)}</td></tr>`;
      }
    } finally {
      recapFetching = false;
    }
  }

  function startRecapAutoSync() {
    stopRecapAutoSync();
    const jitter = Math.floor(Math.random() * 2000);
    recapPollInterval = setInterval(() => {
      if (!el.paneRecap || el.paneRecap.classList.contains('hidden')) return;
      if (document.hidden) return;
      loadRecapData({ silent: true });
    }, 12000 + jitter);
  }

  function stopRecapAutoSync() {
    if (recapPollInterval) {
      clearInterval(recapPollInterval);
      recapPollInterval = null;
    }
  }

  let livePollInterval = null;
  let liveFetching = false;
  let liveCache = [];
  const RTC_ICE_SERVERS = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }
  ];
  const MAX_CONCURRENT_WEBRTC_VIEWERS = 10;
  const rtcViewerId = `guru-${Math.random().toString(36).slice(2, 10)}`;
  const rtcPeers = new Map();
  const liveCardMap = new Map();
  let rtcTeacherSinceId = 0;
  let rtcPollTimer = null;
  let activeZoomSessionId = 0;

  function formatRemainingTime(sec) {
    const s = Math.max(0, Number(sec || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function updateZoomModalMedia(sessionId) {
    if (!activeZoomSessionId || activeZoomSessionId !== sessionId) return;
    if (el.modalSubmDetail && el.modalSubmDetail.classList.contains('hidden')) {
      activeZoomSessionId = 0;
      return;
    }
    const item = (liveCache || []).find(x => Number(x.id) === sessionId);
    const zoomVideo = document.getElementById('live-zoom-video');
    const zoomImg = document.getElementById('live-zoom-fallback');
    const zoomBadge = document.getElementById('live-zoom-mode-badge');
    const zoomMeta = document.getElementById('live-zoom-meta');
    const peer = rtcPeers.get(sessionId);
    const hasLiveStream = Boolean(peer && peer.stream && peer.connected);

    if (zoomVideo && hasLiveStream) {
      if (zoomVideo.srcObject !== peer.stream) {
        zoomVideo.srcObject = peer.stream;
      }
      zoomVideo.play().catch(() => {});
      zoomVideo.classList.remove('hidden');
      if (zoomImg) zoomImg.classList.add('hidden');
    } else if (zoomImg && item && item.latestSnapshot) {
      if (zoomImg.dataset.lastSrc !== item.latestSnapshot) {
        zoomImg.src = item.latestSnapshot;
        zoomImg.dataset.lastSrc = item.latestSnapshot;
      }
      zoomImg.classList.remove('hidden');
      if (zoomVideo) zoomVideo.classList.add('hidden');
    }

    if (zoomBadge) {
      zoomBadge.textContent = hasLiveStream ? '🔴 LIVE VIDEO REAL-TIME' : '📡 LIVE FRAME';
      zoomBadge.classList.toggle('is-stream', hasLiveStream);
    }

    if (zoomMeta && item) {
      zoomMeta.innerHTML = `
        <strong>${escapeHtml(item.grade)} • ${escapeHtml(item.subjectName)}</strong><br/>
        Soal #${Number(item.currentQuestion || 1)}/${Math.max(1, Number(item.totalQuestions || 0))} • Terjawab ${Number(item.answeredCount || 0)} • Sisa ${formatRemainingTime(item.remainingSeconds)}<br/>
        Keluar Tab ${Number(item.exitCount || 0)}/${Number(item.maxExits || 3)} • Kamera ${Number(item.cameraViolations || 0)}x<br/>
        Status: ${escapeHtml(item.cameraStatusText || item.lastEventText || '-')}
      `;
    }
  }

  function applyPeerVideoToCard(sessionId) {
    const cardEntry = liveCardMap.get(sessionId);
    const peer = rtcPeers.get(sessionId);
    if (!cardEntry) {
      updateZoomModalMedia(sessionId);
      return;
    }
    const streamReady = Boolean(peer && peer.stream && peer.connected);
    if (streamReady) {
      if (cardEntry.videoEl.srcObject !== peer.stream) {
        cardEntry.videoEl.srcObject = peer.stream;
      }
      cardEntry.videoEl.play().catch(() => {});
      cardEntry.videoEl.classList.remove('hidden');
      cardEntry.imgEl.classList.add('hidden');
      cardEntry.placeholderEl.classList.add('hidden');
      cardEntry.camModeTagEl.textContent = '🔴 LIVE';
      cardEntry.camModeTagEl.classList.add('is-stream');
      cardEntry.camModeTagEl.classList.remove('hidden');
    } else {
      cardEntry.videoEl.classList.add('hidden');
      if (cardEntry.lastSnap) {
        cardEntry.imgEl.classList.remove('hidden');
        cardEntry.placeholderEl.classList.add('hidden');
        cardEntry.camModeTagEl.textContent = (peer && !peer.failedAt) ? '⏳ HUBUNGKAN VIDEO' : '📡 LIVE';
        cardEntry.camModeTagEl.classList.remove('is-stream');
        cardEntry.camModeTagEl.classList.remove('hidden');
      } else {
        cardEntry.imgEl.classList.add('hidden');
        cardEntry.placeholderEl.classList.remove('hidden');
        cardEntry.camModeTagEl.classList.add('hidden');
      }
    }
    updateZoomModalMedia(sessionId);
  }

  function sendTeacherRtcSignal(sessionId, signalType, payload) {
    if (!guruNip || !schoolCode || !sessionId) return;
    apiJson('/api/portal/rtc-teacher-signal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schoolCode,
        guruName,
        nip: guruNip,
        viewerId: rtcViewerId,
        sessionId,
        signalType,
        payload: payload || {}
      })
    }).catch(() => {});
  }

  function closeLiveRtcPeer(sessionId, notifyStudent) {
    const peer = rtcPeers.get(sessionId);
    if (!peer) return;
    if (peer.connectTimeout) clearTimeout(peer.connectTimeout);
    if (peer.disconnectTimer) clearTimeout(peer.disconnectTimer);
    try { peer.pc.close(); } catch (e) {}
    rtcPeers.delete(sessionId);
    if (notifyStudent) sendTeacherRtcSignal(sessionId, 'bye', {});
    applyPeerVideoToCard(sessionId);
  }

  function closeAllLiveRtc() {
    if (rtcPollTimer) {
      clearInterval(rtcPollTimer);
      rtcPollTimer = null;
    }
    activeZoomSessionId = 0;
    Array.from(rtcPeers.keys()).forEach(sid => closeLiveRtcPeer(sid, true));
    liveCardMap.clear();
    if (el.liveMonitorGrid) el.liveMonitorGrid.innerHTML = '';
    rtcTeacherSinceId = 0;
  }

  function startTeacherRtcPoll() {
    if (rtcPollTimer) return;
    rtcPollTimer = setInterval(async () => {
      if (!guruNip || !schoolCode || !el.paneLive || el.paneLive.classList.contains('hidden') || document.hidden) {
        return;
      }
      const needsSignals = Array.from(rtcPeers.values()).some(p => !p.connected && !p.failedAt);
      if (!needsSignals) {
        clearInterval(rtcPollTimer);
        rtcPollTimer = null;
        return;
      }
      try {
        const url = `/api/portal/rtc-teacher-poll?schoolCode=${encodeURIComponent(schoolCode)}&guruName=${encodeURIComponent(guruName)}&nip=${encodeURIComponent(guruNip)}&viewerId=${encodeURIComponent(rtcViewerId)}&sinceId=${encodeURIComponent(rtcTeacherSinceId)}`;
        const data = await apiJson(url);
        const signals = (data && data.signals) || [];
        for (const sig of signals) {
          if (!sig || !sig.id || sig.id <= rtcTeacherSinceId) continue;
          rtcTeacherSinceId = sig.id;
          const sid = Number(sig.sessionId || 0);
          const peer = rtcPeers.get(sid);
          if (!peer) continue;
          if (sig.signalType === 'answer' && sig.payload && sig.payload.sdp) {
            try {
              await peer.pc.setRemoteDescription(new RTCSessionDescription(sig.payload));
              peer.remoteDescSet = true;
              for (const cand of peer.pendingIce) {
                try { await peer.pc.addIceCandidate(new RTCIceCandidate(cand)); } catch (e) {}
              }
              peer.pendingIce = [];
            } catch (e) {}
          } else if (sig.signalType === 'ice' && sig.payload) {
            if (peer.remoteDescSet) {
              try { await peer.pc.addIceCandidate(new RTCIceCandidate(sig.payload)); } catch (e) {}
            } else {
              peer.pendingIce.push(sig.payload);
            }
          } else if (sig.signalType === 'bye') {
            peer.failedAt = Date.now();
            applyPeerVideoToCard(sid);
          }
        }
      } catch (e) {}
    }, 480);
  }

  async function startTeacherRtcPeer(sessionId) {
    if (typeof RTCPeerConnection === 'undefined') return;
    const prev = rtcPeers.get(sessionId);
    if (prev) {
      if (prev.connected) return;
      if (!prev.failedAt && Date.now() - prev.startedAt < 9000) return;
      if (prev.failedAt && Date.now() - prev.failedAt < 10000) return;
      closeLiveRtcPeer(sessionId, false);
    }

    const pc = new RTCPeerConnection({ iceServers: RTC_ICE_SERVERS });
    const entry = {
      sessionId,
      pc,
      stream: null,
      connected: false,
      remoteDescSet: false,
      pendingIce: [],
      startedAt: Date.now(),
      failedAt: 0,
      connectTimeout: null,
      disconnectTimer: null
    };
    rtcPeers.set(sessionId, entry);

    try {
      pc.addTransceiver('video', { direction: 'recvonly' });
    } catch (e) {}

    pc.ontrack = ev => {
      if (rtcPeers.get(sessionId) !== entry) return;
      entry.stream = (ev.streams && ev.streams[0]) ? ev.streams[0] : new MediaStream([ev.track]);
      entry.connected = true;
      entry.failedAt = 0;
      if (entry.connectTimeout) {
        clearTimeout(entry.connectTimeout);
        entry.connectTimeout = null;
      }
      applyPeerVideoToCard(sessionId);
    };

    pc.onicecandidate = ev => {
      if (ev.candidate && rtcPeers.get(sessionId) === entry) {
        sendTeacherRtcSignal(sessionId, 'ice', ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate);
      }
    };

    pc.onconnectionstatechange = () => {
      if (rtcPeers.get(sessionId) !== entry) return;
      const st = pc.connectionState;
      if (st === 'connected') {
        entry.connected = true;
        entry.failedAt = 0;
        if (entry.connectTimeout) {
          clearTimeout(entry.connectTimeout);
          entry.connectTimeout = null;
        }
        if (entry.disconnectTimer) {
          clearTimeout(entry.disconnectTimer);
          entry.disconnectTimer = null;
        }
        applyPeerVideoToCard(sessionId);
      } else if (st === 'failed' || st === 'closed') {
        entry.connected = false;
        entry.failedAt = Date.now();
        applyPeerVideoToCard(sessionId);
      } else if (st === 'disconnected') {
        if (!entry.disconnectTimer) {
          entry.disconnectTimer = setTimeout(() => {
            if (rtcPeers.get(sessionId) === entry && entry.pc.connectionState !== 'connected') {
              entry.connected = false;
              entry.failedAt = Date.now();
              applyPeerVideoToCard(sessionId);
            }
          }, 4500);
        }
      }
    };

    entry.connectTimeout = setTimeout(() => {
      if (rtcPeers.get(sessionId) === entry && !entry.connected) {
        entry.failedAt = Date.now();
        applyPeerVideoToCard(sessionId);
      }
    }, 9500);

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendTeacherRtcSignal(sessionId, 'offer', { type: offer.type, sdp: offer.sdp });
      startTeacherRtcPoll();
    } catch (e) {
      entry.failedAt = Date.now();
      applyPeerVideoToCard(sessionId);
    }
  }

  function syncTeacherRtcPeers(list) {
    if (typeof RTCPeerConnection === 'undefined') return;
    if (!el.paneLive || el.paneLive.classList.contains('hidden')) return;
    const cameraSessions = (list || []).filter(s => !s.cameraSimulated && s.cameraState !== 'off');
    const targetIds = new Set();
    if (activeZoomSessionId && cameraSessions.some(s => Number(s.id) === activeZoomSessionId)) {
      targetIds.add(activeZoomSessionId);
    }
    for (const s of cameraSessions) {
      if (targetIds.size >= MAX_CONCURRENT_WEBRTC_VIEWERS) break;
      targetIds.add(Number(s.id));
    }
    Array.from(rtcPeers.keys()).forEach(sid => {
      if (!targetIds.has(sid)) {
        closeLiveRtcPeer(sid, true);
      }
    });
    targetIds.forEach(sid => {
      startTeacherRtcPeer(sid);
    });
  }

  function openLiveZoomModal(sessionId) {
    const item = (liveCache || []).find(x => Number(x.id) === sessionId);
    if (!item) return;
    activeZoomSessionId = sessionId;
    startTeacherRtcPeer(sessionId);
    el.submDetailTitle.textContent = `📹 Video Live Siswa: ${item.studentName} (${item.nisn})`;
    el.submDetailBody.innerHTML = `
      <div style="text-align:center;">
        <div class="live-zoom-video-wrap">
          <video id="live-zoom-video" class="hidden" autoplay playsinline muted></video>
          <img id="live-zoom-fallback" class="hidden" alt="Kamera Siswa" />
          <span id="live-zoom-mode-badge" class="live-cam-mode-badge">📡 LIVE FRAME</span>
        </div>
        <p id="live-zoom-meta" class="muted" style="margin-top:10px;"></p>
      </div>
    `;
    el.modalSubmDetail.classList.remove('hidden');
    updateZoomModalMedia(sessionId);
  }

  function populateLiveFilters(availableGrades, availableSubjects) {
    if (el.liveGradeFilter) {
      const prevG = el.liveGradeFilter.value || 'all';
      const gMap = new Map();
      (availableGrades || []).forEach(g => {
        const c = String(g || '').trim();
        if (c) gMap.set(normKey(c), c);
      });
      (liveCache || []).forEach(s => {
        const c = String(s.grade || '').trim();
        if (c) gMap.set(normKey(c), c);
      });
      const sortedG = Array.from(gMap.values()).sort(naturalCompare);
      el.liveGradeFilter.innerHTML = '<option value="all">Semua Kelas</option>' +
        sortedG.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');
      if (prevG !== 'all' && Array.from(el.liveGradeFilter.options).some(o => o.value === prevG)) {
        el.liveGradeFilter.value = prevG;
      }
    }
    if (el.liveSubjectFilter) {
      const prevS = el.liveSubjectFilter.value || 'all';
      const sMap = new Map();
      (availableSubjects || []).forEach(s => {
        const c = String(s || '').trim();
        if (c) sMap.set(normKey(c), c);
      });
      (liveCache || []).forEach(s => {
        const c = String(s.subjectName || '').trim();
        if (c) sMap.set(normKey(c), c);
      });
      const sortedS = Array.from(sMap.values()).sort(naturalCompare);
      el.liveSubjectFilter.innerHTML = '<option value="all">Semua Pelajaran</option>' +
        sortedS.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
      if (prevS !== 'all' && Array.from(el.liveSubjectFilter.options).some(o => o.value === prevS)) {
        el.liveSubjectFilter.value = prevS;
      }
    }
  }

  function renderLiveMonitorGrid(stats) {
    if (!el.liveMonitorGrid) return;
    const list = liveCache || [];
    const st = stats || { totalActive: list.length, totalAlerts: 0, totalCameraOn: 0 };
    if (el.liveStatActive) el.liveStatActive.textContent = String(st.totalActive || list.length);
    if (el.liveStatAlerts) el.liveStatAlerts.textContent = String(st.totalAlerts || 0);
    if (el.liveStatCameras) el.liveStatCameras.textContent = String(st.totalCameraOn || 0);
    if (el.guruLiveBadge) el.guruLiveBadge.textContent = String(st.totalActive || list.length);

    if (list.length === 0) {
      Array.from(rtcPeers.keys()).forEach(sid => closeLiveRtcPeer(sid, false));
      liveCardMap.clear();
      el.liveMonitorGrid.innerHTML = '<p class="muted" style="grid-column:1 / -1;">Belum ada siswa yang sedang mengerjakan ujian saat ini. Saat siswa mulai mengerjakan ujian sesuai jadwal Anda, pergerakan &amp; kamera siswa otomatis muncul di sini.</p>';
      return;
    }

    const emptyNotice = el.liveMonitorGrid.querySelector('p.muted');
    if (emptyNotice) emptyNotice.remove();

    const activeIds = new Set(list.map(s => Number(s.id)));
    Array.from(liveCardMap.keys()).forEach(sid => {
      if (!activeIds.has(sid)) {
        const old = liveCardMap.get(sid);
        if (old && old.card && old.card.parentNode === el.liveMonitorGrid) {
          old.card.remove();
        }
        liveCardMap.delete(sid);
        closeLiveRtcPeer(sid, false);
      }
    });

    list.forEach((s, idx) => {
      const sid = Number(s.id);
      const isAlarm = s.status === 'ALARM';
      const isCamAlert = s.status === 'CAM_ALERT';
      const pillCls = isAlarm ? 'alarm' : isCamAlert ? 'cam' : 'ok';
      const pillText = isAlarm
        ? '🚨 Keluar Tab / Alarm'
        : isCamAlert
          ? '⚠️ Gerakan Kamera'
          : (s.cameraSimulated ? '🖥️ Simulasi Kamera' : '🟢 Mengerjakan');
      const totalQ = Math.max(1, Number(s.totalQuestions || 0));
      const answered = Math.min(totalQ, Number(s.answeredCount || 0));
      const pct = Math.round((answered / totalQ) * 100);
      const secText = s.secondsAgo <= 6 ? 'Real-time' : `${s.secondsAgo} dtk lalu`;

      let entry = liveCardMap.get(sid);
      if (!entry) {
        const card = document.createElement('div');
        card.className = 'live-student-card';
        card.dataset.liveSessionId = String(sid);
        card.innerHTML = `
          <div class="live-card-head">
            <div>
              <div class="live-student-name"></div>
              <div class="live-student-meta"></div>
            </div>
            <span class="live-status-pill"></span>
          </div>
          <div class="live-cam-box" data-live-zoom="${sid}" title="Klik untuk memperbesar video kamera langsung">
            <img class="live-cam-fallback hidden" alt="Kamera Live" />
            <video class="live-cam-video hidden" autoplay playsinline muted></video>
            <div class="live-cam-placeholder"></div>
            <span class="live-cam-mode-badge hidden"></span>
            <div class="live-cam-overlay-tag">
              <span class="live-cam-left"></span>
              <span class="live-cam-right"></span>
            </div>
          </div>
          <div class="live-progress-wrap">
            <div class="live-progress-row">
              <span class="live-prog-left"></span>
              <span class="live-prog-timer"></span>
            </div>
            <div class="live-progress-bar">
              <div class="live-progress-fill"></div>
            </div>
          </div>
          <div class="live-meta-chips"></div>
          <div class="live-event-line"></div>
        `;
        entry = {
          card,
          nameEl: card.querySelector('.live-student-name'),
          metaEl: card.querySelector('.live-student-meta'),
          pillEl: card.querySelector('.live-status-pill'),
          videoEl: card.querySelector('.live-cam-video'),
          imgEl: card.querySelector('.live-cam-fallback'),
          placeholderEl: card.querySelector('.live-cam-placeholder'),
          camModeTagEl: card.querySelector('.live-cam-mode-badge'),
          camLeftEl: card.querySelector('.live-cam-left'),
          camRightEl: card.querySelector('.live-cam-right'),
          progLeftEl: card.querySelector('.live-prog-left'),
          timerEl: card.querySelector('.live-prog-timer'),
          progFillEl: card.querySelector('.live-progress-fill'),
          chipsEl: card.querySelector('.live-meta-chips'),
          eventEl: card.querySelector('.live-event-line'),
          lastSnap: ''
        };
        liveCardMap.set(sid, entry);
      }

      entry.card.className = 'live-student-card' + (isAlarm ? ' is-alert' : isCamAlert ? ' is-cam-alert' : '');
      entry.nameEl.innerHTML = `${escapeHtml(s.studentName)} <span style="font-weight:600;color:#78350f;">(${escapeHtml(s.nisn)})</span>`;
      entry.metaEl.textContent = `${s.grade} • ${s.subjectName}`;
      entry.pillEl.className = `live-status-pill ${pillCls}`;
      entry.pillEl.textContent = pillText;
      entry.placeholderEl.textContent = s.cameraSimulated
        ? '🖥️ Mode Simulasi Kamera Aktif'
        : '📷 Menghubungkan video kamera siswa...';

      if (s.latestSnapshot && s.latestSnapshot !== entry.lastSnap) {
        entry.lastSnap = s.latestSnapshot;
        entry.imgEl.src = s.latestSnapshot;
      }

      entry.camLeftEl.textContent = s.cameraStatusText || (s.cameraSimulated ? 'Simulasi' : 'Kamera Aktif');
      entry.camRightEl.textContent = `🕒 ${secText}`;
      entry.progLeftEl.textContent = `Soal #${Number(s.currentQuestion || 1)} dari ${totalQ} • Terjawab ${answered}/${totalQ}`;
      entry.timerEl.textContent = `⏱️ ${formatRemainingTime(s.remainingSeconds)}`;
      entry.progFillEl.style.width = `${pct}%`;

      entry.chipsEl.innerHTML = `
        <span class="live-meta-chip${Number(s.exitCount || 0) > 0 ? ' danger' : ''}">🚪 Keluar Tab: ${Number(s.exitCount || 0)}/${Number(s.maxExits || 3)}</span>
        <span class="live-meta-chip${Number(s.cameraViolations || 0) > 0 ? ' danger' : ''}">📷 Kamera: ${Number(s.cameraViolations || 0)}x</span>
        ${Number(s.flaggedCount || 0) > 0 ? `<span class="live-meta-chip">🚩 Ragu: ${Number(s.flaggedCount)}</span>` : ''}
      `;
      entry.eventEl.textContent = s.lastEventText || 'Sedang mengerjakan ujian';

      const currentChild = el.liveMonitorGrid.children[idx];
      if (currentChild !== entry.card) {
        el.liveMonitorGrid.insertBefore(entry.card, currentChild || null);
      }
      applyPeerVideoToCard(sid);
    });

    syncTeacherRtcPeers(list);
  }

  async function loadLiveSessions(opts) {
    const silent = Boolean(opts && opts.silent);
    if (!guruNip || !schoolCode) return;
    if (liveFetching) return;
    const grade = el.liveGradeFilter ? el.liveGradeFilter.value : 'all';
    const subj = el.liveSubjectFilter ? el.liveSubjectFilter.value : 'all';
    const q = el.liveSearch ? el.liveSearch.value.trim() : '';

    if (!silent && el.liveMonitorGrid && liveCache.length === 0) {
      el.liveMonitorGrid.innerHTML = '<p class="muted" style="grid-column:1 / -1;">Memuat pantauan video langsung...</p>';
    }
    liveFetching = true;
    try {
      const url = `/api/portal/live-sessions?schoolCode=${encodeURIComponent(schoolCode)}&guruName=${encodeURIComponent(guruName)}&nip=${encodeURIComponent(guruNip)}&grade=${encodeURIComponent(grade)}&subjectName=${encodeURIComponent(subj)}&q=${encodeURIComponent(q)}`;
      const data = await apiJson(url);
      liveCache = data.sessions || [];
      populateLiveFilters(data.availableGrades || [], data.availableSubjects || []);
      renderLiveMonitorGrid(data.stats);
      if (el.liveSyncStatus) {
        const connectedStreams = Array.from(rtcPeers.values()).filter(p => p.connected).length;
        el.liveSyncStatus.textContent = connectedStreams > 0
          ? `🔴 Live Video Real-Time Aktif (${connectedStreams} stream)`
          : `🔴 Live Pantauan Aktif (${new Date().toLocaleTimeString('id-ID')})`;
      }
    } catch (err) {
      if (!silent && el.liveMonitorGrid) {
        el.liveMonitorGrid.innerHTML = `<p class="error-text" style="grid-column:1 / -1;">${escapeHtml(err.message)}</p>`;
      }
    } finally {
      liveFetching = false;
    }
  }

  function startLiveAutoSync() {
    stopLiveAutoSync({ keepPeers: true });
    const jitter = Math.floor(Math.random() * 400);
    livePollInterval = setInterval(() => {
      if (!el.paneLive || el.paneLive.classList.contains('hidden')) return;
      if (document.hidden) return;
      loadLiveSessions({ silent: true });
    }, 1800 + jitter);
  }

  function stopLiveAutoSync(opts) {
    if (livePollInterval) {
      clearInterval(livePollInterval);
      livePollInterval = null;
    }
    if (!opts || !opts.keepPeers) {
      closeAllLiveRtc();
    }
  }

  function renderRecapStats() {
    const list = recapCache;
    el.recapStatTotal.textContent = String(list.length);
    if (list.length === 0) {
      el.recapStatAvg.textContent = '-';
      el.recapStatMax.textContent = '-';
      el.recapStatViolations.textContent = '0';
      return;
    }
    const avg = Math.round(list.reduce((s, r) => s + Number(r.score || 0), 0) / list.length);
    const maxScore = Math.max(...list.map(r => Number(r.score || 0)));
    const totalViol = list.reduce((s, r) => s + Number(r.exitCount || 0) + Number(r.cameraViolations || 0), 0);
    el.recapStatAvg.textContent = String(avg);
    el.recapStatMax.textContent = String(maxScore);
    el.recapStatViolations.textContent = String(totalViol);
  }

  function naturalCompare(a, b) {
    return String(a || '').trim().localeCompare(String(b || '').trim(), 'id', { numeric: true, sensitivity: 'base' });
  }

  function populateRecapFilters(availableGrades, availableSubjects) {
    const isGuruScoped = Boolean(guruNip);
    if (el.recapGradeFilter) {
      const prevGrade = el.recapGradeFilter.value || 'all';
      const gradeMap = new Map();
      if (!isGuruScoped) {
        (classesList || []).forEach(c => {
          const g = String(c.gradeName || c || '').trim();
          if (g) gradeMap.set(normKey(g), g);
        });
      }
      (availableGrades || []).forEach(g => {
        const clean = String(g || '').trim();
        if (clean) gradeMap.set(normKey(clean), clean);
      });
      (recapCache || []).forEach(r => {
        const clean = String(r.grade || '').trim();
        if (clean) gradeMap.set(normKey(clean), clean);
      });
      const sortedGrades = Array.from(gradeMap.values()).sort(naturalCompare);
      el.recapGradeFilter.innerHTML = '<option value="all">Semua Kelas</option>' +
        sortedGrades.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');
      if (prevGrade !== 'all' && Array.from(el.recapGradeFilter.options).some(o => o.value === prevGrade)) {
        el.recapGradeFilter.value = prevGrade;
      }
    }

    if (el.recapSubjectFilter) {
      const prevSubj = el.recapSubjectFilter.value || 'all';
      const subjMap = new Map();
      if (!isGuruScoped) {
        (window.SAS_SUBJECTS || []).forEach(s => {
          if (s && s.name) subjMap.set(normKey(s.name), s.name);
        });
        (teachersList || []).forEach(t => {
          if (t && t.subjectName) subjMap.set(normKey(t.subjectName), t.subjectName);
        });
      }
      (availableSubjects || []).forEach(s => {
        const clean = String(s || '').trim();
        if (clean) subjMap.set(normKey(clean), clean);
      });
      const sortedSubj = Array.from(subjMap.values()).sort(naturalCompare);
      el.recapSubjectFilter.innerHTML = '<option value="all">Semua Pelajaran</option>' +
        sortedSubj.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
      if (prevSubj !== 'all' && Array.from(el.recapSubjectFilter.options).some(o => o.value === prevSubj)) {
        el.recapSubjectFilter.value = prevSubj;
      }
    }
  }

  function getSortedRecapList() {
    const mode = (el.recapSortOrder && el.recapSortOrder.value) || 'grade-alpha';
    const list = (recapCache || []).slice();
    list.sort((a, b) => {
      if (mode === 'newest') {
        return String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')) || (Number(b.id || 0) - Number(a.id || 0));
      }
      if (mode === 'score-desc') {
        const diffScore = Number(b.score || 0) - Number(a.score || 0);
        if (diffScore !== 0) return diffScore;
        return naturalCompare(a.studentName, b.studentName);
      }
      if (mode === 'alpha') {
        const nameCmp = naturalCompare(a.studentName, b.studentName);
        if (nameCmp !== 0) return nameCmp;
        const gradeCmp = naturalCompare(a.grade, b.grade);
        if (gradeCmp !== 0) return gradeCmp;
        return naturalCompare(a.nisn, b.nisn);
      }
      // Default: Urut berdasarkan Kelas lalu Abjad Nama Siswa (A-Z)
      const gradeCmp = naturalCompare(a.grade, b.grade);
      if (gradeCmp !== 0) return gradeCmp;
      const nameCmp = naturalCompare(a.studentName, b.studentName);
      if (nameCmp !== 0) return nameCmp;
      const nisnCmp = naturalCompare(a.nisn, b.nisn);
      if (nisnCmp !== 0) return nisnCmp;
      return naturalCompare(a.subjectName, b.subjectName);
    });
    return list;
  }

  function renderRecapTable() {
    el.proctorTableBody.innerHTML = '';
    const sorted = getSortedRecapList();
    if (sorted.length === 0) {
      el.proctorTableBody.innerHTML = '<tr><td colspan="11" style="text-align:center;color:#64748b;">Belum ada jawaban siswa tersimpan sesuai filter ini.</td></tr>';
      return;
    }
    const sortMode = (el.recapSortOrder && el.recapSortOrder.value) || 'grade-alpha';
    const groupByGrade = sortMode === 'grade-alpha';
    const gradeCounts = {};
    if (groupByGrade) {
      sorted.forEach(item => {
        const gk = normKey(item.grade || '-');
        gradeCounts[gk] = (gradeCounts[gk] || 0) + 1;
      });
    }

    let lastGradeKey = null;
    let rowNum = 0;
    sorted.forEach(r => {
      if (groupByGrade) {
        const curGradeKey = normKey(r.grade || '-');
        if (curGradeKey !== lastGradeKey) {
          lastGradeKey = curGradeKey;
          rowNum = 0;
          const groupTr = document.createElement('tr');
          groupTr.className = 'recap-grade-group-row';
          groupTr.innerHTML = `<td colspan="11">🏫 <strong>${escapeHtml(r.grade || 'Tanpa Kelas')}</strong> <span class="recap-grade-count-pill">${gradeCounts[curGradeKey]} Siswa • Urut Abjad A–Z</span></td>`;
          el.proctorTableBody.appendChild(groupTr);
        }
      }
      rowNum += 1;
      const tr = document.createElement('tr');
      const dt = new Date(r.submittedAt).toLocaleString('id-ID');
      const ansChipsHtml = (r.answersList && r.answersList.length > 0)
        ? `<div class="recap-ans-chips">${r.answersList.map(a => {
            const cls = a.selected === '-' ? 'ans-blank' : (a.isCorrect ? 'ans-ok' : 'ans-bad');
            const mark = a.selected === '-' ? '' : (a.isCorrect ? '✓' : '✗');
            return `<span class="recap-ans-chip ${cls}" title="Soal ${a.no}: Jawab ${escapeHtml(a.selected)} (Kunci ${escapeHtml(a.correct)})">${a.no}:${escapeHtml(a.selected)}${mark}</span>`;
          }).join('')}</div>`
        : '<span class="muted">-</span>';
      tr.innerHTML = `
        <td style="text-align:center;font-weight:700;color:#64748b;">${rowNum}</td>
        <td><strong>${escapeHtml(r.studentName)}</strong><br><small>${escapeHtml(r.nisn)}</small></td>
        <td><strong>${escapeHtml(r.grade)}</strong><br><small>${escapeHtml(r.subjectName)}</small></td>
        <td>${escapeHtml(r.teacherName)}</td>
        <td><strong>${r.score}</strong> (${r.correctCount}/${r.totalQuestions})</td>
        <td>${ansChipsHtml}</td>
        <td>${escapeHtml(dt)}</td>
        <td>${r.exitCount} / ${r.maxExits}</td>
        <td>${r.cameraViolations}x</td>
        <td>${escapeHtml(r.submitLabel)}</td>
        <td>
          <div class="proctor-btns">
            <button type="button" class="btn btn-primary btn-xs" data-subm-action="view" data-subm-id="${r.id}">👁️ Lihat Jawaban</button>
            <button type="button" class="btn btn-danger-outline btn-xs" data-subm-action="delete" data-subm-id="${r.id}">🗑️</button>
          </div>
        </td>
      `;
      el.proctorTableBody.appendChild(tr);
    });
  }

  function renderEvidenceGrid(snapshots) {
    el.proctorEvidenceGrid.innerHTML = '';
    if (!snapshots || snapshots.length === 0) {
      el.proctorEvidenceGrid.innerHTML = '<p class="muted">Belum ada tangkapan kamera pelanggaran dari siswa.</p>';
      return;
    }
    snapshots.forEach(snap => {
      const card = document.createElement('div');
      card.className = 'evidence-card';
      card.innerHTML = `
        <img src="${escapeHtml(snap.dataUrl)}" alt="Bukti Kamera" />
        <div class="ev-body">
          <strong>${escapeHtml(snap.studentName)} (${escapeHtml(snap.grade)})</strong>
          <div>${escapeHtml(snap.subjectName)} • ${escapeHtml(snap.time)}</div>
          <div style="color:#b91c1c;margin-top:3px;">${escapeHtml(snap.reason)}</div>
        </div>
      `;
      el.proctorEvidenceGrid.appendChild(card);
    });
  }

  async function openSubmissionDetail(submId) {
    el.submDetailTitle.textContent = '📝 Memuat Lembar Jawaban Siswa...';
    el.submDetailBody.innerHTML = '<p class="muted">Mengambil detail jawaban dari server...</p>';
    el.modalSubmDetail.classList.remove('hidden');
    try {
      const data = await apiJson(`/api/portal/submission-detail?schoolCode=${encodeURIComponent(schoolCode)}&guruName=${encodeURIComponent(guruName)}&nip=${encodeURIComponent(guruNip)}&id=${encodeURIComponent(submId)}`);
      const s = data.submission;
      el.submDetailTitle.textContent = `📝 Lembar Jawaban: ${s.studentName} (${s.nisn}) — ${s.subjectName}`;
      const letters = ['A', 'B', 'C', 'D', 'E'];
      const answersHtml = (s.answersDetail || []).map(ans => {
        const cls = ans.selectedIndex === null ? 'blank' : ans.isCorrect ? 'correct' : 'wrong';
        const statusTag = ans.selectedIndex === null
          ? '<span class="inv-badge waiting">⚪ Tidak Dijawab</span>'
          : ans.isCorrect
          ? '<span class="inv-badge paid">✅ Benar</span>'
          : '<span class="inv-badge rejected">❌ Salah</span>';
        const selText = ans.selectedIndex !== null && ans.options[ans.selectedIndex] !== undefined
          ? `${letters[ans.selectedIndex]}. ${ans.options[ans.selectedIndex]}`
          : '(Kosong)';
        const corrText = ans.options[ans.correctIndex] !== undefined
          ? `${letters[ans.correctIndex]}. ${ans.options[ans.correctIndex]}`
          : '-';
        const imgsHtml = (ans.images && ans.images.length > 0)
          ? `<div class="adm-q-images">${ans.images.map(u => `<img src="${escapeHtml(u)}" alt="Gambar Soal" />`).join('')}</div>`
          : '';
        return `
          <div class="subm-answer-card ${cls}">
            <div class="adm-q-card-head">
              <strong>Soal #${ans.no}</strong>
              ${statusTag}
            </div>
            <div style="margin-bottom:6px;">${escapeHtml(ans.q)}</div>
            ${imgsHtml}
            <div class="muted">Jawaban Siswa: <strong>${escapeHtml(selText)}</strong> • Kunci Benar: <strong style="color:#059669;">${escapeHtml(corrText)}</strong></div>
          </div>
        `;
      }).join('');

      const allSnaps = Array.isArray(s.snapshots) ? s.snapshots : [];
      const usedSnapIdx = new Set();
      const logItemsHtml = (s.logs || []).map(l => {
        let matchIdx = allSnaps.findIndex((sn, idx) => !usedSnapIdx.has(idx) && sn && sn.time === l.time && sn.reason === l.message);
        if (matchIdx === -1) {
          matchIdx = allSnaps.findIndex((sn, idx) => !usedSnapIdx.has(idx) && sn && sn.time === l.time);
        }
        let snapHtml = '';
        if (matchIdx !== -1 && allSnaps[matchIdx] && allSnaps[matchIdx].dataUrl) {
          usedSnapIdx.add(matchIdx);
          const sn = allSnaps[matchIdx];
          snapHtml = `
            <div class="result-log-snap">
              <img src="${escapeHtml(sn.dataUrl)}" alt="Tangkapan Kamera Siswa" />
              <div class="result-log-snap-meta">📷 <strong>Tangkapan Kamera</strong> (${escapeHtml(sn.time || l.time)})</div>
            </div>
          `;
        }
        const levelCls = l.level === 'danger' ? ' log-danger' : l.level === 'warn' ? ' log-warn' : '';
        return `
          <div class="result-log-item${levelCls}">
            <div class="result-log-msg">[${escapeHtml(l.time)}] ${escapeHtml(l.message)}</div>
            ${snapHtml}
          </div>
        `;
      });

      allSnaps.forEach((sn, idx) => {
        if (usedSnapIdx.has(idx) || !sn || !sn.dataUrl) return;
        logItemsHtml.push(`
          <div class="result-log-item log-warn">
            <div class="result-log-msg">[${escapeHtml(sn.time || '-')}] 📷 Tangkapan Kamera: ${escapeHtml(sn.reason || 'Deteksi aktivitas kamera')}</div>
            <div class="result-log-snap">
              <img src="${escapeHtml(sn.dataUrl)}" alt="Tangkapan Kamera Siswa" />
              <div class="result-log-snap-meta">📷 <strong>Tangkapan Kamera</strong> (${escapeHtml(sn.time || '-')})</div>
            </div>
          </div>
        `);
      });

      const logsHtml = logItemsHtml.join('');
      const snapNoteHtml = allSnaps.length === 0
        ? `<div class="result-log-empty-cam muted">📷 Tidak ada tangkapan foto kamera tersimpan pada sesi ini${s.cameraSimulated ? ' (siswa memakai mode simulasi / tanpa kamera aktif)' : ''}.</div>`
        : '';

      el.submDetailBody.innerHTML = `
        <div class="result-summary-grid">
          <div class="result-score-box">
            <span class="label">Nilai Akhir</span>
            <div class="score-big">${s.score}</div>
            <span class="muted">${s.correctCount} dari ${s.totalQuestions} benar</span>
          </div>
          <div class="result-details-box">
            <div class="detail-row"><span>Peserta</span><strong>${escapeHtml(s.studentName)} (${escapeHtml(s.nisn)})</strong></div>
            <div class="detail-row"><span>Pelajaran / Kelas</span><strong>${escapeHtml(s.subjectName)} • ${escapeHtml(s.grade)}</strong></div>
            <div class="detail-row"><span>Guru Pengampu</span><strong>${escapeHtml(s.teacherName)}</strong></div>
            <div class="detail-row"><span>Waktu Submit</span><strong>${escapeHtml(new Date(s.submittedAt).toLocaleString('id-ID'))}</strong></div>
            <div class="detail-row"><span>Status Submit</span><strong>${escapeHtml(s.submitLabel)}</strong></div>
            <div class="detail-row"><span>Keluar Web / Kamera</span><strong>${s.exitCount} / ${s.maxExits} Keluar • ${s.cameraViolations}x Kamera</strong></div>
          </div>
        </div>
        <h4>Detail Jawaban Per Soal</h4>
        <div class="subm-detail-list">${answersHtml}</div>
        <h4 class="mt-20">Log Pengawasan (${logItemsHtml.length}${allSnaps.length > 0 ? ` • 📷 ${allSnaps.length} Tangkapan Kamera` : ''})</h4>
        <div class="result-logs-list">${logsHtml || '<p class="muted">Tidak ada log.</p>'}${snapNoteHtml}</div>
      `;
    } catch (err) {
      el.submDetailBody.innerHTML = `<p class="error-text">${escapeHtml(err.message)}</p>`;
    }
  }

  function exportRecapCsv() {
    const sorted = getSortedRecapList();
    if (sorted.length === 0) {
      alert('Belum ada hasil ujian siswa untuk diekspor.');
      return;
    }
    const maxQ = sorted.reduce((m, r) => Math.max(m, (r.answersList || []).length, Number(r.totalQuestions || 0)), 0);
    const qHeaders = [];
    for (let i = 1; i <= maxQ; i++) qHeaders.push(`Soal ${i}`);
    const headers = ['No', 'Kelas', 'Nama Siswa', 'Nomor Ujian', 'Pelajaran', 'Guru', 'Nilai', 'Benar', 'Total Soal', 'Ringkasan Jawaban', ...qHeaders, 'Waktu Submit', 'Keluar Web', 'Deteksi Kamera', 'Status Submit'];
    const lines = [headers.join(',')];
    sorted.forEach((r, idx) => {
      const ansList = r.answersList || [];
      const summaryStr = ansList.map(a => `${a.no}:${a.selected}${a.selected === '-' ? '' : (a.isCorrect ? '(B)' : '(S)')}`).join(' ');
      const perQ = [];
      for (let i = 0; i < maxQ; i++) {
        const a = ansList[i];
        perQ.push(`"${a ? a.selected : '-'}"`);
      }
      lines.push([
        idx + 1,
        `"${String(r.grade).replace(/"/g, '""')}"`,
        `"${String(r.studentName).replace(/"/g, '""')}"`,
        `"${String(r.nisn).replace(/"/g, '""')}"`,
        `"${String(r.subjectName).replace(/"/g, '""')}"`,
        `"${String(r.teacherName).replace(/"/g, '""')}"`,
        r.score,
        r.correctCount,
        r.totalQuestions,
        `"${summaryStr.replace(/"/g, '""')}"`,
        ...perQ,
        `"${new Date(r.submittedAt).toLocaleString('id-ID')}"`,
        r.exitCount,
        r.cameraViolations,
        `"${String(r.submitLabel).replace(/"/g, '""')}"`
      ].join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rekap-ujian-sekolah-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ==================== TAB SWITCHING & INIT ====================
  function switchOperatorSection(sectionKey) {
    const valid = ['teachers', 'classes', 'schedules'];
    const target = valid.includes(sectionKey) ? sectionKey : 'teachers';
    if (el.opNavItems) {
      el.opNavItems.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.opSection === target);
      });
    }
    if (el.opSectionPanels) {
      el.opSectionPanels.forEach(panel => {
        panel.classList.toggle('hidden', panel.id !== `op-section-${target}`);
      });
    }
  }

  function switchGuruSection(sectionKey, shouldScroll = false) {
    const valid = ['subject', 'questions', 'publish'];
    const target = valid.includes(sectionKey) ? sectionKey : 'subject';
    if (el.guruNavItems) {
      el.guruNavItems.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.guruSection === target);
      });
    }
    if (el.guruSectionPanels) {
      el.guruSectionPanels.forEach(panel => {
        panel.classList.toggle('hidden', panel.id !== `guru-section-${target}`);
      });
    }
    if (shouldScroll && window.innerWidth <= 940) {
      const targetPanel = document.getElementById(`guru-section-${target}`);
      if (targetPanel && typeof targetPanel.scrollIntoView === 'function') {
        targetPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }

  function switchTab(tabName) {
    el.tabButtons.forEach(b => b.classList.toggle('active', b.dataset.sysTab === tabName));
    el.paneOperator.classList.toggle('hidden', tabName !== 'operator');
    el.paneGuru.classList.toggle('hidden', tabName !== 'guru');
    if (el.paneLive) el.paneLive.classList.toggle('hidden', tabName !== 'live');
    el.paneRecap.classList.toggle('hidden', tabName !== 'recap');

    if (tabName === 'guru') {
      stopRecapAutoSync();
      stopLiveAutoSync();
      switchGuruSection('subject');
      loadGuruQuestionsForSelection();
    } else if (tabName === 'live') {
      stopRecapAutoSync();
      loadLiveSessions();
      startLiveAutoSync();
    } else if (tabName === 'recap') {
      stopLiveAutoSync();
      loadRecapData();
      startRecapAutoSync();
    } else {
      stopRecapAutoSync();
      stopLiveAutoSync();
    }
  }

  async function copyTextHelper(val, btnEl, defaultText) {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      btnEl.textContent = '✅ Disalin!';
      setTimeout(() => { btnEl.textContent = defaultText; }, 1800);
    } catch (e) {
      prompt('Salin link berikut:', val);
    }
  }

  async function initOperator(sub) {
    isGuruOnlyMode = false;
    schoolCode = 'SUB-' + sub.id;
    schoolName = sub.customerName || '';
    if (typeof window.applySchoolHeaderBranding === 'function') {
      window.applySchoolHeaderBranding(schoolName);
    }
    guruName = '';
    guruNip = '';
    activeScheduleId = 0;

    document.querySelectorAll('.view-section').forEach(v => v.classList.remove('active'));
    el.viewSchoolSystem.classList.add('active');
    // Portal setelah login hanya menampilkan Portal Operator (Portal Guru lewat link terpisah)
    el.sysTabsBar.classList.add('hidden');
    if (el.tabBtnLive) el.tabBtnLive.classList.add('hidden');
    el.paneOperator.classList.remove('hidden');
    el.paneGuru.classList.add('hidden');
    if (el.paneLive) el.paneLive.classList.add('hidden');
    el.paneRecap.classList.add('hidden');
    switchOperatorSection('teachers');

    populateAllSubjectSelects();
    el.opSDate.value = todayStrLocal();
    await loadOperatorData();
    startOperatorAutoSync();
  }

  let operatorPollInterval = null;
  let operatorSyncFetching = false;

  async function refreshOperatorSchedulesSilent() {
    if (isGuruOnlyMode || operatorSyncFetching) return;
    if (!el.viewSchoolSystem.classList.contains('active') || el.paneOperator.classList.contains('hidden')) return;
    operatorSyncFetching = true;
    try {
      const data = await apiJson('/api/portal/operator-data');
      schedulesList = data.schedules || [];
      questionCounts = data.questionCounts || {};
      examTokens = data.examTokens || {};
      scheduleQuestionCounts = data.scheduleQuestionCounts || {};
      scheduleExamTokens = data.scheduleExamTokens || {};
      const nextSig = JSON.stringify([schedulesList.map(s => [s.id, s.updatedAt, s.questionCount, s.examToken]), scheduleQuestionCounts, scheduleExamTokens]);
      if (nextSig !== lastOperatorSchedulesSig) {
        lastOperatorSchedulesSig = nextSig;
        renderSchedulesTable();
      }
    } catch (e) {}
    finally {
      operatorSyncFetching = false;
    }
  }

  function startOperatorAutoSync() {
    if (operatorPollInterval) clearInterval(operatorPollInterval);
    const jitter = Math.floor(Math.random() * 2000);
    operatorPollInterval = setInterval(() => {
      if (!document.hidden && !isGuruOnlyMode && el.viewSchoolSystem.classList.contains('active') && !el.paneOperator.classList.contains('hidden')) {
        refreshOperatorSchedulesSilent();
      }
    }, 15000 + jitter);
  }

  function guruSessionStorageKey() {
    return `sas_guru_login_${schoolCode}`;
  }

  function updateGuruLoggedBannerInfo() {
    if (!el.guruLoggedBanner || el.guruLoggedBanner.classList.contains('hidden')) return;
    const teacherObj = teachersList[0];
    el.guruLoggedTitle.textContent = `👨‍🏫 Selamat Datang, ${teacherObj ? teacherObj.teacherName : guruName} (${schoolName})`;
    const mapelInfo = teachersList.map(t => (t.classes && t.classes.length) ? `${t.subjectName} (${t.classes.join(', ')})` : t.subjectName).join(' • ');
    el.guruLoggedDesc.textContent = `NIP: ${guruNip} • Mengampu: ${mapelInfo || '-'}`;
  }

  async function completeGuruLogin(nameVal, nipVal) {
    guruName = nameVal;
    guruNip = nipVal;
    await loadGuruBootstrap();
    try {
      sessionStorage.setItem(guruSessionStorageKey(), JSON.stringify({ guruName, guruNip }));
    } catch (e) {}

    el.sysTabsBar.classList.remove('hidden');
    el.tabBtnOperator.classList.add('hidden');
    if (el.tabBtnLive) el.tabBtnLive.classList.remove('hidden');
    el.guruNipGate.classList.add('hidden');
    el.guruWorkspace.classList.remove('hidden');
    el.guruLoggedBanner.classList.remove('hidden');
    updateGuruLoggedBannerInfo();

    const firstPill = el.pgAssignedPills.querySelector('button[data-pick-pair-grade]');
    if (firstPill) {
      activeScheduleId = Number(firstPill.dataset.pickSchedId || 0);
      el.pgGradeInput.value = firstPill.dataset.pickPairGrade;
      setSubjectControls(el.pgSubjectSelect, el.pgSubjectCustom, firstPill.dataset.pickPairSubj);
    } else {
      activeScheduleId = 0;
    }
    switchTab('guru');
  }

  async function initGuruLink(code) {
    isGuruOnlyMode = true;
    schoolCode = String(code || '').trim().toUpperCase();
    document.querySelectorAll('.view-section').forEach(v => v.classList.remove('active'));
    el.viewSchoolSystem.classList.add('active');
    el.sysTabsBar.classList.add('hidden');
    el.tabBtnOperator.classList.add('hidden');
    populateAllSubjectSelects();

    el.paneOperator.classList.add('hidden');
    el.paneGuru.classList.remove('hidden');
    if (el.paneLive) el.paneLive.classList.add('hidden');
    el.paneRecap.classList.add('hidden');
    stopLiveAutoSync();
    el.tabButtons.forEach(b => b.classList.toggle('active', b.dataset.sysTab === 'guru'));

    el.guruNipGate.classList.remove('hidden');
    el.guruWorkspace.classList.add('hidden');
    el.guruLoggedBanner.classList.add('hidden');

    let savedGuru = null;
    try {
      savedGuru = JSON.parse(sessionStorage.getItem(guruSessionStorageKey()) || 'null');
    } catch (e) {
      try { sessionStorage.removeItem(guruSessionStorageKey()); } catch (err) {}
    }

    if (savedGuru && savedGuru.guruName && savedGuru.guruNip) {
      try {
        await completeGuruLogin(savedGuru.guruName, savedGuru.guruNip);
        return;
      } catch (e) {
        try { sessionStorage.removeItem(guruSessionStorageKey()); } catch (err) {}
      }
    }

    fetch(`/api/portal/student-info?schoolCode=${encodeURIComponent(schoolCode)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(info => {
        if (info && info.schoolName && typeof window.applySchoolHeaderBranding === 'function') {
          window.applySchoolHeaderBranding(info.schoolName);
        }
      })
      .catch(() => {});
  }

  // ==================== EVENT LISTENERS ====================
  el.tabButtons.forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.sysTab));
  });

  if (el.opNavItems) {
    el.opNavItems.forEach(btn => {
      btn.addEventListener('click', () => switchOperatorSection(btn.dataset.opSection));
    });
  }

  if (el.btnOpToggleGuide && el.opGuideBox) {
    el.btnOpToggleGuide.addEventListener('click', () => {
      const willHide = !el.opGuideBox.classList.contains('hidden');
      el.opGuideBox.classList.toggle('hidden', willHide);
      el.btnOpToggleGuide.setAttribute('aria-expanded', willHide ? 'false' : 'true');
      el.btnOpToggleGuide.textContent = willHide
        ? '📖 Panduan Mengisi Portal Operator'
        : '📖 Sembunyikan Panduan Operator';
    });
  }

  if (el.opGuideJumpButtons) {
    el.opGuideJumpButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        switchOperatorSection(btn.dataset.opGuideJump);
      });
    });
  }

  if (el.guruNavItems) {
    el.guruNavItems.forEach(btn => {
      btn.addEventListener('click', () => switchGuruSection(btn.dataset.guruSection, true));
    });
  }

  if (el.btnGuruToggleGuide && el.guruGuideBox) {
    el.btnGuruToggleGuide.addEventListener('click', () => {
      const willHide = !el.guruGuideBox.classList.contains('hidden');
      el.guruGuideBox.classList.toggle('hidden', willHide);
      el.btnGuruToggleGuide.setAttribute('aria-expanded', willHide ? 'false' : 'true');
      el.btnGuruToggleGuide.textContent = willHide
        ? '📖 Panduan Menggunakan Portal Guru'
        : '📖 Sembunyikan Panduan Guru';
    });
  }

  if (el.guruGuideJumpButtons) {
    el.guruGuideJumpButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        switchGuruSection(btn.dataset.guruGuideJump, true);
      });
    });
  }

  el.btnOpCopyStudentLink.addEventListener('click', () => copyTextHelper(el.opStudentPortalUrl.value, el.btnOpCopyStudentLink, '📋 Salin'));
  el.btnOpCopyGuruLink.addEventListener('click', () => copyTextHelper(el.opGuruPortalUrl.value, el.btnOpCopyGuruLink, '📋 Salin'));
  el.btnPgCopyStudentLink.addEventListener('click', () => copyTextHelper(el.pgStudentPortalUrl.value, el.btnPgCopyStudentLink, '📋 Salin Link Portal Siswa'));

  el.opTSubjectSelect.addEventListener('change', () => {
    el.opTSubjectCustom.classList.toggle('hidden', el.opTSubjectSelect.value !== '__custom__');
  });
  el.opSSubjectSelect.addEventListener('change', () => {
    el.opSSubjectCustom.classList.toggle('hidden', el.opSSubjectSelect.value !== '__custom__');
  });
  el.opSTeacherSelect.addEventListener('change', syncScheduleFieldsFromSelectedTeacher);

  // Operator: Simpan Guru
  el.opTeacherForm.addEventListener('submit', async e => {
    e.preventDefault();
    const { subjectId, subjectName } = getSubjectFromControls(el.opTSubjectSelect, el.opTSubjectCustom);
    const classes = [];
    document.querySelectorAll('input[name="op-t-class"]:checked').forEach(cb => classes.push(cb.value));
    const extra = el.opTClassExtra.value.trim();
    if (extra) {
      extra.split(',').map(x => x.trim()).filter(Boolean).forEach(x => {
        if (!classes.includes(x)) classes.push(x);
      });
    }
    if (classes.length === 0) {
      alert('Pilih minimal 1 kelas yang diampu guru.');
      return;
    }
    try {
      await apiJson('/api/portal/teacher-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: el.opTEditId.value ? Number(el.opTEditId.value) : 0,
          teacherName: el.opTName.value.trim(),
          nip: el.opTNip.value.trim(),
          subjectId,
          subjectName,
          classes
        })
      });
      el.opTEditId.value = '';
      el.opTFormTitle.textContent = '➕ Tambah Data Guru Baru';
      el.btnOpCancelTeacher.classList.add('hidden');
      el.opTName.value = '';
      el.opTNip.value = '';
      el.opTClassExtra.value = '';
      await loadOperatorData();
    } catch (err) {
      alert(err.message);
    }
  });

  el.btnOpCancelTeacher.addEventListener('click', () => {
    el.opTEditId.value = '';
    el.opTFormTitle.textContent = '➕ Tambah Data Guru Baru';
    el.btnOpCancelTeacher.classList.add('hidden');
    el.opTName.value = '';
    el.opTNip.value = '';
    el.opTClassExtra.value = '';
  });

  el.opTeachersTbody.addEventListener('click', async e => {
    const btn = e.target.closest('button[data-op-t-action]');
    if (!btn) return;
    const action = btn.dataset.opTAction;
    const id = Number(btn.dataset.id);
    if (action === 'edit') {
      const t = teachersList.find(x => x.id === id);
      if (!t) return;
      switchOperatorSection('teachers');
      el.opTEditId.value = String(t.id);
      el.opTFormTitle.textContent = `✏️ Edit Data Guru: ${t.teacherName}`;
      el.btnOpCancelTeacher.classList.remove('hidden');
      el.opTName.value = t.teacherName;
      el.opTNip.value = t.nip;
      setSubjectControls(el.opTSubjectSelect, el.opTSubjectCustom, t.subjectName);
      const clsSet = new Set(t.classes || []);
      document.querySelectorAll('input[name="op-t-class"]').forEach(cb => {
        cb.checked = clsSet.has(cb.value);
        clsSet.delete(cb.value);
      });
      el.opTClassExtra.value = Array.from(clsSet).join(', ');
    } else if (action === 'delete') {
      if (!confirm('Hapus data guru ini?')) return;
      await apiJson('/api/portal/teacher-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id })
      });
      await loadOperatorData();
    }
  });

  // Operator: Kelola Pilihan Kelas Login Siswa
  if (el.opClassForm) {
    el.opClassForm.addEventListener('submit', async e => {
      e.preventDefault();
      const raw = el.opCName.value.trim();
      if (!raw) return;
      el.btnOpSaveClass.disabled = true;
      try {
        const res = await apiJson('/api/portal/class-save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ gradeName: raw })
        });
        classesList = res.classesList || [];
        el.opCName.value = '';
        renderClassesList();
        renderScheduleClassPicker();
        refreshGradeDatalist();
      } catch (err) {
        alert(err.message);
      } finally {
        el.btnOpSaveClass.disabled = false;
      }
    });
  }

  if (el.btnOpImportTeacherClasses) {
    el.btnOpImportTeacherClasses.addEventListener('click', async () => {
      const fromTeachers = [];
      teachersList.forEach(t => (t.classes || []).forEach(c => {
        if (String(c).trim()) fromTeachers.push(String(c).trim());
      }));
      if (fromTeachers.length === 0) {
        alert('Belum ada kelas pada Data Guru.');
        return;
      }
      el.btnOpImportTeacherClasses.disabled = true;
      try {
        const res = await apiJson('/api/portal/class-save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ grades: fromTeachers })
        });
        classesList = res.classesList || [];
        renderClassesList();
        renderScheduleClassPicker();
        refreshGradeDatalist();
      } catch (err) {
        alert(err.message);
      } finally {
        el.btnOpImportTeacherClasses.disabled = false;
      }
    });
  }

  if (el.opClassesList) {
    el.opClassesList.addEventListener('click', async e => {
      const btn = e.target.closest('button[data-op-c-delete]');
      if (!btn) return;
      const cid = Number(btn.dataset.opCDelete || 0);
      if (!cid) return;
      try {
        const res = await apiJson('/api/portal/class-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: cid })
        });
        classesList = res.classesList || [];
        renderClassesList();
        renderScheduleClassPicker();
        refreshGradeDatalist();
      } catch (err) {
        alert(err.message);
      }
    });
  }

  async function addCustomClassesFromInput() {
    if (!el.opSCustomClassInput) return false;
    const raw = el.opSCustomClassInput.value.trim();
    if (!raw) return false;
    const parsed = parseGradeTokens(raw).filter(c => normKey(c) !== 'semua kelas' && normKey(c) !== 'all');
    if (parsed.length === 0) {
      el.opSCustomClassInput.value = '';
      return false;
    }

    const currentSel = getSelectedScheduleClasses(false).filter(c => normKey(c) !== 'semua kelas');
    const missingFromSaved = parsed.filter(c => !classesList.some(x => normKey(x.gradeName) === normKey(c)));
    if (missingFromSaved.length > 0 && !isGuruOnlyMode) {
      if (el.btnOpSAddClass) el.btnOpSAddClass.disabled = true;
      try {
        const res = await apiJson('/api/portal/class-save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ grades: missingFromSaved })
        });
        if (Array.isArray(res.classesList)) {
          classesList = res.classesList;
          renderClassesList();
          refreshGradeDatalist();
        }
      } catch (err) {
        // tetap masukkan ke daftar pilihan lokal jadwal bila belum bisa menyimpan permanen
      } finally {
        if (el.btnOpSAddClass) el.btnOpSAddClass.disabled = false;
      }
    }

    parsed.forEach(c => {
      if (!customScheduleClasses.some(x => normKey(x) === normKey(c))) {
        customScheduleClasses.push(c);
      }
    });
    const nextSelected = [];
    const seenSel = new Set();
    currentSel.concat(parsed).forEach(c => {
      const nk = normKey(c);
      if (nk && !seenSel.has(nk)) {
        seenSel.add(nk);
        nextSelected.push(c);
      }
    });
    el.opSCustomClassInput.value = '';
    renderScheduleClassPicker(nextSelected);
    return true;
  }

  if (el.btnOpSAddClass) {
    el.btnOpSAddClass.addEventListener('click', () => {
      addCustomClassesFromInput();
    });
  }

  if (el.opSCustomClassInput) {
    el.opSCustomClassInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addCustomClassesFromInput();
      }
    });
  }

  if (el.opSClassesChecks) {
    el.opSClassesChecks.addEventListener('change', e => {
      const cb = e.target;
      if (!cb || cb.name !== 'op-s-class') return;
      const allCb = el.opSClassesChecks.querySelector('input[value="__ALL__"]');
      const items = Array.from(el.opSClassesChecks.querySelectorAll('input[name="op-s-class"]:not([value^="__ALL"])'));

      if (cb.value === '__ALL__') {
        if (cb.checked) {
          items.forEach(o => { o.checked = false; });
        }
      } else if (cb.checked && allCb) {
        allCb.checked = false;
      }
      updateSelectedClassesSummary();
    });

    el.opSClassesChecks.addEventListener('click', async e => {
      const btn = e.target.closest('button[data-op-s-del-class]');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const clsName = btn.dataset.opSDelClass || '';
      const targetNorm = normKey(clsName);
      if (!targetNorm) return;

      const prevSelected = getSelectedScheduleClasses(false).filter(c => normKey(c) !== targetNorm);
      const savedObj = classesList.find(c => normKey(c.gradeName) === targetNorm);
      if (savedObj && !isGuruOnlyMode) {
        btn.disabled = true;
        try {
          const res = await apiJson('/api/portal/class-delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: savedObj.id })
          });
          classesList = res.classesList || classesList.filter(c => c.id !== savedObj.id);
          renderClassesList();
          refreshGradeDatalist();
        } catch (err) {
          btn.disabled = false;
          alert(err.message);
          return;
        }
      }

      customScheduleClasses = customScheduleClasses.filter(c => normKey(c) !== targetNorm);
      if (editingScheduleGrade) {
        const remainingEdit = parseGradeTokens(editingScheduleGrade).filter(c => normKey(c) !== targetNorm);
        editingScheduleGrade = remainingEdit.join(', ');
      }
      renderScheduleClassPicker(prevSelected);
    });
  }

  // Operator: Simpan Jadwal Ujian
  el.opScheduleForm.addEventListener('submit', async e => {
    e.preventDefault();
    const tid = Number(el.opSTeacherSelect.value || 0);
    const tObj = teachersList.find(x => x.id === tid);
    if (!tObj) {
      alert('Tambahkan dan pilih Guru Pengampu terlebih dahulu.');
      return;
    }
    if (el.opSCustomClassInput && el.opSCustomClassInput.value.trim()) {
      await addCustomClassesFromInput();
    }
    const { subjectId, subjectName } = getSubjectFromControls(el.opSSubjectSelect, el.opSSubjectCustom);
    const chosenClasses = getSelectedScheduleClasses(false);
    if (chosenClasses.length === 0) {
      alert('Pilih minimal 1 kelas peserta ujian atau centang "Semua Kelas" terlebih dahulu.');
      return;
    }
    try {
      await apiJson('/api/portal/schedule-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: el.opSEditId.value ? Number(el.opSEditId.value) : 0,
          teacherId: tObj.id,
          teacherName: tObj.teacherName,
          teacherNip: tObj.nip,
          subjectId,
          subjectName,
          examTitle: el.opSTitle ? el.opSTitle.value.trim() : '',
          grade: chosenClasses.join(', '),
          examDate: el.opSDate.value,
          startTime: el.opSStartTime.value,
          endTime: el.opSEndTime.value,
          durationMinutes: Number(el.opSDuration.value) || 60,
          maxExits: Number(el.opSMaxExits.value) || 3,
          isActive: el.opSActive.checked
        })
      });
      el.opSEditId.value = '';
      editingScheduleGrade = '';
      customScheduleClasses = [];
      if (el.opSCustomClassInput) el.opSCustomClassInput.value = '';
      if (el.opSTitle) el.opSTitle.value = '';
      el.opSFormTitle.textContent = '📅 Tambah Jadwal Ujian Siswa';
      el.btnOpCancelSchedule.classList.add('hidden');
      renderScheduleClassPicker(['Semua Kelas']);
      await loadOperatorData();
    } catch (err) {
      alert(err.message);
    }
  });

  el.btnOpCancelSchedule.addEventListener('click', () => {
    el.opSEditId.value = '';
    editingScheduleGrade = '';
    customScheduleClasses = [];
    if (el.opSCustomClassInput) el.opSCustomClassInput.value = '';
    if (el.opSTitle) el.opSTitle.value = '';
    el.opSFormTitle.textContent = '📅 Tambah Jadwal Ujian Siswa';
    el.btnOpCancelSchedule.classList.add('hidden');
    renderScheduleClassPicker(['Semua Kelas']);
  });

  el.opSchedulesTbody.addEventListener('click', async e => {
    const btn = e.target.closest('button[data-op-s-action]');
    if (!btn) return;
    const action = btn.dataset.opSAction;
    const id = Number(btn.dataset.id);
    const s = schedulesList.find(x => x.id === id);
    if (action === 'fill-q' && s) {
      el.pgGradeInput.value = s.grade;
      setSubjectControls(el.pgSubjectSelect, el.pgSubjectCustom, s.subjectName);
      switchTab('guru');
    } else if (action === 'edit' && s) {
      switchOperatorSection('schedules');
      el.opSEditId.value = String(s.id);
      editingScheduleGrade = s.grade || 'Semua Kelas';
      customScheduleClasses = [];
      if (el.opSCustomClassInput) el.opSCustomClassInput.value = '';
      el.opSFormTitle.textContent = `✏️ Edit Jadwal: ${s.examTitle || s.subjectName}`;
      el.btnOpCancelSchedule.classList.remove('hidden');
      if (el.opSTitle) el.opSTitle.value = s.examTitle || '';
      if (s.teacherId) el.opSTeacherSelect.value = String(s.teacherId);
      setSubjectControls(el.opSSubjectSelect, el.opSSubjectCustom, s.subjectName);
      const editTokens = parseGradeTokens(editingScheduleGrade);
      renderScheduleClassPicker(editTokens.length ? editTokens : ['Semua Kelas']);
      el.opSDate.value = s.examDate;
      el.opSStartTime.value = s.startTime;
      el.opSEndTime.value = s.endTime;
      el.opSDuration.value = String(s.durationMinutes || 60);
      el.opSMaxExits.value = String(s.maxExits || 3);
      el.opSActive.checked = Boolean(s.isActive);
    } else if (action === 'delete') {
      if (!confirm('Hapus jadwal ujian ini?')) return;
      await apiJson('/api/portal/schedule-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id })
      });
      await loadOperatorData();
    }
  });

  // Portal Guru Nama + NIP Login (bila lewat ?guru=SUB-X)
  el.guruNipForm.addEventListener('submit', async e => {
    e.preventDefault();
    el.guruNipError.classList.add('hidden');
    const nameInput = el.guruNameInput.value.trim();
    const nipInput = el.guruNipInput.value.trim();
    el.btnGuruLoginSubmit.disabled = true;
    try {
      await completeGuruLogin(nameInput, nipInput);
    } catch (err) {
      guruName = '';
      guruNip = '';
      el.guruNipError.textContent = err.message;
      el.guruNipError.classList.remove('hidden');
    } finally {
      el.btnGuruLoginSubmit.disabled = false;
    }
  });

  el.btnGuruLogout.addEventListener('click', () => {
    stopLiveAutoSync();
    stopRecapAutoSync();
    liveCache = [];
    guruName = '';
    guruNip = '';
    activeScheduleId = 0;
    try { sessionStorage.removeItem(guruSessionStorageKey()); } catch (e) {}
    el.sysTabsBar.classList.add('hidden');
    el.guruWorkspace.classList.add('hidden');
    el.guruLoggedBanner.classList.add('hidden');
    el.paneRecap.classList.add('hidden');
    el.paneGuru.classList.remove('hidden');
    el.guruNipGate.classList.remove('hidden');
    el.guruNameInput.value = '';
    el.guruNipInput.value = '';
  });

  // Portal Guru: Pilih Kelas / Mapel
  function handleManualGuruSelectionChange() {
    const grade = el.pgGradeInput.value.trim();
    const { subjectName } = getSubjectFromControls(el.pgSubjectSelect, el.pgSubjectCustom);
    activeScheduleId = resolveMatchingScheduleId(grade, subjectName);
    loadGuruQuestionsForSelection();
  }

  el.pgAssignedPills.addEventListener('click', async e => {
    const delBtn = e.target.closest('button[data-del-mapel]');
    if (delBtn) {
      const teacherId = Number(delBtn.dataset.teacherId || 0);
      const delGrade = delBtn.dataset.delGrade || '';
      const delSubj = delBtn.dataset.delSubj || '';
      if (!confirm(`Hapus mapel terdaftar "${delSubj} — ${delGrade}"? Soal draf & token yang belum terjadwal untuk kelas ini (jika ada) juga akan dihapus.`)) {
        return;
      }
      delBtn.disabled = true;
      try {
        await apiJson('/api/portal/guru-registered-mapel-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            schoolCode,
            guruName,
            nip: guruNip,
            teacherId,
            grade: delGrade,
            subjectName: delSubj
          })
        });
        const wasCurrent = activeScheduleId === 0
          && normKey(el.pgGradeInput.value) === normKey(delGrade)
          && normKey(getSubjectFromControls(el.pgSubjectSelect, el.pgSubjectCustom).subjectName) === normKey(delSubj);
        if (isGuruOnlyMode) {
          await loadGuruBootstrap();
        } else {
          await loadOperatorData();
        }
        updateGuruLoggedBannerInfo();
        if (wasCurrent) {
          const firstPill = el.pgAssignedPills.querySelector('button[data-pick-pair-grade]');
          if (firstPill) {
            activeScheduleId = Number(firstPill.dataset.pickSchedId || 0);
            el.pgGradeInput.value = firstPill.dataset.pickPairGrade;
            setSubjectControls(el.pgSubjectSelect, el.pgSubjectCustom, firstPill.dataset.pickPairSubj);
            await loadGuruQuestionsForSelection();
          } else {
            activeScheduleId = 0;
            currentQuestions = [];
            renderGuruQuestionsList();
            updateTokenBadgeUI('');
          }
        }
      } catch (err) {
        alert(err.message);
      } finally {
        delBtn.disabled = false;
      }
      return;
    }

    const btn = e.target.closest('button[data-pick-pair-grade]');
    if (!btn) return;
    activeScheduleId = Number(btn.dataset.pickSchedId || 0);
    el.pgGradeInput.value = btn.dataset.pickPairGrade;
    setSubjectControls(el.pgSubjectSelect, el.pgSubjectCustom, btn.dataset.pickPairSubj);
    loadGuruQuestionsForSelection();
  });

  el.pgGradeInput.addEventListener('change', handleManualGuruSelectionChange);
  el.pgSubjectSelect.addEventListener('change', () => {
    el.pgSubjectCustom.classList.toggle('hidden', el.pgSubjectSelect.value !== '__custom__');
    handleManualGuruSelectionChange();
  });
  el.pgSubjectCustom.addEventListener('change', handleManualGuruSelectionChange);

  // Portal Guru: Soal Form + File + Gambar
  el.tQImageInput.addEventListener('change', async () => {
    const files = Array.from(el.tQImageInput.files || []);
    for (const file of files) {
      if (draftFormImages.length >= 4) break;
      try {
        const raw = await readFileAsDataUrl(file);
        const compressed = window.DocClientParser ? await window.DocClientParser.compressImageDataUrl(raw) : raw;
        draftFormImages.push(compressed);
      } catch (err) {
        alert(err.message);
      }
    }
    el.tQImageInput.value = '';
    renderFormImagesPreview();
  });

  el.tQImagesPreview.addEventListener('click', e => {
    const btn = e.target.closest('button[data-remove-img]');
    if (!btn) return;
    draftFormImages.splice(Number(btn.dataset.removeImg), 1);
    renderFormImagesPreview();
  });

  el.tQuestionForm.addEventListener('submit', e => {
    e.preventDefault();
    const item = {
      q: el.tQText.value.trim(),
      options: [
        el.tOpt0.value.trim(),
        el.tOpt1.value.trim(),
        el.tOpt2.value.trim(),
        el.tOpt3.value.trim()
      ],
      answer: Number(el.tQAnswer.value),
      images: draftFormImages.slice()
    };
    const editIdx = Number(el.tQEditIdx.value);
    if (editIdx >= 0 && editIdx < currentQuestions.length) {
      currentQuestions[editIdx] = item;
    } else {
      currentQuestions.push(item);
    }
    hasUnsavedChanges = true;
    resetQuestionForm();
    renderGuruQuestionsList();
  });

  el.btnTCancelQEdit.addEventListener('click', resetQuestionForm);

  el.tQuestionsList.addEventListener('click', e => {
    const btn = e.target.closest('button[data-tq-action]');
    if (!btn) return;
    const action = btn.dataset.tqAction;
    const idx = Number(btn.dataset.tqIdx);
    if (action === 'edit') {
      const q = currentQuestions[idx];
      if (!q) return;
      el.tQEditIdx.value = String(idx);
      el.tQFormTitle.textContent = `✏️ Ubah Soal #${idx + 1}`;
      el.btnTSaveQ.textContent = '💾 Simpan Perubahan Soal';
      el.btnTCancelQEdit.classList.remove('hidden');
      el.tQText.value = q.q;
      el.tOpt0.value = q.options[0] || '';
      el.tOpt1.value = q.options[1] || '';
      el.tOpt2.value = q.options[2] || '';
      el.tOpt3.value = q.options[3] || '';
      el.tQAnswer.value = String(q.answer || 0);
      draftFormImages = Array.isArray(q.images) ? q.images.slice() : [];
      renderFormImagesPreview();
      el.tQText.focus();
    } else if (action === 'delete') {
      if (!confirm(`Hapus Soal #${idx + 1}?`)) return;
      currentQuestions.splice(idx, 1);
      hasUnsavedChanges = true;
      if (Number(el.tQEditIdx.value) === idx) resetQuestionForm();
      renderGuruQuestionsList();
    }
  });

  el.btnTToggleFile.addEventListener('click', () => {
    el.tImportBox.classList.add('hidden');
    el.tFileImportBox.classList.toggle('hidden');
    el.tFileFeedback.textContent = '';
  });
  el.btnTCancelFile.addEventListener('click', () => el.tFileImportBox.classList.add('hidden'));

  el.btnTRunFileImport.addEventListener('click', async () => {
    const file = el.tFileInput.files && el.tFileInput.files[0];
    if (!file) {
      alert('Pilih file dokumen soal terlebih dahulu (.docx, .doc, .pdf, .txt, .html, .csv, .json, atau .rtf).');
      return;
    }
    el.btnTRunFileImport.disabled = true;
    el.tFileFeedback.textContent = '⏳ Membaca isi file & mengekstrak teks/gambar...';
    el.tFileFeedback.style.color = '#64748b';
    try {
      let res = null;
      if (window.DocClientParser) {
        try {
          res = await window.DocClientParser.parseFile(file);
        } catch (clientErr) {
          if (file.size > 3.1 * 1024 * 1024) throw clientErr;
          res = null;
        }
      }
      const hasClientOutput = Boolean(
        res && ((res.questions || []).length > 0 || Object.keys(res.answerKeys || {}).length > 0)
      );
      if (!hasClientOutput && file.size <= 3.1 * 1024 * 1024) {
        let uploadName = String(file.name || 'dokumen').trim() || 'dokumen';
        if (!uploadName.includes('.') && window.DocClientParser && window.DocClientParser.inferExtensionFromMime) {
          const inf = window.DocClientParser.inferExtensionFromMime(file.type);
          if (inf) uploadName += inf;
        }
        const dataUrl = await readFileAsDataUrl(file);
        const serverRes = await apiJson('/api/portal/guru-parse-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            schoolCode,
            guruName,
            nip: guruNip,
            fileName: uploadName,
            fileBase64: dataUrl
          })
        });
        const hasServerOutput = serverRes && ((serverRes.questions || []).length > 0 || Object.keys(serverRes.answerKeys || {}).length > 0);
        if (!res || hasServerOutput) {
          res = serverRes;
        }
      } else if (!hasClientOutput && file.size > 3.1 * 1024 * 1024 && !res) {
        throw new Error('Ukuran file terlalu besar untuk diproses server (> 3 MB). Gunakan browser modern atau perkecil file.');
      }
      const answerKeys = (res && res.answerKeys) || {};
      const hasAnswerKeys = Object.keys(answerKeys).length > 0;
      const parsed = (res && res.questions) || [];

      if (parsed.length === 0 && hasAnswerKeys && currentQuestions.length > 0) {
        let appliedCount = 0;
        currentQuestions.forEach((qObj, idx) => {
          const qKeyNum = String(qObj.questionNumber || (idx + 1));
          const keyIdx = answerKeys[qKeyNum] !== undefined ? answerKeys[qKeyNum] : answerKeys[String(idx + 1)];
          if (typeof keyIdx === 'number' && keyIdx >= 0 && keyIdx < (qObj.options || []).length) {
            qObj.answer = keyIdx;
            appliedCount += 1;
          }
        });
        if (appliedCount > 0) {
          hasUnsavedChanges = true;
          renderGuruQuestionsList();
          el.tFileFeedback.textContent = `✅ Kunci jawaban untuk ${appliedCount} dari ${currentQuestions.length} soal berhasil diisi otomatis sesuai nomor soal! Klik "Simpan Soal ke Server Sekolah" di bawah agar tersimpan.`;
          el.tFileFeedback.style.color = '#059669';
          el.tFileInput.value = '';
          return;
        }
      }

      if (parsed.length === 0) {
        el.tFileFeedback.textContent = (res && res.warnings ? res.warnings.join(' ') : '') || 'Tidak ditemukan soal valid di file.';
        el.tFileFeedback.style.color = '#d97706';
        return;
      }
      for (const qObj of parsed) {
        if (Array.isArray(qObj.images) && qObj.images.length > 0 && window.DocClientParser) {
          const comp = [];
          for (const u of qObj.images) comp.push(await window.DocClientParser.compressImageDataUrl(u));
          qObj.images = comp;
        } else {
          qObj.images = qObj.images || [];
        }
      }
      currentQuestions = el.tFileReplace.checked ? parsed : currentQuestions.concat(parsed);
      hasUnsavedChanges = true;
      renderGuruQuestionsList();
      const imgCount = parsed.reduce((acc, q) => acc + (q.images ? q.images.length : 0), 0);
      const matchedKeys = Number((res && res.matchedKeysCount) || 0);
      const keyMsg = matchedKeys > 0 ? ` (${matchedKeys} kunci jawaban otomatis terisi sesuai nomor soal)` : '';
      const warnMsg = (res.warnings || []).length > 0 ? ' Catatan: ' + res.warnings.join(' ') : '';
      el.tFileFeedback.textContent = `✅ Berhasil memuat ${parsed.length} soal` + (imgCount > 0 ? ` beserta ${imgCount} gambar` : '') + keyMsg + `. Klik "Simpan Soal ke Server Sekolah" di bawah agar tersimpan.${warnMsg}`;
      el.tFileFeedback.style.color = '#059669';
      el.tFileInput.value = '';
    } catch (err) {
      el.tFileFeedback.textContent = '❌ ' + err.message;
      el.tFileFeedback.style.color = '#dc2626';
    } finally {
      el.btnTRunFileImport.disabled = false;
    }
  });

  el.btnTToggleImport.addEventListener('click', () => {
    el.tFileImportBox.classList.add('hidden');
    el.tImportBox.classList.toggle('hidden');
  });
  el.btnTCancelImport.addEventListener('click', () => el.tImportBox.classList.add('hidden'));

  el.btnTRunImport.addEventListener('click', () => {
    try {
      const items = parseBulkQuestionsInput(el.tImportText.value);
      if (items.length === 0) {
        alert('Tidak ada soal valid yang terbaca.');
        return;
      }
      currentQuestions = el.tImportReplace.checked ? items : currentQuestions.concat(items);
      hasUnsavedChanges = true;
      el.tImportText.value = '';
      el.tImportBox.classList.add('hidden');
      renderGuruQuestionsList();
    } catch (err) {
      alert('Gagal membaca format impor: ' + err.message);
    }
  });

  el.btnTLoadSample.addEventListener('click', async () => {
    const gradeNumMatch = el.pgGradeInput.value.match(/[789]/);
    const numGrade = gradeNumMatch ? gradeNumMatch[0] : '7';
    const { subjectId } = getSubjectFromControls(el.pgSubjectSelect, el.pgSubjectCustom);
    try {
      const data = await apiJson(`/api/portal/guru-sample-questions?schoolCode=${encodeURIComponent(schoolCode)}&guruName=${encodeURIComponent(guruName)}&nip=${encodeURIComponent(guruNip)}&grade=${encodeURIComponent(numGrade)}&subjectId=${encodeURIComponent(subjectId || 'matematika')}`);
      const samples = (data.questions || []).map(q => Object.assign({}, q, { images: [] }));
      if (samples.length === 0) {
        alert('Contoh soal untuk mata pelajaran ini belum tersedia.');
        return;
      }
      currentQuestions = currentQuestions.concat(samples);
      hasUnsavedChanges = true;
      renderGuruQuestionsList();
    } catch (err) {
      alert(err.message);
    }
  });

  el.btnPgSaveAll.addEventListener('click', saveGuruQuestionsToServer);
  if (el.btnTQuickSaveAll) {
    el.btnTQuickSaveAll.addEventListener('click', saveGuruQuestionsToServer);
  }

  if (el.btnPgGenToken) {
    el.btnPgGenToken.addEventListener('click', () => {
      el.pgTokenInput.value = generateRandomToken();
      el.pgTokenStatusMsg.textContent = 'Token acak siap — klik "💾 Simpan Token" agar berlaku untuk siswa.';
      el.pgTokenStatusMsg.style.color = '#b45309';
    });
  }
  if (el.btnPgSaveToken) {
    el.btnPgSaveToken.addEventListener('click', () => saveGuruTokenToServer(el.pgTokenInput.value));
  }
  if (el.btnPgClearToken) {
    el.btnPgClearToken.addEventListener('click', () => saveGuruTokenToServer(''));
  }
  if (el.btnPgCopyToken) {
    el.btnPgCopyToken.addEventListener('click', () => {
      const tok = String(el.pgTokenInput.value || '').trim().toUpperCase();
      if (!tok) {
        alert('Belum ada token yang diisi.');
        return;
      }
      copyText(tok, el.btnPgCopyToken, '✅ Tersalin');
    });
  }

  // Live Report listeners
  if (el.liveGradeFilter) el.liveGradeFilter.addEventListener('change', loadLiveSessions);
  if (el.liveSubjectFilter) el.liveSubjectFilter.addEventListener('change', loadLiveSessions);
  if (el.liveSearch) el.liveSearch.addEventListener('input', loadLiveSessions);
  if (el.btnLiveRefresh) el.btnLiveRefresh.addEventListener('click', loadLiveSessions);
  if (el.liveMonitorGrid) {
    el.liveMonitorGrid.addEventListener('click', e => {
      const camBox = e.target.closest('[data-live-zoom]');
      if (!camBox) return;
      const sid = Number(camBox.dataset.liveZoom || 0);
      if (sid > 0) openLiveZoomModal(sid);
    });
  }

  // Rekapitulasi listeners
  el.recapGradeFilter.addEventListener('change', loadRecapData);
  el.recapSubjectFilter.addEventListener('change', loadRecapData);
  if (el.recapSortOrder) el.recapSortOrder.addEventListener('change', renderRecapTable);
  el.recapSearch.addEventListener('input', loadRecapData);
  el.btnRecapRefresh.addEventListener('click', loadRecapData);
  window.addEventListener('focus', () => {
    if (el.paneLive && !el.paneLive.classList.contains('hidden')) {
      loadLiveSessions({ silent: true });
    }
    if (el.paneRecap && !el.paneRecap.classList.contains('hidden')) {
      loadRecapData({ silent: true });
    }
    if (!isGuruOnlyMode && el.viewSchoolSystem.classList.contains('active') && !el.paneOperator.classList.contains('hidden')) {
      refreshOperatorSchedulesSilent();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && el.paneLive && !el.paneLive.classList.contains('hidden')) {
      loadLiveSessions({ silent: true });
    }
    if (!document.hidden && el.paneRecap && !el.paneRecap.classList.contains('hidden')) {
      loadRecapData({ silent: true });
    }
    if (!document.hidden && !isGuruOnlyMode && el.viewSchoolSystem.classList.contains('active') && !el.paneOperator.classList.contains('hidden')) {
      refreshOperatorSchedulesSilent();
    }
  });
  el.btnExportCsv.addEventListener('click', exportRecapCsv);
  el.btnCloseSubmDetail.addEventListener('click', () => {
    activeZoomSessionId = 0;
    const zv = document.getElementById('live-zoom-video');
    if (zv) zv.srcObject = null;
    el.modalSubmDetail.classList.add('hidden');
  });

  el.proctorTableBody.addEventListener('click', async e => {
    const btn = e.target.closest('button[data-subm-action]');
    if (!btn) return;
    const action = btn.dataset.submAction;
    const id = Number(btn.dataset.submId);
    if (action === 'view') {
      openSubmissionDetail(id);
    } else if (action === 'delete') {
      if (!confirm('Hapus hasil siswa ini?')) return;
      await apiJson('/api/portal/submission-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schoolCode, guruName, nip: guruNip, id })
      });
      await loadRecapData();
    }
  });

  el.btnResetAllData.addEventListener('click', async () => {
    if (!confirm('Hapus SELURUH hasil ujian siswa di sekolah ini?')) return;
    await apiJson('/api/portal/submission-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schoolCode, guruName, nip: guruNip, deleteAll: true })
    });
    await loadRecapData();
  });

  return {
    initOperator,
    initGuruLink
  };
})();
