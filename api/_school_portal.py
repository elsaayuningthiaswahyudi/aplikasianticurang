"""
Modul Portal Sekolah Terpadu (Portal Operator, Portal Guru, & Portal Siswa).
Mendukung SQLite (server lokal) dan Postgres (Vercel), terisolasi per school_id (subscription.id):
- Portal Operator: Kelola data guru (Nama, NIP, Mapel, Kelas) & Jadwal Ujian (Tanggal/Hari, Pukul Mulai-Selesai, Mapel, Kelas, Guru).
- Portal Guru: Kelola & simpan soal mandiri (manual, impor teks, atau file Word/HTML/TXT + gambar) per Mapel & Kelas.
- Portal Siswa (?siswa=SUB-X): Login siswa (Nama, NISN, Kelas), melihat daftar pelajaran yang dijadwalkan hari itu, dan mengerjakan dengan mode anti-curang.
"""
import datetime
import json
import os
import re

from api._doc_parser import parse_document_file
from api._teacher import DEFAULT_QUESTIONS_JSON, _validate_questions_list


def _utc_now():
    return datetime.datetime.now(datetime.timezone.utc)


def _utc_iso():
    return _utc_now().replace(microsecond=0).isoformat()


def _wib_now():
    return _utc_now() + datetime.timedelta(hours=7)


def _wib_today_str():
    return _wib_now().strftime("%Y-%m-%d")


def _wib_time_str():
    return _wib_now().strftime("%H:%M")


def _sql(mode: str, query: str) -> str:
    return query.replace("?", "%s") if mode == "postgres" else query


def _open_conn(mode: str, get_pg_conn, get_sqlite_db):
    if mode == "postgres":
        return get_pg_conn(), True
    return get_sqlite_db(), True


def _call_get_active_sub(deps: dict, headers, conn=None, mode=None):
    fn = deps["get_active_subscription"]
    try:
        return fn(headers, conn=conn, mode=mode)
    except TypeError:
        return fn(headers)


def _resolve_guru_or_operator_school(conn, mode: str, headers, deps: dict, school_code: str, guru_name: str, nip: str):
    if guru_name or nip:
        sid, _, _, err_msg = _resolve_school_for_guru(conn, mode, school_code, guru_name, nip)
        if err_msg:
            return 0, (401, {"error": err_msg}, None)
        return sid, None
    sub_op, err_op = _call_get_active_sub(deps, headers, conn, mode)
    if err_op:
        return 0, (401, {"error": "Silakan login Portal Guru dengan Nama & NIP Anda."}, None)
    return sub_op["id"], None


def _norm_key(val: str) -> str:
    return re.sub(r"\s+", " ", str(val or "").strip().lower())


def _student_identity_matches(row_name: str, row_nisn: str, given_name: str, given_nisn: str) -> bool:
    """Satu device bisa dipakai bergantian; unik 1x pengerjaan per kombinasi (Nama Siswa + Nomor Ujian)."""
    if _norm_key(row_nisn) != _norm_key(given_nisn):
        return False
    if str(given_name or "").strip():
        return _norm_key(row_name) == _norm_key(given_name)
    return True


def _parse_school_id_from_code(school_code: str) -> int:
    s = str(school_code or "").strip().upper()
    m = re.match(r"^(?:SUB-|SEK-)?(\d+)$", s)
    if m:
        return int(m.group(1))
    return 0


