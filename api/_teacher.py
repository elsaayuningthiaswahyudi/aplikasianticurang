"""
Modul Aplikasi Guru / Pengawas & Link Ujian Anti-Curang Siswa.
Mendukung SQLite (server lokal) dan Postgres (Vercel):
- Guru/Pengawas mengisi nama guru, pelajaran, kelas, jadwal, dan menyusun soal secara mandiri (simpan & ubah).
- Saat ujian diterbitkan/disubmit guru, sistem menghasilkan kode & link akses unik (?ujian=KODE).
- Siswa membuka link akses, mengerjakan dengan mode anti-curang, dan hasil/jawaban otomatis masuk ke panel rekapitulasi guru tersebut.
"""
import datetime
import json
import os
import secrets

from api._doc_parser import parse_document_file

QUESTIONS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "_questions")
DEFAULT_QUESTIONS_JSON = os.path.join(QUESTIONS_DIR, "default_questions.json")


def _utc_now():
    return datetime.datetime.now(datetime.timezone.utc)


def _utc_iso():
    return _utc_now().replace(microsecond=0).isoformat()


def _wib_today_str():
    return (_utc_now() + datetime.timedelta(hours=7)).strftime("%Y-%m-%d")


def _sql(mode: str, query: str) -> str:
    return query.replace("?", "%s") if mode == "postgres" else query


def _generate_exam_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    suffix = "".join(secrets.choice(alphabet) for _ in range(6))
    return f"UJN-{suffix}"


def _open_conn(mode: str, get_pg_conn, get_sqlite_db):
    if mode == "postgres":
        return get_pg_conn(), False
    return get_sqlite_db(), True


def init_teacher_tables_sqlite(conn):
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS teacher_exams (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            exam_code TEXT UNIQUE NOT NULL,
            teacher_key TEXT NOT NULL,
            teacher_name TEXT NOT NULL,
            school_name TEXT DEFAULT '',
            subject_id TEXT DEFAULT '',
            subject_name TEXT NOT NULL,
            grade TEXT NOT NULL,
            schedule_mode TEXT NOT NULL DEFAULT 'always',
            schedule_date TEXT DEFAULT '',
            duration_minutes INTEGER NOT NULL DEFAULT 60,
            max_exits INTEGER NOT NULL DEFAULT 3,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_teacher_exams_key
            ON teacher_exams (teacher_key, updated_at);

        CREATE TABLE IF NOT EXISTS teacher_exam_questions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            exam_id INTEGER NOT NULL,
            question_text TEXT NOT NULL,
            options_json TEXT NOT NULL,
            correct_index INTEGER NOT NULL,
            images_json TEXT NOT NULL DEFAULT '[]',
            sort_order INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_teacher_exam_q_lookup
            ON teacher_exam_questions (exam_id, sort_order, id);

        CREATE TABLE IF NOT EXISTS teacher_exam_submissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            exam_id INTEGER NOT NULL,
            student_name TEXT NOT NULL,
            nisn TEXT NOT NULL,
            grade TEXT NOT NULL,
            score INTEGER NOT NULL,
            correct_count INTEGER NOT NULL,
            total_questions INTEGER NOT NULL,
            submit_mode TEXT NOT NULL,
            submit_label TEXT NOT NULL,
            reason_text TEXT DEFAULT '',
            exit_count INTEGER NOT NULL DEFAULT 0,
            camera_violations INTEGER NOT NULL DEFAULT 0,
            camera_simulated INTEGER NOT NULL DEFAULT 0,
            answers_json TEXT NOT NULL,
            logs_json TEXT NOT NULL,
            snapshots_json TEXT NOT NULL,
            submitted_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_teacher_exam_subm_lookup
            ON teacher_exam_submissions (exam_id, submitted_at);
        """
    )
    cols = [r[1] for r in conn.execute("PRAGMA table_info(teacher_exam_questions)").fetchall()]
    if "images_json" not in cols:
        conn.execute("ALTER TABLE teacher_exam_questions ADD COLUMN images_json TEXT NOT NULL DEFAULT '[]'")


def init_teacher_tables_pg(cur):
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS teacher_exams (
            id SERIAL PRIMARY KEY,
            exam_code TEXT UNIQUE NOT NULL,
            teacher_key TEXT NOT NULL,
            teacher_name TEXT NOT NULL,
            school_name TEXT DEFAULT '',
            subject_id TEXT DEFAULT '',
            subject_name TEXT NOT NULL,
            grade TEXT NOT NULL,
            schedule_mode TEXT NOT NULL DEFAULT 'always',
            schedule_date TEXT DEFAULT '',
            duration_minutes INTEGER NOT NULL DEFAULT 60,
            max_exits INTEGER NOT NULL DEFAULT 3,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_teacher_exams_key
            ON teacher_exams (teacher_key, updated_at);

        CREATE TABLE IF NOT EXISTS teacher_exam_questions (
            id SERIAL PRIMARY KEY,
            exam_id INTEGER NOT NULL REFERENCES teacher_exams(id) ON DELETE CASCADE,
            question_text TEXT NOT NULL,
            options_json TEXT NOT NULL,
            correct_index INTEGER NOT NULL,
            images_json TEXT NOT NULL DEFAULT '[]',
            sort_order INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_teacher_exam_q_lookup
            ON teacher_exam_questions (exam_id, sort_order, id);

        CREATE TABLE IF NOT EXISTS teacher_exam_submissions (
            id SERIAL PRIMARY KEY,
            exam_id INTEGER NOT NULL REFERENCES teacher_exams(id) ON DELETE CASCADE,
            student_name TEXT NOT NULL,
            nisn TEXT NOT NULL,
            grade TEXT NOT NULL,
            score INTEGER NOT NULL,
            correct_count INTEGER NOT NULL,
            total_questions INTEGER NOT NULL,
            submit_mode TEXT NOT NULL,
            submit_label TEXT NOT NULL,
            reason_text TEXT DEFAULT '',
            exit_count INTEGER NOT NULL DEFAULT 0,
            camera_violations INTEGER NOT NULL DEFAULT 0,
            camera_simulated INTEGER NOT NULL DEFAULT 0,
            answers_json TEXT NOT NULL,
            logs_json TEXT NOT NULL,
            snapshots_json TEXT NOT NULL,
            submitted_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_teacher_exam_subm_lookup
            ON teacher_exam_submissions (exam_id, submitted_at);
        """
    )
    cur.execute("ALTER TABLE teacher_exam_questions ADD COLUMN IF NOT EXISTS images_json TEXT NOT NULL DEFAULT '[]'")


