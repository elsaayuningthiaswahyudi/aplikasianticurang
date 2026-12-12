/**
 * Portal Guru & Pengawas — Aplikasi Ujian Anti-Curang.
 * Menangani:
 * - Identitas guru, mata pelajaran, kelas, jadwal, dan pembuatan/pengubahan soal mandiri
 * - Penerbitan ujian & pembuatan link akses unik (?ujian=KODE) untuk siswa
 * - Daftar ujian, toggle buka/tutup, dan rekapitulasi hasil + detail jawaban siswa
 */
window.TeacherPortal = (function () {
  const TEACHER_KEY_STORAGE = 'sas_teacher_panel_key_v1';
  const TEACHER_PREFS_STORAGE = 'sas_teacher_prefs_v1';
  const DRAFT_STORAGE = 'sas_teacher_exam_draft_v1';

  let teacherKey = loadOrCreateTeacherKey();
  let editingExamId = null;
  let editingExamCode = null;
  let draftQuestions = [];
  let draftFormImages = [];
  let examsCache = [];
  let recapSubmissionsCache = [];

  const el = {
    viewTeacherPortal: document.getElementById('view-teacher-portal'),
    teacherKeyPill: document.getElementById('teacher-key-pill'),
    teacherKeyPillText: document.getElementById('teacher-key-pill-text'),
    btnSyncTeacherKey: document.getElementById('btn-sync-teacher-key'),
    modalTeacherSync: document.getElementById('modal-teacher-sync'),
    btnCloseTeacherSync: document.getElementById('btn-close-teacher-sync'),
    inputTeacherKeySync: document.getElementById('input-teacher-key-sync'),
    btnApplyTeacherKey: document.getElementById('btn-apply-teacher-key'),
    btnCopyTeacherKey: document.getElementById('btn-copy-teacher-key'),

    tabButtons: document.querySelectorAll('.admin-tab[data-t-tab]'),
    paneEditor: document.getElementById('t-pane-editor'),
    paneExams: document.getElementById('t-pane-exams'),
    paneRecap: document.getElementById('t-pane-recap'),

    // Editor
    tEditingBanner: document.getElementById('t-editing-banner'),
    tEditingTitle: document.getElementById('t-editing-title'),
    tEditingDesc: document.getElementById('t-editing-desc'),
    btnTNewExam: document.getElementById('btn-t-new-exam'),

    tTeacherName: document.getElementById('t-teacher-name'),
    tSchoolName: document.getElementById('t-school-name'),
    tSubjectSelect: document.getElementById('t-subject-select'),
    tSubjectCustom: document.getElementById('t-subject-custom'),
    tGradeInput: document.getElementById('t-grade-input'),
    tScheduleMode: document.getElementById('t-schedule-mode'),
    tScheduleDateWrap: document.getElementById('t-schedule-date-wrap'),
    tScheduleDate: document.getElementById('t-schedule-date'),
    tDuration: document.getElementById('t-duration'),
    tMaxExits: document.getElementById('t-max-exits'),

    btnTToggleImport: document.getElementById('btn-t-toggle-import'),
    btnTToggleFile: document.getElementById('btn-t-toggle-file'),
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

    tQCountLabel: document.getElementById('t-q-count-label'),
    tQuestionsList: document.getElementById('t-questions-list'),

    btnTPublishExam: document.getElementById('btn-t-publish-exam'),
    tPublishedLinkBox: document.getElementById('t-published-link-box'),
    tPubCodeBadge: document.getElementById('t-pub-code-badge'),
    tPubUrlInput: document.getElementById('t-pub-url-input'),
    btnTCopyLink: document.getElementById('btn-t-copy-link'),
    btnTOpenLink: document.getElementById('btn-t-open-link'),
    btnTShareWa: document.getElementById('btn-t-share-wa'),

    // Daftar Ujian
    btnTRefreshExams: document.getElementById('btn-t-refresh-exams'),
    tExamsList: document.getElementById('t-exams-list'),

    // Rekapitulasi
    recapExamFilter: document.getElementById('recap-exam-filter'),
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

    // Modal detail jawaban
    modalSubmDetail: document.getElementById('modal-submission-detail'),
    btnCloseSubmDetail: document.getElementById('btn-close-subm-detail'),
    submDetailTitle: document.getElementById('subm-detail-title'),
    submDetailBody: document.getElementById('subm-detail-body')
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function loadOrCreateTeacherKey() {
    let key = localStorage.getItem(TEACHER_KEY_STORAGE);
    if (!key) {
      const rand = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      key = 'TCH-' + (rand.padEnd(6, 'X'));
      localStorage.setItem(TEACHER_KEY_STORAGE, key);
    }
    return key;
  }

  function buildStudentExamUrl(examCode) {
    return `${window.location.origin}/?ujian=${encodeURIComponent(examCode)}`;
  }

  async function apiJson(url, opts) {
    const res = await fetch(url, Object.assign({ credentials: 'same-origin' }, opts || {}));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Gagal menghubungi server (' + res.status + ')');
    }
    return data;
  }

  function savePrefs() {
    try {
      localStorage.setItem(
        TEACHER_PREFS_STORAGE,
        JSON.stringify({
          teacherName: el.tTeacherName.value.trim(),
          schoolName: el.tSchoolName.value.trim()
        })
      );
    } catch (e) {}
  }

  function saveDraftToLocal() {
    if (editingExamId) return;
    try {
      localStorage.setItem(
        DRAFT_STORAGE,
        JSON.stringify({
          subjectSelect: el.tSubjectSelect.value,
          subjectCustom: el.tSubjectCustom.value,
          grade: el.tGradeInput.value,
          scheduleMode: el.tScheduleMode.value,
          scheduleDate: el.tScheduleDate.value,
          duration: el.tDuration.value,
          maxExits: el.tMaxExits.value,
          questions: draftQuestions
        })
      );
    } catch (e) {}
  }

  function populateSubjectSelect() {
    const subjects = window.SAS_SUBJECTS || [];
    const opts = subjects.map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.icon + ' ' + s.name)}</option>`);
    opts.push('<option value="__custom__">✏️ Lainnya (Ketik Nama Pelajaran)</option>');
    el.tSubjectSelect.innerHTML = opts.join('');
    el.tSubjectSelect.value = 'matematika';
  }

  function getSelectedSubjectInfo() {
    const val = el.tSubjectSelect.value;
    if (val === '__custom__') {
      return {
        subjectId: 'custom',
        subjectName: el.tSubjectCustom.value.trim()
      };
    }
    const found = (window.SAS_SUBJECTS || []).find(s => s.id === val);
    return {
      subjectId: val,
      subjectName: found ? found.name : val
    };
  }

  function inferNumericGrade(gradeText) {
    const m = String(gradeText || '').match(/[789]/);
    return m ? m[0] : '7';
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

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Gagal membaca file ' + file.name));
      reader.readAsDataURL(file);
    });
  }

  function compressImageDataUrl(dataUrl, maxWidth = 900) {
    return new Promise(resolve => {
      if (!dataUrl || !dataUrl.startsWith('data:image/') || dataUrl.startsWith('data:image/svg')) {
        resolve(dataUrl);
        return;
      }
      if (dataUrl.length < 120000) {
        resolve(dataUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (!w || !h) {
            resolve(dataUrl);
            return;
          }
          if (w > maxWidth) {
            h = Math.round((h * maxWidth) / w);
            w = maxWidth;
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx2d = canvas.getContext('2d');
          ctx2d.fillStyle = '#ffffff';
          ctx2d.fillRect(0, 0, w, h);
          ctx2d.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        } catch (e) {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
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

  function renderDraftQuestionsList() {
    el.tQCountLabel.innerHTML = `Total: <strong>${draftQuestions.length} Soal</strong>`;
    if (draftQuestions.length === 0) {
      el.tQuestionsList.innerHTML = `
        <div class="adm-subpanel" style="text-align:center;">
          <p class="muted">Belum ada soal yang dimasukkan. Tambahkan soal dari file dokumen, form di atas, atau klik <strong>📦 Isi Contoh Soal Mapel</strong>.</p>
        </div>
      `;
      return;
    }
    const letters = ['A', 'B', 'C', 'D', 'E'];
    el.tQuestionsList.innerHTML = '';
    draftQuestions.forEach((item, idx) => {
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

  function resetToNewExam() {
    editingExamId = null;
    editingExamCode = null;
    el.tEditingBanner.classList.add('hidden');
    el.btnTPublishExam.textContent = '🚀 Submit Soal & Dapatkan Link Siswa';
    el.tPublishedLinkBox.classList.add('hidden');
    draftQuestions = [];
    resetQuestionForm();
    renderDraftQuestionsList();
    saveDraftToLocal();
  }

  function showPublishedLinkBox(exam) {
    const url = buildStudentExamUrl(exam.examCode);
    el.tPubCodeBadge.textContent = `KODE: ${exam.examCode}`;
    el.tPubUrlInput.value = url;
    el.btnTOpenLink.href = url;
    const waText = encodeURIComponent(
      `Assalamu'alaikum / Salam sejahtera.\nSilakan kerjakan ujian *${exam.subjectName}* (${exam.grade}) dari *${exam.teacherName}* melalui link anti-curang berikut:\n${url}\n\nPastikan kamera aktif dan jangan berpindah tab selama ujian.`
    );
    el.btnTShareWa.href = `https://wa.me/?text=${waText}`;
    el.tPublishedLinkBox.classList.remove('hidden');
  }

  function switchTab(tabName) {
    el.tabButtons.forEach(b => b.classList.toggle('active', b.dataset.tTab === tabName));
    el.paneEditor.classList.toggle('hidden', tabName !== 'editor');
    el.paneExams.classList.toggle('hidden', tabName !== 'exams');
    el.paneRecap.classList.toggle('hidden', tabName !== 'recap');

    if (tabName === 'exams') {
      loadExamsList();
    } else if (tabName === 'recap') {
      loadExamsList(true).then(() => loadRecapSubmissions());
    }
  }

  async function loadExamsList(onlyPopulateFilter) {
    if (!onlyPopulateFilter) {
      el.tExamsList.innerHTML = '<p class="muted">Memuat daftar ujian dari server...</p>';
    }
    try {
      const data = await apiJson(`/api/teacher/exams?teacherKey=${encodeURIComponent(teacherKey)}`);
      examsCache = data.exams || [];
      populateRecapExamFilter();
      if (!onlyPopulateFilter) renderExamsList();
    } catch (err) {
      if (!onlyPopulateFilter) {
        el.tExamsList.innerHTML = `<p class="error-text">${escapeHtml(err.message)}</p>`;
      }
    }
  }

  function renderExamsList() {
    el.tExamsList.innerHTML = '';
    if (examsCache.length === 0) {
      el.tExamsList.innerHTML = '<p class="muted">Belum ada ujian yang diterbitkan. Buat ujian pertama Anda pada tab <strong>✍️ Buat / Ubah Ujian &amp; Soal</strong>.</p>';
      return;
    }

    examsCache.forEach(ex => {
      const url = buildStudentExamUrl(ex.examCode);
      const statusBadge = ex.isActive
        ? '<span class="inv-badge paid">🟢 Dibuka untuk Siswa</span>'
        : '<span class="inv-badge rejected">🔴 Ditutup Sementara</span>';
      const schedTxt = ex.scheduleMode === 'by_date' && ex.scheduleDate
        ? `Tanggal: ${ex.scheduleDate}`
        : 'Terbuka kapan saja (aktif)';

      const card = document.createElement('div');
      card.className = 't-exam-card';
      card.innerHTML = `
        <div class="t-exam-card-info">
          <h4>${escapeHtml(ex.subjectName)} — ${escapeHtml(ex.grade)} ${statusBadge}</h4>
          <div class="t-exam-card-meta">
            <span>👨‍🏫 ${escapeHtml(ex.teacherName)}</span>
            <span>🔑 Kode: <strong>${escapeHtml(ex.examCode)}</strong></span>
            <span>📝 ${ex.questionCount} Soal • ⏱️ ${ex.durationMinutes} Menit</span>
            <span>📅 ${escapeHtml(schedTxt)}</span>
            <span>👥 <strong>${ex.submissionCount}</strong> Siswa Selesai</span>
          </div>
          <div class="muted" style="margin-top:6px;font-size:0.82rem;">Link Siswa: <code>${escapeHtml(url)}</code></div>
        </div>
        <div class="proctor-btns">
          <button type="button" class="btn btn-primary btn-xs" data-ex-action="copy" data-ex-code="${escapeHtml(ex.examCode)}">📋 Salin Link</button>
          <button type="button" class="btn btn-outline btn-xs" data-ex-action="edit" data-ex-id="${ex.id}">✏️ Ubah Soal</button>
          <button type="button" class="btn btn-outline btn-xs" data-ex-action="recap" data-ex-id="${ex.id}">📊 Rekap (${ex.submissionCount})</button>
          <button type="button" class="btn btn-outline btn-xs" data-ex-action="toggle" data-ex-id="${ex.id}" data-ex-active="${ex.isActive ? '1' : '0'}">${ex.isActive ? '🔒 Tutup' : '🔓 Buka'}</button>
          <button type="button" class="btn btn-danger-outline btn-xs" data-ex-action="delete" data-ex-id="${ex.id}">🗑️</button>
        </div>
      `;
      el.tExamsList.appendChild(card);
    });
  }

  function populateRecapExamFilter() {
    const prev = el.recapExamFilter.value;
    const opts = ['<option value="all">Semua Ujian Guru Ini</option>'];
    examsCache.forEach(ex => {
      opts.push(`<option value="${ex.id}">${escapeHtml(ex.subjectName)} (${escapeHtml(ex.grade)}) — ${escapeHtml(ex.examCode)}</option>`);
    });
    el.recapExamFilter.innerHTML = opts.join('');
    if (prev && (prev === 'all' || examsCache.some(e => String(e.id) === prev))) {
      el.recapExamFilter.value = prev;
    }
  }

  async function loadRecapSubmissions() {
    const examId = el.recapExamFilter.value || 'all';
    const q = el.recapSearch.value.trim();
    el.proctorTableBody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#64748b;">Memuat rekapitulasi hasil siswa...</td></tr>';
    try {
      const data = await apiJson(`/api/teacher/submissions?teacherKey=${encodeURIComponent(teacherKey)}&examId=${encodeURIComponent(examId)}&q=${encodeURIComponent(q)}`);
      recapSubmissionsCache = data.submissions || [];
      renderRecapStats();
      renderRecapTable();
      renderEvidenceGrid(data.recentSnapshots || []);
    } catch (err) {
      el.proctorTableBody.innerHTML = `<tr><td colspan="8" class="error-text">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  function renderRecapStats() {
    const list = recapSubmissionsCache;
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

  function renderRecapTable() {
    el.proctorTableBody.innerHTML = '';
    if (recapSubmissionsCache.length === 0) {
      el.proctorTableBody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#64748b;">Belum ada siswa yang mengumpulkan ujian pada filter ini.</td></tr>';
      return;
    }
    recapSubmissionsCache.forEach(r => {
      const tr = document.createElement('tr');
      const dt = new Date(r.submittedAt).toLocaleString('id-ID');
      tr.innerHTML = `
        <td>${escapeHtml(dt)}</td>
        <td><strong>${escapeHtml(r.studentName)}</strong><br><small>${escapeHtml(r.nisn)}</small></td>
        <td><strong>${escapeHtml(r.subjectName)}</strong><br><small>${escapeHtml(r.grade)} (${escapeHtml(r.examCode)})</small></td>
        <td><strong>${r.score}</strong> (${r.correctCount}/${r.totalQuestions})</td>
        <td>${r.exitCount} / ${r.maxExits}</td>
        <td>${r.cameraViolations}x</td>
        <td>${escapeHtml(r.submitLabel)}</td>
        <td>
          <div class="proctor-btns">
            <button type="button" class="btn btn-primary btn-xs" data-subm-action="view" data-subm-id="${r.id}">👁️ Lihat Jawaban</button>
            <button type="button" class="btn btn-danger-outline btn-xs" data-subm-action="delete" data-subm-id="${r.id}" title="Hapus hasil ini">🗑️</button>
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
      const data = await apiJson(`/api/teacher/submission-detail?teacherKey=${encodeURIComponent(teacherKey)}&id=${encodeURIComponent(submId)}`);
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
            <div class="detail-row"><span>Pelajaran / Kelas</span><strong>${escapeHtml(s.subjectName)} • ${escapeHtml(s.grade)}</strong></div>
            <div class="detail-row"><span>Waktu Submit</span><strong>${escapeHtml(new Date(s.submittedAt).toLocaleString('id-ID'))}</strong></div>
            <div class="detail-row"><span>Status Submit</span><strong>${escapeHtml(s.submitLabel)}</strong></div>
            <div class="detail-row"><span>Keluar Web / Kamera</span><strong>${s.exitCount} / ${s.maxExits} Keluar • ${s.cameraViolations}x Kamera</strong></div>
          </div>
        </div>
        <h4>Detail Jawaban Per Soal</h4>
        <div class="subm-detail-list">${answersHtml}</div>
        <h4 class="mt-20">Log Pengawasan (${(s.logs || []).length})</h4>
        <div class="result-logs-list">${logsHtml || '<p class="muted">Tidak ada log.</p>'}</div>
        ${snapsHtml ? `<h4 class="mt-20">Bukti Tangkapan Kamera</h4><div class="evidence-grid">${snapsHtml}</div>` : ''}
      `;
    } catch (err) {
      el.submDetailBody.innerHTML = `<p class="error-text">${escapeHtml(err.message)}</p>`;
    }
  }

  function exportRecapCsv() {
    if (recapSubmissionsCache.length === 0) {
      alert('Belum ada hasil ujian siswa untuk diekspor.');
      return;
    }
    const headers = ['Waktu Submit', 'Nama Siswa', 'NISN', 'Kelas', 'Pelajaran', 'Kode Ujian', 'Nilai', 'Benar', 'Total Soal', 'Keluar Web', 'Deteksi Kamera', 'Status Submit'];
    const lines = [headers.join(',')];
    recapSubmissionsCache.forEach(r => {
      lines.push([
        `"${new Date(r.submittedAt).toLocaleString('id-ID')}"`,
        `"${String(r.studentName).replace(/"/g, '""')}"`,
        `"${String(r.nisn).replace(/"/g, '""')}"`,
        `"${String(r.grade).replace(/"/g, '""')}"`,
        `"${String(r.subjectName).replace(/"/g, '""')}"`,
        `"${r.examCode}"`,
        r.score,
        r.correctCount,
        r.totalQuestions,
        r.exitCount,
        r.cameraViolations,
        `"${String(r.submitLabel).replace(/"/g, '""')}"`
      ].join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rekap-ujian-guru-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function init(sub) {
    if (sub && sub.id) {
      teacherKey = 'SUB-' + sub.id;
      localStorage.setItem(TEACHER_KEY_STORAGE, teacherKey);
    }

    document.querySelectorAll('.view-section').forEach(v => v.classList.remove('active'));
    el.viewTeacherPortal.classList.add('active');
    el.teacherKeyPill.classList.remove('hidden');
    el.teacherKeyPillText.textContent = `🔑 Kode Panel: ${teacherKey}`;

    populateSubjectSelect();

    // Pulihkan preferensi guru & draft soal lokal
    try {
      const prefs = JSON.parse(localStorage.getItem(TEACHER_PREFS_STORAGE) || '{}');
      if (prefs.teacherName) el.tTeacherName.value = prefs.teacherName;
      if (prefs.schoolName) el.tSchoolName.value = prefs.schoolName;
      else if (sub && sub.customerName) el.tSchoolName.value = sub.customerName;
    } catch (e) {}

    try {
      const draft = JSON.parse(localStorage.getItem(DRAFT_STORAGE) || 'null');
      if (draft) {
        if (draft.subjectSelect) el.tSubjectSelect.value = draft.subjectSelect;
        if (draft.subjectCustom) el.tSubjectCustom.value = draft.subjectCustom;
        if (draft.grade) el.tGradeInput.value = draft.grade;
        if (draft.scheduleMode) el.tScheduleMode.value = draft.scheduleMode;
        if (draft.scheduleDate) el.tScheduleDate.value = draft.scheduleDate;
        if (draft.duration) el.tDuration.value = draft.duration;
        if (draft.maxExits) el.tMaxExits.value = draft.maxExits;
        if (Array.isArray(draft.questions)) draftQuestions = draft.questions;
      }
    } catch (e) {}

    el.tSubjectCustom.classList.toggle('hidden', el.tSubjectSelect.value !== '__custom__');
    el.tScheduleDateWrap.classList.toggle('hidden', el.tScheduleMode.value !== 'by_date');
    if (!el.tScheduleDate.value) {
      const d = new Date();
      el.tScheduleDate.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    if (!el.tGradeInput.value) el.tGradeInput.value = 'Kelas 7';

    renderDraftQuestionsList();
    loadExamsList(true);
  }

  // ==================== EVENT LISTENERS ====================
  el.tabButtons.forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tTab));
  });

  el.tTeacherName.addEventListener('input', savePrefs);
  el.tSchoolName.addEventListener('input', savePrefs);

  el.tSubjectSelect.addEventListener('change', () => {
    el.tSubjectCustom.classList.toggle('hidden', el.tSubjectSelect.value !== '__custom__');
    saveDraftToLocal();
  });

  el.tScheduleMode.addEventListener('change', () => {
    el.tScheduleDateWrap.classList.toggle('hidden', el.tScheduleMode.value !== 'by_date');
    saveDraftToLocal();
  });

  [el.tSubjectCustom, el.tGradeInput, el.tScheduleDate, el.tDuration, el.tMaxExits].forEach(inp => {
    inp.addEventListener('change', saveDraftToLocal);
  });

  document.querySelectorAll('button[data-pick-grade]').forEach(btn => {
    btn.addEventListener('click', () => {
      el.tGradeInput.value = btn.dataset.pickGrade;
      saveDraftToLocal();
    });
  });

  el.tQImageInput.addEventListener('change', async () => {
    const files = Array.from(el.tQImageInput.files || []);
    for (const file of files) {
      if (draftFormImages.length >= 4) break;
      try {
        const raw = await readFileAsDataUrl(file);
        const compressed = await compressImageDataUrl(raw);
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
    const idx = Number(btn.dataset.removeImg);
    draftFormImages.splice(idx, 1);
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
    if (editIdx >= 0 && editIdx < draftQuestions.length) {
      draftQuestions[editIdx] = item;
    } else {
      draftQuestions.push(item);
    }
    resetQuestionForm();
    renderDraftQuestionsList();
    saveDraftToLocal();
  });

  el.btnTCancelQEdit.addEventListener('click', resetQuestionForm);

  el.tQuestionsList.addEventListener('click', e => {
    const btn = e.target.closest('button[data-tq-action]');
    if (!btn) return;
    const action = btn.dataset.tqAction;
    const idx = Number(btn.dataset.tqIdx);
    if (action === 'edit') {
      const q = draftQuestions[idx];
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
      draftQuestions.splice(idx, 1);
      if (Number(el.tQEditIdx.value) === idx) resetQuestionForm();
      renderDraftQuestionsList();
      saveDraftToLocal();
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
      alert('Pilih file dokumen soal terlebih dahulu (.docx, .txt, .html, .csv, .json, atau .pdf).');
      return;
    }
    el.btnTRunFileImport.disabled = true;
    el.tFileFeedback.textContent = '⏳ Membaca isi file & mengekstrak gambar (jika ada)...';
    el.tFileFeedback.style.color = '#64748b';
    try {
      let res = null;
      if (window.DocClientParser) {
        try {
          res = await window.DocClientParser.parseFile(file);
        } catch (clientErr) {
          // Jika file .docx gagal di client karena browser sangat lama tanpa DecompressionStream, fallback ke server jika ukuran aman
          if (file.size > 2.5 * 1024 * 1024) {
            throw clientErr;
          }
          res = null;
        }
      }

      if (!res) {
        if (file.size > 2.5 * 1024 * 1024) {
          throw new Error(
            'Ukuran file melebihi 2,5 MB untuk pemrosesan server cloud. Simpan dokumen sebagai Word (.docx) atau Web Page (.html) agar diproses langsung di browser tanpa batas ukuran.'
          );
        }
        const dataUrl = await readFileAsDataUrl(file);
        res = await apiJson('/api/teacher/parse-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fileName: file.name, fileBase64: dataUrl })
        });
      }

      const parsed = res.questions || [];
      if (parsed.length === 0) {
        const warnText = (res.warnings || []).join(' ');
        el.tFileFeedback.textContent = warnText || 'Tidak ditemukan soal bernomor & opsi A-D yang terbaca dari file tersebut.';
        el.tFileFeedback.style.color = '#d97706';
        return;
      }

      for (const qObj of parsed) {
        if (Array.isArray(qObj.images) && qObj.images.length > 0) {
          const compressedList = [];
          for (const imgUrl of qObj.images) {
            compressedList.push(await compressImageDataUrl(imgUrl));
          }
          qObj.images = compressedList;
        } else {
          qObj.images = [];
        }
      }

      if (el.tFileReplace.checked) {
        draftQuestions = parsed;
      } else {
        draftQuestions = draftQuestions.concat(parsed);
      }
      renderDraftQuestionsList();
      saveDraftToLocal();

      const imgCount = parsed.reduce((acc, q) => acc + (q.images ? q.images.length : 0), 0);
      const warnMsg = (res.warnings || []).length > 0 ? ' Catatan: ' + res.warnings.join(' ') : '';
      el.tFileFeedback.textContent = `✅ Berhasil memuat ${parsed.length} soal` + (imgCount > 0 ? ` beserta ${imgCount} gambar` : '') + ` dari "${file.name}".${warnMsg}`;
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
        alert('Tidak ada soal valid yang terbaca. Pastikan ada pertanyaan, opsi A-D, dan baris "Kunci: A/B/C/D".');
        return;
      }
      if (el.tImportReplace.checked) {
        draftQuestions = items;
      } else {
        draftQuestions = draftQuestions.concat(items);
      }
      el.tImportText.value = '';
      el.tImportBox.classList.add('hidden');
      renderDraftQuestionsList();
      saveDraftToLocal();
      alert(`✅ Berhasil menambahkan ${items.length} soal!`);
    } catch (err) {
      alert('Gagal membaca format impor: ' + err.message);
    }
  });

  el.btnTLoadSample.addEventListener('click', async () => {
    const subjId = el.tSubjectSelect.value === '__custom__' ? 'matematika' : el.tSubjectSelect.value;
    const numGrade = inferNumericGrade(el.tGradeInput.value);
    try {
      const data = await apiJson(`/api/teacher/sample-questions?grade=${encodeURIComponent(numGrade)}&subjectId=${encodeURIComponent(subjId)}`);
      const samples = data.questions || [];
      if (samples.length === 0) {
        alert('Contoh soal untuk mata pelajaran ini belum tersedia.');
        return;
      }
      if (draftQuestions.length > 0 && !confirm(`Tambahkan ${samples.length} contoh soal ke daftar soal saat ini?`)) {
        return;
      }
      draftQuestions = draftQuestions.concat(samples);
      renderDraftQuestionsList();
      saveDraftToLocal();
    } catch (err) {
      alert(err.message);
    }
  });

  el.btnTNewExam.addEventListener('click', () => {
    if (draftQuestions.length > 0 && !confirm('Kosongkan editor untuk membuat ujian baru?')) return;
    resetToNewExam();
  });

  el.btnTPublishExam.addEventListener('click', async () => {
    const teacherName = el.tTeacherName.value.trim();
    const { subjectId, subjectName } = getSelectedSubjectInfo();
    const grade = el.tGradeInput.value.trim();

    if (teacherName.length < 2) {
      alert('Masukkan Nama Guru / Pengawas terlebih dahulu.');
      el.tTeacherName.focus();
      return;
    }
    if (subjectName.length < 2) {
      alert('Pilih atau ketik Mata Pelajaran terlebih dahulu.');
      return;
    }
    if (!grade) {
      alert('Isi Kelas yang akan diujikan terlebih dahulu.');
      el.tGradeInput.focus();
      return;
    }
    if (draftQuestions.length === 0) {
      alert('Tambahkan minimal 1 soal terlebih dahulu sebelum menerbitkan ujian.');
      el.tQText.focus();
      return;
    }

    el.btnTPublishExam.disabled = true;
    const origBtnText = el.btnTPublishExam.textContent;
    try {
      const baseMeta = {
        examId: editingExamId,
        teacherKey,
        teacherName,
        schoolName: el.tSchoolName.value.trim(),
        subjectId,
        subjectName,
        grade,
        scheduleMode: el.tScheduleMode.value,
        scheduleDate: el.tScheduleDate.value,
        durationMinutes: Number(el.tDuration.value) || 60,
        maxExits: Number(el.tMaxExits.value) || 3,
        isActive: true
      };

      const fullPayloadStr = JSON.stringify(Object.assign({}, baseMeta, { questions: draftQuestions }));
      let savedExam = null;

      if (fullPayloadStr.length <= 1500000) {
        const data = await apiJson('/api/teacher/save-exam', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: fullPayloadStr
        });
        savedExam = data.exam;
      } else {
        // Simpan bertahap (chunked batch) agar soal dengan banyak gambar tidak melebihi batas payload server
        el.btnTPublishExam.textContent = '⏳ Menyimpan identitas ujian...';
        const metaData = await apiJson('/api/teacher/save-exam', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.assign({}, baseMeta, { allowEmpty: true, questions: [] }))
        });
        savedExam = metaData.exam;

        const chunks = [];
        let curChunk = [];
        let curSize = 0;
        for (const qItem of draftQuestions) {
          const itemLen = JSON.stringify(qItem).length;
          if (curChunk.length > 0 && curSize + itemLen > 1200000) {
            chunks.push(curChunk);
            curChunk = [];
            curSize = 0;
          }
          curChunk.push(qItem);
          curSize += itemLen;
        }
        if (curChunk.length > 0) chunks.push(curChunk);

        for (let i = 0; i < chunks.length; i++) {
          el.btnTPublishExam.textContent = `⏳ Mengunggah soal (${i + 1}/${chunks.length})...`;
          await apiJson('/api/teacher/save-questions-batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              teacherKey,
              examId: savedExam.id,
              append: i > 0,
              questions: chunks[i]
            })
          });
        }
        savedExam.questionCount = draftQuestions.length;
      }

      editingExamId = savedExam.id;
      editingExamCode = savedExam.examCode;
      el.tEditingBanner.classList.remove('hidden');
      el.tEditingTitle.textContent = `✏️ Mengelola Ujian: ${savedExam.subjectName} (${savedExam.grade}) — Kode ${savedExam.examCode}`;
      el.btnTPublishExam.textContent = '💾 Simpan Perubahan & Perbarui Link Ujian';
      localStorage.removeItem(DRAFT_STORAGE);
      showPublishedLinkBox(savedExam);
      loadExamsList(true);
    } catch (err) {
      el.btnTPublishExam.textContent = origBtnText;
      alert(err.message);
    } finally {
      el.btnTPublishExam.disabled = false;
    }
  });

  el.btnTCopyLink.addEventListener('click', async () => {
    const val = el.tPubUrlInput.value;
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      el.btnTCopyLink.textContent = '✅ Link Disalin!';
      setTimeout(() => { el.btnTCopyLink.textContent = '📋 Salin Link'; }, 2000);
    } catch (e) {
      el.tPubUrlInput.select();
      document.execCommand('copy');
    }
  });

  // Tab Daftar Ujian actions
  el.btnTRefreshExams.addEventListener('click', () => loadExamsList(false));

  el.tExamsList.addEventListener('click', async e => {
    const btn = e.target.closest('button[data-ex-action]');
    if (!btn) return;
    const action = btn.dataset.exAction;
    if (action === 'copy') {
      const url = buildStudentExamUrl(btn.dataset.exCode);
      try {
        await navigator.clipboard.writeText(url);
        btn.textContent = '✅ Disalin!';
        setTimeout(() => { btn.textContent = '📋 Salin Link'; }, 1800);
      } catch (err) {
        prompt('Salin link akses ujian siswa ini:', url);
      }
    } else if (action === 'edit') {
      const examId = Number(btn.dataset.exId);
      try {
        const data = await apiJson(`/api/teacher/exam-detail?teacherKey=${encodeURIComponent(teacherKey)}&examId=${examId}`);
        const ex = data.exam;
        editingExamId = ex.id;
        editingExamCode = ex.examCode;
        el.tTeacherName.value = ex.teacherName;
        el.tSchoolName.value = ex.schoolName || '';
        const subjMatch = (window.SAS_SUBJECTS || []).some(s => s.id === ex.subjectId);
        if (subjMatch) {
          el.tSubjectSelect.value = ex.subjectId;
          el.tSubjectCustom.classList.add('hidden');
        } else {
          el.tSubjectSelect.value = '__custom__';
          el.tSubjectCustom.classList.remove('hidden');
          el.tSubjectCustom.value = ex.subjectName;
        }
        el.tGradeInput.value = ex.grade;
        el.tScheduleMode.value = ex.scheduleMode || 'always';
        el.tScheduleDateWrap.classList.toggle('hidden', el.tScheduleMode.value !== 'by_date');
        el.tScheduleDate.value = ex.scheduleDate || '';
        el.tDuration.value = String(ex.durationMinutes || 60);
        el.tMaxExits.value = String(ex.maxExits || 3);
        draftQuestions = (data.questions || []).map(q => ({
          q: q.q,
          options: q.options,
          answer: q.answer,
          images: Array.isArray(q.images) ? q.images : []
        }));
        el.tEditingBanner.classList.remove('hidden');
        el.tEditingTitle.textContent = `✏️ Sedang Mengubah Ujian: ${ex.subjectName} (${ex.grade}) — Kode ${ex.examCode}`;
        el.btnTPublishExam.textContent = '💾 Simpan Perubahan & Perbarui Ujian';
        renderDraftQuestionsList();
        showPublishedLinkBox(ex);
        switchTab('editor');
      } catch (err) {
        alert(err.message);
      }
    } else if (action === 'recap') {
      const examId = btn.dataset.exId;
      switchTab('recap');
      setTimeout(() => {
        el.recapExamFilter.value = String(examId);
        loadRecapSubmissions();
      }, 150);
    } else if (action === 'toggle') {
      const examId = Number(btn.dataset.exId);
      const nextActive = btn.dataset.exActive !== '1';
      try {
        await apiJson('/api/teacher/toggle-exam', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ teacherKey, examId, isActive: nextActive })
        });
        await loadExamsList(false);
      } catch (err) {
        alert(err.message);
      }
    } else if (action === 'delete') {
      const examId = Number(btn.dataset.exId);
      if (!confirm('Hapus ujian ini beserta seluruh soal dan hasil siswanya?')) return;
      try {
        await apiJson('/api/teacher/delete-exam', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ teacherKey, examId })
        });
        if (editingExamId === examId) resetToNewExam();
        await loadExamsList(false);
      } catch (err) {
        alert(err.message);
      }
    }
  });

  // Tab Rekapitulasi listeners
  el.recapExamFilter.addEventListener('change', loadRecapSubmissions);
  el.recapSearch.addEventListener('input', loadRecapSubmissions);
  el.btnRecapRefresh.addEventListener('click', loadRecapSubmissions);
  el.btnExportCsv.addEventListener('click', exportRecapCsv);

  el.proctorTableBody.addEventListener('click', async e => {
    const btn = e.target.closest('button[data-subm-action]');
    if (!btn) return;
    const action = btn.dataset.submAction;
    const id = Number(btn.dataset.submId);
    if (action === 'view') {
      openSubmissionDetail(id);
    } else if (action === 'delete') {
      if (!confirm('Hapus hasil siswa ini? Siswa dapat mengerjakan ulang jika link ujian masih dibuka.')) return;
      try {
        await apiJson('/api/teacher/delete-submission', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ teacherKey, id })
        });
        await loadRecapSubmissions();
        loadExamsList(true);
      } catch (err) {
        alert(err.message);
      }
    }
  });

  el.btnResetAllData.addEventListener('click', async () => {
    if (!confirm('Hapus seluruh hasil ujian siswa yang tampil pada filter ini?')) return;
    try {
      await apiJson('/api/teacher/delete-submission', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teacherKey,
          examId: el.recapExamFilter.value,
          deleteAll: true
        })
      });
      await loadRecapSubmissions();
      loadExamsList(true);
    } catch (err) {
      alert(err.message);
    }
  });

  el.btnCloseSubmDetail.addEventListener('click', () => el.modalSubmDetail.classList.add('hidden'));

  // Sinkron Kode Panel Guru
  el.btnSyncTeacherKey.addEventListener('click', () => {
    el.inputTeacherKeySync.value = teacherKey;
    el.modalTeacherSync.classList.remove('hidden');
  });
  el.btnCloseTeacherSync.addEventListener('click', () => el.modalTeacherSync.classList.add('hidden'));
  el.btnCopyTeacherKey.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(teacherKey);
      el.btnCopyTeacherKey.textContent = '✅ Kode Disalin!';
      setTimeout(() => { el.btnCopyTeacherKey.textContent = '📋 Salin Kode Saat Ini'; }, 1800);
    } catch (e) {}
  });
  el.btnApplyTeacherKey.addEventListener('click', () => {
    const val = el.inputTeacherKeySync.value.trim().toUpperCase();
    if (val.length < 4) {
      alert('Kode panel guru minimal 4 karakter.');
      return;
    }
    teacherKey = val;
    localStorage.setItem(TEACHER_KEY_STORAGE, teacherKey);
    el.teacherKeyPillText.textContent = `🔑 Kode Panel: ${teacherKey}`;
    el.modalTeacherSync.classList.add('hidden');
    resetToNewExam();
    loadExamsList(false);
    loadRecapSubmissions();
  });

  return { init };
})();