def init_portal_tables_sqlite(conn):
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS portal_teachers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id INTEGER NOT NULL,
            teacher_name TEXT NOT NULL,
            nip TEXT NOT NULL,
            subject_name TEXT NOT NULL,
            subject_id TEXT DEFAULT '',
            classes_json TEXT NOT NULL DEFAULT '[]',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_portal_teachers_school
            ON portal_teachers (school_id, teacher_name);

        CREATE TABLE IF NOT EXISTS portal_schedules (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id INTEGER NOT NULL,
            teacher_id INTEGER,
            teacher_name TEXT NOT NULL,
            teacher_nip TEXT DEFAULT '',
            subject_name TEXT NOT NULL,
            subject_id TEXT DEFAULT '',
            exam_title TEXT NOT NULL DEFAULT '',
            grade TEXT NOT NULL,
            exam_date TEXT NOT NULL,
            start_time TEXT NOT NULL DEFAULT '00:00',
            end_time TEXT NOT NULL DEFAULT '23:59',
            duration_minutes INTEGER NOT NULL DEFAULT 60,
            max_exits INTEGER NOT NULL DEFAULT 3,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_portal_schedules_school
            ON portal_schedules (school_id, exam_date, start_time);

        CREATE TABLE IF NOT EXISTS portal_questions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id INTEGER NOT NULL,
            schedule_id INTEGER NOT NULL DEFAULT 0,
            teacher_nip TEXT NOT NULL DEFAULT '',
            grade_key TEXT NOT NULL,
            subject_key TEXT NOT NULL,
            grade_label TEXT NOT NULL,
            subject_label TEXT NOT NULL,
            question_text TEXT NOT NULL,
            options_json TEXT NOT NULL,
            correct_index INTEGER NOT NULL,
            images_json TEXT NOT NULL DEFAULT '[]',
            sort_order INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_portal_questions_lookup
            ON portal_questions (school_id, grade_key, subject_key, sort_order, id);

        CREATE TABLE IF NOT EXISTS portal_submissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id INTEGER NOT NULL,
            schedule_id INTEGER NOT NULL,
            teacher_name TEXT NOT NULL,
            teacher_nip TEXT DEFAULT '',
            subject_name TEXT NOT NULL,
            grade TEXT NOT NULL,
            student_name TEXT NOT NULL,
            nisn TEXT NOT NULL,
            score INTEGER NOT NULL,
            correct_count INTEGER NOT NULL,
            total_questions INTEGER NOT NULL,
            submit_mode TEXT NOT NULL,
            submit_label TEXT NOT NULL,
            reason_text TEXT DEFAULT '',
            exit_count INTEGER NOT NULL DEFAULT 0,
            max_exits INTEGER NOT NULL DEFAULT 3,
            camera_violations INTEGER NOT NULL DEFAULT 0,
            camera_simulated INTEGER NOT NULL DEFAULT 0,
            answers_json TEXT NOT NULL,
            logs_json TEXT NOT NULL,
            snapshots_json TEXT NOT NULL,
            submitted_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_portal_submissions_school
            ON portal_submissions (school_id, schedule_id, submitted_at);

        CREATE TABLE IF NOT EXISTS portal_exam_tokens (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id INTEGER NOT NULL,
            schedule_id INTEGER NOT NULL DEFAULT 0,
            teacher_nip TEXT NOT NULL DEFAULT '',
            grade_key TEXT NOT NULL,
            subject_key TEXT NOT NULL,
            grade_label TEXT NOT NULL,
            subject_label TEXT NOT NULL,
            exam_token TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS portal_classes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id INTEGER NOT NULL,
            grade_name TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_portal_classes_school
            ON portal_classes (school_id, id);
        """
    )
    cols = {r[1] if not isinstance(r, dict) else r["name"] for r in conn.execute("PRAGMA table_info(portal_schedules)").fetchall()}
    if "exam_title" not in cols:
        conn.execute("ALTER TABLE portal_schedules ADD COLUMN exam_title TEXT NOT NULL DEFAULT ''")
    q_cols = {r[1] if not isinstance(r, dict) else r["name"] for r in conn.execute("PRAGMA table_info(portal_questions)").fetchall()}
    if "schedule_id" not in q_cols:
        conn.execute("ALTER TABLE portal_questions ADD COLUMN schedule_id INTEGER NOT NULL DEFAULT 0")
    if "teacher_nip" not in q_cols:
        conn.execute("ALTER TABLE portal_questions ADD COLUMN teacher_nip TEXT NOT NULL DEFAULT ''")
    t_cols = {r[1] if not isinstance(r, dict) else r["name"] for r in conn.execute("PRAGMA table_info(portal_exam_tokens)").fetchall()}
    if "schedule_id" not in t_cols:
        conn.execute("ALTER TABLE portal_exam_tokens ADD COLUMN schedule_id INTEGER NOT NULL DEFAULT 0")
    if "teacher_nip" not in t_cols:
        conn.execute("ALTER TABLE portal_exam_tokens ADD COLUMN teacher_nip TEXT NOT NULL DEFAULT ''")
    conn.execute("DROP INDEX IF EXISTS idx_portal_tokens_unique")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_portal_tokens_lookup ON portal_exam_tokens (school_id, schedule_id, grade_key, subject_key)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_portal_questions_sched ON portal_questions (school_id, schedule_id, sort_order, id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_portal_submissions_nisn ON portal_submissions (school_id, schedule_id, nisn)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_portal_submissions_student ON portal_submissions (school_id, nisn)")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS portal_live_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id INTEGER NOT NULL,
            schedule_id INTEGER NOT NULL,
            teacher_nip TEXT NOT NULL DEFAULT '',
            subject_name TEXT NOT NULL DEFAULT '',
            grade TEXT NOT NULL DEFAULT '',
            student_name TEXT NOT NULL,
            student_name_key TEXT NOT NULL,
            nisn TEXT NOT NULL,
            nisn_key TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'WORKING',
            current_question INTEGER NOT NULL DEFAULT 1,
            answered_count INTEGER NOT NULL DEFAULT 0,
            flagged_count INTEGER NOT NULL DEFAULT 0,
            total_questions INTEGER NOT NULL DEFAULT 0,
            remaining_seconds INTEGER NOT NULL DEFAULT 0,
            exit_count INTEGER NOT NULL DEFAULT 0,
            max_exits INTEGER NOT NULL DEFAULT 3,
            camera_violations INTEGER NOT NULL DEFAULT 0,
            camera_simulated INTEGER NOT NULL DEFAULT 0,
            camera_state TEXT NOT NULL DEFAULT 'ok',
            camera_status_text TEXT NOT NULL DEFAULT '',
            last_event_text TEXT NOT NULL DEFAULT '',
            latest_snapshot TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL,
            UNIQUE (school_id, schedule_id, student_name_key, nisn_key)
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_portal_live_school ON portal_live_sessions (school_id, updated_at)")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS portal_rtc_signals (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id INTEGER NOT NULL,
            session_id INTEGER NOT NULL,
            viewer_id TEXT NOT NULL,
            sender_role TEXT NOT NULL,
            signal_type TEXT NOT NULL,
            payload TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_portal_rtc_lookup ON portal_rtc_signals (school_id, session_id, sender_role, id)")


def init_portal_tables_pg(cur):
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS portal_teachers (
            id SERIAL PRIMARY KEY,
            school_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
            teacher_name TEXT NOT NULL,
            nip TEXT NOT NULL,
            subject_name TEXT NOT NULL,
            subject_id TEXT DEFAULT '',
            classes_json TEXT NOT NULL DEFAULT '[]',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_portal_teachers_school
            ON portal_teachers (school_id, teacher_name);

        CREATE TABLE IF NOT EXISTS portal_schedules (
            id SERIAL PRIMARY KEY,
            school_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
            teacher_id INTEGER,
            teacher_name TEXT NOT NULL,
            teacher_nip TEXT DEFAULT '',
            subject_name TEXT NOT NULL,
            subject_id TEXT DEFAULT '',
            exam_title TEXT NOT NULL DEFAULT '',
            grade TEXT NOT NULL,
            exam_date TEXT NOT NULL,
            start_time TEXT NOT NULL DEFAULT '00:00',
            end_time TEXT NOT NULL DEFAULT '23:59',
            duration_minutes INTEGER NOT NULL DEFAULT 60,
            max_exits INTEGER NOT NULL DEFAULT 3,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_portal_schedules_school
            ON portal_schedules (school_id, exam_date, start_time);

        CREATE TABLE IF NOT EXISTS portal_questions (
            id SERIAL PRIMARY KEY,
            school_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
            schedule_id INTEGER NOT NULL DEFAULT 0,
            teacher_nip TEXT NOT NULL DEFAULT '',
            grade_key TEXT NOT NULL,
            subject_key TEXT NOT NULL,
            grade_label TEXT NOT NULL,
            subject_label TEXT NOT NULL,
            question_text TEXT NOT NULL,
            options_json TEXT NOT NULL,
            correct_index INTEGER NOT NULL,
            images_json TEXT NOT NULL DEFAULT '[]',
            sort_order INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_portal_questions_lookup
            ON portal_questions (school_id, grade_key, subject_key, sort_order, id);

        CREATE TABLE IF NOT EXISTS portal_submissions (
            id SERIAL PRIMARY KEY,
            school_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
            schedule_id INTEGER NOT NULL,
            teacher_name TEXT NOT NULL,
            teacher_nip TEXT DEFAULT '',
            subject_name TEXT NOT NULL,
            grade TEXT NOT NULL,
            student_name TEXT NOT NULL,
            nisn TEXT NOT NULL,
            score INTEGER NOT NULL,
            correct_count INTEGER NOT NULL,
            total_questions INTEGER NOT NULL,
            submit_mode TEXT NOT NULL,
            submit_label TEXT NOT NULL,
            reason_text TEXT DEFAULT '',
            exit_count INTEGER NOT NULL DEFAULT 0,
            max_exits INTEGER NOT NULL DEFAULT 3,
            camera_violations INTEGER NOT NULL DEFAULT 0,
            camera_simulated INTEGER NOT NULL DEFAULT 0,
            answers_json TEXT NOT NULL,
            logs_json TEXT NOT NULL,
            snapshots_json TEXT NOT NULL,
            submitted_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_portal_submissions_school
            ON portal_submissions (school_id, schedule_id, submitted_at);

        CREATE TABLE IF NOT EXISTS portal_exam_tokens (
            id SERIAL PRIMARY KEY,
            school_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
            schedule_id INTEGER NOT NULL DEFAULT 0,
            teacher_nip TEXT NOT NULL DEFAULT '',
            grade_key TEXT NOT NULL,
            subject_key TEXT NOT NULL,
            grade_label TEXT NOT NULL,
            subject_label TEXT NOT NULL,
            exam_token TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS portal_classes (
            id SERIAL PRIMARY KEY,
            school_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
            grade_name TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_portal_classes_school
            ON portal_classes (school_id, id);
        """
    )
    cur.execute("ALTER TABLE portal_schedules ADD COLUMN IF NOT EXISTS exam_title TEXT NOT NULL DEFAULT ''")
    cur.execute("ALTER TABLE portal_questions ADD COLUMN IF NOT EXISTS schedule_id INTEGER NOT NULL DEFAULT 0")
    cur.execute("ALTER TABLE portal_questions ADD COLUMN IF NOT EXISTS teacher_nip TEXT NOT NULL DEFAULT ''")
    cur.execute("ALTER TABLE portal_exam_tokens ADD COLUMN IF NOT EXISTS schedule_id INTEGER NOT NULL DEFAULT 0")
    cur.execute("ALTER TABLE portal_exam_tokens ADD COLUMN IF NOT EXISTS teacher_nip TEXT NOT NULL DEFAULT ''")
    cur.execute("DROP INDEX IF EXISTS idx_portal_tokens_unique")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_portal_tokens_lookup ON portal_exam_tokens (school_id, schedule_id, grade_key, subject_key)")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_portal_questions_sched ON portal_questions (school_id, schedule_id, sort_order, id)")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_portal_submissions_nisn ON portal_submissions (school_id, schedule_id, nisn)")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_portal_submissions_student ON portal_submissions (school_id, nisn)")
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS portal_live_sessions (
            id SERIAL PRIMARY KEY,
            school_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
            schedule_id INTEGER NOT NULL,
            teacher_nip TEXT NOT NULL DEFAULT '',
            subject_name TEXT NOT NULL DEFAULT '',
            grade TEXT NOT NULL DEFAULT '',
            student_name TEXT NOT NULL,
            student_name_key TEXT NOT NULL,
            nisn TEXT NOT NULL,
            nisn_key TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'WORKING',
            current_question INTEGER NOT NULL DEFAULT 1,
            answered_count INTEGER NOT NULL DEFAULT 0,
            flagged_count INTEGER NOT NULL DEFAULT 0,
            total_questions INTEGER NOT NULL DEFAULT 0,
            remaining_seconds INTEGER NOT NULL DEFAULT 0,
            exit_count INTEGER NOT NULL DEFAULT 0,
            max_exits INTEGER NOT NULL DEFAULT 3,
            camera_violations INTEGER NOT NULL DEFAULT 0,
            camera_simulated INTEGER NOT NULL DEFAULT 0,
            camera_state TEXT NOT NULL DEFAULT 'ok',
            camera_status_text TEXT NOT NULL DEFAULT '',
            last_event_text TEXT NOT NULL DEFAULT '',
            latest_snapshot TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL,
            UNIQUE (school_id, schedule_id, student_name_key, nisn_key)
        )
        """
    )
    cur.execute("CREATE INDEX IF NOT EXISTS idx_portal_live_school ON portal_live_sessions (school_id, updated_at)")
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS portal_rtc_signals (
            id SERIAL PRIMARY KEY,
            school_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
            session_id INTEGER NOT NULL,
            viewer_id TEXT NOT NULL,
            sender_role TEXT NOT NULL,
            signal_type TEXT NOT NULL,
            payload TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    cur.execute("CREATE INDEX IF NOT EXISTS idx_portal_rtc_lookup ON portal_rtc_signals (school_id, session_id, sender_role, id)")


def _format_teacher(row) -> dict:
    try:
        classes = json.loads(row["classes_json"] or "[]")
    except Exception:
        classes = []
    return {
        "id": row["id"],
        "teacherName": row["teacher_name"],
        "nip": row["nip"],
        "subjectName": row["subject_name"],
        "subjectId": row["subject_id"] or "",
        "classes": classes,
        "updatedAt": row["updated_at"],
    }


def _get_school_classes(conn, mode: str, school_id: int) -> list:
    rows = conn.execute(
        _sql(mode, "SELECT id, grade_name FROM portal_classes WHERE school_id = ? ORDER BY id ASC"),
        (school_id,),
    ).fetchall()
    return [{"id": r["id"], "gradeName": r["grade_name"]} for r in rows]


def _get_student_selectable_classes(conn, mode: str, school_id: int) -> list:
    explicit = _get_school_classes(conn, mode, school_id)
    if explicit:
        return [c["gradeName"] for c in explicit]
    class_set = set()
    s_rows = conn.execute(
        _sql(mode, "SELECT DISTINCT grade FROM portal_schedules WHERE school_id = ?"),
        (school_id,),
    ).fetchall()
    for r in s_rows:
        for part in str(r["grade"] or "").split(","):
            part_clean = part.strip()
            if part_clean and not _is_broad_grade(part_clean):
                class_set.add(part_clean)
    t_rows = conn.execute(
        _sql(mode, "SELECT classes_json FROM portal_teachers WHERE school_id = ?"),
        (school_id,),
    ).fetchall()
    for r in t_rows:
        try:
            for c in json.loads(r["classes_json"] or "[]"):
                if str(c).strip():
                    class_set.add(str(c).strip())
        except Exception:
            pass
    if not class_set:
        return ["Kelas 7", "Kelas 8", "Kelas 9"]
    return sorted(class_set)


def _get_question_counts_map(conn, mode: str, school_id: int, teacher_nip: str = None) -> dict:
    if teacher_nip is not None:
        rows = conn.execute(
            _sql(
                mode,
                """
                SELECT grade_key, subject_key, COUNT(*) AS cnt
                FROM portal_questions
                WHERE school_id = ? AND schedule_id = 0 AND LOWER(teacher_nip) = ?
                GROUP BY grade_key, subject_key
                """,
            ),
            (school_id, _norm_key(teacher_nip)),
        ).fetchall()
    else:
        rows = conn.execute(
            _sql(
                mode,
                """
                SELECT grade_key, subject_key, COUNT(*) AS cnt
                FROM portal_questions
                WHERE school_id = ? AND schedule_id = 0
                GROUP BY grade_key, subject_key
                """,
            ),
            (school_id,),
        ).fetchall()
    counts = {}
    for r in rows:
        gk = r["grade_key"]
        sk = r["subject_key"]
        cnt = int(r["cnt"])
        counts[f"{gk}||{sk}"] = cnt
    return counts


def _get_question_counts_by_schedule(conn, mode: str, school_id: int) -> dict:
    rows = conn.execute(
        _sql(
            mode,
            """
            SELECT schedule_id, COUNT(*) AS cnt
            FROM portal_questions
            WHERE school_id = ? AND schedule_id > 0
            GROUP BY schedule_id
            """,
        ),
        (school_id,),
    ).fetchall()
    return {int(r["schedule_id"]): int(r["cnt"]) for r in rows}


def _get_tokens_map(conn, mode: str, school_id: int, teacher_nip: str = None) -> dict:
    if teacher_nip is not None:
        rows = conn.execute(
            _sql(
                mode,
                """
                SELECT grade_key, subject_key, exam_token
                FROM portal_exam_tokens
                WHERE school_id = ? AND schedule_id = 0 AND LOWER(teacher_nip) = ? AND exam_token <> ''
                """,
            ),
            (school_id, _norm_key(teacher_nip)),
        ).fetchall()
    else:
        rows = conn.execute(
            _sql(
                mode,
                """
                SELECT grade_key, subject_key, exam_token
                FROM portal_exam_tokens
                WHERE school_id = ? AND schedule_id = 0 AND exam_token <> ''
                """,
            ),
            (school_id,),
        ).fetchall()
    tokens = {}
    for r in rows:
        tok = str(r["exam_token"] or "").strip().upper()
        if tok:
            tokens[f"{r['grade_key']}||{r['subject_key']}"] = tok
    return tokens


def _get_tokens_by_schedule(conn, mode: str, school_id: int) -> dict:
    rows = conn.execute(
        _sql(
            mode,
            """
            SELECT schedule_id, exam_token
            FROM portal_exam_tokens
            WHERE school_id = ? AND schedule_id > 0 AND exam_token <> ''
            """,
        ),
        (school_id,),
    ).fetchall()
    out = {}
    for r in rows:
        tok = str(r["exam_token"] or "").strip().upper()
        if tok:
            out[int(r["schedule_id"])] = tok
    return out


def _extract_grade_level(grade_val: str) -> str:
    s = _norm_key(grade_val)
    if not s:
        return ""
    if re.search(r"(?:^|\b)xii(?=[a-z\s\-]|$)", s):
        return "12"
    if re.search(r"(?:^|\b)xi(?=[a-z\s\-]|$)", s):
        return "11"
    if re.search(r"(?:^|\b)viii(?=[a-z\s\-]|$)", s):
        return "8"
    if re.search(r"(?:^|\b)vii(?=[a-z\s\-]|$)", s):
        return "7"
    if re.search(r"(?:^|\b)ix(?=[a-z\s\-]|$)", s):
        return "9"
    if re.search(r"(?:^|\b)x(?=[a-z\s\-]|$)", s):
        return "10"
    m = re.search(r"(?:^|\b)(1[0-2]|[1-9])(?=$|[a-z\s\-])", s)
    return m.group(1) if m else ""


def _is_all_grades(grade_val: str) -> bool:
    return _norm_key(grade_val) in ("", "semua kelas", "all")


def _is_broad_grade(grade_val: str) -> bool:
    nk = _norm_key(grade_val)
    return _is_all_grades(nk) or bool(re.match(r"^seluruh\s+kelas\s+\d+$", nk))


def _schedule_matches_student_grade(sched_grade: str, student_grade: str) -> bool:
    tokens = [t.strip() for t in str(sched_grade or "").split(",") if t.strip()]
    if not tokens:
        return True
    sg_student = _norm_key(student_grade)
    lvl_student = _extract_grade_level(student_grade)
    for tok in tokens:
        if _is_all_grades(tok):
            return True
        nk = _norm_key(tok)
        m_lvl = re.match(r"^seluruh\s+kelas\s+(\d+)$", nk)
        if m_lvl:
            if lvl_student == m_lvl.group(1):
                return True
        elif nk == sg_student:
            return True
    return False


def _resolve_questions_rows(conn, mode: str, school_id: int, sched_grade: str, subject_name: str, student_grade: str = "", include_answers: bool = False, schedule_id: int = 0):
    cols = "id, question_text, options_json, correct_index, images_json" if include_answers else "id, question_text, options_json, images_json"
    if int(schedule_id or 0) > 0:
        return conn.execute(
            _sql(
                mode,
                f"SELECT {cols} FROM portal_questions WHERE school_id = ? AND schedule_id = ? ORDER BY sort_order ASC, id ASC",
            ),
            (school_id, int(schedule_id)),
        ).fetchall()
    return []


def _get_exam_token(conn, mode: str, school_id: int, grade: str, subject_name: str, student_grade: str = "", schedule_id: int = 0, teacher_nip: str = None) -> str:
    if int(schedule_id or 0) > 0:
        row = conn.execute(
            _sql(mode, "SELECT exam_token FROM portal_exam_tokens WHERE school_id = ? AND schedule_id = ? ORDER BY id DESC LIMIT 1"),
            (school_id, int(schedule_id)),
        ).fetchone()
        return str(row["exam_token"] or "").strip().upper() if row else ""
    if teacher_nip is not None:
        row = conn.execute(
            _sql(mode, "SELECT exam_token FROM portal_exam_tokens WHERE school_id = ? AND schedule_id = 0 AND LOWER(teacher_nip) = ? AND grade_key = ? AND subject_key = ?"),
            (school_id, _norm_key(teacher_nip), _norm_key(grade), _norm_key(subject_name)),
        ).fetchone()
        return str(row["exam_token"] or "").strip().upper() if row else ""
    row = conn.execute(
        _sql(mode, "SELECT exam_token FROM portal_exam_tokens WHERE school_id = ? AND schedule_id = 0 AND grade_key = ? AND subject_key = ?"),
        (school_id, _norm_key(grade), _norm_key(subject_name)),
    ).fetchone()
    return str(row["exam_token"] or "").strip().upper() if row else ""


def _format_schedule(row, q_counts: dict = None, tokens_map: dict = None, include_token: bool = False, fallback_grade: str = "", q_by_sched: dict = None, tokens_by_sched: dict = None) -> dict:
    sid_val = int(row["id"])
    q_cnt = int(q_by_sched.get(sid_val, 0)) if q_by_sched is not None else 0
    tok = str(tokens_by_sched.get(sid_val, "")).strip().upper() if tokens_by_sched is not None else ""
    try:
        exam_title = row["exam_title"] or ""
    except Exception:
        exam_title = ""
    out = {
        "id": row["id"],
        "teacherId": row["teacher_id"],
        "teacherName": row["teacher_name"],
        "teacherNip": row["teacher_nip"] or "",
        "subjectName": row["subject_name"],
        "subjectId": row["subject_id"] or "",
        "examTitle": exam_title,
        "grade": row["grade"],
        "examDate": row["exam_date"],
        "startTime": row["start_time"],
        "endTime": row["end_time"],
        "durationMinutes": int(row["duration_minutes"] or 60),
        "maxExits": int(row["max_exits"] or 3),
        "isActive": bool(row["is_active"]),
        "questionCount": int(q_cnt),
        "requiresToken": bool(tok),
        "updatedAt": row["updated_at"],
    }
    if include_token:
        out["examToken"] = tok
    return out


def _resolve_school_for_guru(conn, mode: str, school_code: str, guru_name: str, nip: str):
    """Memvalidasi akses Portal Guru melalui link ?guru=SUB-X menggunakan Nama Guru DAN NIP yang didaftarkan Operator."""
    sid = _parse_school_id_from_code(school_code)
    if sid <= 0:
        return 0, "", [], "Link Portal Guru tidak valid."

    sub_row = conn.execute(
        _sql(mode, "SELECT id, customer_name, status FROM subscriptions WHERE id = ?"),
        (sid,),
    ).fetchone()
    if not sub_row or sub_row["status"] != "active":
        return 0, "", [], "Akun sekolah tidak ditemukan atau lisensi tidak aktif."

    name_clean = _norm_key(guru_name)
    nip_clean = _norm_key(nip)
    if not name_clean or not nip_clean:
        return 0, "", [], "Nama Guru dan NIP wajib diisi sesuai data yang didaftarkan Operator Sekolah."

    all_teachers = conn.execute(
        _sql(mode, "SELECT * FROM portal_teachers WHERE school_id = ?"),
        (sid,),
    ).fetchall()
    matched = [
        t for t in all_teachers
        if _norm_key(t["teacher_name"]) == name_clean and _norm_key(t["nip"]) == nip_clean
    ]
    if not matched:
        return 0, "", [], "Login ditolak: Nama Guru atau NIP tidak sama dengan data yang didaftarkan di Portal Operator Sekolah."

    return sid, sub_row["customer_name"], matched, None


def _get_school_by_code(conn, mode: str, school_code: str):
    sid = _parse_school_id_from_code(school_code)
    if sid <= 0:
        return None
    return conn.execute(
        _sql(mode, "SELECT id, customer_name, status FROM subscriptions WHERE id = ?"),
        (sid,),
    ).fetchone()


def _get_guru_schedules(conn, mode: str, sid: int, guru_name: str, nip: str, matched_teachers: list) -> list:
    """Mengambil jadwal ujian di Atur Jadwal Ujian milik guru yang sedang login."""
    s_rows = conn.execute(
        _sql(mode, "SELECT * FROM portal_schedules WHERE school_id = ? ORDER BY exam_date ASC, start_time ASC, id ASC"),
        (sid,),
    ).fetchall()
    nip_low = _norm_key(nip)
    name_low = _norm_key(guru_name)
    subj_keys = {_norm_key(t["subject_name"]) for t in matched_teachers}
    out = []
    for s in s_rows:
        s_nip = _norm_key(s["teacher_nip"])
        s_name = _norm_key(s["teacher_name"])
        if s_nip:
            if s_nip == nip_low and (not s_name or s_name == name_low):
                out.append(s)
        elif s_name:
            if s_name == name_low and _norm_key(s["subject_name"]) in subj_keys:
                out.append(s)
        elif _norm_key(s["subject_name"]) in subj_keys:
            out.append(s)
    return out


def _submission_matches_guru_schedule(row_subm, guru_sched_by_id: dict, nip: str, guru_name: str, allowed_subjects: set) -> bool:
    """Memastikan hasil siswa benar milik guru ini DAN kelasnya sesuai jadwal dari Portal Operator."""
    if not guru_sched_by_id:
        return False
    r_nip = _norm_key(row_subm["teacher_nip"])
    if r_nip:
        if r_nip != _norm_key(nip):
            return False
    elif _norm_key(row_subm["subject_name"]) not in allowed_subjects:
        return False

    try:
        sched_id = int(row_subm["schedule_id"] or 0)
    except (TypeError, ValueError):
        sched_id = 0
    sched = guru_sched_by_id.get(sched_id)
    if sched is None:
        return False

    r_grade = str(row_subm["grade"] or "").strip()
    s_grade = str(sched["grade"] or "").strip()
    return _norm_key(s_grade) == _norm_key(r_grade) or _schedule_matches_student_grade(s_grade, r_grade)


def _prune_stale_rtc_signals(conn, mode: str, sid: int):
    cutoff_iso = (_utc_now() - datetime.timedelta(seconds=90)).replace(microsecond=0).isoformat()
    conn.execute(
        _sql(mode, "DELETE FROM portal_rtc_signals WHERE school_id = ? AND created_at < ?"),
        (sid, cutoff_iso),
    )


def _insert_rtc_signal(conn, mode: str, sid: int, session_id: int, viewer_id: str, sender_role: str, signal_type: str, payload_obj) -> int:
    payload_str = json.dumps(payload_obj, ensure_ascii=False)
    if len(payload_str) > 65000:
        raise ValueError("Payload WebRTC terlalu besar.")
    now_str = _utc_iso()
    sql = _sql(
        mode,
        """
        INSERT INTO portal_rtc_signals (school_id, session_id, viewer_id, sender_role, signal_type, payload, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
    )
    params = (sid, session_id, viewer_id, sender_role, signal_type, payload_str, now_str)
    if mode == "postgres":
        row = conn.execute(sql + " RETURNING id", params).fetchone()
        return int(row["id"])
    cur = conn.cursor()
    cur.execute(sql, params)
    return int(cur.lastrowid)