def _format_exam_summary(row, q_count: int = 0, subm_count: int = 0) -> dict:
    return {
        "id": row["id"],
        "examCode": row["exam_code"],
        "teacherKey": row["teacher_key"],
        "teacherName": row["teacher_name"],
        "schoolName": row["school_name"] or "",
        "subjectId": row["subject_id"] or "",
        "subjectName": row["subject_name"],
        "grade": row["grade"],
        "scheduleMode": row["schedule_mode"],
        "scheduleDate": row["schedule_date"] or "",
        "durationMinutes": int(row["duration_minutes"] or 60),
        "maxExits": int(row["max_exits"] or 3),
        "isActive": bool(row["is_active"]),
        "questionCount": int(q_count),
        "submissionCount": int(subm_count),
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def _check_exam_availability(exam_row, client_date: str = "") -> tuple:
    if not bool(exam_row["is_active"]):
        return False, "Ujian ini sedang ditutup sementara oleh Guru/Pengawas."
    if exam_row["schedule_mode"] == "by_date" and (exam_row["schedule_date"] or "").strip():
        target = exam_row["schedule_date"].strip()
        today = client_date if (len(client_date) == 10 and client_date[4] == "-") else _wib_today_str()
        if today < target:
            return False, f"Ujian belum dibuka. Jadwal ujian: {target}."
        if today > target:
            return False, f"Jadwal ujian ({target}) sudah berakhir. Hubungi Guru/Pengawas."
    return True, ""


def _validate_questions_list(raw_questions) -> list:
    if not isinstance(raw_questions, list):
        return []
    cleaned = []
    for item in raw_questions:
        if not isinstance(item, dict):
            continue
        q_text = str(item.get("q") or "").strip()
        opts = item.get("options")
        try:
            ans = int(item.get("answer"))
        except (TypeError, ValueError):
            ans = -1
        if not q_text or not isinstance(opts, list) or len(opts) < 2 or len(opts) > 5:
            continue
        c_opts = [str(o).strip() for o in opts]
        if any(not o for o in c_opts) or ans < 0 or ans >= len(c_opts):
            continue
        raw_imgs = item.get("images") if isinstance(item.get("images"), list) else []
        if not raw_imgs and item.get("image"):
            raw_imgs = [item.get("image")]
        c_imgs = [str(u).strip() for u in raw_imgs if str(u).strip().startswith("data:image/")][:4]
        cleaned.append({"q": q_text, "options": c_opts, "answer": ans, "images": c_imgs})
    return cleaned


def handle_teacher_get(route: str, qs: dict, headers, deps: dict):
    mode = deps["get_storage_mode"]()
    if mode == "ephemeral":
        return deps["ephemeral_error"]()

    sub, err = deps["get_active_subscription"](headers)
    if err:
        return 402, {"error": "Berlangganan sekolah diperlukan untuk membuka Panel Guru.", "reason": err}, None

    if route == "teacher/sample-questions":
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

    teacher_key = (qs.get("teacherKey") or [""])[0].strip() or f"SUB-{sub['id']}"

    conn, should_close = _open_conn(mode, deps["get_pg_conn"], deps["get_sqlite_db"])
    try:
        if route == "teacher/exams":
            exams = conn.execute(
                _sql(
                    mode,
                    "SELECT * FROM teacher_exams WHERE teacher_key = ? ORDER BY updated_at DESC, id DESC",
                ),
                (teacher_key,),
            ).fetchall()
            out = []
            for ex in exams:
                qc_row = conn.execute(
                    _sql(mode, "SELECT COUNT(*) AS cnt FROM teacher_exam_questions WHERE exam_id = ?"),
                    (ex["id"],),
                ).fetchone()
                sc_row = conn.execute(
                    _sql(mode, "SELECT COUNT(*) AS cnt FROM teacher_exam_submissions WHERE exam_id = ?"),
                    (ex["id"],),
                ).fetchone()
                qc = qc_row["cnt"] if isinstance(qc_row, dict) else qc_row[0]
                sc = sc_row["cnt"] if isinstance(sc_row, dict) else sc_row[0]
                out.append(_format_exam_summary(ex, qc, sc))
            return 200, {"exams": out}, None

        if route == "teacher/exam-detail":
            try:
                exam_id = int((qs.get("examId") or ["0"])[0])
            except ValueError:
                exam_id = 0
            ex = conn.execute(
                _sql(mode, "SELECT * FROM teacher_exams WHERE id = ? AND teacher_key = ?"),
                (exam_id, teacher_key),
            ).fetchone()
            if not ex:
                return 404, {"error": "Data ujian tidak ditemukan."}, None
            q_rows = conn.execute(
                _sql(
                    mode,
                    "SELECT id, question_text, options_json, correct_index, images_json FROM teacher_exam_questions WHERE exam_id = ? ORDER BY sort_order ASC, id ASC",
                ),
                (exam_id,),
            ).fetchall()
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
            return 200, {"exam": _format_exam_summary(ex, len(questions), 0), "questions": questions}, None

        if route == "teacher/submissions":
            exam_filter = (qs.get("examId") or ["all"])[0].strip()
            q_search = (qs.get("q") or [""])[0].strip().lower()
            rows = conn.execute(
                _sql(
                    mode,
                    """
                    SELECT s.*, e.exam_code, e.subject_name, e.grade AS exam_grade, e.teacher_name, e.max_exits
                    FROM teacher_exam_submissions s
                    JOIN teacher_exams e ON e.id = s.exam_id
                    WHERE e.teacher_key = ?
                    ORDER BY s.submitted_at DESC, s.id DESC
                    """,
                ),
                (teacher_key,),
            ).fetchall()

            items = []
            recent_snapshots = []
            for r in rows:
                if exam_filter != "all" and str(r["exam_id"]) != exam_filter:
                    continue
                if q_search and q_search not in r["student_name"].lower() and q_search not in r["nisn"].lower():
                    continue
                try:
                    snaps = json.loads(r["snapshots_json"])
                except Exception:
                    snaps = []
                items.append({
                    "id": r["id"],
                    "examId": r["exam_id"],
                    "examCode": r["exam_code"],
                    "subjectName": r["subject_name"],
                    "teacherName": r["teacher_name"],
                    "studentName": r["student_name"],
                    "nisn": r["nisn"],
                    "grade": r["grade"],
                    "score": r["score"],
                    "correctCount": r["correct_count"],
                    "totalQuestions": r["total_questions"],
                    "submitMode": r["submit_mode"],
                    "submitLabel": r["submit_label"],
                    "exitCount": r["exit_count"],
                    "maxExits": r["max_exits"],
                    "cameraViolations": r["camera_violations"],
                    "cameraSimulated": bool(r["camera_simulated"]),
                    "snapshotCount": len(snaps),
                    "submittedAt": r["submitted_at"],
                })
                for s in snaps:
                    if len(recent_snapshots) < 24:
                        sc = dict(s)
                        sc["subjectName"] = r["subject_name"]
                        sc["studentName"] = s.get("studentName") or r["student_name"]
                        sc["grade"] = s.get("grade") or r["grade"]
                        recent_snapshots.append(sc)

            return 200, {"submissions": items, "recentSnapshots": recent_snapshots}, None

        if route == "teacher/submission-detail":
            try:
                subm_id = int((qs.get("id") or ["0"])[0])
            except ValueError:
                subm_id = 0
            r = conn.execute(
                _sql(
                    mode,
                    """
                    SELECT s.*, e.exam_code, e.subject_name, e.teacher_name, e.max_exits
                    FROM teacher_exam_submissions s
                    JOIN teacher_exams e ON e.id = s.exam_id
                    WHERE s.id = ? AND e.teacher_key = ?
                    """,
                ),
                (subm_id, teacher_key),
            ).fetchone()
            if not r:
                return 404, {"error": "Data jawaban siswa tidak ditemukan."}, None
            return (
                200,
                {
                    "submission": {
                        "id": r["id"],
                        "examCode": r["exam_code"],
                        "subjectName": r["subject_name"],
                        "teacherName": r["teacher_name"],
                        "studentName": r["student_name"],
                        "nisn": r["nisn"],
                        "grade": r["grade"],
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
                        "answersDetail": json.loads(r["answers_json"]),
                        "logs": json.loads(r["logs_json"]),
                        "snapshots": json.loads(r["snapshots_json"]),
                        "submittedAt": r["submitted_at"],
                    }
                },
                None,
            )

        return 404, {"error": "Endpoint guru tidak ditemukan."}, None
    finally:
        if should_close:
            conn.close()


def handle_teacher_post(route: str, headers, body: dict, deps: dict):
    mode = deps["get_storage_mode"]()
    if mode == "ephemeral":
        return deps["ephemeral_error"]()

    sub, err = deps["get_active_subscription"](headers)
    if err:
        return 402, {"error": "Berlangganan sekolah diperlukan untuk mengelola ujian.", "reason": err}, None

    if route == "teacher/parse-file":
        file_name = str(body.get("fileName") or "").strip()
        file_b64 = str(body.get("fileBase64") or "").strip()
        try:
            parsed = parse_document_file(file_name, file_b64)
            return 200, {"ok": True, "questions": parsed["questions"], "warnings": parsed["warnings"]}, None
        except ValueError as exc:
            return 400, {"error": str(exc)}, None
        except Exception as exc:
            return 400, {"error": f"Gagal membaca isi file dokumen: {exc}"}, None

    teacher_key = str(body.get("teacherKey") or "").strip() or f"SUB-{sub['id']}"

    conn, should_close = _open_conn(mode, deps["get_pg_conn"], deps["get_sqlite_db"])
    try:
        if route == "teacher/save-exam":
            teacher_name = str(body.get("teacherName") or "").strip()
            school_name = str(body.get("schoolName") or "").strip()
            subject_id = str(body.get("subjectId") or "").strip()
            subject_name = str(body.get("subjectName") or "").strip()
            grade = str(body.get("grade") or "").strip()
            schedule_mode = str(body.get("scheduleMode") or "always").strip()
            schedule_date = str(body.get("scheduleDate") or "").strip()
            is_active = 1 if body.get("isActive", True) else 0
            try:
                duration_minutes = max(5, min(240, int(body.get("durationMinutes", 60))))
            except (TypeError, ValueError):
                duration_minutes = 60
            try:
                max_exits = max(1, min(10, int(body.get("maxExits", 3))))
            except (TypeError, ValueError):
                max_exits = 3

            if len(teacher_name) < 2:
                return 400, {"error": "Nama Guru / Pengawas wajib diisi."}, None
            if len(subject_name) < 2:
                return 400, {"error": "Mata pelajaran wajib diisi."}, None
            if not grade:
                return 400, {"error": "Kelas yang diujikan wajib diisi."}, None
            if schedule_mode not in ("always", "by_date"):
                schedule_mode = "always"
            if schedule_mode == "by_date" and len(schedule_date) != 10:
                return 400, {"error": "Pilih tanggal ujian yang valid."}, None

            allow_empty = bool(body.get("allowEmpty"))
            questions = _validate_questions_list(body.get("questions"))
            if len(questions) == 0 and not allow_empty:
                return 400, {"error": "Tambahkan minimal 1 soal lengkap dengan opsi dan kunci jawaban sebelum menyimpan ujian."}, None

            now_str = _utc_iso()
            exam_id = body.get("examId")
            existing = None
            if exam_id:
                try:
                    eid = int(exam_id)
                except (TypeError, ValueError):
                    eid = 0
                if eid > 0:
                    existing = conn.execute(
                        _sql(mode, "SELECT * FROM teacher_exams WHERE id = ? AND teacher_key = ?"),
                        (eid, teacher_key),
                    ).fetchone()

            if existing:
                exam_id_val = existing["id"]
                exam_code = existing["exam_code"]
                conn.execute(
                    _sql(
                        mode,
                        """
                        UPDATE teacher_exams
                        SET teacher_name = ?, school_name = ?, subject_id = ?, subject_name = ?,
                            grade = ?, schedule_mode = ?, schedule_date = ?, duration_minutes = ?,
                            max_exits = ?, is_active = ?, updated_at = ?
                        WHERE id = ? AND teacher_key = ?
                        """,
                    ),
                    (
                        teacher_name,
                        school_name,
                        subject_id,
                        subject_name,
                        grade,
                        schedule_mode,
                        schedule_date,
                        duration_minutes,
                        max_exits,
                        is_active,
                        now_str,
                        exam_id_val,
                        teacher_key,
                    ),
                )
                conn.execute(
                    _sql(mode, "DELETE FROM teacher_exam_questions WHERE exam_id = ?"),
                    (exam_id_val,),
                )
            else:
                exam_code = _generate_exam_code()
                insert_sql = _sql(
                    mode,
                    """
                    INSERT INTO teacher_exams (
                        exam_code, teacher_key, teacher_name, school_name, subject_id, subject_name,
                        grade, schedule_mode, schedule_date, duration_minutes, max_exits, is_active,
                        created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                )
                params = (
                    exam_code,
                    teacher_key,
                    teacher_name,
                    school_name,
                    subject_id,
                    subject_name,
                    grade,
                    schedule_mode,
                    schedule_date,
                    duration_minutes,
                    max_exits,
                    is_active,
                    now_str,
                    now_str,
                )
                if mode == "postgres":
                    row = conn.execute(insert_sql + " RETURNING id", params).fetchone()
                    exam_id_val = row["id"]
                else:
                    cur = conn.cursor()
                    cur.execute(insert_sql, params)
                    exam_id_val = cur.lastrowid

            q_rows = [
                (
                    exam_id_val,
                    q["q"],
                    json.dumps(q["options"], ensure_ascii=False),
                    q["answer"],
                    json.dumps(q.get("images") or [], ensure_ascii=False),
                    idx + 1,
                )
                for idx, q in enumerate(questions)
            ]
            q_insert_sql = _sql(
                mode,
                """
                INSERT INTO teacher_exam_questions (exam_id, question_text, options_json, correct_index, images_json, sort_order)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
            )
            if q_rows:
                if mode == "postgres":
                    with conn.cursor() as cur:
                        cur.executemany(q_insert_sql, q_rows)
                else:
                    conn.executemany(q_insert_sql, q_rows)
            conn.commit()

            saved = conn.execute(
                _sql(mode, "SELECT * FROM teacher_exams WHERE id = ?"),
                (exam_id_val,),
            ).fetchone()
            return 200, {"ok": True, "exam": _format_exam_summary(saved, len(questions), 0)}, None

        if route == "teacher/save-questions-batch":
            try:
                exam_id = int(body.get("examId") or 0)
            except (TypeError, ValueError):
                exam_id = 0
            ex = conn.execute(
                _sql(mode, "SELECT * FROM teacher_exams WHERE id = ? AND teacher_key = ?"),
                (exam_id, teacher_key),
            ).fetchone()
            if not ex:
                return 404, {"error": "Ujian tidak ditemukan."}, None

            append_mode = bool(body.get("append", True))
            if not append_mode:
                conn.execute(_sql(mode, "DELETE FROM teacher_exam_questions WHERE exam_id = ?"), (exam_id,))

            questions = _validate_questions_list(body.get("questions"))
            if not questions:
                return 400, {"error": "Batch soal kosong atau tidak valid."}, None

            max_row = conn.execute(
                _sql(mode, "SELECT COALESCE(MAX(sort_order), 0) AS m FROM teacher_exam_questions WHERE exam_id = ?"),
                (exam_id,),
            ).fetchone()
            base_order = int((max_row["m"] if isinstance(max_row, dict) else max_row[0]) or 0)

            q_rows = [
                (
                    exam_id,
                    q["q"],
                    json.dumps(q["options"], ensure_ascii=False),
                    q["answer"],
                    json.dumps(q.get("images") or [], ensure_ascii=False),
                    base_order + idx + 1,
                )
                for idx, q in enumerate(questions)
            ]
            q_insert_sql = _sql(
                mode,
                """
                INSERT INTO teacher_exam_questions (exam_id, question_text, options_json, correct_index, images_json, sort_order)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
            )
            if mode == "postgres":
                with conn.cursor() as cur:
                    cur.executemany(q_insert_sql, q_rows)
            else:
                conn.executemany(q_insert_sql, q_rows)

            conn.execute(
                _sql(mode, "UPDATE teacher_exams SET updated_at = ? WHERE id = ?"),
                (_utc_iso(), exam_id),
            )
            conn.commit()
            qc_row = conn.execute(
                _sql(mode, "SELECT COUNT(*) AS cnt FROM teacher_exam_questions WHERE exam_id = ?"),
                (exam_id,),
            ).fetchone()
            total_q = int(qc_row["cnt"] if isinstance(qc_row, dict) else qc_row[0])
            return 200, {"ok": True, "totalQuestions": total_q}, None

        if route == "teacher/toggle-exam":
            try:
                exam_id = int(body.get("examId") or 0)
            except (TypeError, ValueError):
                exam_id = 0
            is_active = 1 if body.get("isActive") else 0
            conn.execute(
                _sql(mode, "UPDATE teacher_exams SET is_active = ?, updated_at = ? WHERE id = ? AND teacher_key = ?"),
                (is_active, _utc_iso(), exam_id, teacher_key),
            )
            conn.commit()
            return 200, {"ok": True}, None

        if route == "teacher/delete-exam":
            try:
                exam_id = int(body.get("examId") or 0)
            except (TypeError, ValueError):
                exam_id = 0
            ex = conn.execute(
                _sql(mode, "SELECT id FROM teacher_exams WHERE id = ? AND teacher_key = ?"),
                (exam_id, teacher_key),
            ).fetchone()
            if not ex:
                return 404, {"error": "Ujian tidak ditemukan."}, None
            conn.execute(_sql(mode, "DELETE FROM teacher_exam_submissions WHERE exam_id = ?"), (exam_id,))
            conn.execute(_sql(mode, "DELETE FROM teacher_exam_questions WHERE exam_id = ?"), (exam_id,))
            conn.execute(_sql(mode, "DELETE FROM teacher_exams WHERE id = ?"), (exam_id,))
            conn.commit()
            return 200, {"ok": True}, None

        if route == "teacher/delete-submission":
            if body.get("deleteAll"):
                exam_filter = body.get("examId")
                if exam_filter and str(exam_filter) != "all":
                    conn.execute(
                        _sql(
                            mode,
                            """
                            DELETE FROM teacher_exam_submissions
                            WHERE exam_id = ? AND exam_id IN (SELECT id FROM teacher_exams WHERE teacher_key = ?)
                            """,
                        ),
                        (int(exam_filter), teacher_key),
                    )
                else:
                    conn.execute(
                        _sql(
                            mode,
                            "DELETE FROM teacher_exam_submissions WHERE exam_id IN (SELECT id FROM teacher_exams WHERE teacher_key = ?)",
                        ),
                        (teacher_key,),
                    )
                conn.commit()
                return 200, {"ok": True}, None

            try:
                subm_id = int(body.get("id") or 0)
            except (TypeError, ValueError):
                subm_id = 0
            conn.execute(
                _sql(
                    mode,
                    """
                    DELETE FROM teacher_exam_submissions
                    WHERE id = ? AND exam_id IN (SELECT id FROM teacher_exams WHERE teacher_key = ?)
                    """,
                ),
                (subm_id, teacher_key),
            )
            conn.commit()
            return 200, {"ok": True}, None

        return 404, {"error": "Endpoint guru tidak ditemukan."}, None
    finally:
        if should_close:
            conn.close()


def handle_exam_get(route: str, qs: dict, deps: dict):
    mode = deps["get_storage_mode"]()
    if mode == "ephemeral":
        return deps["ephemeral_error"]()

    code = (qs.get("code") or [""])[0].strip().upper()
    client_date = (qs.get("clientDate") or [""])[0].strip()
    if not code:
        return 400, {"error": "Kode ujian pada link tidak ditemukan."}, None

    conn, should_close = _open_conn(mode, deps["get_pg_conn"], deps["get_sqlite_db"])
    try:
        ex = conn.execute(
            _sql(mode, "SELECT * FROM teacher_exams WHERE UPPER(exam_code) = ?"),
            (code,),
        ).fetchone()
        if not ex:
            return 404, {"error": "Link ujian tidak ditemukan atau sudah dihapus oleh Guru."}, None

        qc_row = conn.execute(
            _sql(mode, "SELECT COUNT(*) AS cnt FROM teacher_exam_questions WHERE exam_id = ?"),
            (ex["id"],),
        ).fetchone()
        q_count = int(qc_row["cnt"] if isinstance(qc_row, dict) else qc_row[0])
        allowed, blocked_reason = _check_exam_availability(ex, client_date)

        if route == "exam/public":
            return (
                200,
                {
                    "exam": {
                        "examCode": ex["exam_code"],
                        "teacherName": ex["teacher_name"],
                        "schoolName": ex["school_name"] or "",
                        "subjectName": ex["subject_name"],
                        "grade": ex["grade"],
                        "scheduleMode": ex["schedule_mode"],
                        "scheduleDate": ex["schedule_date"] or "",
                        "durationMinutes": int(ex["duration_minutes"] or 60),
                        "maxExits": int(ex["max_exits"] or 3),
                        "isActive": bool(ex["is_active"]),
                        "questionCount": q_count,
                        "available": allowed,
                        "blockedReason": blocked_reason,
                    }
                },
                None,
            )

        if route == "exam/start":
            nisn = (qs.get("nisn") or [""])[0].strip().lower()
            student_name = (qs.get("studentName") or [""])[0].strip().lower()
            if not nisn:
                return 400, {"error": "Nomor Ujian wajib diisi."}, None

            prev_rows = conn.execute(
                _sql(
                    mode,
                    "SELECT * FROM teacher_exam_submissions WHERE exam_id = ? AND LOWER(nisn) = ?",
                ),
                (ex["id"], nisn),
            ).fetchall()
            prev = None
            for pr in prev_rows:
                if not student_name or pr["student_name"].strip().lower() == student_name:
                    prev = pr
                    break
            if prev:
                return (
                    200,
                    {
                        "alreadySubmitted": True,
                        "report": {
                            "id": prev["id"],
                            "examCode": ex["exam_code"],
                            "teacherName": ex["teacher_name"],
                            "subjectName": ex["subject_name"],
                            "studentName": prev["student_name"],
                            "nisn": prev["nisn"],
                            "grade": prev["grade"],
                            "score": prev["score"],
                            "correctCount": prev["correct_count"],
                            "totalQuestions": prev["total_questions"],
                            "submitMode": prev["submit_mode"],
                            "submitLabel": prev["submit_label"],
                            "reasonText": prev["reason_text"],
                            "exitCount": prev["exit_count"],
                            "maxExits": int(ex["max_exits"] or 3),
                            "cameraViolations": prev["camera_violations"],
                            "cameraSimulated": bool(prev["camera_simulated"]),
                            "logs": json.loads(prev["logs_json"]),
                            "submittedAt": prev["submitted_at"],
                        },
                    },
                    None,
                )

            if not allowed:
                return 403, {"error": blocked_reason}, None

            q_rows = conn.execute(
                _sql(
                    mode,
                    "SELECT id, question_text, options_json, images_json FROM teacher_exam_questions WHERE exam_id = ? ORDER BY sort_order ASC, id ASC",
                ),
                (ex["id"],),
            ).fetchall()
            if not q_rows:
                return 400, {"error": "Guru belum menambahkan soal pada ujian ini."}, None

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
                    "alreadySubmitted": False,
                    "exam": {
                        "examCode": ex["exam_code"],
                        "teacherName": ex["teacher_name"],
                        "schoolName": ex["school_name"] or "",
                        "subjectName": ex["subject_name"],
                        "grade": ex["grade"],
                        "durationMinutes": int(ex["duration_minutes"] or 60),
                        "maxExits": int(ex["max_exits"] or 3),
                    },
                    "questions": questions,
                },
                None,
            )

        return 404, {"error": "Endpoint ujian siswa tidak ditemukan."}, None
    finally:
        if should_close:
            conn.close()


def handle_exam_post(route: str, body: dict, deps: dict):
    mode = deps["get_storage_mode"]()
    if mode == "ephemeral":
        return deps["ephemeral_error"]()

    if route != "exam/submit":
        return 404, {"error": "Endpoint ujian siswa tidak ditemukan."}, None

    exam_code = str(body.get("examCode") or "").strip().upper()
    student_name = str(body.get("studentName") or "").strip()
    nisn = str(body.get("nisn") or "").strip()
    submit_mode = str(body.get("submitMode") or "MANUAL").strip()
    reason_text = str(body.get("reasonText") or "").strip()
    answers_arr = body.get("answers") if isinstance(body.get("answers"), list) else []
    question_ids = body.get("questionIds")
    logs = body.get("logs") if isinstance(body.get("logs"), list) else []
    snapshots = body.get("snapshots") if isinstance(body.get("snapshots"), list) else []

    if not exam_code or len(student_name) < 2 or len(nisn) < 1:
        return 400, {"error": "Kode ujian, nama siswa, dan NISN/No. Absen wajib diisi."}, None

    conn, should_close = _open_conn(mode, deps["get_pg_conn"], deps["get_sqlite_db"])
    try:
        ex = conn.execute(
            _sql(mode, "SELECT * FROM teacher_exams WHERE UPPER(exam_code) = ?"),
            (exam_code,),
        ).fetchone()
        if not ex:
            return 404, {"error": "Ujian tidak ditemukan."}, None

        prev_rows = conn.execute(
            _sql(mode, "SELECT id, student_name FROM teacher_exam_submissions WHERE exam_id = ? AND LOWER(nisn) = ?"),
            (ex["id"], nisn.lower()),
        ).fetchall()
        if any(pr["student_name"].strip().lower() == student_name.strip().lower() for pr in prev_rows):
            return 409, {"error": "Jawaban Anda untuk ujian ini sudah terkirim sebelumnya."}, None

        q_rows = conn.execute(
            _sql(
                mode,
                "SELECT id, question_text, options_json, correct_index, images_json FROM teacher_exam_questions WHERE exam_id = ? ORDER BY sort_order ASC, id ASC",
            ),
            (ex["id"],),
        ).fetchall()
        if not q_rows:
            return 400, {"error": "Soal ujian tidak ditemukan."}, None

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
            submit_label = "AUTO-SUBMIT (Melebihi Batas Keluar)"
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
        student_grade = str(body.get("grade") or ex["grade"]).strip()

        insert_sql = _sql(
            mode,
            """
            INSERT INTO teacher_exam_submissions (
                exam_id, student_name, nisn, grade, score, correct_count, total_questions,
                submit_mode, submit_label, reason_text, exit_count, camera_violations,
                camera_simulated, answers_json, logs_json, snapshots_json, submitted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
        )
        params = (
            ex["id"],
            student_name,
            nisn,
            student_grade,
            score,
            correct_count,
            total_q,
            submit_mode,
            submit_label,
            reason_text,
            exit_count,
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
        conn.commit()

        return (
            200,
            {
                "ok": True,
                "report": {
                    "id": subm_id,
                    "examCode": ex["exam_code"],
                    "teacherName": ex["teacher_name"],
                    "subjectName": ex["subject_name"],
                    "studentName": student_name,
                    "nisn": nisn,
                    "grade": student_grade,
                    "score": score,
                    "correctCount": correct_count,
                    "totalQuestions": total_q,
                    "submitMode": submit_mode,
                    "submitLabel": submit_label,
                    "reasonText": reason_text,
                    "exitCount": exit_count,
                    "maxExits": int(ex["max_exits"] or 3),
                    "cameraViolations": cam_violations,
                    "cameraSimulated": bool(cam_simulated),
                    "logs": clean_logs,
                    "submittedAt": now_str,
                },
            },
            None,
        )
    finally:
        if should_close:
            conn.close()
