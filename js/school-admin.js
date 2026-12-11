/**
 * Modul Akun Sekolah (Portal Guru & Pengawas) — SAS SMP Anti-Curang.
 * Menangani:
 * - Autentikasi PIN Guru/Pengawas ke server
 * - Bank Soal Mandiri (Tambah, Edit, Hapus, Impor Massal, Muat Soal Bawaan, Kosongkan Mapel)
 * - Pengaturan Jadwal Ujian Fleksibel (Tanggal Tertentu, Hari 1-6 Manual, Kalender Otomatis, Durasi & Mapel Baru)
 * - Pemeriksaan Jawaban Anak Tersimpan Mandiri di Server + Ekspor CSV + Bukti Kamera + Pengaturan Sekolah
 */
window.SchoolAdmin = (function () {
  let ctx = null;
  let onContextUpdate = function () {};
  let onExitAdminView = function () {};
  let currentTab = 'questions';
  let cachedSubmissions = [];
  let cachedSnapshots = [];
  let currentQuestions = [];

  const el = {
    viewSchoolAdmin: document.getElementById('view-school-admin'),
    adminSchoolTitle: document.getElementById('admin-school-title'),
    adminSchoolSubtitle: document.getElementById('admin-school-subtitle'),
    adminPinWarning: document.getElementById('admin-pin-warning'),
    btnAdminBackStudent: document.getElementById('btn-admin-back-student'),
    btnAdminLock: document.getElementById('btn-admin-lock'),

    modalProctor: document.getElementById('modal-proctor'),
    btnCloseProctor: document.getElementById('btn-close-proctor'),
    inputProctorPin: document.getElementById('input-proctor-pin'),
    btnVerifyPin: document.getElementById('btn-verify-pin'),
    pinError: document.getElementById('pin-error'),

    tabButtons: document.querySelectorAll('.admin-tab[data-admin-tab]'),
    paneQuestions: document.getElementById('admin-pane-questions'),
    paneSchedule: document.getElementById('admin-pane-schedule'),
    paneSubmissions: document.getElementById('admin-pane-submissions'),
    paneSettings: document.getElementById('admin-pane-settings'),

    // Tab 1: Bank Soal
    admQGrade: document.getElementById('adm-q-grade'),
    admQSubject: document.getElementById('adm-q-subject'),
    btnAdmNewQ: document.getElementById('btn-adm-new-q'),
    btnAdmToggleImport: document.getElementById('btn-adm-toggle-import'),
    btnAdmSeedDefault: document.getElementById('btn-adm-seed-default'),
    btnAdmClearSubject: document.getElementById('btn-adm-clear-subject'),
    admQuestionForm: document.getElementById('adm-question-form'),
    admQFormTitle: document.getElementById('adm-q-form-title'),
    admQEditId: document.getElementById('adm-q-edit-id'),
    admQText: document.getElementById('adm-q-text'),
    admOpt0: document.getElementById('adm-opt-0'),
    admOpt1: document.getElementById('adm-opt-1'),
    admOpt2: document.getElementById('adm-opt-2'),
    admOpt3: document.getElementById('adm-opt-3'),
    admQAnswer: document.getElementById('adm-q-answer'),
    btnAdmCancelQ: document.getElementById('btn-adm-cancel-q'),
    admImportBox: document.getElementById('adm-import-box'),
    admImportText: document.getElementById('adm-import-text'),
    admImportReplace: document.getElementById('adm-import-replace'),
    btnAdmRunImport: document.getElementById('btn-adm-run-import'),
    btnAdmCancelImport: document.getElementById('btn-adm-cancel-import'),
    admQSummary: document.getElementById('adm-q-summary'),
    admQuestionsList: document.getElementById('adm-questions-list'),

    // Tab 2: Jadwal & Mapel
    proctorScheduleMode: document.getElementById('proctor-schedule-mode'),
    proctorManualDayWrap: document.getElementById('proctor-manual-day-wrap'),
    proctorActiveDay: document.getElementById('proctor-active-day'),
    proctorAllowMakeup: document.getElementById('proctor-allow-makeup'),
    btnSaveSchedule: document.getElementById('btn-save-schedule'),
    btnResetSchedule: document.getElementById('btn-reset-schedule'),
    admByDatePanel: document.getElementById('adm-bydate-panel'),
    admSchedDate: document.getElementById('adm-sched-date'),
    btnAdmDateCheckAll: document.getElementById('btn-adm-date-check-all'),
    btnAdmDateUncheckAll: document.getElementById('btn-adm-date-uncheck-all'),
    btnAdmDateApply: document.getElementById('btn-adm-date-apply'),
    admDateChecklist: document.getElementById('adm-date-subjects-checklist'),
    admSavedDatesList: document.getElementById('adm-saved-dates-list'),
    proctorSubjectDayGrid: document.getElementById('proctor-subject-day-grid'),
    admAddSubjectForm: document.getElementById('adm-add-subject-form'),
    admNewSubjName: document.getElementById('adm-new-subj-name'),
    admNewSubjShort: document.getElementById('adm-new-subj-short'),
    admNewSubjDur: document.getElementById('adm-new-subj-dur'),
    admNewSubjIcon: document.getElementById('adm-new-subj-icon'),

    // Tab 3: Jawaban Siswa
    proctorGradeFilter: document.getElementById('proctor-grade-filter'),
    proctorSubjectFilter: document.getElementById('proctor-subject-filter'),
    proctorSearchInput: document.getElementById('proctor-search-input'),
    btnRefreshSubmissions: document.getElementById('btn-refresh-submissions'),
    btnExportCsv: document.getElementById('btn-export-csv'),
    btnResetAllData: document.getElementById('btn-reset-all-data'),
    proctorTableBody: document.getElementById('proctor-table-body'),

    // Modal Detail Jawaban
    modalSubmDetail: document.getElementById('modal-submission-detail'),
    btnCloseSubmDetail: document.getElementById('btn-close-subm-detail'),
    submDetailTitle: document.getElementById('subm-detail-title'),
    submDetailBody: document.getElementById('subm-detail-body'),

    // Tab 4: Pengaturan Sekolah & Bukti Kamera
    admProfileForm: document.getElementById('adm-profile-form'),
    setSchoolName: document.getElementById('set-school-name'),
    setTeacherName: document.getElementById('set-teacher-name'),
    setMaxExits: document.getElementById('set-max-exits'),
    setAccessCode: document.getElementById('set-access-code'),
    setCurrentPin: document.getElementById('set-current-pin'),
    setNewPin: document.getElementById('set-new-pin'),
    admProfileMsg: document.getElementById('adm-profile-msg'),
    proctorEvidenceGrid: document.getElementById('proctor-evidence-grid')
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function apiJson(url, opts) {
    const res = await fetch(url, Object.assign({ credentials: 'same-origin' }, opts || {}));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Permintaan gagal (' + res.status + ')');
    }
    return data;
  }

  function getSubjects() {
    return (ctx && ctx.schedule && ctx.schedule.subjects) || window.SAS_SUBJECTS || [];
  }

  function getTodayStr() {
    if (ctx && ctx.serverWibDate) return ctx.serverWibDate;
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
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

  function init(schoolContext, callbacks) {
    ctx = schoolContext;
    if (callbacks) {
      onContextUpdate = callbacks.onContextUpdate || onContextUpdate;
      onExitAdminView = callbacks.onExitAdminView || onExitAdminView;
    }
  }

  function updateContext(newCtx) {
    ctx = newCtx;
    if (!el.viewSchoolAdmin.classList.contains('hidden') && el.viewSchoolAdmin.classList.contains('active')) {
      renderHeaderInfo();
    }
  }

  function renderHeaderInfo() {
    if (!ctx || !ctx.profile) return;
    el.adminSchoolTitle.textContent = `Akun Sekolah: ${ctx.profile.schoolName}`;
    const teacherTxt = ctx.profile.teacherName ? `Guru/Pengawas: ${ctx.profile.teacherName} • ` : '';
    el.adminSchoolSubtitle.textContent = `${teacherTxt}Kelola soal mandiri, jadwal ujian, dan jawaban siswa yang tersimpan di server sekolah.`;
    if (ctx.profile.pinIsDefault) {
      el.adminPinWarning.classList.remove('hidden');
    } else {
      el.adminPinWarning.classList.add('hidden');
    }
  }

  async function openPortal(preferredTab) {
    if (!ctx) {
      alert('Aktifkan lisensi sekolah terlebih dahulu untuk masuk ke Akun Sekolah.');
      return;
    }
    if (preferredTab) currentTab = preferredTab;

    if (ctx.proctorAuthenticated) {
      enterAdminView();
      return;
    }
    el.pinError.classList.add('hidden');
    el.inputProctorPin.value = '';
    el.modalProctor.classList.remove('hidden');
    setTimeout(() => el.inputProctorPin.focus(), 50);
  }

  async function enterAdminView() {
    el.modalProctor.classList.add('hidden');
    document.querySelectorAll('.view-section').forEach(v => v.classList.remove('active'));
    el.viewSchoolAdmin.classList.add('active');
    document.getElementById('global-header').classList.remove('hidden');
    document.body.classList.remove('exam-lock-mode');

    // Refresh bootstrap terbaru agar sinkron dengan server
    try {
      const fresh = await apiJson('/api/school/bootstrap');
      ctx = fresh;
      onContextUpdate(ctx);
    } catch (e) {}

    renderHeaderInfo();
    switchAdminTab(currentTab);
  }

  function switchAdminTab(tabName) {
    currentTab = tabName;
    el.tabButtons.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.adminTab === tabName);
    });
    el.paneQuestions.classList.toggle('hidden', tabName !== 'questions');
    el.paneSchedule.classList.toggle('hidden', tabName !== 'schedule');
    el.paneSubmissions.classList.toggle('hidden', tabName !== 'submissions');
    el.paneSettings.classList.toggle('hidden', tabName !== 'settings');

    if (tabName === 'questions') {
      populateQuestionSubjectSelect();
      loadQuestionsTab();
    } else if (tabName === 'schedule') {
      renderScheduleTab();
    } else if (tabName === 'submissions') {
      populateSubmissionSubjectFilter();
      loadSubmissionsTab();
    } else if (tabName === 'settings') {
      renderSettingsTab();
      loadSubmissionsTab(true);
    }
  }

  // ==================== TAB 1: BANK SOAL MANDIRI ====================
  function populateQuestionSubjectSelect() {
    const grade = el.admQGrade.value;
    const prev = el.admQSubject.value;
    const counts = (ctx && ctx.questionCounts && ctx.questionCounts[grade]) || {};
    const subjects = getSubjects();
    el.admQSubject.innerHTML = subjects.map(s => {
      const cnt = counts[s.id] || 0;
      return `<option value="${escapeHtml(s.id)}">${escapeHtml(s.icon + ' ' + s.name)} (${cnt} soal)</option>`;
    }).join('');
    if (prev && subjects.some(s => s.id === prev)) {
      el.admQSubject.value = prev;
    }
  }

  async function loadQuestionsTab() {
    const grade = el.admQGrade.value;
    const subjectId = el.admQSubject.value;
    el.admQuestionsList.innerHTML = '<p class="muted">Memuat daftar soal dari server sekolah...</p>';
    try {
      const data = await apiJson(`/api/school/questions?grade=${encodeURIComponent(grade)}&subjectId=${encodeURIComponent(subjectId)}`);
      currentQuestions = data.questions || [];
      if (data.counts && ctx) {
        ctx.questionCounts = data.counts;
        populateQuestionSubjectSelect();
        el.admQSubject.value = subjectId;
      }
      renderQuestionsList(grade, subjectId);
    } catch (err) {
      el.admQuestionsList.innerHTML = `<p class="error-text">${escapeHtml(err.message)}</p>`;
    }
  }

  function renderQuestionsList(grade, subjectId) {
    const subj = getSubjects().find(s => s.id === subjectId);
    const subjName = subj ? subj.name : subjectId;
    el.admQSummary.innerHTML = `
      <span>📚 Kelas ${escapeHtml(grade)} • ${escapeHtml(subjName)}</span>
      <span>Total: <strong>${currentQuestions.length} Soal</strong> tersimpan di server sekolah</span>
    `;

    if (currentQuestions.length === 0) {
      el.admQuestionsList.innerHTML = `
        <div class="adm-subpanel" style="text-align:center;">
          <p class="muted">Belum ada soal untuk <strong>Kelas ${escapeHtml(grade)} — ${escapeHtml(subjName)}</strong>.</p>
          <p class="muted" style="margin-top:4px;">Klik <strong>➕ Tambah Soal</strong>, <strong>📥 Impor Massal</strong>, atau <strong>📦 Muat Soal Bawaan</strong>.</p>
        </div>
      `;
      return;
    }

    const letters = ['A', 'B', 'C', 'D', 'E'];
    el.admQuestionsList.innerHTML = '';
    currentQuestions.forEach((item, idx) => {
      const card = document.createElement('div');
      card.className = 'adm-q-card';
      const optsHtml = (item.options || []).map((opt, oIdx) => {
        const isCorr = oIdx === item.answer;
        return `<div class="adm-q-opt ${isCorr ? 'is-correct' : ''}"><strong>${letters[oIdx] || oIdx}.</strong> ${escapeHtml(opt)} ${isCorr ? '✅' : ''}</div>`;
      }).join('');

      card.innerHTML = `
        <div class="adm-q-card-head">
          <span class="pill-badge">Soal #${idx + 1}</span>
          <div class="proctor-btns">
            <button type="button" class="btn btn-outline btn-xs" data-q-action="edit" data-q-id="${item.id}">✏️ Edit</button>
            <button type="button" class="btn btn-danger-outline btn-xs" data-q-action="delete" data-q-id="${item.id}">🗑️ Hapus</button>
          </div>
        </div>
        <div class="adm-q-card-text">${escapeHtml(item.q)}</div>
        <div class="adm-q-opts">${optsHtml}</div>
      `;
      el.admQuestionsList.appendChild(card);
    });
  }

  function openQuestionForm(editItem) {
    el.admImportBox.classList.add('hidden');
    el.admQuestionForm.classList.remove('hidden');
    if (editItem) {
      el.admQFormTitle.textContent = '✏️ Edit Soal';
      el.admQEditId.value = String(editItem.id);
      el.admQText.value = editItem.q || '';
      el.admOpt0.value = (editItem.options && editItem.options[0]) || '';
      el.admOpt1.value = (editItem.options && editItem.options[1]) || '';
      el.admOpt2.value = (editItem.options && editItem.options[2]) || '';
      el.admOpt3.value = (editItem.options && editItem.options[3]) || '';
      el.admQAnswer.value = String(editItem.answer || 0);
    } else {
      el.admQFormTitle.textContent = '➕ Tambah Soal Baru';
      el.admQEditId.value = '';
      el.admQText.value = '';
      el.admOpt0.value = '';
      el.admOpt1.value = '';
      el.admOpt2.value = '';
      el.admOpt3.value = '';
      el.admQAnswer.value = '0';
    }
    el.admQText.focus();
  }

  function parseBulkQuestionsInput(rawText) {
    const trimmed = (rawText || '').trim();
    if (!trimmed) return [];

    // Coba JSON array dulu
    if (trimmed.startsWith('[')) {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed;
    }

    // Format teks terstruktur per blok kosong atau per nomor soal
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
        cur = { q: qNumMatch[1].trim(), options: [], answer: -1 };
        return;
      }
      if (!cur) {
        cur = { q: line, options: [], answer: -1 };
      } else if (cur.options.length === 0) {
        cur.q += ' ' + line;
      }
    });
    pushCur();
    return items;
  }

  // ==================== TAB 2: JADWAL UJIAN & MAPEL ====================
  function renderScheduleTab() {
    if (!ctx || !ctx.schedule) return;
    const sched = ctx.schedule;
    el.proctorScheduleMode.value = sched.mode || 'manual';
    el.proctorActiveDay.value = String(sched.activeDay || 1);
    el.proctorAllowMakeup.checked = Boolean(sched.allowMakeup);

    el.proctorManualDayWrap.style.display = sched.mode === 'manual' ? 'flex' : 'none';
    el.admByDatePanel.classList.toggle('hidden', sched.mode !== 'by_date');

    if (!el.admSchedDate.value) {
      el.admSchedDate.value = getTodayStr();
    }
    renderDateChecklist();
    renderSavedDatesList();
    renderSubjectConfigsList();
  }

  function renderDateChecklist() {
    const dateStr = el.admSchedDate.value || getTodayStr();
    const dateSchedules = (ctx && ctx.schedule && ctx.schedule.dateSchedules) || {};
    const selectedSet = new Set(dateSchedules[dateStr] || []);
    const subjects = getSubjects().filter(s => s.enabled !== false);

    el.admDateChecklist.innerHTML = '';
    subjects.forEach(subj => {
      const label = document.createElement('label');
      label.className = 'adm-check-card';
      label.innerHTML = `
        <input type="checkbox" value="${escapeHtml(subj.id)}" ${selectedSet.has(subj.id) ? 'checked' : ''} />
        <span>${escapeHtml(subj.icon)} ${escapeHtml(subj.name)}</span>
      `;
      el.admDateChecklist.appendChild(label);
    });
  }

  function renderSavedDatesList() {
    const dateSchedules = (ctx && ctx.schedule && ctx.schedule.dateSchedules) || {};
    const today = getTodayStr();
    const subjectsMap = {};
    getSubjects().forEach(s => { subjectsMap[s.id] = s; });

    const dates = Object.keys(dateSchedules).sort();
    if (dates.length === 0) {
      el.admSavedDatesList.innerHTML = '<p class="muted">Belum ada tanggal ujian yang diatur. Pilih tanggal di atas lalu klik "Terapkan ke Tanggal Ini".</p>';
      return;
    }

    el.admSavedDatesList.innerHTML = '';
    dates.forEach(dStr => {
      const list = dateSchedules[dStr] || [];
      const names = list.map(sid => (subjectsMap[sid] ? subjectsMap[sid].shortName : sid)).join(', ');
      let badge = '<span class="day-pill future">Akan Datang</span>';
      if (dStr === today) badge = '<span class="day-pill today">✅ Hari Ini</span>';
      else if (dStr < today) badge = '<span class="day-pill past">Sudah Lewat</span>';

      const row = document.createElement('div');
      row.className = 'adm-saved-date-item';
      row.innerHTML = `
        <div>
          <strong>${escapeHtml(formatDateId(dStr))}</strong> <small class="muted">(${escapeHtml(dStr)})</small> ${badge}
          <div class="muted" style="margin-top:3px;">Mapel: <strong>${escapeHtml(names || 'Tidak ada mapel dipilih')}</strong></div>
        </div>
        <div class="proctor-btns">
          <button type="button" class="btn btn-outline btn-xs" data-date-action="edit" data-date="${escapeHtml(dStr)}">✏️ Pilih</button>
          <button type="button" class="btn btn-danger-outline btn-xs" data-date-action="delete" data-date="${escapeHtml(dStr)}">🗑️ Hapus</button>
        </div>
      `;
      el.admSavedDatesList.appendChild(row);
    });
  }

  function renderSubjectConfigsList() {
    const sched = ctx.schedule;
    const subjects = getSubjects();
    el.proctorSubjectDayGrid.innerHTML = '';

    subjects.forEach(subj => {
      const currentDay = Number((sched.subjectDays && sched.subjectDays[subj.id]) || subj.defaultDay || 1);
      const dayOpts = (window.SAS_DAYS || []).map(d =>
        `<option value="${d.day}" ${d.day === currentDay ? 'selected' : ''}>H${d.day} (${d.shortLabel})</option>`
      ).join('');

      const card = document.createElement('div');
      card.className = 'adm-subj-cfg-card';
      card.innerHTML = `
        <div class="adm-subj-cfg-row">
          <label class="checkbox-label">
            <input type="checkbox" data-subj-enabled="${escapeHtml(subj.id)}" ${subj.enabled !== false ? 'checked' : ''} />
            <span>${escapeHtml(subj.icon)} <strong>${escapeHtml(subj.name)}</strong></span>
          </label>
        </div>
        <div class="adm-subj-cfg-controls">
          <label>Durasi (mnt):
            <input type="number" min="5" max="240" value="${Number(subj.durationMinutes || 45)}" data-subj-dur="${escapeHtml(subj.id)}" />
          </label>
          <label>Hari (H1–H6):
            <select data-subject-day="${escapeHtml(subj.id)}">${dayOpts}</select>
          </label>
        </div>
      `;
      el.proctorSubjectDayGrid.appendChild(card);
    });
  }

  async function saveScheduleToServer(customSchedule) {
    const sched = customSchedule || ctx.schedule;
    const data = await apiJson('/api/school/schedule-save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schedule: sched })
    });
    ctx.schedule = data.schedule;
    onContextUpdate(ctx);
  }

  // ==================== TAB 3: JAWABAN & HASIL SISWA ====================
  function populateSubmissionSubjectFilter() {
    const prev = el.proctorSubjectFilter.value;
    const opts = ['<option value="all">Semua Mata Pelajaran</option>'];
    getSubjects().forEach(s => {
      opts.push(`<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`);
    });
    el.proctorSubjectFilter.innerHTML = opts.join('');
    if (prev) el.proctorSubjectFilter.value = prev;
  }

  async function loadSubmissionsTab(onlySnapshots) {
    const grade = el.proctorGradeFilter.value || 'all';
    const subjectId = el.proctorSubjectFilter.value || 'all';
    const q = el.proctorSearchInput.value.trim();

    if (!onlySnapshots) {
      el.proctorTableBody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:#64748b;">Memuat data jawaban siswa dari server sekolah...</td></tr>';
    }

    try {
      const url = `/api/school/submissions?grade=${encodeURIComponent(grade)}&subjectId=${encodeURIComponent(subjectId)}&q=${encodeURIComponent(q)}`;
      const data = await apiJson(url);
      cachedSubmissions = data.submissions || [];
      cachedSnapshots = data.recentSnapshots || [];

      if (!onlySnapshots) renderSubmissionsTable();
      renderEvidenceGrid();
    } catch (err) {
      if (!onlySnapshots) {
        el.proctorTableBody.innerHTML = `<tr><td colspan="9" class="error-text">${escapeHtml(err.message)}</td></tr>`;
      }
    }
  }

  function renderSubmissionsTable() {
    el.proctorTableBody.innerHTML = '';
    if (cachedSubmissions.length === 0) {
      el.proctorTableBody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:#64748b;">Belum ada jawaban siswa tersimpan sesuai filter ini.</td></tr>';
      return;
    }
    const maxEx = (ctx && ctx.profile && ctx.profile.maxExits) || 3;
    cachedSubmissions.forEach(r => {
      const tr = document.createElement('tr');
      const dt = new Date(r.submittedAt).toLocaleString('id-ID');
      tr.innerHTML = `
        <td>${escapeHtml(dt)}</td>
        <td><strong>${escapeHtml(r.studentName)}</strong><br><small>${escapeHtml(r.nisn)}</small></td>
        <td>Kelas ${escapeHtml(r.grade)}</td>
        <td>${escapeHtml(r.subjectName)}</td>
        <td><strong>${r.score}</strong> (${r.correctCount}/${r.totalQuestions})</td>
        <td>${r.exitCount} / ${maxEx}</td>
        <td>${r.cameraViolations}x</td>
        <td>${escapeHtml(r.submitLabel)}</td>
        <td>
          <div class="proctor-btns">
            <button type="button" class="btn btn-primary btn-xs" data-subm-action="view" data-subm-id="${r.id}">👁️ Lihat Jawaban</button>
            <button type="button" class="btn btn-danger-outline btn-xs" data-subm-action="delete" data-subm-id="${r.id}" title="Hapus agar siswa dapat mengulang">🗑️</button>
          </div>
        </td>
      `;
      el.proctorTableBody.appendChild(tr);
    });
  }

  async function openSubmissionDetail(submId) {
    el.submDetailTitle.textContent = '📝 Memuat Lembar Jawaban Siswa...';
    el.submDetailBody.innerHTML = '<p class="muted">Mengambil detail jawaban dari server...</p>';
    el.modalSubmDetail.classList.remove('hidden');

    try {
      const data = await apiJson(`/api/school/submission-detail?id=${encodeURIComponent(submId)}`);
      const s = data.submission;
      el.submDetailTitle.textContent = `📝 Lembar Jawaban: ${s.studentName} (${s.nisn}) — Kelas ${s.grade}`;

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

        return `
          <div class="subm-answer-card ${cls}">
            <div class="adm-q-card-head">
              <strong>Soal #${ans.no}</strong>
              ${statusTag}
            </div>
            <div style="margin-bottom:6px;">${escapeHtml(ans.q)}</div>
            <div class="muted">Jawaban Siswa: <strong>${escapeHtml(selText)}</strong> • Kunci Benar: <strong style="color:#059669;">${escapeHtml(corrText)}</strong></div>
          </div>
        `;
      }).join('');

      const logsHtml = (s.logs || []).map(l => `<div class="result-log-item">[${escapeHtml(l.time)}] ${escapeHtml(l.message)}</div>`).join('');
      const snapsHtml = (s.snapshots || []).map(sn => `
        <div class="evidence-card">
          <img src="${escapeHtml(sn.dataUrl)}" alt="Bukti Kamera" />
          <div class="ev-body">
            <div>${escapeHtml(sn.time)}</div>
            <div style="color:#b91c1c;">${escapeHtml(sn.reason)}</div>
          </div>
        </div>
      `).join('');

      el.submDetailBody.innerHTML = `
        <div class="result-summary-grid">
          <div class="result-score-box">
            <span class="label">Nilai Akhir</span>
            <div class="score-big">${s.score}</div>
            <span class="muted">${s.correctCount} dari ${s.totalQuestions} benar</span>
          </div>
          <div class="result-details-box">
            <div class="detail-row"><span>Peserta</span><strong>${escapeHtml(s.studentName)} (${escapeHtml(s.nisn)})</strong></div>
            <div class="detail-row"><span>Kelas / Mapel</span><strong>Kelas ${escapeHtml(s.grade)} • ${escapeHtml(s.subjectName)}</strong></div>
            <div class="detail-row"><span>Waktu Submit</span><strong>${escapeHtml(new Date(s.submittedAt).toLocaleString('id-ID'))}</strong></div>
            <div class="detail-row"><span>Status Submit</span><strong>${escapeHtml(s.submitLabel)}</strong></div>
            <div class="detail-row"><span>Keluar Web / Kamera</span><strong>${s.exitCount}x Keluar • ${s.cameraViolations}x Kamera</strong></div>
          </div>
        </div>
        <h4>Detail Jawaban Per Soal</h4>
        <div class="subm-detail-list">${answersHtml || '<p class="muted">Detail soal tidak tersedia.</p>'}</div>
        <h4 class="mt-20">Log Pengawasan (${(s.logs || []).length})</h4>
        <div class="result-logs-list">${logsHtml || '<p class="muted">Tidak ada log.</p>'}</div>
        ${snapsHtml ? `<h4 class="mt-20">Bukti Tangkapan Kamera</h4><div class="evidence-grid">${snapsHtml}</div>` : ''}
      `;
    } catch (err) {
      el.submDetailBody.innerHTML = `<p class="error-text">${escapeHtml(err.message)}</p>`;
    }
  }

  function renderEvidenceGrid() {
    el.proctorEvidenceGrid.innerHTML = '';
    if (!cachedSnapshots || cachedSnapshots.length === 0) {
      el.proctorEvidenceGrid.innerHTML = '<p class="muted">Belum ada tangkapan pelanggaran kamera dari siswa.</p>';
      return;
    }
    cachedSnapshots.forEach(snap => {
      const card = document.createElement('div');
      card.className = 'evidence-card';
      card.innerHTML = `
        <img src="${escapeHtml(snap.dataUrl)}" alt="Bukti Kamera" />
        <div class="ev-body">
          <strong>${escapeHtml(snap.studentName)} (Kls ${escapeHtml(snap.grade)})</strong>
          <div>${escapeHtml(snap.subjectName)} • ${escapeHtml(snap.time)}</div>
          <div style="color:#b91c1c;margin-top:3px;">${escapeHtml(snap.reason)}</div>
        </div>
      `;
      el.proctorEvidenceGrid.appendChild(card);
    });
  }

  function exportSubmissionsCsv() {
    if (cachedSubmissions.length === 0) {
      alert('Belum ada hasil ujian siswa untuk diekspor.');
      return;
    }
    const headers = ['Waktu Submit', 'Nama Siswa', 'NISN', 'Kelas', 'Mata Pelajaran', 'Nilai', 'Benar', 'Total Soal', 'Keluar Web', 'Deteksi Kamera', 'Status Submit'];
    const lines = [headers.join(',')];
    cachedSubmissions.forEach(r => {
      const vals = [
        `"${new Date(r.submittedAt).toLocaleString('id-ID')}"`,
        `"${String(r.studentName).replace(/"/g, '""')}"`,
        `"${String(r.nisn).replace(/"/g, '""')}"`,
        `"Kelas ${r.grade}"`,
        `"${String(r.subjectName).replace(/"/g, '""')}"`,
        r.score,
        r.correctCount,
        r.totalQuestions,
        r.exitCount,
        r.cameraViolations,
        `"${String(r.submitLabel).replace(/"/g, '""')}"`
      ];
      lines.push(vals.join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rekap-ujian-sekolah-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ==================== TAB 4: PENGATURAN SEKOLAH ====================
  function renderSettingsTab() {
    if (!ctx || !ctx.profile) return;
    el.setSchoolName.value = ctx.profile.schoolName || '';
    el.setTeacherName.value = ctx.profile.teacherName || '';
    el.setMaxExits.value = String(ctx.profile.maxExits || 3);
    el.setAccessCode.value = ctx.profile.accessCode || '';
    el.setCurrentPin.value = '';
    el.setNewPin.value = '';
    el.admProfileMsg.textContent = '';
  }

  // ==================== EVENT LISTENERS ====================
  el.btnCloseProctor.addEventListener('click', () => el.modalProctor.classList.add('hidden'));
  el.btnCloseSubmDetail.addEventListener('click', () => el.modalSubmDetail.classList.add('hidden'));

  el.btnVerifyPin.addEventListener('click', async () => {
    const pin = el.inputProctorPin.value.trim();
    if (!pin) return;
    el.btnVerifyPin.disabled = true;
    try {
      const data = await apiJson('/api/school/proctor-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin })
      });
      if (ctx) {
        ctx.proctorAuthenticated = true;
        ctx.profile = data.profile;
        onContextUpdate(ctx);
      }
      el.pinError.classList.add('hidden');
      await enterAdminView();
    } catch (err) {
      el.pinError.textContent = err.message || 'PIN salah!';
      el.pinError.classList.remove('hidden');
    } finally {
      el.btnVerifyPin.disabled = false;
    }
  });

  el.inputProctorPin.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.btnVerifyPin.click();
    }
  });

  el.btnAdminBackStudent.addEventListener('click', () => {
    el.viewSchoolAdmin.classList.remove('active');
    onExitAdminView();
  });

  el.btnAdminLock.addEventListener('click', async () => {
    await apiJson('/api/school/proctor-logout', { method: 'POST' }).catch(() => {});
    if (ctx) {
      ctx.proctorAuthenticated = false;
      onContextUpdate(ctx);
    }
    el.viewSchoolAdmin.classList.remove('active');
    onExitAdminView();
  });

  el.tabButtons.forEach(btn => {
    btn.addEventListener('click', () => switchAdminTab(btn.dataset.adminTab));
  });

  // Tab 1 listeners
  el.admQGrade.addEventListener('change', () => {
    populateQuestionSubjectSelect();
    loadQuestionsTab();
  });
  el.admQSubject.addEventListener('change', loadQuestionsTab);

  el.btnAdmNewQ.addEventListener('click', () => openQuestionForm(null));
  el.btnAdmCancelQ.addEventListener('click', () => el.admQuestionForm.classList.add('hidden'));

  el.admQuestionForm.addEventListener('submit', async e => {
    e.preventDefault();
    const editId = el.admQEditId.value;
    const payload = {
      action: editId ? 'update' : 'create',
      id: editId ? Number(editId) : undefined,
      grade: el.admQGrade.value,
      subjectId: el.admQSubject.value,
      q: el.admQText.value.trim(),
      options: [
        el.admOpt0.value.trim(),
        el.admOpt1.value.trim(),
        el.admOpt2.value.trim(),
        el.admOpt3.value.trim()
      ],
      answer: Number(el.admQAnswer.value)
    };
    try {
      await apiJson('/api/school/questions-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      el.admQuestionForm.classList.add('hidden');
      await loadQuestionsTab();
    } catch (err) {
      alert(err.message);
    }
  });

  el.admQuestionsList.addEventListener('click', async e => {
    const btn = e.target.closest('button[data-q-action]');
    if (!btn) return;
    const action = btn.dataset.qAction;
    const qid = Number(btn.dataset.qId);
    if (action === 'edit') {
      const found = currentQuestions.find(item => item.id === qid);
      if (found) openQuestionForm(found);
    } else if (action === 'delete') {
      if (!confirm('Hapus soal ini dari bank soal sekolah?')) return;
      try {
        await apiJson('/api/school/questions-save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete', id: qid })
        });
        await loadQuestionsTab();
      } catch (err) {
        alert(err.message);
      }
    }
  });

  el.btnAdmToggleImport.addEventListener('click', () => {
    el.admQuestionForm.classList.add('hidden');
    el.admImportBox.classList.toggle('hidden');
  });
  el.btnAdmCancelImport.addEventListener('click', () => el.admImportBox.classList.add('hidden'));

  el.btnAdmRunImport.addEventListener('click', async () => {
    try {
      const items = parseBulkQuestionsInput(el.admImportText.value);
      if (items.length === 0) {
        alert('Tidak ada soal valid yang terbaca. Pastikan format memiliki pertanyaan, opsi A-D, dan baris "Kunci: A/B/C/D".');
        return;
      }
      const data = await apiJson('/api/school/questions-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'import_bulk',
          grade: el.admQGrade.value,
          subjectId: el.admQSubject.value,
          items,
          replaceExisting: el.admImportReplace.checked
        })
      });
      alert(`✅ Berhasil mengimpor ${data.inserted} soal ke bank soal sekolah!`);
      el.admImportText.value = '';
      el.admImportBox.classList.add('hidden');
      await loadQuestionsTab();
    } catch (err) {
      alert('Gagal mengimpor soal: ' + err.message);
    }
  });

  el.btnAdmSeedDefault.addEventListener('click', async () => {
    const replace = confirm('Ganti soal yang ada dengan soal bawaan, atau tambahkan saja?\nKlik OK untuk MENGGANTI soal lama dengan soal bawaan (atau Cancel untuk membatalkan).');
    if (!replace) return;
    try {
      const data = await apiJson('/api/school/questions-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'seed_defaults',
          grade: el.admQGrade.value,
          subjectId: el.admQSubject.value,
          replaceExisting: true
        })
      });
      alert(`✅ Berhasil memuat ${data.inserted} soal bawaan.`);
      await loadQuestionsTab();
    } catch (err) {
      alert(err.message);
    }
  });

  el.btnAdmClearSubject.addEventListener('click', async () => {
    if (!confirm('Kosongkan semua soal pada kelas & mapel yang dipilih agar Anda dapat mengisi soal sendiri dari nol?')) return;
    try {
      await apiJson('/api/school/questions-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'clear_subject',
          grade: el.admQGrade.value,
          subjectId: el.admQSubject.value
        })
      });
      await loadQuestionsTab();
    } catch (err) {
      alert(err.message);
    }
  });

  // Tab 2 listeners
  el.proctorScheduleMode.addEventListener('change', () => {
    ctx.schedule.mode = el.proctorScheduleMode.value;
    renderScheduleTab();
  });

  el.proctorActiveDay.addEventListener('change', () => {
    ctx.schedule.activeDay = Number(el.proctorActiveDay.value);
  });

  el.proctorAllowMakeup.addEventListener('change', () => {
    ctx.schedule.allowMakeup = el.proctorAllowMakeup.checked;
  });

  el.admSchedDate.addEventListener('change', renderDateChecklist);

  el.btnAdmDateCheckAll.addEventListener('click', () => {
    el.admDateChecklist.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.checked = true; });
  });
  el.btnAdmDateUncheckAll.addEventListener('click', () => {
    el.admDateChecklist.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.checked = false; });
  });

  el.btnAdmDateApply.addEventListener('click', async () => {
    const dateStr = el.admSchedDate.value;
    if (!dateStr) {
      alert('Pilih tanggal terlebih dahulu.');
      return;
    }
    const chosen = [];
    el.admDateChecklist.querySelectorAll('input[type="checkbox"]:checked').forEach(cb => {
      chosen.push(cb.value);
    });
    ctx.schedule.dateSchedules = ctx.schedule.dateSchedules || {};
    ctx.schedule.dateSchedules[dateStr] = chosen;
    ctx.schedule.mode = 'by_date';
    try {
      await saveScheduleToServer(ctx.schedule);
      renderScheduleTab();
      alert(`✅ Jadwal tanggal ${formatDateId(dateStr)} berhasil disimpan ke server sekolah!`);
    } catch (err) {
      alert(err.message);
    }
  });

  el.admSavedDatesList.addEventListener('click', async e => {
    const btn = e.target.closest('button[data-date-action]');
    if (!btn) return;
    const action = btn.dataset.dateAction;
    const dStr = btn.dataset.date;
    if (action === 'edit') {
      el.admSchedDate.value = dStr;
      renderDateChecklist();
    } else if (action === 'delete') {
      if (!confirm(`Hapus jadwal tanggal ${dStr}?`)) return;
      delete ctx.schedule.dateSchedules[dStr];
      try {
        await saveScheduleToServer(ctx.schedule);
        renderScheduleTab();
      } catch (err) {
        alert(err.message);
      }
    }
  });

  el.proctorSubjectDayGrid.addEventListener('change', e => {
    const subjDaySel = e.target.closest('select[data-subject-day]');
    if (subjDaySel) {
      ctx.schedule.subjectDays[subjDaySel.dataset.subjectDay] = Number(subjDaySel.value);
    }
    const durInp = e.target.closest('input[data-subj-dur]');
    if (durInp) {
      const s = ctx.schedule.subjects.find(x => x.id === durInp.dataset.subjDur);
      if (s) s.durationMinutes = Math.max(5, Math.min(240, Number(durInp.value) || 45));
    }
    const enCb = e.target.closest('input[data-subj-enabled]');
    if (enCb) {
      const s = ctx.schedule.subjects.find(x => x.id === enCb.dataset.subjEnabled);
      if (s) s.enabled = enCb.checked;
    }
  });

  el.btnSaveSchedule.addEventListener('click', async () => {
    try {
      await saveScheduleToServer(ctx.schedule);
      alert('✅ Seluruh jadwal ujian & pengaturan mata pelajaran berhasil disimpan di server sekolah!');
    } catch (err) {
      alert(err.message);
    }
  });

  el.btnResetSchedule.addEventListener('click', async () => {
    if (!confirm('Reset jadwal ke pengaturan awal?')) return;
    const subjectDays = {};
    ctx.schedule.subjects.forEach(s => {
      subjectDays[s.id] = s.defaultDay || 1;
      s.enabled = true;
    });
    ctx.schedule.mode = 'manual';
    ctx.schedule.activeDay = 1;
    ctx.schedule.allowMakeup = false;
    ctx.schedule.subjectDays = subjectDays;
    try {
      await saveScheduleToServer(ctx.schedule);
      renderScheduleTab();
      alert('✅ Jadwal berhasil direset.');
    } catch (err) {
      alert(err.message);
    }
  });

  el.admAddSubjectForm.addEventListener('submit', async e => {
    e.preventDefault();
    const name = el.admNewSubjName.value.trim();
    const shortName = el.admNewSubjShort.value.trim() || name;
    const dur = Math.max(5, Math.min(240, Number(el.admNewSubjDur.value) || 45));
    const icon = el.admNewSubjIcon.value.trim() || '📘';
    if (!name) return;

    const slug = shortName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'mapel';
    const id = `${slug}_${Math.random().toString(36).slice(2, 6)}`;
    ctx.schedule.subjects.push({
      id,
      name,
      shortName,
      code: shortName.slice(0, 3).toUpperCase(),
      defaultDay: 1,
      durationMinutes: dur,
      color: '#2563eb',
      icon,
      description: 'Mata pelajaran khusus sekolah',
      enabled: true
    });
    ctx.schedule.subjectDays[id] = 1;
    try {
      await saveScheduleToServer(ctx.schedule);
      el.admNewSubjName.value = '';
      el.admNewSubjShort.value = '';
      renderScheduleTab();
      alert(`✅ Mata pelajaran "${name}" berhasil ditambahkan!`);
    } catch (err) {
      alert(err.message);
    }
  });

  // Tab 3 listeners
  el.proctorGradeFilter.addEventListener('change', () => loadSubmissionsTab(false));
  el.proctorSubjectFilter.addEventListener('change', () => loadSubmissionsTab(false));
  el.proctorSearchInput.addEventListener('input', () => loadSubmissionsTab(false));
  el.btnRefreshSubmissions.addEventListener('click', () => loadSubmissionsTab(false));
  el.btnExportCsv.addEventListener('click', exportSubmissionsCsv);

  el.proctorTableBody.addEventListener('click', async e => {
    const btn = e.target.closest('button[data-subm-action]');
    if (!btn) return;
    const action = btn.dataset.submAction;
    const id = Number(btn.dataset.submId);
    if (action === 'view') {
      openSubmissionDetail(id);
    } else if (action === 'delete') {
      if (!confirm('Hapus jawaban siswa ini dari server? Siswa akan dapat mengerjakan ulang mapel ini.')) return;
      try {
        await apiJson('/api/school/submissions-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id })
        });
        await loadSubmissionsTab(false);
      } catch (err) {
        alert(err.message);
      }
    }
  });

  el.btnResetAllData.addEventListener('click', async () => {
    if (!confirm('PERINGATAN: Hapus SELURUH data jawaban dan hasil ujian siswa dari database sekolah? Tindakan ini tidak dapat dibatalkan.')) return;
    try {
      await apiJson('/api/school/submissions-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deleteAll: true })
      });
      await loadSubmissionsTab(false);
    } catch (err) {
      alert(err.message);
    }
  });

  // Tab 4 listeners
  el.admProfileForm.addEventListener('submit', async e => {
    e.preventDefault();
    el.admProfileMsg.textContent = 'Menyimpan pengaturan sekolah...';
    el.admProfileMsg.style.color = '#64748b';
    try {
      const payload = {
        schoolName: el.setSchoolName.value.trim(),
        teacherName: el.setTeacherName.value.trim(),
        maxExits: Number(el.setMaxExits.value) || 3,
        studentAccessCode: el.setAccessCode.value.trim(),
        currentPin: el.setCurrentPin.value.trim(),
        newPin: el.setNewPin.value.trim()
      };
      const data = await apiJson('/api/school/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      ctx.profile = data.profile;
      onContextUpdate(ctx);
      renderHeaderInfo();
      renderSettingsTab();
      el.admProfileMsg.textContent = '✅ Pengaturan akun sekolah berhasil disimpan!';
      el.admProfileMsg.style.color = '#059669';
    } catch (err) {
      el.admProfileMsg.textContent = '❌ ' + err.message;
      el.admProfileMsg.style.color = '#dc2626';
    }
  });

  return {
    init,
    updateContext,
    openPortal
  };
})();