def _fetch_rtc_signals(conn, mode: str, sid: int, sender_role: str, since_id: int, session_id: int = 0, viewer_id: str = "") -> list:
    sql = "SELECT id, session_id, viewer_id, signal_type, payload FROM portal_rtc_signals WHERE school_id = ? AND sender_role = ? AND id > ?"
    params = [sid, sender_role, max(0, since_id)]
    if session_id > 0:
        sql += " AND session_id = ?"
        params.append(session_id)
    if viewer_id:
        sql += " AND viewer_id = ?"
        params.append(viewer_id)
    sql += " ORDER BY id ASC LIMIT 80"
    rows = conn.execute(_sql(mode, sql), tuple(params)).fetchall()
    out = []
    for r in rows:
        try:
            pl = json.loads(r["payload"] or "{}")
        except Exception:
            pl = {}
        out.append({
            "id": int(r["id"]),
            "sessionId": int(r["session_id"]),
            "viewerId": r["viewer_id"],
            "signalType": r["signal_type"],
            "payload": pl,
        })
    return out


def _resolve_guru_owned_live_session(conn, mode: str, sid: int, guru_name: str, nip: str, matched_teachers: list, session_id: int):
    live_row = conn.execute(
        _sql(mode, "SELECT * FROM portal_live_sessions WHERE id = ? AND school_id = ?"),
        (session_id, sid),
    ).fetchone()
    if not live_row:
        return None
    allowed_subjects = {_norm_key(t["subject_name"]) for t in matched_teachers}
    guru_schedules = _get_guru_schedules(conn, mode, sid, guru_name, nip, matched_teachers)
    guru_sched_by_id = {int(s["id"]): s for s in guru_schedules}
    if not _submission_matches_guru_schedule(live_row, guru_sched_by_id, nip, guru_name, allowed_subjects):
        return None
    return live_row


def _check_schedule_window(sched_row, client_date: str, client_time: str) -> tuple:
    if not bool(sched_row["is_active"]):
        return "closed", "Ujian ini sedang dinonaktifkan oleh Operator Sekolah."
    today = client_date if (len(client_date) == 10 and client_date[4] == "-") else _wib_today_str()
    now_hm = client_time if (len(client_time) == 5 and client_time[2] == ":") else _wib_time_str()
    ex_date = sched_row["exam_date"]
    if ex_date > today:
        return "future", f"Jadwal tanggal {ex_date}"
    if ex_date < today:
        return "past", f"Jadwal tanggal {ex_date} sudah lewat"
    st = sched_row["start_time"] or "00:00"
    et = sched_row["end_time"] or "23:59"
    if now_hm < st:
        return "before_time", f"Ujian dimulai pukul {st}"
    if now_hm > et:
        return "after_time", f"Waktu ujian berakhir pukul {et}"
    return "open", ""


def handle_portal_get(route: str, qs: dict, headers, deps: dict):
    mode = deps["get_storage_mode"]()
    if mode == "ephemeral":
        return deps["ephemeral_error"]()

    conn, should_close = _open_conn(mode, deps["get_pg_conn"], deps["get_sqlite_db"])
    try:
        # ---- ENDPOINT KHUSUS PORTAL SISWA (Tanpa login paywall) ----
        if route == "portal/student-info":
            school_code = (qs.get("schoolCode") or [""])[0].strip()
            sub_row = _get_school_by_code(conn, mode, school_code)
            if not sub_row:
                return 404, {"error": "Link Portal Siswa tidak valid atau sekolah tidak ditemukan."}, None
            sid = sub_row["id"]
            if sub_row["status"] != "active":
                return 403, {"error": "Lisensi sekolah sedang tidak aktif. Hubungi Operator Sekolah."}, None

            classes_list = _get_student_selectable_classes(conn, mode, sid)
            return (
                200,
                {
                    "schoolName": sub_row["customer_name"],
                    "schoolCode": f"SUB-{sid}",
                    "classes": classes_list,
                },
                None,
            )

        if route == "portal/student-exams":
            school_code = (qs.get("schoolCode") or [""])[0].strip()
            grade = (qs.get("grade") or [""])[0].strip()
            nisn = (qs.get("nisn") or [""])[0].strip()
            student_name = (qs.get("studentName") or [""])[0].strip()
            student_grade = (qs.get("studentGrade") or [""])[0].strip()
            client_date = (qs.get("clientDate") or [""])[0].strip()
            client_time = (qs.get("clientTime") or [""])[0].strip()

            sub_row = _get_school_by_code(conn, mode, school_code)
            if not sub_row:
                return 404, {"error": "Sekolah tidak ditemukan."}, None
            if not grade:
                return 400, {"error": "Pilih kelas Anda terlebih dahulu."}, None

            sid = sub_row["id"]
            today = client_date if (len(client_date) == 10 and client_date[4] == "-") else _wib_today_str()
            q_by_sched = _get_question_counts_by_schedule(conn, mode, sid)
            tokens_by_sched = _get_tokens_by_schedule(conn, mode, sid)

            all_sched_rows = conn.execute(
                _sql(
                    mode,
                    """
                    SELECT * FROM portal_schedules
                    WHERE school_id = ?
                    ORDER BY exam_date ASC, start_time ASC, id ASC
                    """,
                ),
                (sid,),
            ).fetchall()
            sched_rows = [r for r in all_sched_rows if _schedule_matches_student_grade(r["grade"], grade)]

            # Ambil riwayat ujian siswa yang sudah disubmit untuk kombinasi Nama + Nomor Ujian ini (proyeksi ringan tanpa snapshots/answers)
            done_map = {}
            if nisn:
                subm_rows = conn.execute(
                    _sql(
                        mode,
                        """
                        SELECT id, schedule_id, subject_name, teacher_name, grade, student_name, nisn,
                               score, correct_count, total_questions, submit_mode, submit_label, reason_text,
                               exit_count, max_exits, camera_violations, camera_simulated, logs_json, submitted_at
                        FROM portal_submissions
                        WHERE school_id = ? AND LOWER(nisn) = ?
                        ORDER BY submitted_at DESC
                        """,
                    ),
                    (sid, _norm_key(nisn)),
                ).fetchall()
                for sr in subm_rows:
                    if not _student_identity_matches(sr["student_name"], sr["nisn"], student_name, nisn):
                        continue
                    key = f"{sr['schedule_id']}"
                    subj_key = _norm_key(sr["subject_name"])
                    done_data = {
                        "id": sr["id"],
                        "scheduleId": sr["schedule_id"],
                        "subjectName": sr["subject_name"],
                        "teacherName": sr["teacher_name"],
                        "grade": sr["grade"],
                        "studentName": sr["student_name"],
                        "nisn": sr["nisn"],
                        "score": sr["score"],
                        "correctCount": sr["correct_count"],
                        "totalQuestions": sr["total_questions"],
                        "submitMode": sr["submit_mode"],
                        "submitLabel": sr["submit_label"],
                        "reasonText": sr["reason_text"],
                        "exitCount": sr["exit_count"],
                        "maxExits": sr["max_exits"],
                        "cameraViolations": sr["camera_violations"],
                        "cameraSimulated": bool(sr["camera_simulated"]),
                        "logs": json.loads(sr["logs_json"] or "[]"),
                        "submittedAt": sr["submitted_at"],
                    }
                    done_map[key] = done_data
                    done_map["subj:" + subj_key] = done_data

            today_exams = []
            other_exams = []
            for r in sched_rows:
                item = _format_schedule(r, include_token=False, fallback_grade=grade, q_by_sched=q_by_sched, tokens_by_sched=tokens_by_sched)
                win_status, win_reason = _check_schedule_window(r, client_date, client_time)
                completed = done_map.get(str(r["id"])) or done_map.get("subj:" + _norm_key(r["subject_name"]))
                item["windowStatus"] = win_status
                item["windowReason"] = win_reason
                item["completed"] = completed
                if r["exam_date"] == today:
                    today_exams.append(item)
                else:
                    other_exams.append(item)

            return (
                200,
                {
                    "schoolName": sub_row["customer_name"],
                    "todayDate": today,
                    "todayExams": today_exams,
                    "otherExams": other_exams,
                },
                None,
            )

        if route == "portal/student-exam-start":
            school_code = (qs.get("schoolCode") or [""])[0].strip()
            nisn = (qs.get("nisn") or [""])[0].strip()
            student_name = (qs.get("studentName") or [""])[0].strip()
            student_grade = (qs.get("studentGrade") or [""])[0].strip()
            client_date = (qs.get("clientDate") or [""])[0].strip()
            client_time = (qs.get("clientTime") or [""])[0].strip()
            try:
                schedule_id = int((qs.get("scheduleId") or ["0"])[0])
            except ValueError:
                schedule_id = 0

            sub_row = _get_school_by_code(conn, mode, school_code)
            if not sub_row or schedule_id <= 0 or not nisn:
                return 400, {"error": "Data ujian atau Nomor Ujian siswa tidak valid."}, None
            sid = sub_row["id"]

            sched = conn.execute(
                _sql(mode, "SELECT * FROM portal_schedules WHERE id = ? AND school_id = ?"),
                (schedule_id, sid),
            ).fetchone()
            if not sched:
                return 404, {"error": "Jadwal ujian tidak ditemukan."}, None

            prev_rows = conn.execute(
                _sql(
                    mode,
                    """
                    SELECT student_name, nisn FROM portal_submissions
                    WHERE school_id = ? AND schedule_id = ? AND LOWER(nisn) = ?
                    """,
                ),
                (sid, schedule_id, _norm_key(nisn)),
            ).fetchall()
            if any(_student_identity_matches(pr["student_name"], pr["nisn"], student_name, nisn) for pr in prev_rows):
                return 409, {"error": "Anda sudah menyelesaikan ujian mata pelajaran ini."}, None

            win_status, win_reason = _check_schedule_window(sched, client_date, client_time)
            if win_status != "open":
                return 403, {"error": win_reason or "Ujian tidak dapat diakses saat ini."}, None

            saved_token = _get_exam_token(conn, mode, sid, sched["grade"], sched["subject_name"], student_grade, schedule_id=schedule_id)
            if saved_token:
                given_token = re.sub(r"\s+", "", (qs.get("token") or [""])[0].strip().upper())
                if not given_token:
                    return 403, {"error": "Token ujian wajib diisi. Minta token ujian kepada Guru/Pengawas.", "requiresToken": True}, None
                if given_token != saved_token:
                    return 403, {"error": "Token ujian salah! Periksa kembali kode token dari Guru/Pengawas.", "requiresToken": True}, None

            q_rows = _resolve_questions_rows(conn, mode, sid, sched["grade"], sched["subject_name"], student_grade, include_answers=False, schedule_id=schedule_id)
            if not q_rows:
                return 400, {"error": "Guru pengampu belum memasukkan soal untuk mata pelajaran ini."}, None

            questions = []
            for qr in q_rows:
                try:
                    imgs = json.loads(qr["images_json"] or "[]")
                except Exception:
                    imgs = []
                questions.append({
                    "id": qr["id"],
                    "q": qr["question_text"],
                    "options": json.loads(qr["options_json"]),
                    "images": imgs,
                })

            return (
                200,
                {
                    "schedule": _format_schedule(sched),
                    "questions": questions,
                },
                None,
            )

        # ---- ENDPOINT PORTAL GURU (Link ?guru=SUB-X, wajib Nama Guru + NIP cocok) ----
        if route == "portal/guru-bootstrap":
            school_code = (qs.get("schoolCode") or [""])[0].strip()
            guru_name = (qs.get("guruName") or [""])[0].strip()
            nip = (qs.get("nip") or [""])[0].strip()
            sid, school_name, matched_teachers, err_msg = _resolve_school_for_guru(
                conn, mode, school_code, guru_name, nip
            )
            if err_msg:
                return 401, {"error": err_msg}, None

            q_counts = _get_question_counts_map(conn, mode, sid, teacher_nip=nip)
            tokens_map = _get_tokens_map(conn, mode, sid, teacher_nip=nip)
            q_by_sched = _get_question_counts_by_schedule(conn, mode, sid)
            tokens_by_sched = _get_tokens_by_schedule(conn, mode, sid)
            matched_sched_rows = _get_guru_schedules(conn, mode, sid, guru_name, nip, matched_teachers)
            guru_schedules = [
                _format_schedule(s, include_token=True, q_by_sched=q_by_sched, tokens_by_sched=tokens_by_sched)
                for s in matched_sched_rows
            ]

            return (
                200,
                {
                    "schoolName": school_name,
                    "schoolCode": f"SUB-{sid}",
                    "teachers": [_format_teacher(t) for t in matched_teachers],
                    "schedules": guru_schedules,
                    "classesList": _get_school_classes(conn, mode, sid),
                    "questionCounts": q_counts,
                    "examTokens": tokens_map,
                    "scheduleQuestionCounts": {str(k): v for k, v in q_by_sched.items()},
                    "scheduleExamTokens": {str(k): v for k, v in tokens_by_sched.items()},
                    "serverWibDate": _wib_today_str(),
                },
                None,
            )

        if route == "portal/guru-questions":
            school_code = (qs.get("schoolCode") or [""])[0].strip()
            guru_name = (qs.get("guruName") or [""])[0].strip()
            nip = (qs.get("nip") or [""])[0].strip()
            grade = (qs.get("grade") or [""])[0].strip()
            subject_name = (qs.get("subjectName") or [""])[0].strip()
            try:
                sched_id = int((qs.get("scheduleId") or ["0"])[0])
            except ValueError:
                sched_id = 0
            sid, _, _, err_msg = _resolve_school_for_guru(
                conn, mode, school_code, guru_name, nip
            )
            if err_msg:
                return 401, {"error": err_msg}, None
            if sched_id <= 0 and (not grade or not subject_name):
                return 400, {"error": "Kelas dan mata pelajaran wajib dipilih."}, None

            if sched_id > 0:
                q_rows = conn.execute(
                    _sql(
                        mode,
                        """
                        SELECT id, question_text, options_json, correct_index, images_json
                        FROM portal_questions
                        WHERE school_id = ? AND schedule_id = ?
                        ORDER BY sort_order ASC, id ASC
                        """,
                    ),
                    (sid, sched_id),
                ).fetchall()
                saved_token = _get_exam_token(conn, mode, sid, grade, subject_name, schedule_id=sched_id)
            else:
                q_rows = conn.execute(
                    _sql(
                        mode,
                        """
                        SELECT id, question_text, options_json, correct_index, images_json
                        FROM portal_questions
                        WHERE school_id = ? AND schedule_id = 0 AND LOWER(teacher_nip) = ? AND grade_key = ? AND subject_key = ?
                        ORDER BY sort_order ASC, id ASC
                        """,
                    ),
                    (sid, _norm_key(nip), _norm_key(grade), _norm_key(subject_name)),
                ).fetchall()
                saved_token = _get_exam_token(conn, mode, sid, grade, subject_name, teacher_nip=nip)
            questions = []
            for qr in q_rows:
                try:
                    imgs = json.loads(qr["images_json"] or "[]")
                except Exception:
                    imgs = []
                questions.append({
                    "id": qr["id"],
                    "q": qr["question_text"],
                    "options": json.loads(qr["options_json"]),
                    "answer": int(qr["correct_index"]),
                    "images": imgs,
                })
            return 200, {"questions": questions, "examToken": saved_token}, None

        if route == "portal/submissions":
            school_code = (qs.get("schoolCode") or [""])[0].strip()
            guru_name = (qs.get("guruName") or [""])[0].strip()
            nip = (qs.get("nip") or [""])[0].strip()
            sid, _, matched_teachers, err_msg = _resolve_school_for_guru(
                conn, mode, school_code, guru_name, nip
            )
            if err_msg:
                return 401, {"error": err_msg}, None

            grade_f = (qs.get("grade") or ["all"])[0].strip()
            subj_f = (qs.get("subjectName") or ["all"])[0].strip()
            q_search = (qs.get("q") or [""])[0].strip().lower()
            allowed_subjects = {_norm_key(t["subject_name"]) for t in matched_teachers}
            guru_schedules = _get_guru_schedules(conn, mode, sid, guru_name, nip, matched_teachers)
            guru_sched_by_id = {int(s["id"]): s for s in guru_schedules}

            rows = conn.execute(
                _sql(
                    mode,
                    """
                    SELECT id, schedule_id, teacher_name, teacher_nip, subject_name, grade,
                           student_name, nisn, score, correct_count, total_questions,
                           submit_mode, submit_label, exit_count, max_exits,
                           camera_violations, camera_simulated, answers_json, submitted_at
                    FROM portal_submissions
                    WHERE school_id = ?
                    ORDER BY submitted_at DESC, id DESC
                    """,
                ),
                (sid,),
            ).fetchall()

            snap_rows = conn.execute(
                _sql(
                    mode,
                    """
                    SELECT id, schedule_id, teacher_nip, subject_name, grade, student_name, snapshots_json
                    FROM portal_submissions
                    WHERE school_id = ? AND snapshots_json IS NOT NULL AND snapshots_json <> '[]' AND snapshots_json <> ''
                    ORDER BY submitted_at DESC, id DESC
                    LIMIT 60
                    """,
                ),
                (sid,),
            ).fetchall()

            items = []
            recent_snapshots = []
            avail_grades_map = {}
            avail_subjects_map = {}
            for gs in guru_schedules:
                gs_subj = str(gs["subject_name"] or "").strip()
                if gs_subj:
                    avail_subjects_map.setdefault(_norm_key(gs_subj), gs_subj)
                for tok in str(gs["grade"] or "").split(","):
                    tc = tok.strip()
                    if tc and not _is_all_grades(tc):
                        avail_grades_map.setdefault(_norm_key(tc), tc)

            for r in rows:
                # Hanya masukkan hasil siswa milik guru ini yang kelas & jadwalnya terdaftar di Atur Jadwal Ujian Operator
                if not _submission_matches_guru_schedule(r, guru_sched_by_id, nip, guru_name, allowed_subjects):
                    continue
                rg = str(r["grade"] or "").strip()
                rs = str(r["subject_name"] or "").strip()
                if rg:
                    avail_grades_map.setdefault(_norm_key(rg), rg)
                if rs:
                    avail_subjects_map.setdefault(_norm_key(rs), rs)
                if grade_f != "all" and _norm_key(r["grade"]) != _norm_key(grade_f) and not _schedule_matches_student_grade(grade_f, r["grade"]):
                    continue
                if subj_f != "all" and _norm_key(r["subject_name"]) != _norm_key(subj_f):
                    continue
                if q_search and q_search not in r["student_name"].lower() and q_search not in r["nisn"].lower():
                    continue
                try:
                    ans_detail = json.loads(r["answers_json"] or "[]")
                except Exception:
                    ans_detail = []
                letters = ["A", "B", "C", "D", "E"]
                answers_compact = []
                for idx, a in enumerate(ans_detail):
                    sel = a.get("selectedIndex")
                    corr = a.get("correctIndex")
                    sel_ltr = letters[sel] if isinstance(sel, int) and 0 <= sel < len(letters) else "-"
                    corr_ltr = letters[corr] if isinstance(corr, int) and 0 <= corr < len(letters) else "-"
                    answers_compact.append({
                        "no": int(a.get("no") or (idx + 1)),
                        "selected": sel_ltr,
                        "correct": corr_ltr,
                        "isCorrect": bool(a.get("isCorrect")),
                    })
                items.append({
                    "id": r["id"],
                    "scheduleId": r["schedule_id"],
                    "teacherName": r["teacher_name"],
                    "teacherNip": r["teacher_nip"],
                    "subjectName": r["subject_name"],
                    "grade": r["grade"],
                    "studentName": r["student_name"],
                    "nisn": r["nisn"],
                    "score": r["score"],
                    "correctCount": r["correct_count"],
                    "totalQuestions": r["total_questions"],
                    "submitMode": r["submit_mode"],
                    "submitLabel": r["submit_label"],
                    "exitCount": r["exit_count"],
                    "maxExits": r["max_exits"],
                    "cameraViolations": r["camera_violations"],
                    "cameraSimulated": bool(r["camera_simulated"]),
                    "answersList": answers_compact,
                    "submittedAt": r["submitted_at"],
                })

            for sr in snap_rows:
                if len(recent_snapshots) >= 24:
                    break
                if not _submission_matches_guru_schedule(sr, guru_sched_by_id, nip, guru_name, allowed_subjects):
                    continue
                if grade_f != "all" and _norm_key(sr["grade"]) != _norm_key(grade_f) and not _schedule_matches_student_grade(grade_f, sr["grade"]):
                    continue
                if subj_f != "all" and _norm_key(sr["subject_name"]) != _norm_key(subj_f):
                    continue
                if q_search and q_search not in sr["student_name"].lower():
                    continue
                try:
                    snaps = json.loads(sr["snapshots_json"] or "[]")
                except Exception:
                    snaps = []
                for s in snaps:
                    if len(recent_snapshots) < 24:
                        sc = dict(s)
                        sc["subjectName"] = sr["subject_name"]
                        sc["studentName"] = s.get("studentName") or sr["student_name"]
                        sc["grade"] = s.get("grade") or sr["grade"]
                        recent_snapshots.append(sc)

            def _nat_key(txt: str):
                parts = re.split(r"(\d+)", str(txt or "").strip())
                return tuple((0, int(p)) if p.isdigit() else (1, p.lower()) for p in parts if p)

            items.sort(
                key=lambda x: (
                    _nat_key(x.get("grade", "")),
                    str(x.get("studentName") or "").strip().lower(),
                    str(x.get("nisn") or "").strip().lower(),
                    _nat_key(x.get("subjectName", "")),
                )
            )
            available_grades = sorted(avail_grades_map.values(), key=_nat_key)
            available_subjects = sorted(avail_subjects_map.values(), key=_nat_key)
            return (
                200,
                {
                    "submissions": items,
                    "recentSnapshots": recent_snapshots,
                    "availableGrades": available_grades,
                    "availableSubjects": available_subjects,
                },
                None,
            )

        if route == "portal/live-sessions":
            school_code = (qs.get("schoolCode") or [""])[0].strip()
            guru_name = (qs.get("guruName") or [""])[0].strip()
            nip = (qs.get("nip") or [""])[0].strip()
            sid, _, matched_teachers, err_msg = _resolve_school_for_guru(
                conn, mode, school_code, guru_name, nip
            )
            if err_msg:
                return 401, {"error": err_msg}, None

            grade_f = (qs.get("grade") or ["all"])[0].strip()
            subj_f = (qs.get("subjectName") or ["all"])[0].strip()
            q_search = (qs.get("q") or [""])[0].strip().lower()
            allowed_subjects = {_norm_key(t["subject_name"]) for t in matched_teachers}
            guru_schedules = _get_guru_schedules(conn, mode, sid, guru_name, nip, matched_teachers)
            guru_sched_by_id = {int(s["id"]): s for s in guru_schedules}

            cutoff_iso = (_utc_now() - datetime.timedelta(seconds=240)).replace(microsecond=0).isoformat()
            live_rows = conn.execute(
                _sql(
                    mode,
                    """
                    SELECT * FROM portal_live_sessions
                    WHERE school_id = ? AND updated_at >= ? AND status <> 'SUBMITTED'
                    ORDER BY updated_at DESC, id DESC
                    """,
                ),
                (sid, cutoff_iso),
            ).fetchall()

            avail_grades_map = {}
            avail_subjects_map = {}
            for gs in guru_schedules:
                gs_subj = str(gs["subject_name"] or "").strip()
                if gs_subj:
                    avail_subjects_map.setdefault(_norm_key(gs_subj), gs_subj)
                for tok in str(gs["grade"] or "").split(","):
                    tc = tok.strip()
                    if tc and not _is_all_grades(tc):
                        avail_grades_map.setdefault(_norm_key(tc), tc)

            sessions_out = []
            total_alerts = 0
            total_cam_on = 0
            now_dt = _utc_now()
            for r in live_rows:
                if not _submission_matches_guru_schedule(r, guru_sched_by_id, nip, guru_name, allowed_subjects):
                    continue
                rg = str(r["grade"] or "").strip()
                rs = str(r["subject_name"] or "").strip()
                if rg:
                    avail_grades_map.setdefault(_norm_key(rg), rg)
                if rs:
                    avail_subjects_map.setdefault(_norm_key(rs), rs)
                if grade_f != "all" and _norm_key(rg) != _norm_key(grade_f) and not _schedule_matches_student_grade(grade_f, rg):
                    continue
                if subj_f != "all" and _norm_key(rs) != _norm_key(subj_f):
                    continue
                if q_search and q_search not in r["student_name"].lower() and q_search not in r["nisn"].lower():
                    continue

                sec_ago = 0
                try:
                    dt_u = datetime.datetime.fromisoformat(str(r["updated_at"]))
                    if dt_u.tzinfo is None:
                        dt_u = dt_u.replace(tzinfo=datetime.timezone.utc)
                    sec_ago = max(0, int((now_dt - dt_u).total_seconds()))
                except Exception:
                    sec_ago = 0

                is_alert = r["status"] in ("ALARM", "CAM_ALERT") or int(r["exit_count"] or 0) > 0 or int(r["camera_violations"] or 0) > 0
                if is_alert:
                    total_alerts += 1
                if not bool(r["camera_simulated"]) and r["camera_state"] != "off":
                    total_cam_on += 1

                sessions_out.append({
                    "id": r["id"],
                    "scheduleId": int(r["schedule_id"] or 0),
                    "subjectName": r["subject_name"],
                    "grade": r["grade"],
                    "studentName": r["student_name"],
                    "nisn": r["nisn"],
                    "status": r["status"],
                    "currentQuestion": int(r["current_question"] or 1),
                    "answeredCount": int(r["answered_count"] or 0),
                    "flaggedCount": int(r["flagged_count"] or 0),
                    "totalQuestions": int(r["total_questions"] or 0),
                    "remainingSeconds": int(r["remaining_seconds"] or 0),
                    "exitCount": int(r["exit_count"] or 0),
                    "maxExits": int(r["max_exits"] or 3),
                    "cameraViolations": int(r["camera_violations"] or 0),
                    "cameraSimulated": bool(r["camera_simulated"]),
                    "hasCamera": bool(not r["camera_simulated"] and r["camera_state"] != "off"),
                    "cameraState": r["camera_state"] or "ok",
                    "cameraStatusText": r["camera_status_text"] or "",
                    "lastEventText": r["last_event_text"] or "",
                    "latestSnapshot": r["latest_snapshot"] or "",
                    "secondsAgo": sec_ago,
                    "updatedAt": r["updated_at"],
                })

            def _nat_key_live(txt: str):
                parts = re.split(r"(\d+)", str(txt or "").strip())
                return tuple((0, int(p)) if p.isdigit() else (1, p.lower()) for p in parts if p)

            sessions_out.sort(
                key=lambda x: (
                    0 if x["status"] in ("ALARM", "CAM_ALERT") else 1,
                    _nat_key_live(x.get("grade", "")),
                    str(x.get("studentName") or "").strip().lower(),
                )
            )
            return (
                200,
                {
                    "sessions": sessions_out,
                    "stats": {
                        "totalActive": len(sessions_out),
                        "totalAlerts": total_alerts,
                        "totalCameraOn": total_cam_on,
                    },
                    "availableGrades": sorted(avail_grades_map.values(), key=_nat_key_live),
                    "availableSubjects": sorted(avail_subjects_map.values(), key=_nat_key_live),
                },
                None,
            )

        if route == "portal/rtc-teacher-poll":
            school_code = (qs.get("schoolCode") or [""])[0].strip()
            guru_name = (qs.get("guruName") or [""])[0].strip()
            nip = (qs.get("nip") or [""])[0].strip()
            viewer_id = (qs.get("viewerId") or [""])[0].strip()[:64]
            try:
                since_id = int((qs.get("sinceId") or ["0"])[0])
            except ValueError:
                since_id = 0
            sid, _, _, err_msg = _resolve_school_for_guru(
                conn, mode, school_code, guru_name, nip
            )
            if err_msg:
                return 401, {"error": err_msg}, None
            if not viewer_id:
                return 400, {"error": "viewerId wajib diisi."}, None
            signals = _fetch_rtc_signals(conn, mode, sid, "student", since_id, viewer_id=viewer_id)
            return 200, {"signals": signals}, None

        if route == "portal/rtc-student-poll":
            school_code = (qs.get("schoolCode") or [""])[0].strip()
            student_name = (qs.get("studentName") or [""])[0].strip()
            nisn = (qs.get("nisn") or [""])[0].strip()
            try:
                schedule_id = int((qs.get("scheduleId") or ["0"])[0])
                since_id = int((qs.get("sinceId") or ["0"])[0])
            except ValueError:
                schedule_id, since_id = 0, 0
            sub_row = _get_school_by_code(conn, mode, school_code)
            if not sub_row or schedule_id <= 0 or not student_name or not nisn:
                return 400, {"error": "Parameter poll RTC siswa tidak valid."}, None
            sid = sub_row["id"]
            live_row = conn.execute(
                _sql(
                    mode,
                    "SELECT id FROM portal_live_sessions WHERE school_id = ? AND schedule_id = ? AND student_name_key = ? AND nisn_key = ?",
                ),
                (sid, schedule_id, _norm_key(student_name), _norm_key(nisn)),
            ).fetchone()
            if not live_row:
                return 200, {"signals": [], "sessionId": 0}, None
            signals = _fetch_rtc_signals(conn, mode, sid, "teacher", since_id, session_id=int(live_row["id"]))
            return 200, {"signals": signals, "sessionId": int(live_row["id"])}, None

        if route == "portal/submission-detail":
            school_code = (qs.get("schoolCode") or [""])[0].strip()
            guru_name = (qs.get("guruName") or [""])[0].strip()
            nip = (qs.get("nip") or [""])[0].strip()
            sid, _, _, err_msg = _resolve_school_for_guru(
                conn, mode, school_code, guru_name, nip
            )
            if err_msg:
                return 401, {"error": err_msg}, None
            try:
                subm_id = int((qs.get("id") or ["0"])[0])
            except ValueError:
                subm_id = 0
            r = conn.execute(
                _sql(mode, "SELECT * FROM portal_submissions WHERE id = ? AND school_id = ?"),
                (subm_id, sid),
            ).fetchone()
            if not r:
                return 404, {"error": "Data jawaban siswa tidak ditemukan."}, None
            return (
                200,
                {
                    "submission": {
                        "id": r["id"],
                        "teacherName": r["teacher_name"],
                        "teacherNip": r["teacher_nip"],
                        "subjectName": r["subject_name"],
                        "grade": r["grade"],
                        "studentName": r["student_name"],
                        "nisn": r["nisn"],
                        "score": r["score"],
                        "correctCount": r["correct_count"],
                        "totalQuestions": r["total_questions"],
                        "submitMode": r["submit_mode"],
                        "submitLabel": r["submit_label"],
                        "reasonText": r["reason_text"],
                        "exitCount": r["exit_count"],
                        "maxExits": r["max_exits"],
                        "cameraViolations": r["camera_violations"],
                        "cameraSimulated": bool(r["camera_simulated"]),
                        "answersDetail": json.loads(r["answers_json"] or "[]"),
                        "logs": json.loads(r["logs_json"] or "[]"),
                        "snapshots": json.loads(r["snapshots_json"] or "[]"),
                        "submittedAt": r["submitted_at"],
                    }
                },
                None,
            )

        if route == "portal/guru-sample-questions":
            school_code = (qs.get("schoolCode") or [""])[0].strip()
            guru_name = (qs.get("guruName") or [""])[0].strip()
            nip = (qs.get("nip") or [""])[0].strip()
            _, err_resp = _resolve_guru_or_operator_school(conn, mode, headers, deps, school_code, guru_name, nip)
            if err_resp:
                return err_resp
            grade = (qs.get("grade") or ["7"])[0].strip()
            subject_id = (qs.get("subjectId") or ["matematika"])[0].strip()
            if grade not in ("7", "8", "9"):
                grade = "7"
            if not os.path.isfile(DEFAULT_QUESTIONS_JSON):
                return 200, {"questions": []}, None
            with open(DEFAULT_QUESTIONS_JSON, "r", encoding="utf-8") as f:
                data = json.load(f)
            q_list = (data.get(grade) or {}).get(subject_id) or []
            return 200, {"questions": q_list}, None

        # ---- ENDPOINT KHUSUS PORTAL OPERATOR (Wajib sesi sekolah aktif) ----
        sub, err = _call_get_active_sub(deps, headers, conn, mode)
        if err:
            return 402, {"error": "Berlangganan sekolah diperlukan untuk membuka Portal Operator.", "reason": err}, None
        sid = sub["id"]

        if route == "portal/operator-data":
            t_rows = conn.execute(
                _sql(mode, "SELECT * FROM portal_teachers WHERE school_id = ? ORDER BY teacher_name ASC, id ASC"),
                (sid,),
            ).fetchall()
            s_rows = conn.execute(
                _sql(mode, "SELECT * FROM portal_schedules WHERE school_id = ? ORDER BY exam_date ASC, start_time ASC, id ASC"),
                (sid,),
            ).fetchall()
            q_by_sched = _get_question_counts_by_schedule(conn, mode, sid)
            tokens_by_sched = _get_tokens_by_schedule(conn, mode, sid)
            classes_list = _get_school_classes(conn, mode, sid)
            student_classes = [c["gradeName"] for c in classes_list] if classes_list else _get_student_selectable_classes(conn, mode, sid)
            return (
                200,
                {
                    "schoolName": sub["customer_name"],
                    "schoolCode": f"SUB-{sid}",
                    "teachers": [_format_teacher(t) for t in t_rows],
                    "schedules": [_format_schedule(s, include_token=True, q_by_sched=q_by_sched, tokens_by_sched=tokens_by_sched) for s in s_rows],
                    "classesList": classes_list,
                    "studentClasses": student_classes,
                    "questionCounts": {},
                    "examTokens": {},
                    "scheduleQuestionCounts": {str(k): v for k, v in q_by_sched.items()},
                    "scheduleExamTokens": {str(k): v for k, v in tokens_by_sched.items()},
                    "serverWibDate": _wib_today_str(),
                },
                None,
            )

        return 404, {"error": "Endpoint portal tidak ditemukan."}, None
    finally:
        if should_close:
            conn.close()


def handle_portal_post(route: str, headers, body: dict, deps: dict):
    mode = deps["get_storage_mode"]()
    if mode == "ephemeral":
        return deps["ephemeral_error"]()

    conn, should_close = _open_conn(mode, deps["get_pg_conn"], deps["get_sqlite_db"])
    try:
        # ---- HEARTBEAT LIVE REPORT SISWA SEDANG UJIAN ----
        if route == "portal/student-live-ping":
            school_code = str(body.get("schoolCode") or "").strip()
            student_name = str(body.get("studentName") or "").strip()
            nisn = str(body.get("nisn") or "").strip()
            try:
                schedule_id = int(body.get("scheduleId") or 0)
            except (TypeError, ValueError):
                schedule_id = 0
            sub_row = _get_school_by_code(conn, mode, school_code)
            if not sub_row or schedule_id <= 0 or not student_name or not nisn:
                return 400, {"error": "Data heartbeat ujian tidak valid."}, None
            sid = sub_row["id"]
            sched = conn.execute(
                _sql(mode, "SELECT id, teacher_nip, subject_name, grade, max_exits FROM portal_schedules WHERE id = ? AND school_id = ?"),
                (schedule_id, sid),
            ).fetchone()
            if not sched:
                return 404, {"error": "Jadwal tidak ditemukan."}, None

            sn_key = _norm_key(student_name)
            ni_key = _norm_key(nisn)
            status_val = str(body.get("status") or "WORKING").strip().upper()[:20]
            if status_val not in ("WORKING", "ALARM", "CAM_ALERT", "SUBMITTED"):
                status_val = "WORKING"
            subm_grade = str(body.get("grade") or "").strip() or sched["grade"]
            cur_q = max(1, int(body.get("currentQuestion") or 1))
            ans_cnt = max(0, int(body.get("answeredCount") or 0))
            flg_cnt = max(0, int(body.get("flaggedCount") or 0))
            tot_q = max(0, int(body.get("totalQuestions") or 0))
            rem_sec = max(0, int(body.get("remainingSeconds") or 0))
            ex_cnt = max(0, int(body.get("exitCount") or 0))
            max_ex = max(1, int(body.get("maxExits") or sched["max_exits"] or 3))
            cam_viol = max(0, int(body.get("cameraViolations") or 0))
            cam_sim = 1 if body.get("cameraSimulated") else 0
            cam_state = str(body.get("cameraState") or "ok").strip().lower()[:16]
            cam_txt = str(body.get("cameraStatusText") or "").strip()[:120]
            ev_txt = str(body.get("lastEventText") or "").strip()[:180]
            snap_val = str(body.get("latestSnapshot") or "").strip()
            if not snap_val.startswith("data:image/") or len(snap_val) > 240000:
                snap_val = ""
            try:
                since_sig_id = int(body.get("sinceSignalId") or 0)
            except (TypeError, ValueError):
                since_sig_id = 0
            now_str = _utc_iso()

            existing = conn.execute(
                _sql(
                    mode,
                    "SELECT id, latest_snapshot FROM portal_live_sessions WHERE school_id = ? AND schedule_id = ? AND student_name_key = ? AND nisn_key = ?",
                ),
                (sid, schedule_id, sn_key, ni_key),
            ).fetchone()

            if existing:
                live_session_id = int(existing["id"])
                final_snap = snap_val if snap_val else (existing["latest_snapshot"] or "")
                conn.execute(
                    _sql(
                        mode,
                        """
                        UPDATE portal_live_sessions
                        SET teacher_nip = ?, subject_name = ?, grade = ?, student_name = ?, nisn = ?,
                            status = ?, current_question = ?, answered_count = ?, flagged_count = ?,
                            total_questions = ?, remaining_seconds = ?, exit_count = ?, max_exits = ?,
                            camera_violations = ?, camera_simulated = ?, camera_state = ?,
                            camera_status_text = ?, last_event_text = ?, latest_snapshot = ?, updated_at = ?
                        WHERE id = ?
                        """,
                    ),
                    (
                        sched["teacher_nip"] or "",
                        sched["subject_name"],
                        subm_grade,
                        student_name,
                        nisn,
                        status_val,
                        cur_q,
                        ans_cnt,
                        flg_cnt,
                        tot_q,
                        rem_sec,
                        ex_cnt,
                        max_ex,
                        cam_viol,
                        cam_sim,
                        cam_state,
                        cam_txt,
                        ev_txt,
                        final_snap,
                        now_str,
                        live_session_id,
                    ),
                )
            else:
                ins_live_sql = _sql(
                    mode,
                    """
                    INSERT INTO portal_live_sessions (
                        school_id, schedule_id, teacher_nip, subject_name, grade,
                        student_name, student_name_key, nisn, nisn_key,
                        status, current_question, answered_count, flagged_count,
                        total_questions, remaining_seconds, exit_count, max_exits,
                        camera_violations, camera_simulated, camera_state,
                        camera_status_text, last_event_text, latest_snapshot, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                )
                ins_live_params = (
                    sid,
                    schedule_id,
                    sched["teacher_nip"] or "",
                    sched["subject_name"],
                    subm_grade,
                    student_name,
                    sn_key,
                    nisn,
                    ni_key,
                    status_val,
                    cur_q,
                    ans_cnt,
                    flg_cnt,
                    tot_q,
                    rem_sec,
                    ex_cnt,
                    max_ex,
                    cam_viol,
                    cam_sim,
                    cam_state,
                    cam_txt,
                    ev_txt,
                    snap_val,
                    now_str,
                )
                if mode == "postgres":
                    row_live = conn.execute(ins_live_sql + " RETURNING id", ins_live_params).fetchone()
                    live_session_id = int(row_live["id"])
                else:
                    cur_live = conn.cursor()
                    cur_live.execute(ins_live_sql, ins_live_params)
                    live_session_id = int(cur_live.lastrowid)
            conn.commit()
            rtc_signals = _fetch_rtc_signals(conn, mode, sid, "teacher", since_sig_id, session_id=live_session_id)
            return 200, {"ok": True, "updatedAt": now_str, "sessionId": live_session_id, "rtcSignals": rtc_signals}, None

        # ---- WEBRTC LIVE STREAM SIGNALING (GURU & SISWA) ----
        if route == "portal/rtc-teacher-signal":
            school_code = str(body.get("schoolCode") or "").strip()
            guru_name = str(body.get("guruName") or "").strip()
            nip = str(body.get("nip") or "").strip()
            viewer_id = str(body.get("viewerId") or "").strip()[:64]
            signal_type = str(body.get("signalType") or "").strip().lower()[:16]
            try:
                session_id = int(body.get("sessionId") or 0)
            except (TypeError, ValueError):
                session_id = 0
            sid, _, matched_teachers, err_msg = _resolve_school_for_guru(
                conn, mode, school_code, guru_name, nip
            )
            if err_msg:
                return 401, {"error": err_msg}, None
            if session_id <= 0 or not viewer_id or signal_type not in ("offer", "ice", "bye"):
                return 400, {"error": "Data signaling WebRTC guru tidak valid."}, None
            live_row = _resolve_guru_owned_live_session(conn, mode, sid, guru_name, nip, matched_teachers, session_id)
            if not live_row:
                return 404, {"error": "Sesi live siswa tidak ditemukan."}, None
            _prune_stale_rtc_signals(conn, mode, sid)
            if signal_type in ("offer", "bye"):
                conn.execute(
                    _sql(mode, "DELETE FROM portal_rtc_signals WHERE school_id = ? AND session_id = ? AND viewer_id = ?"),
                    (sid, session_id, viewer_id),
                )
            sig_id = _insert_rtc_signal(conn, mode, sid, session_id, viewer_id, "teacher", signal_type, body.get("payload") or {})
            conn.commit()
            return 200, {"ok": True, "id": sig_id}, None

        if route == "portal/rtc-student-signal":
            school_code = str(body.get("schoolCode") or "").strip()
            student_name = str(body.get("studentName") or "").strip()
            nisn = str(body.get("nisn") or "").strip()
            viewer_id = str(body.get("viewerId") or "").strip()[:64]
            signal_type = str(body.get("signalType") or "").strip().lower()[:16]
            try:
                schedule_id = int(body.get("scheduleId") or 0)
            except (TypeError, ValueError):
                schedule_id = 0
            sub_row = _get_school_by_code(conn, mode, school_code)
            if not sub_row or schedule_id <= 0 or not student_name or not nisn or not viewer_id or signal_type not in ("answer", "ice", "bye"):
                return 400, {"error": "Data signaling WebRTC siswa tidak valid."}, None
            sid = sub_row["id"]
            live_row = conn.execute(
                _sql(
                    mode,
                    "SELECT id FROM portal_live_sessions WHERE school_id = ? AND schedule_id = ? AND student_name_key = ? AND nisn_key = ?",
                ),
                (sid, schedule_id, _norm_key(student_name), _norm_key(nisn)),
            ).fetchone()
            if not live_row:
                return 404, {"error": "Sesi live siswa belum aktif."}, None
            session_id = int(live_row["id"])
            _prune_stale_rtc_signals(conn, mode, sid)
            sig_id = _insert_rtc_signal(conn, mode, sid, session_id, viewer_id, "student", signal_type, body.get("payload") or {})
            conn.commit()
            return 200, {"ok": True, "id": sig_id, "sessionId": session_id}, None

        # ---- SUBMIT JAWABAN SISWA DARI PORTAL SISWA ----
        if route == "portal/student-exam-submit":
            school_code = str(body.get("schoolCode") or "").strip()
            student_name = str(body.get("studentName") or "").strip()
            nisn = str(body.get("nisn") or "").strip()
            submit_mode = str(body.get("submitMode") or "MANUAL").strip()
            reason_text = str(body.get("reasonText") or "").strip()
            answers_arr = body.get("answers") if isinstance(body.get("answers"), list) else []
            question_ids = body.get("questionIds")
            logs = body.get("logs") if isinstance(body.get("logs"), list) else []
            snapshots = body.get("snapshots") if isinstance(body.get("snapshots"), list) else []
            try:
                schedule_id = int(body.get("scheduleId") or 0)
            except (TypeError, ValueError):
                schedule_id = 0

            sub_row = _get_school_by_code(conn, mode, school_code)
            if not sub_row or schedule_id <= 0 or len(student_name) < 2 or not nisn:
                return 400, {"error": "Data pengumpulan ujian tidak lengkap."}, None
            sid = sub_row["id"]

            sched = conn.execute(
                _sql(mode, "SELECT * FROM portal_schedules WHERE id = ? AND school_id = ?"),
                (schedule_id, sid),
            ).fetchone()
            if not sched:
                return 404, {"error": "Jadwal ujian tidak ditemukan."}, None

            prev_rows = conn.execute(
                _sql(
                    mode,
                    "SELECT id, student_name, nisn FROM portal_submissions WHERE school_id = ? AND schedule_id = ? AND LOWER(nisn) = ?",
                ),
                (sid, schedule_id, _norm_key(nisn)),
            ).fetchall()
            if any(_student_identity_matches(pr["student_name"], pr["nisn"], student_name, nisn) for pr in prev_rows):
                return 409, {"error": "Anda sudah mengumpulkan ujian ini sebelumnya."}, None

            q_rows = _resolve_questions_rows(
                conn,
                mode,
                sid,
                sched["grade"],
                sched["subject_name"],
                str(body.get("grade") or "").strip(),
                include_answers=True,
                schedule_id=schedule_id,
            )
            if not q_rows:
                return 400, {"error": "Soal untuk ujian ini tidak ditemukan."}, None

            ans_by_qid = {}
            if isinstance(question_ids, list) and len(question_ids) == len(answers_arr):
                for qid, val in zip(question_ids, answers_arr):
                    ans_by_qid[str(qid)] = val

            answers_detail = []
            correct_count = 0
            for idx, qr in enumerate(q_rows):
                opts = json.loads(qr["options_json"])
                try:
                    imgs = json.loads(qr["images_json"] or "[]")
                except Exception:
                    imgs = []
                raw_sel = ans_by_qid.get(str(qr["id"]), answers_arr[idx] if idx < len(answers_arr) else None)
                sel_idx = (
                    int(raw_sel)
                    if isinstance(raw_sel, int) and not isinstance(raw_sel, bool) and 0 <= raw_sel < len(opts)
                    else None
                )
                corr_idx = int(qr["correct_index"])
                is_correct = sel_idx is not None and sel_idx == corr_idx
                if is_correct:
                    correct_count += 1
                answers_detail.append({
                    "no": idx + 1,
                    "questionId": qr["id"],
                    "q": qr["question_text"],
                    "options": opts,
                    "images": imgs,
                    "selectedIndex": sel_idx,
                    "correctIndex": corr_idx,
                    "isCorrect": is_correct,
                })

            total_q = len(q_rows)
            score = round((correct_count / total_q) * 100) if total_q > 0 else 0
            if submit_mode == "AUTO_EXIT_LIMIT":
                submit_label = "AUTO-SUBMIT (Mencapai Batas Keluar)"
            elif submit_mode == "TIMEOUT":
                submit_label = "Auto-Submit (Waktu Habis)"
            else:
                submit_label = "Submit Normal oleh Siswa"

            try:
                exit_count = max(0, int(body.get("exitCount") or 0))
            except (TypeError, ValueError):
                exit_count = 0
            try:
                cam_violations = max(0, int(body.get("cameraViolations") or 0))
            except (TypeError, ValueError):
                cam_violations = 0
            cam_simulated = 1 if body.get("cameraSimulated") else 0

            clean_logs = logs[:80]
            clean_snaps = snapshots[:15]
            now_str = _utc_iso()
            max_exits = int(sched["max_exits"] or 3)
            subm_grade = str(body.get("grade") or "").strip() or sched["grade"]

            insert_sql = _sql(
                mode,
                """
                INSERT INTO portal_submissions (
                    school_id, schedule_id, teacher_name, teacher_nip, subject_name, grade,
                    student_name, nisn, score, correct_count, total_questions,
                    submit_mode, submit_label, reason_text, exit_count, max_exits,
                    camera_violations, camera_simulated, answers_json, logs_json, snapshots_json, submitted_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
            )
            params = (
                sid,
                schedule_id,
                sched["teacher_name"],
                sched["teacher_nip"] or "",
                sched["subject_name"],
                subm_grade,
                student_name,
                nisn,
                score,
                correct_count,
                total_q,
                submit_mode,
                submit_label,
                reason_text,
                exit_count,
                max_exits,
                cam_violations,
                cam_simulated,
                json.dumps(answers_detail, ensure_ascii=False),
                json.dumps(clean_logs, ensure_ascii=False),
                json.dumps(clean_snaps, ensure_ascii=False),
                now_str,
            )
            if mode == "postgres":
                row = conn.execute(insert_sql + " RETURNING id", params).fetchone()
                subm_id = row["id"]
            else:
                cur = conn.cursor()
                cur.execute(insert_sql, params)
                subm_id = cur.lastrowid
            # Hapus sesi live aktif & sinyal WebRTC karena siswa sudah selesai & masuk ke Rekapitulasi
            live_rows_to_del = conn.execute(
                _sql(
                    mode,
                    "SELECT id FROM portal_live_sessions WHERE school_id = ? AND schedule_id = ? AND student_name_key = ? AND nisn_key = ?",
                ),
                (sid, schedule_id, _norm_key(student_name), _norm_key(nisn)),
            ).fetchall()
            for lr in live_rows_to_del:
                conn.execute(
                    _sql(mode, "DELETE FROM portal_rtc_signals WHERE school_id = ? AND session_id = ?"),
                    (sid, int(lr["id"])),
                )
            conn.execute(
                _sql(
                    mode,
                    "DELETE FROM portal_live_sessions WHERE school_id = ? AND schedule_id = ? AND student_name_key = ? AND nisn_key = ?",
                ),
                (sid, schedule_id, _norm_key(student_name), _norm_key(nisn)),
            )
            conn.commit()

            return (
                200,
                {
                    "ok": True,
                    "report": {
                        "id": subm_id,
                        "scheduleId": schedule_id,
                        "teacherName": sched["teacher_name"],
                        "subjectName": sched["subject_name"],
                        "grade": subm_grade,
                        "studentName": student_name,
                        "nisn": nisn,
                        "score": score,
                        "correctCount": correct_count,
                        "totalQuestions": total_q,
                        "submitMode": submit_mode,
                        "submitLabel": submit_label,
                        "reasonText": reason_text,
                        "exitCount": exit_count,
                        "maxExits": max_exits,
                        "cameraViolations": cam_violations,
                        "cameraSimulated": bool(cam_simulated),
                        "logs": clean_logs,
                        "submittedAt": now_str,
                    },
                },
                None,
            )

        # ---- SIMPAN SOAL PORTAL GURU (Link ?guru=SUB-X, wajib Nama Guru + NIP cocok) ----
        if route == "portal/guru-questions-save":
            school_code = str(body.get("schoolCode") or "").strip()
            guru_name = str(body.get("guruName") or "").strip()
            nip = str(body.get("nip") or "").strip()
            sid, _, _, err_msg = _resolve_school_for_guru(
                conn, mode, school_code, guru_name, nip
            )
            if err_msg:
                return 401, {"error": err_msg}, None

            grade = str(body.get("grade") or "").strip()
            subject_name = str(body.get("subjectName") or "").strip()
            try:
                sched_id = int(body.get("scheduleId") or 0)
            except (TypeError, ValueError):
                sched_id = 0
            append_mode = bool(body.get("append", False))
            allow_empty = bool(body.get("allowEmpty", False))
            if sched_id <= 0 and (not grade or not subject_name):
                return 400, {"error": "Kelas dan mata pelajaran wajib dipilih."}, None

            if sched_id > 0:
                s_row = conn.execute(
                    _sql(mode, "SELECT * FROM portal_schedules WHERE id = ? AND school_id = ?"),
                    (sched_id, sid),
                ).fetchone()
                if not s_row:
                    return 404, {"error": "Jadwal ujian tidak ditemukan."}, None
                grade = grade or s_row["grade"]
                subject_name = subject_name or s_row["subject_name"]

            gk = _norm_key(grade)
            sk = _norm_key(subject_name)
            nip_norm = _norm_key(nip)
            questions = _validate_questions_list(body.get("questions"))
            if not questions and not allow_empty and append_mode:
                return 400, {"error": "Tidak ada soal valid untuk disimpan."}, None

            if not append_mode:
                if sched_id > 0:
                    conn.execute(
                        _sql(mode, "DELETE FROM portal_questions WHERE school_id = ? AND schedule_id = ?"),
                        (sid, sched_id),
                    )
                else:
                    conn.execute(
                        _sql(mode, "DELETE FROM portal_questions WHERE school_id = ? AND schedule_id = 0 AND LOWER(teacher_nip) = ? AND grade_key = ? AND subject_key = ?"),
                        (sid, nip_norm, gk, sk),
                    )

            if sched_id > 0:
                max_row = conn.execute(
                    _sql(mode, "SELECT COALESCE(MAX(sort_order), 0) AS m FROM portal_questions WHERE school_id = ? AND schedule_id = ?"),
                    (sid, sched_id),
                ).fetchone()
            else:
                max_row = conn.execute(
                    _sql(mode, "SELECT COALESCE(MAX(sort_order), 0) AS m FROM portal_questions WHERE school_id = ? AND schedule_id = 0 AND LOWER(teacher_nip) = ? AND grade_key = ? AND subject_key = ?"),
                    (sid, nip_norm, gk, sk),
                ).fetchone()
            base_order = int((max_row["m"] if isinstance(max_row, dict) else max_row[0]) or 0)
            now_str = _utc_iso()

            q_rows = [
                (
                    sid,
                    sched_id,
                    nip_norm,
                    gk,
                    sk,
                    grade,
                    subject_name,
                    q["q"],
                    json.dumps(q["options"], ensure_ascii=False),
                    q["answer"],
                    json.dumps(q.get("images") or [], ensure_ascii=False),
                    base_order + idx + 1,
                    now_str,
                )
                for idx, q in enumerate(questions)
            ]
            if q_rows:
                q_sql = _sql(
                    mode,
                    """
                    INSERT INTO portal_questions (
                        school_id, schedule_id, teacher_nip, grade_key, subject_key, grade_label, subject_label,
                        question_text, options_json, correct_index, images_json, sort_order, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                )
                if mode == "postgres":
                    with conn.cursor() as cur:
                        cur.executemany(q_sql, q_rows)
                else:
                    conn.executemany(q_sql, q_rows)

            conn.commit()
            if sched_id > 0:
                cnt_row = conn.execute(
                    _sql(mode, "SELECT COUNT(*) AS cnt FROM portal_questions WHERE school_id = ? AND schedule_id = ?"),
                    (sid, sched_id),
                ).fetchone()
            else:
                cnt_row = conn.execute(
                    _sql(mode, "SELECT COUNT(*) AS cnt FROM portal_questions WHERE school_id = ? AND schedule_id = 0 AND LOWER(teacher_nip) = ? AND grade_key = ? AND subject_key = ?"),
                    (sid, nip_norm, gk, sk),
                ).fetchone()
            total_q = int(cnt_row["cnt"] if isinstance(cnt_row, dict) else cnt_row[0])
            return 200, {"ok": True, "totalQuestions": total_q, "scheduleId": sched_id}, None

        # ---- BACA & EKSTRAK FILE SOAL DARI PORTAL GURU ----
        if route == "portal/guru-parse-file":
            school_code = str(body.get("schoolCode") or "").strip()
            guru_name = str(body.get("guruName") or "").strip()
            nip = str(body.get("nip") or "").strip()
            _, err_resp = _resolve_guru_or_operator_school(conn, mode, headers, deps, school_code, guru_name, nip)
            if err_resp:
                return err_resp
            file_name = str(body.get("fileName") or "").strip()
            file_b64 = str(body.get("fileBase64") or "").strip()
            try:
                parsed = parse_document_file(file_name, file_b64)
                return 200, {
                    "ok": True,
                    "questions": parsed["questions"],
                    "warnings": parsed["warnings"],
                    "answerKeys": parsed.get("answerKeys", {}),
                    "matchedKeysCount": parsed.get("matchedKeysCount", 0),
                }, None
            except ValueError as exc:
                return 400, {"error": str(exc)}, None
            except Exception as exc:
                return 400, {"error": f"Gagal membaca isi file dokumen: {exc}"}, None

        # ---- SIMPAN / HAPUS TOKEN UJIAN PORTAL GURU ----
        if route == "portal/guru-token-save":
            school_code = str(body.get("schoolCode") or "").strip()
            guru_name = str(body.get("guruName") or "").strip()
            nip = str(body.get("nip") or "").strip()
            sid, err_resp = _resolve_guru_or_operator_school(conn, mode, headers, deps, school_code, guru_name, nip)
            if err_resp:
                return err_resp

            grade = str(body.get("grade") or "").strip()
            subject_name = str(body.get("subjectName") or "").strip()
            try:
                sched_id = int(body.get("scheduleId") or 0)
            except (TypeError, ValueError):
                sched_id = 0
            raw_token = re.sub(r"\s+", "", str(body.get("examToken") or "").strip().upper())
            if sched_id <= 0 and (not grade or not subject_name):
                return 400, {"error": "Kelas dan mata pelajaran wajib dipilih."}, None
            if raw_token:
                if len(raw_token) < 3 or len(raw_token) > 24:
                    return 400, {"error": "Token ujian harus terdiri dari 3–24 karakter (atau kosongkan untuk menonaktifkan token)."}, None
                if not re.match(r"^[A-Z0-9_-]+$", raw_token):
                    return 400, {"error": "Token ujian hanya boleh berisi huruf, angka, tanda hubung (-), atau garis bawah (_)."}, None

            if sched_id > 0:
                s_row = conn.execute(
                    _sql(mode, "SELECT * FROM portal_schedules WHERE id = ? AND school_id = ?"),
                    (sched_id, sid),
                ).fetchone()
                if s_row:
                    grade = grade or s_row["grade"]
                    subject_name = subject_name or s_row["subject_name"]

            gk = _norm_key(grade)
            sk = _norm_key(subject_name)
            nip_norm = _norm_key(nip)
            now_str = _utc_iso()
            if sched_id > 0:
                conn.execute(
                    _sql(mode, "DELETE FROM portal_exam_tokens WHERE school_id = ? AND schedule_id = ?"),
                    (sid, sched_id),
                )
            else:
                conn.execute(
                    _sql(mode, "DELETE FROM portal_exam_tokens WHERE school_id = ? AND schedule_id = 0 AND LOWER(teacher_nip) = ? AND grade_key = ? AND subject_key = ?"),
                    (sid, nip_norm, gk, sk),
                )
            if raw_token:
                conn.execute(
                    _sql(
                        mode,
                        """
                        INSERT INTO portal_exam_tokens (
                            school_id, schedule_id, teacher_nip, grade_key, subject_key, grade_label, subject_label, exam_token, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                    ),
                    (sid, sched_id, nip_norm, gk, sk, grade, subject_name, raw_token, now_str),
                )
            conn.commit()
            return 200, {
                "ok": True,
                "examToken": raw_token,
                "requiresToken": bool(raw_token),
                "scheduleId": sched_id,
                "key": f"{gk}||{sk}",
            }, None

        # ---- HAPUS MAPEL TERDAFTAR DARI MENU PILIH CEPAT PORTAL GURU ----
        if route == "portal/guru-registered-mapel-delete":
            school_code = str(body.get("schoolCode") or "").strip()
            guru_name = str(body.get("guruName") or "").strip()
            nip = str(body.get("nip") or "").strip()
            sid, err_resp = _resolve_guru_or_operator_school(conn, mode, headers, deps, school_code, guru_name, nip)
            if err_resp:
                return err_resp

            grade = str(body.get("grade") or "").strip()
            subject_name = str(body.get("subjectName") or "").strip()
            try:
                teacher_id = int(body.get("teacherId") or 0)
            except (TypeError, ValueError):
                teacher_id = 0

            if not grade or not subject_name:
                return 400, {"error": "Kelas dan mata pelajaran yang ingin dihapus wajib ditentukan."}, None

            gk = _norm_key(grade)
            sk = _norm_key(subject_name)
            nip_norm = _norm_key(nip)
            now_str = _utc_iso()

            t_rows = conn.execute(
                _sql(mode, "SELECT * FROM portal_teachers WHERE school_id = ?"),
                (sid,),
            ).fetchall()
            updated_teachers = 0
            for tr in t_rows:
                match_id = teacher_id > 0 and tr["id"] == teacher_id
                match_nip_subj = (
                    (not nip_norm or _norm_key(tr["nip"]) == nip_norm)
                    and _norm_key(tr["subject_name"]) == sk
                )
                if not (match_id or match_nip_subj):
                    continue
                try:
                    cur_classes = json.loads(tr["classes_json"] or "[]")
                except Exception:
                    cur_classes = []
                new_classes = [c for c in cur_classes if _norm_key(c) != gk]
                if len(new_classes) != len(cur_classes):
                    conn.execute(
                        _sql(
                            mode,
                            "UPDATE portal_teachers SET classes_json = ?, updated_at = ? WHERE id = ? AND school_id = ?",
                        ),
                        (json.dumps(new_classes, ensure_ascii=False), now_str, tr["id"], sid),
                    )
                    updated_teachers += 1

            # Bersihkan juga soal/token draf (schedule_id = 0) untuk kombinasi kelas+mapel milik guru ini
            if nip_norm:
                conn.execute(
                    _sql(
                        mode,
                        """
                        DELETE FROM portal_questions
                        WHERE school_id = ? AND schedule_id = 0 AND grade_key = ? AND subject_key = ?
                          AND (LOWER(teacher_nip) = ? OR teacher_nip = '')
                        """,
                    ),
                    (sid, gk, sk, nip_norm),
                )
                conn.execute(
                    _sql(
                        mode,
                        """
                        DELETE FROM portal_exam_tokens
                        WHERE school_id = ? AND schedule_id = 0 AND grade_key = ? AND subject_key = ?
                          AND (LOWER(teacher_nip) = ? OR teacher_nip = '')
                        """,
                    ),
                    (sid, gk, sk, nip_norm),
                )
            else:
                conn.execute(
                    _sql(
                        mode,
                        """
                        DELETE FROM portal_questions
                        WHERE school_id = ? AND schedule_id = 0 AND grade_key = ? AND subject_key = ?
                        """,
                    ),
                    (sid, gk, sk),
                )
                conn.execute(
                    _sql(
                        mode,
                        """
                        DELETE FROM portal_exam_tokens
                        WHERE school_id = ? AND schedule_id = 0 AND grade_key = ? AND subject_key = ?
                        """,
                    ),
                    (sid, gk, sk),
                )
            conn.commit()
            return 200, {"ok": True, "updatedTeachers": updated_teachers}, None

        if route == "portal/submission-delete":
            school_code = str(body.get("schoolCode") or "").strip()
            guru_name = str(body.get("guruName") or "").strip()
            nip = str(body.get("nip") or "").strip()
            sid, _, _, err_msg = _resolve_school_for_guru(
                conn, mode, school_code, guru_name, nip
            )
            if err_msg:
                return 401, {"error": err_msg}, None
            if body.get("deleteAll"):
                conn.execute(_sql(mode, "DELETE FROM portal_submissions WHERE school_id = ?"), (sid,))
                conn.commit()
                return 200, {"ok": True}, None
            try:
                subm_id = int(body.get("id") or 0)
            except (TypeError, ValueError):
                subm_id = 0
            conn.execute(
                _sql(mode, "DELETE FROM portal_submissions WHERE id = ? AND school_id = ?"),
                (subm_id, sid),
            )
            conn.commit()
            return 200, {"ok": True}, None

        # ---- ENDPOINT OPERATOR (Wajib sesi langganan sekolah aktif) ----
        sub, err = _call_get_active_sub(deps, headers, conn, mode)
        if err:
            return 402, {"error": "Berlangganan sekolah diperlukan untuk mengubah data Operator.", "reason": err}, None
        sid = sub["id"]
        now_str = _utc_iso()

        if route == "portal/teacher-save":
            teacher_name = str(body.get("teacherName") or "").strip()
            nip = str(body.get("nip") or "").strip()
            subject_name = str(body.get("subjectName") or "").strip()
            subject_id = str(body.get("subjectId") or "").strip()
            classes = body.get("classes")
            if not isinstance(classes, list):
                classes = []
            cleaned_classes = [str(c).strip() for c in classes if str(c).strip()]

            if len(teacher_name) < 2 or not nip or not subject_name or not cleaned_classes:
                return 400, {"error": "Nama Guru, NIP, Mata Pelajaran, dan minimal 1 Kelas wajib diisi."}, None

            try:
                tid = int(body.get("id") or 0)
            except (TypeError, ValueError):
                tid = 0

            if tid > 0:
                conn.execute(
                    _sql(
                        mode,
                        """
                        UPDATE portal_teachers
                        SET teacher_name = ?, nip = ?, subject_name = ?, subject_id = ?, classes_json = ?, updated_at = ?
                        WHERE id = ? AND school_id = ?
                        """,
                    ),
                    (teacher_name, nip, subject_name, subject_id, json.dumps(cleaned_classes, ensure_ascii=False), now_str, tid, sid),
                )
            else:
                insert_sql = _sql(
                    mode,
                    """
                    INSERT INTO portal_teachers (school_id, teacher_name, nip, subject_name, subject_id, classes_json, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                )
                params = (sid, teacher_name, nip, subject_name, subject_id, json.dumps(cleaned_classes, ensure_ascii=False), now_str, now_str)
                if mode == "postgres":
                    tid = conn.execute(insert_sql + " RETURNING id", params).fetchone()["id"]
                else:
                    cur = conn.cursor()
                    cur.execute(insert_sql, params)
                    tid = cur.lastrowid
            conn.commit()
            row = conn.execute(_sql(mode, "SELECT * FROM portal_teachers WHERE id = ?"), (tid,)).fetchone()
            return 200, {"ok": True, "teacher": _format_teacher(row)}, None

        if route == "portal/teacher-delete":
            try:
                tid = int(body.get("id") or 0)
            except (TypeError, ValueError):
                tid = 0
            conn.execute(_sql(mode, "DELETE FROM portal_teachers WHERE id = ? AND school_id = ?"), (tid, sid))
            conn.commit()
            return 200, {"ok": True}, None

        if route == "portal/schedule-save":
            teacher_id = body.get("teacherId")
            try:
                tid = int(teacher_id) if teacher_id else None
            except (TypeError, ValueError):
                tid = None
            teacher_name = str(body.get("teacherName") or "").strip()
            teacher_nip = str(body.get("teacherNip") or "").strip()
            subject_name = str(body.get("subjectName") or "").strip()
            subject_id = str(body.get("subjectId") or "").strip()
            exam_title = str(body.get("examTitle") or "").strip()
            grade_raw = str(body.get("grade") or "").strip() or "Semua Kelas"
            exam_date = str(body.get("examDate") or "").strip()
            start_time = str(body.get("startTime") or "00:00").strip()
            end_time = str(body.get("endTime") or "23:59").strip()
            is_active = 1 if body.get("isActive", True) else 0
            try:
                duration_minutes = max(5, min(240, int(body.get("durationMinutes", 60))))
            except (TypeError, ValueError):
                duration_minutes = 60
            try:
                max_exits = max(1, min(10, int(body.get("maxExits", 3))))
            except (TypeError, ValueError):
                max_exits = 3

            if tid and not teacher_name:
                t_row = conn.execute(
                    _sql(mode, "SELECT * FROM portal_teachers WHERE id = ? AND school_id = ?"),
                    (tid, sid),
                ).fetchone()
                if t_row:
                    teacher_name = t_row["teacher_name"]
                    teacher_nip = t_row["nip"]

            if not teacher_name or not subject_name or not grade_raw or len(exam_date) != 10:
                return 400, {"error": "Guru, Mata Pelajaran, Kelas, dan Tanggal Ujian wajib diisi."}, None

            try:
                sched_id = int(body.get("id") or 0)
            except (TypeError, ValueError):
                sched_id = 0

            q_counts = _get_question_counts_map(conn, mode, sid)
            tokens_map = _get_tokens_map(conn, mode, sid)
            grade_list = []
            seen_g = set()
            for g in grade_raw.split(","):
                g_clean = g.strip()
                if g_clean and _norm_key(g_clean) not in seen_g:
                    seen_g.add(_norm_key(g_clean))
                    grade_list.append(g_clean)
            if not grade_list:
                grade_list = ["Semua Kelas"]

            combined_grade = ", ".join(grade_list)
            created_rows = []
            if sched_id > 0:
                conn.execute(
                    _sql(
                        mode,
                        """
                        UPDATE portal_schedules
                        SET teacher_id = ?, teacher_name = ?, teacher_nip = ?, subject_name = ?, subject_id = ?,
                            exam_title = ?, grade = ?, exam_date = ?, start_time = ?, end_time = ?, duration_minutes = ?,
                            max_exits = ?, is_active = ?, updated_at = ?
                        WHERE id = ? AND school_id = ?
                        """,
                    ),
                    (
                        tid, teacher_name, teacher_nip, subject_name, subject_id,
                        exam_title, combined_grade, exam_date, start_time, end_time, duration_minutes,
                        max_exits, is_active, now_str, sched_id, sid,
                    ),
                )
                row = conn.execute(_sql(mode, "SELECT * FROM portal_schedules WHERE id = ?"), (sched_id,)).fetchone()
                if row:
                    created_rows.append(_format_schedule(row, q_counts, tokens_map, include_token=True))
            else:
                insert_sql = _sql(
                    mode,
                    """
                    INSERT INTO portal_schedules (
                        school_id, teacher_id, teacher_name, teacher_nip, subject_name, subject_id,
                        exam_title, grade, exam_date, start_time, end_time, duration_minutes, max_exits, is_active,
                        created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                )
                params = (
                    sid, tid, teacher_name, teacher_nip, subject_name, subject_id,
                    exam_title, combined_grade, exam_date, start_time, end_time, duration_minutes, max_exits, is_active,
                    now_str, now_str,
                )
                if mode == "postgres":
                    new_id = conn.execute(insert_sql + " RETURNING id", params).fetchone()["id"]
                else:
                    cur = conn.cursor()
                    cur.execute(insert_sql, params)
                    new_id = cur.lastrowid
                row = conn.execute(_sql(mode, "SELECT * FROM portal_schedules WHERE id = ?"), (new_id,)).fetchone()
                if row:
                    created_rows.append(_format_schedule(row, q_counts, tokens_map, include_token=True))
            conn.commit()
            return 200, {
                "ok": True,
                "schedule": created_rows[0],
                "schedules": created_rows,
                "count": len(created_rows),
            }, None

        if route == "portal/schedule-delete":
            try:
                sched_id = int(body.get("id") or 0)
            except (TypeError, ValueError):
                sched_id = 0
            conn.execute(_sql(mode, "DELETE FROM portal_schedules WHERE id = ? AND school_id = ?"), (sched_id, sid))
            conn.commit()
            return 200, {"ok": True}, None

        if route == "portal/class-save":
            raw_grade = str(body.get("gradeName") or body.get("grade") or "").strip()
            raw_list = body.get("grades") if isinstance(body.get("grades"), list) else None
            candidates = []
            if raw_list is not None:
                for x in raw_list:
                    if str(x).strip():
                        candidates.append(str(x).strip())
            if raw_grade:
                for part in raw_grade.split(","):
                    if part.strip():
                        candidates.append(part.strip())
            if not candidates:
                return 400, {"error": "Nama kelas wajib diisi (misalnya: Kelas 7A atau 7A, 7B)."}, None

            existing_rows = _get_school_classes(conn, mode, sid)
            existing_keys = {_norm_key(c["gradeName"]) for c in existing_rows}
            added_count = 0
            insert_sql = _sql(
                mode,
                "INSERT INTO portal_classes (school_id, grade_name, created_at) VALUES (?, ?, ?)",
            )
            for item in candidates:
                k = _norm_key(item)
                if not k or k in existing_keys or _is_all_grades(item):
                    continue
                existing_keys.add(k)
                conn.execute(insert_sql, (sid, item, now_str))
                added_count += 1
            conn.commit()
            return 200, {
                "ok": True,
                "addedCount": added_count,
                "classesList": _get_school_classes(conn, mode, sid),
            }, None

        if route == "portal/class-delete":
            try:
                cid = int(body.get("id") or 0)
            except (TypeError, ValueError):
                cid = 0
            conn.execute(_sql(mode, "DELETE FROM portal_classes WHERE id = ? AND school_id = ?"), (cid, sid))
            conn.commit()
            return 200, {"ok": True, "classesList": _get_school_classes(conn, mode, sid)}, None

        return 404, {"error": "Endpoint portal tidak ditemukan."}, None
    finally:
        if should_close:
            conn.close()
