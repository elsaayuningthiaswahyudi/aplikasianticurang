"""
Modul Akun Sekolah (Guru/Pengawas & Siswa) — SAS SMP Anti-Curang.
Mendukung SQLite (server lokal) dan Postgres (Vercel) dengan isolasi data per akun sekolah (subscription_id):
- Profil sekolah, PIN Guru/Pengawas (ter-hash), kode ruang ujian opsional, batas keluar web.
- Bank soal mandiri per kelas (7, 8, 9) & mata pelajaran (CRUD, impor massal, muat soal bawaan).
- Jadwal ujian fleksibel per akun sekolah (tanggal spesifik YYYY-MM-DD, hari manual 1-6, atau kalender otomatis) + manajemen mapel.
- Penyimpanan & penilaian jawaban siswa secara mandiri di server (beserta detail jawaban per soal, log pelanggaran, & bukti kamera).
"""
import datetime
import hashlib
import hmac
import http.cookies
import json
import os
import secrets

QUESTIONS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "_questions")
DEFAULT_QUESTIONS_JSON = os.path.join(QUESTIONS_DIR, "default_questions.json")

PROCTOR_COOKIE_NAME = "sas_proctor"
DEFAULT_PROCTOR_PIN = "123456"

DEFAULT_SUBJECTS = [
    {
        "id": "pabp",
        "name": "Pendidikan Agama & Budi Pekerti",
        "shortName": "PABP",
        "code": "AGM",
        "defaultDay": 2,
        "durationMinutes": 45,
        "color": "#059669",
        "icon": "🕌",
        "description": "Akhlak mulia, keimanan, ibadah, dan toleransi beragama",
        "enabled": True,
    },
    {
        "id": "ppkn",
        "name": "Pendidikan Pancasila",
        "shortName": "PPKn",
        "code": "PKN",
        "defaultDay": 4,
        "durationMinutes": 45,
        "color": "#dc2626",
        "icon": "🇮🇩",
        "description": "Pancasila, UUD 1945, norma hukum, dan kebinekaan",
        "enabled": True,
    },
    {
        "id": "bindo",
        "name": "Bahasa Indonesia",
        "shortName": "B. Indonesia",
        "code": "BIN",
        "defaultDay": 1,
        "durationMinutes": 60,
        "color": "#2563eb",
        "icon": "📖",
        "description": "Teks deskripsi, narasi, eksposisi, argumentasi, dan sastra",
        "enabled": True,
    },
    {
        "id": "matematika",
        "name": "Matematika",
        "shortName": "Matematika",
        "code": "MTK",
        "defaultDay": 2,
        "durationMinutes": 60,
        "color": "#7c3aed",
        "icon": "📐",
        "description": "Bilangan, aljabar, geometri, fungsi, dan statistika",
        "enabled": True,
    },
    {
        "id": "ipa",
        "name": "Ilmu Pengetahuan Alam (IPA)",
        "shortName": "IPA",
        "code": "IPA",
        "defaultDay": 1,
        "durationMinutes": 60,
        "color": "#0d9488",
        "icon": "🔬",
        "description": "Fisika, biologi, kimia dasar, dan fenomena alam",
        "enabled": True,
    },
    {
        "id": "ips",
        "name": "Ilmu Pengetahuan Sosial (IPS)",
        "shortName": "IPS",
        "code": "IPS",
        "defaultDay": 3,
        "durationMinutes": 45,
        "color": "#d97706",
        "icon": "🌍",
        "description": "Geografi, sejarah, ekonomi, dan interaksi sosial",
        "enabled": True,
    },
    {
        "id": "binggris",
        "name": "Bahasa Inggris",
        "shortName": "B. Inggris",
        "code": "ENG",
        "defaultDay": 3,
        "durationMinutes": 60,
        "color": "#0284c7",
        "icon": "🌐",
        "description": "Reading comprehension, grammar, and functional texts",
        "enabled": True,
    },
    {
        "id": "pjok",
        "name": "Pendidikan Jasmani & Kesehatan",
        "shortName": "PJOK",
        "code": "PJK",
        "defaultDay": 5,
        "durationMinutes": 40,
        "color": "#ea580c",
        "icon": "⚽",
        "description": "Kebugaran jasmani, permainan bola, atletik, dan kesehatan",
        "enabled": True,
    },
    {
        "id": "informatika",
        "name": "Informatika",
        "shortName": "Informatika",
        "code": "INF",
        "defaultDay": 4,
        "durationMinutes": 45,
        "color": "#4f46e5",
        "icon": "💻",
        "description": "Berpikir komputasional, algoritma, jaringan, dan literasi digital",
        "enabled": True,
    },
    {
        "id": "seni",
        "name": "Seni Budaya & Prakarya",
        "shortName": "Seni & Prakarya",
        "code": "SBP",
        "defaultDay": 5,
        "durationMinutes": 40,
        "color": "#db2777",
        "icon": "🎨",
        "description": "Seni rupa, musik, tari, teater, dan kerajinan prakarya",
        "enabled": True,
    },
    {
        "id": "b_daerah",
        "name": "Bahasa Daerah (Muatan Lokal)",
        "shortName": "B. Daerah",
        "code": "BDA",
        "defaultDay": 6,
        "durationMinutes": 40,
        "color": "#65a30d",
        "icon": "🏛️",
        "description": "Unggah-ungguh basa, aksara daerah, dan sastra lokal",
        "enabled": True,
    },
]


def _utc_now():
    return datetime.datetime.now(datetime.timezone.utc)


def _utc_iso():
    return _utc_now().replace(microsecond=0).isoformat()


def _wib_today_str():
    return (_utc_now() + datetime.timedelta(hours=7)).strftime("%Y-%m-%d")


def _wib_weekday_sas():
    # Python weekday(): Mon=0..Sun=6 -> SAS: Mon=1..Sat=6, Sun=0
    wd = (_utc_now() + datetime.timedelta(hours=7)).weekday()
    return 0 if wd == 6 else wd + 1


def hash_pin(pin: str) -> str:
    salt = secrets.token_hex(8)
    dk = hashlib.pbkdf2_hmac("sha256", pin.encode("utf-8"), salt.encode("utf-8"), 50000).hex()
    return f"{salt}${dk}"


def verify_pin(pin: str, stored_hash: str) -> bool:
    if not stored_hash or "$" not in stored_hash:
        return False
    salt, expected = stored_hash.split("$", 1)
    dk = hashlib.pbkdf2_hmac("sha256", pin.encode("utf-8"), salt.encode("utf-8"), 50000).hex()
    return hmac.compare_digest(dk, expected)


def _build_proctor_cookie(value: str, max_age: int, secure: bool) -> str:
    parts = [
        f"{PROCTOR_COOKIE_NAME}={value}",
        "HttpOnly",
        "Path=/",
        "SameSite=Lax",
        f"Max-Age={max_age}",
    ]
    if secure:
        parts.append("Secure")
    return "; ".join(parts)


def _get_cookie(headers, name):
    raw = headers.get("Cookie", "")
    if not raw:
        return None
    c = http.cookies.SimpleCookie()
    try:
        c.load(raw)
    except Exception:
        return None
    return c[name].value if name in c else None


def _load_default_questions_data() -> dict:
    if not os.path.isfile(DEFAULT_QUESTIONS_JSON):
        return {}
    with open(DEFAULT_QUESTIONS_JSON, "r", encoding="utf-8") as f:
        return json.load(f)


def default_schedule_config() -> dict:
    subject_days = {s["id"]: s["defaultDay"] for s in DEFAULT_SUBJECTS}
    today = _wib_today_str()
    return {
        "mode": "manual",  # 'by_date' | 'manual' | 'calendar'
        "activeDay": 1,
        "allowMakeup": False,
        "subjectDays": subject_days,
        "dateSchedules": {
            today: ["bindo", "ipa"],
        },
        "subjects": [dict(s) for s in DEFAULT_SUBJECTS],
    }


def _normalize_schedule_config(raw: dict) -> dict:
    base = default_schedule_config()
    if not isinstance(raw, dict):
        return base
    mode = raw.get("mode", base["mode"])
    if mode not in ("by_date", "manual", "calendar"):
        mode = "manual"
    try:
        active_day = int(raw.get("activeDay", 1))
    except (TypeError, ValueError):
        active_day = 1
    active_day = max(1, min(6, active_day))
    allow_makeup = bool(raw.get("allowMakeup", False))

    subject_days = dict(base["subjectDays"])
    if isinstance(raw.get("subjectDays"), dict):
        for k, v in raw["subjectDays"].items():
            try:
                subject_days[str(k)] = max(1, min(6, int(v)))
            except (TypeError, ValueError):
                pass

    date_schedules = {}
    if isinstance(raw.get("dateSchedules"), dict):
        for date_str, subj_list in raw["dateSchedules"].items():
            ds = str(date_str).strip()
            if len(ds) == 10 and isinstance(subj_list, list):
                cleaned = []
                for sid in subj_list:
                    s_clean = str(sid).strip()
                    if s_clean and s_clean not in cleaned:
                        cleaned.append(s_clean)
                date_schedules[ds] = cleaned

    subjects = []
    seen_ids = set()
    raw_subjects = raw.get("subjects")
    if isinstance(raw_subjects, list) and len(raw_subjects) > 0:
        for item in raw_subjects:
            if not isinstance(item, dict):
                continue
            sid = str(item.get("id") or "").strip()
            if not sid or sid in seen_ids:
                continue
            seen_ids.add(sid)
            name = str(item.get("name") or sid).strip()[:80]
            short_name = str(item.get("shortName") or name).strip()[:30]
            try:
                dur = max(5, min(240, int(item.get("durationMinutes", 45))))
            except (TypeError, ValueError):
                dur = 45
            try:
                def_day = max(1, min(6, int(item.get("defaultDay", subject_days.get(sid, 1)))))
            except (TypeError, ValueError):
                def_day = 1
            subjects.append({
                "id": sid,
                "name": name,
                "shortName": short_name,
                "code": str(item.get("code") or sid[:3].upper()).strip()[:6],
                "defaultDay": def_day,
                "durationMinutes": dur,
                "color": str(item.get("color") or "#2563eb").strip()[:20],
                "icon": str(item.get("icon") or "📘").strip()[:8],
                "description": str(item.get("description") or "").strip()[:180],
                "enabled": bool(item.get("enabled", True)),
            })
            if sid not in subject_days:
                subject_days[sid] = def_day

    # Pastikan mapel bawaan selalu ada jika belum tercantum
    for def_s in DEFAULT_SUBJECTS:
        if def_s["id"] not in seen_ids:
            subjects.append(dict(def_s))
            seen_ids.add(def_s["id"])

    return {
        "mode": mode,
        "activeDay": active_day,
        "allowMakeup": allow_makeup,
        "subjectDays": subject_days,
        "dateSchedules": date_schedules,
        "subjects": subjects,
    }


def init_school_tables_sqlite(conn):
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS school_profiles (
            school_id INTEGER PRIMARY KEY,
            school_name TEXT NOT NULL,
            teacher_name TEXT DEFAULT '',
            proctor_pin_hash TEXT NOT NULL,
            max_exits INTEGER NOT NULL DEFAULT 3,
            student_access_code TEXT DEFAULT '',
            questions_seeded INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS school_schedules (
            school_id INTEGER PRIMARY KEY,
            config_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS school_questions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id INTEGER NOT NULL,
            grade TEXT NOT NULL,
            subject_id TEXT NOT NULL,
            question_text TEXT NOT NULL,
            options_json TEXT NOT NULL,
            correct_index INTEGER NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_school_questions_lookup
            ON school_questions (school_id, grade, subject_id, sort_order, id);

        CREATE TABLE IF NOT EXISTS school_submissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id INTEGER NOT NULL,
            student_name TEXT NOT NULL,
            nisn TEXT NOT NULL,
            grade TEXT NOT NULL,
            subject_id TEXT NOT NULL,
            subject_name TEXT NOT NULL,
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
        CREATE INDEX IF NOT EXISTS idx_school_submissions_lookup
            ON school_submissions (school_id, grade, subject_id, submitted_at);

        CREATE TABLE IF NOT EXISTS proctor_sessions (
            token TEXT PRIMARY KEY,
            school_id INTEGER NOT NULL,
            created_at TEXT NOT NULL
        );
        """
    )


def init_school_tables_pg(cur):
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS school_profiles (
            school_id INTEGER PRIMARY KEY REFERENCES subscriptions(id),
            school_name TEXT NOT NULL,
            teacher_name TEXT DEFAULT '',
            proctor_pin_hash TEXT NOT NULL,
            max_exits INTEGER NOT NULL DEFAULT 3,
            student_access_code TEXT DEFAULT '',
            questions_seeded INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS school_schedules (
            school_id INTEGER PRIMARY KEY REFERENCES subscriptions(id),
            config_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS school_questions (
            id SERIAL PRIMARY KEY,
            school_id INTEGER NOT NULL REFERENCES subscriptions(id),
            grade TEXT NOT NULL,
            subject_id TEXT NOT NULL,
            question_text TEXT NOT NULL,
            options_json TEXT NOT NULL,
            correct_index INTEGER NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_school_questions_lookup
            ON school_questions (school_id, grade, subject_id, sort_order, id);

        CREATE TABLE IF NOT EXISTS school_submissions (
            id SERIAL PRIMARY KEY,
            school_id INTEGER NOT NULL REFERENCES subscriptions(id),
            student_name TEXT NOT NULL,
            nisn TEXT NOT NULL,
            grade TEXT NOT NULL,
            subject_id TEXT NOT NULL,
            subject_name TEXT NOT NULL,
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
        CREATE INDEX IF NOT EXISTS idx_school_submissions_lookup
            ON school_submissions (school_id, grade, subject_id, submitted_at);

        CREATE TABLE IF NOT EXISTS proctor_sessions (
            token TEXT PRIMARY KEY,
            school_id INTEGER NOT NULL REFERENCES subscriptions(id),
            created_at TEXT NOT NULL
        );
        """
    )


def _sql(mode: str, query: str) -> str:
    return query.replace("?", "%s") if mode == "postgres" else query


def _seed_questions_for_school(conn, mode: str, school_id: int, grade_filter=None, subject_filter=None):
    defaults = _load_default_questions_data()
    now_str = _utc_iso()
    rows_to_insert = []
    for grade, subj_map in defaults.items():
        if grade_filter and grade != grade_filter:
            continue
        for subj_id, q_list in subj_map.items():
            if subject_filter and subj_id != subject_filter:
                continue
            for idx, q_obj in enumerate(q_list):
                rows_to_insert.append(
                    (
                        school_id,
                        grade,
                        subj_id,
                        q_obj["q"],
                        json.dumps(q_obj["options"], ensure_ascii=False),
                        int(q_obj["answer"]),
                        idx + 1,
                        now_str,
                        now_str,
                    )
                )
    if not rows_to_insert:
        return 0
    insert_sql = _sql(
        mode,
        """
        INSERT INTO school_questions
            (school_id, grade, subject_id, question_text, options_json, correct_index, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
    )
    if mode == "postgres":
        with conn.cursor() as cur:
            cur.executemany(insert_sql, rows_to_insert)
    else:
        conn.executemany(insert_sql, rows_to_insert)
    return len(rows_to_insert)


def _ensure_school_initialized(conn, mode: str, sub: dict):
    school_id = sub["id"]
    now_str = _utc_iso()

    profile = conn.execute(
        _sql(mode, "SELECT * FROM school_profiles WHERE school_id = ?"),
        (school_id,),
    ).fetchone()

    if not profile:
        default_hash = hash_pin(DEFAULT_PROCTOR_PIN)
        school_name = (sub.get("customer_name") or "Sekolah SAS SMP").strip()
        conn.execute(
            _sql(
                mode,
                """
                INSERT INTO school_profiles
                    (school_id, school_name, teacher_name, proctor_pin_hash, max_exits, student_access_code, questions_seeded, updated_at)
                VALUES (?, ?, '', ?, 3, '', 0, ?)
                """,
            ),
            (school_id, school_name, default_hash, now_str),
        )
        conn.commit()
        profile = conn.execute(
            _sql(mode, "SELECT * FROM school_profiles WHERE school_id = ?"),
            (school_id,),
        ).fetchone()

    if int(profile["questions_seeded"] or 0) == 0:
        existing_cnt_row = conn.execute(
            _sql(mode, "SELECT COUNT(*) AS cnt FROM school_questions WHERE school_id = ?"),
            (school_id,),
        ).fetchone()
        cnt = existing_cnt_row["cnt"] if isinstance(existing_cnt_row, dict) else existing_cnt_row[0]
        if int(cnt or 0) == 0:
            _seed_questions_for_school(conn, mode, school_id)
        conn.execute(
            _sql(mode, "UPDATE school_profiles SET questions_seeded = 1 WHERE school_id = ?"),
            (school_id,),
        )
        conn.commit()

    sched_row = conn.execute(
        _sql(mode, "SELECT * FROM school_schedules WHERE school_id = ?"),
        (school_id,),
    ).fetchone()
    if not sched_row:
        cfg = default_schedule_config()
        conn.execute(
            _sql(mode, "INSERT INTO school_schedules (school_id, config_json, updated_at) VALUES (?, ?, ?)"),
            (school_id, json.dumps(cfg, ensure_ascii=False), now_str),
        )
        conn.commit()
        schedule_cfg = cfg
    else:
        try:
            parsed = json.loads(sched_row["config_json"])
        except Exception:
            parsed = {}
        schedule_cfg = _normalize_schedule_config(parsed)

    return dict(profile), schedule_cfg


def _is_proctor_authenticated(conn, mode: str, headers, school_id: int) -> bool:
    token = _get_cookie(headers, PROCTOR_COOKIE_NAME) or headers.get("X-Proctor-Token")
    if not token:
        return False
    row = conn.execute(
        _sql(mode, "SELECT token FROM proctor_sessions WHERE token = ? AND school_id = ?"),
        (token, school_id),
    ).fetchone()
    return row is not None


def _get_question_counts(conn, mode: str, school_id: int) -> dict:
    rows = conn.execute(
        _sql(
            mode,
            """
            SELECT grade, subject_id, COUNT(*) AS cnt
            FROM school_questions
            WHERE school_id = ?
            GROUP BY grade, subject_id
            """,
        ),
        (school_id,),
    ).fetchall()
    counts = {"7": {}, "8": {}, "9": {}}
    for r in rows:
        g = str(r["grade"])
        sid = str(r["subject_id"])
        counts.setdefault(g, {})[sid] = int(r["cnt"])
    return counts


def _format_profile_public(profile: dict) -> dict:
    return {
        "schoolId": profile["school_id"],
        "schoolName": profile["school_name"],
        "teacherName": profile.get("teacher_name") or "",
        "maxExits": int(profile.get("max_exits") or 3),
        "hasAccessCode": bool((profile.get("student_access_code") or "").strip()),
        "accessCode": profile.get("student_access_code") or "",
        "pinIsDefault": verify_pin(DEFAULT_PROCTOR_PIN, profile["proctor_pin_hash"]),
    }


def _check_schedule_access(schedule: dict, subject_id: str, client_date: str = "") -> tuple:
    mode = schedule.get("mode", "manual")
    allow_makeup = bool(schedule.get("allowMakeup", False))
    today_str = client_date if (len(client_date) == 10 and client_date[4] == "-") else _wib_today_str()

    if mode == "by_date":
        date_schedules = schedule.get("dateSchedules") or {}
        today_list = date_schedules.get(today_str, [])
        if subject_id in today_list:
            return True, ""
        past_has = any(
            d < today_str and subject_id in (subjs or [])
            for d, subjs in date_schedules.items()
        )
        if past_has and allow_makeup:
            return True, ""
        future_dates = sorted(
            d for d, subjs in date_schedules.items()
            if d > today_str and subject_id in (subjs or [])
        )
        if future_dates:
            return False, f"Jadwal mapel ini tanggal {future_dates[0]}"
        if past_has:
            return False, "Jadwal tanggal mapel ini sudah lewat (hubungi pengawas untuk susulan)"
        return False, f"Tidak dijadwalkan untuk hari ini ({today_str})"

    active_day = _wib_weekday_sas() if mode == "calendar" else int(schedule.get("activeDay", 1))
    if active_day == 0:
        return False, "Hari Minggu (Tidak ada jadwal ujian hari ini)"
    subj_days = schedule.get("subjectDays") or {}
    subj_day = int(subj_days.get(subject_id, 1))
    if subj_day > active_day:
        return False, f"Belum jadwalnya (Jadwal: Hari {subj_day})"
    if subj_day < active_day and not allow_makeup:
        return False, f"Jadwal Hari {subj_day} sudah lewat (hubungi pengawas untuk susulan)"
    return True, ""


def _open_conn(mode: str, get_pg_conn, get_sqlite_db):
    if mode == "postgres":
        return get_pg_conn(), False
    return get_sqlite_db(), True


def handle_school_get(route: str, qs: dict, headers, deps: dict):
    mode = deps["get_storage_mode"]()
    if mode == "ephemeral":
        return deps["ephemeral_error"]()

    sub, err = deps["get_active_subscription"](headers)
    if err:
        return 402, {"error": "Lisensi sekolah belum aktif.", "reason": err}, None

    conn, should_close = _open_conn(mode, deps["get_pg_conn"], deps["get_sqlite_db"])
    try:
        profile, schedule = _ensure_school_initialized(conn, mode, sub)
        school_id = sub["id"]
        is_proctor = _is_proctor_authenticated(conn, mode, headers, school_id)

        if route == "school/bootstrap":
            counts = _get_question_counts(conn, mode, school_id)
            pub_profile = _format_profile_public(profile)
            if not is_proctor:
                pub_profile.pop("accessCode", None)
            return (
                200,
                {
                    "profile": pub_profile,
                    "schedule": schedule,
                    "questionCounts": counts,
                    "proctorAuthenticated": is_proctor,
                    "serverWibDate": _wib_today_str(),
                    "serverWibDay": _wib_weekday_sas(),
                },
                None,
            )

        if route == "school/student-history":
            nisn = (qs.get("nisn") or [""])[0].strip().lower()
            grade = (qs.get("grade") or [""])[0].strip()
            if not nisn or grade not in ("7", "8", "9"):
                return 400, {"error": "NISN dan kelas wajib diisi."}, None
            rows = conn.execute(
                _sql(
                    mode,
                    """
                    SELECT id, student_name, nisn, grade, subject_id, subject_name, score,
                           correct_count, total_questions, submit_mode, submit_label, reason_text,
                           exit_count, camera_violations, camera_simulated, logs_json, submitted_at
                    FROM school_submissions
                    WHERE school_id = ? AND LOWER(nisn) = ? AND grade = ?
                    ORDER BY submitted_at DESC
                    """,
                ),
                (school_id, nisn, grade),
            ).fetchall()
            items = []
            for r in rows:
                try:
                    logs = json.loads(r["logs_json"])
                except Exception:
                    logs = []
                items.append({
                    "id": r["id"],
                    "studentName": r["student_name"],
                    "nisn": r["nisn"],
                    "grade": r["grade"],
                    "subjectId": r["subject_id"],
                    "subjectName": r["subject_name"],
                    "score": r["score"],
                    "correctCount": r["correct_count"],
                    "totalQuestions": r["total_questions"],
                    "submitMode": r["submit_mode"],
                    "submitLabel": r["submit_label"],
                    "reasonText": r["reason_text"],
                    "exitCount": r["exit_count"],
                    "cameraViolations": r["camera_violations"],
                    "cameraSimulated": bool(r["camera_simulated"]),
                    "logs": logs,
                    "submittedAt": r["submitted_at"],
                })
            return 200, {"results": items}, None

        if route == "school/student-exam":
            grade = (qs.get("grade") or [""])[0].strip()
            subject_id = (qs.get("subjectId") or [""])[0].strip()
            nisn = (qs.get("nisn") or [""])[0].strip().lower()
            access_code = (qs.get("accessCode") or [""])[0].strip()
            client_date = (qs.get("clientDate") or [""])[0].strip()

            if grade not in ("7", "8", "9") or not subject_id:
                return 400, {"error": "Kelas dan mata pelajaran wajib dipilih."}, None

            req_code = (profile.get("student_access_code") or "").strip()
            if req_code and access_code.upper() != req_code.upper():
                return 403, {"error": "Kode ruang ujian tidak cocok dengan pengaturan sekolah."}, None

            subj_obj = next((s for s in schedule["subjects"] if s["id"] == subject_id), None)
            if not subj_obj or not subj_obj.get("enabled", True):
                return 404, {"error": "Mata pelajaran tidak tersedia atau dinonaktifkan sekolah."}, None

            allowed, reason = _check_schedule_access(schedule, subject_id, client_date)
            if not allowed:
                return 403, {"error": f"Ujian belum dapat diakses: {reason}"}, None

            if nisn:
                done = conn.execute(
                    _sql(
                        mode,
                        "SELECT id FROM school_submissions WHERE school_id = ? AND LOWER(nisn) = ? AND grade = ? AND subject_id = ?",
                    ),
                    (school_id, nisn, grade, subject_id),
                ).fetchone()
                if done:
                    return 409, {"error": "Anda sudah menyelesaikan & mengirim ujian mata pelajaran ini."}, None

            q_rows = conn.execute(
                _sql(
                    mode,
                    """
                    SELECT id, question_text, options_json
                    FROM school_questions
                    WHERE school_id = ? AND grade = ? AND subject_id = ?
                    ORDER BY sort_order ASC, id ASC
                    """,
                ),
                (school_id, grade, subject_id),
            ).fetchall()
            if not q_rows:
                return 400, {"error": "Guru belum memasukkan soal untuk mata pelajaran dan kelas ini."}, None

            questions = []
            for qr in q_rows:
                try:
                    opts = json.loads(qr["options_json"])
                except Exception:
                    opts = []
                questions.append({
                    "id": qr["id"],
                    "q": qr["question_text"],
                    "options": opts,
                })

            return (
                200,
                {
                    "subject": subj_obj,
                    "maxExits": int(profile.get("max_exits") or 3),
                    "questions": questions,
                },
                None,
            )

        # ---- Endpoints khusus Guru/Pengawas (memerlukan sesi proctor) ----
        if not is_proctor:
            return 401, {"error": "Akses ditolak. Silakan masukkan PIN Guru/Pengawas terlebih dahulu."}, None

        if route == "school/questions":
            grade = (qs.get("grade") or ["7"])[0].strip()
            subject_id = (qs.get("subjectId") or ["bindo"])[0].strip()
            if grade not in ("7", "8", "9"):
                return 400, {"error": "Kelas harus 7, 8, atau 9."}, None
            rows = conn.execute(
                _sql(
                    mode,
                    """
                    SELECT id, grade, subject_id, question_text, options_json, correct_index, sort_order, updated_at
                    FROM school_questions
                    WHERE school_id = ? AND grade = ? AND subject_id = ?
                    ORDER BY sort_order ASC, id ASC
                    """,
                ),
                (school_id, grade, subject_id),
            ).fetchall()
            items = []
            for r in rows:
                try:
                    opts = json.loads(r["options_json"])
                except Exception:
                    opts = []
                items.append({
                    "id": r["id"],
                    "grade": r["grade"],
                    "subjectId": r["subject_id"],
                    "q": r["question_text"],
                    "options": opts,
                    "answer": int(r["correct_index"]),
                    "sortOrder": int(r["sort_order"]),
                    "updatedAt": r["updated_at"],
                })
            counts = _get_question_counts(conn, mode, school_id)
            return 200, {"questions": items, "counts": counts}, None

        if route == "school/submissions":
            grade_f = (qs.get("grade") or ["all"])[0].strip()
            subj_f = (qs.get("subjectId") or ["all"])[0].strip()
            q_search = (qs.get("q") or [""])[0].strip().lower()

            rows = conn.execute(
                _sql(
                    mode,
                    """
                    SELECT id, student_name, nisn, grade, subject_id, subject_name, score,
                           correct_count, total_questions, submit_mode, submit_label, reason_text,
                           exit_count, camera_violations, camera_simulated, snapshots_json, submitted_at
                    FROM school_submissions
                    WHERE school_id = ?
                    ORDER BY submitted_at DESC, id DESC
                    """,
                ),
                (school_id,),
            ).fetchall()

            submissions = []
            recent_snapshots = []
            for r in rows:
                if grade_f != "all" and r["grade"] != grade_f:
                    continue
                if subj_f != "all" and r["subject_id"] != subj_f:
                    continue
                if q_search and q_search not in r["student_name"].lower() and q_search not in r["nisn"].lower():
                    continue
                try:
                    snaps = json.loads(r["snapshots_json"])
                except Exception:
                    snaps = []
                submissions.append({
                    "id": r["id"],
                    "studentName": r["student_name"],
                    "nisn": r["nisn"],
                    "grade": r["grade"],
                    "subjectId": r["subject_id"],
                    "subjectName": r["subject_name"],
                    "score": r["score"],
                    "correctCount": r["correct_count"],
                    "totalQuestions": r["total_questions"],
                    "submitMode": r["submit_mode"],
                    "submitLabel": r["submit_label"],
                    "reasonText": r["reason_text"],
                    "exitCount": r["exit_count"],
                    "cameraViolations": r["camera_violations"],
                    "cameraSimulated": bool(r["camera_simulated"]),
                    "snapshotCount": len(snaps),
                    "submittedAt": r["submitted_at"],
                })
                for s in snaps:
                    if len(recent_snapshots) < 24:
                        snap_copy = dict(s)
                        snap_copy["subjectName"] = r["subject_name"]
                        snap_copy["studentName"] = s.get("studentName") or r["student_name"]
                        snap_copy["grade"] = s.get("grade") or r["grade"]
                        recent_snapshots.append(snap_copy)

            return 200, {"submissions": submissions, "recentSnapshots": recent_snapshots}, None

        if route == "school/submission-detail":
            try:
                sub_id = int((qs.get("id") or ["0"])[0])
            except ValueError:
                sub_id = 0
            if sub_id <= 0:
                return 400, {"error": "ID hasil ujian tidak valid."}, None
            r = conn.execute(
                _sql(mode, "SELECT * FROM school_submissions WHERE id = ? AND school_id = ?"),
                (sub_id, school_id),
            ).fetchone()
            if not r:
                return 404, {"error": "Data jawaban siswa tidak ditemukan."}, None
            return (
                200,
                {
                    "submission": {
                        "id": r["id"],
                        "studentName": r["student_name"],
                        "nisn": r["nisn"],
                        "grade": r["grade"],
                        "subjectId": r["subject_id"],
                        "subjectName": r["subject_name"],
                        "score": r["score"],
                        "correctCount": r["correct_count"],
                        "totalQuestions": r["total_questions"],
                        "submitMode": r["submit_mode"],
                        "submitLabel": r["submit_label"],
                        "reasonText": r["reason_text"],
                        "exitCount": r["exit_count"],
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

        return 404, {"error": "Endpoint sekolah tidak ditemukan."}, None
    finally:
        if should_close:
            conn.close()


def handle_school_post(route: str, headers, body: dict, deps: dict):
    mode = deps["get_storage_mode"]()
    if mode == "ephemeral":
        return deps["ephemeral_error"]()

    sub, err = deps["get_active_subscription"](headers)
    if err:
        return 402, {"error": "Lisensi sekolah belum aktif.", "reason": err}, None

    secure = deps["is_https_request"](headers)
    conn, should_close = _open_conn(mode, deps["get_pg_conn"], deps["get_sqlite_db"])
    try:
        profile, schedule = _ensure_school_initialized(conn, mode, sub)
        school_id = sub["id"]

        if route == "school/proctor-login":
            pin = str(body.get("pin") or "").strip()
            if not pin or not verify_pin(pin, profile["proctor_pin_hash"]):
                return 401, {"error": "PIN Guru/Pengawas salah."}, None
            token = secrets.token_urlsafe(32)
            conn.execute(
                _sql(mode, "INSERT INTO proctor_sessions (token, school_id, created_at) VALUES (?, ?, ?)"),
                (token, school_id, _utc_iso()),
            )
            conn.commit()
            return (
                200,
                {"ok": True, "profile": _format_profile_public(profile)},
                [("Set-Cookie", _build_proctor_cookie(token, 12 * 3600, secure))],
            )

        if route == "school/proctor-logout":
            token = _get_cookie(headers, PROCTOR_COOKIE_NAME)
            if token:
                conn.execute(_sql(mode, "DELETE FROM proctor_sessions WHERE token = ?"), (token,))
                conn.commit()
            return 200, {"ok": True}, [("Set-Cookie", _build_proctor_cookie("", 0, secure))]

        if route == "school/verify-access-code":
            code_input = str(body.get("accessCode") or "").strip()
            req_code = (profile.get("student_access_code") or "").strip()
            if req_code and code_input.upper() != req_code.upper():
                return 403, {"error": "Kode ruang ujian salah. Minta kode ruang yang benar dari Guru/Pengawas."}, None
            return 200, {"ok": True}, None

        if route == "school/submit-exam":
            student_name = str(body.get("studentName") or "").strip()
            nisn = str(body.get("nisn") or "").strip()
            grade = str(body.get("grade") or "").strip()
            subject_id = str(body.get("subjectId") or "").strip()
            submit_mode = str(body.get("submitMode") or "MANUAL").strip()
            reason_text = str(body.get("reasonText") or "").strip()
            answers_arr = body.get("answers")
            question_ids = body.get("questionIds")
            logs = body.get("logs") if isinstance(body.get("logs"), list) else []
            snapshots = body.get("snapshots") if isinstance(body.get("snapshots"), list) else []

            if len(student_name) < 2 or len(nisn) < 2 or grade not in ("7", "8", "9") or not subject_id:
                return 400, {"error": "Identitas siswa, kelas, dan mata pelajaran tidak lengkap."}, None

            if not isinstance(answers_arr, list):
                answers_arr = []

            existing = conn.execute(
                _sql(
                    mode,
                    "SELECT id FROM school_submissions WHERE school_id = ? AND LOWER(nisn) = ? AND grade = ? AND subject_id = ?",
                ),
                (school_id, nisn.lower(), grade, subject_id),
            ).fetchone()
            if existing:
                return 409, {"error": "Jawaban untuk ujian ini sudah pernah dikirim sebelumnya."}, None

            q_rows = conn.execute(
                _sql(
                    mode,
                    """
                    SELECT id, question_text, options_json, correct_index
                    FROM school_questions
                    WHERE school_id = ? AND grade = ? AND subject_id = ?
                    ORDER BY sort_order ASC, id ASC
                    """,
                ),
                (school_id, grade, subject_id),
            ).fetchall()
            if not q_rows:
                return 400, {"error": "Soal untuk mata pelajaran ini tidak ditemukan di server sekolah."}, None

            # Petakan jawaban siswa berdasarkan ID soal bila tersedia, atau urutan indeks
            ans_by_qid = {}
            if isinstance(question_ids, list) and len(question_ids) == len(answers_arr):
                for qid, val in zip(question_ids, answers_arr):
                    ans_by_qid[str(qid)] = val

            answers_detail = []
            correct_count = 0
            for idx, qr in enumerate(q_rows):
                try:
                    opts = json.loads(qr["options_json"])
                except Exception:
                    opts = []
                raw_sel = ans_by_qid.get(str(qr["id"]), answers_arr[idx] if idx < len(answers_arr) else None)
                sel_idx = int(raw_sel) if (isinstance(raw_sel, int) and not isinstance(raw_sel, bool) and 0 <= raw_sel < len(opts)) else None
                corr_idx = int(qr["correct_index"])
                is_correct = sel_idx is not None and sel_idx == corr_idx
                if is_correct:
                    correct_count += 1
                answers_detail.append({
                    "no": idx + 1,
                    "questionId": qr["id"],
                    "q": qr["question_text"],
                    "options": opts,
                    "selectedIndex": sel_idx,
                    "correctIndex": corr_idx,
                    "isCorrect": is_correct,
                })

            total_q = len(q_rows)
            score = round((correct_count / total_q) * 100) if total_q > 0 else 0
            subj_obj = next((s for s in schedule["subjects"] if s["id"] == subject_id), None)
            subject_name = subj_obj["name"] if subj_obj else subject_id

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

            # Batasi log & snapshot agar ukuran database tetap sehat
            clean_logs = logs[:80]
            clean_snaps = snapshots[:15]
            now_str = _utc_iso()

            insert_sql = _sql(
                mode,
                """
                INSERT INTO school_submissions (
                    school_id, student_name, nisn, grade, subject_id, subject_name,
                    score, correct_count, total_questions, submit_mode, submit_label, reason_text,
                    exit_count, camera_violations, camera_simulated,
                    answers_json, logs_json, snapshots_json, submitted_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
            )
            params = (
                school_id,
                student_name,
                nisn,
                grade,
                subject_id,
                subject_name,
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

            report = {
                "id": subm_id,
                "submittedAt": now_str,
                "studentName": student_name,
                "nisn": nisn,
                "grade": grade,
                "subjectId": subject_id,
                "subjectName": subject_name,
                "score": score,
                "correctCount": correct_count,
                "totalQuestions": total_q,
                "submitMode": submit_mode,
                "submitLabel": submit_label,
                "reasonText": reason_text,
                "exitCount": exit_count,
                "cameraViolations": cam_violations,
                "cameraSimulated": bool(cam_simulated),
                "logs": clean_logs,
            }
            return 200, {"ok": True, "report": report}, None

        # ---- Endpoints khusus Guru/Pengawas ----
        if not _is_proctor_authenticated(conn, mode, headers, school_id):
            return 401, {"error": "Sesi Guru/Pengawas tidak aktif. Silakan masukkan PIN."}, None

        if route == "school/profile":
            school_name = str(body.get("schoolName") or profile["school_name"]).strip()[:120]
            teacher_name = str(body.get("teacherName") or "").strip()[:120]
            access_code = str(body.get("studentAccessCode") or "").strip()[:32]
            try:
                max_exits = max(1, min(10, int(body.get("maxExits", profile.get("max_exits", 3)))))
            except (TypeError, ValueError):
                max_exits = 3

            if len(school_name) < 2:
                return 400, {"error": "Nama sekolah minimal 2 karakter."}, None

            new_pin = str(body.get("newPin") or "").strip()
            cur_pin = str(body.get("currentPin") or "").strip()
            new_hash = profile["proctor_pin_hash"]
            if new_pin:
                if len(new_pin) < 4:
                    return 400, {"error": "PIN baru minimal 4 karakter."}, None
                if not verify_pin(cur_pin, profile["proctor_pin_hash"]):
                    return 403, {"error": "PIN lama tidak cocok untuk mengubah PIN."}, None
                new_hash = hash_pin(new_pin)

            conn.execute(
                _sql(
                    mode,
                    """
                    UPDATE school_profiles
                    SET school_name = ?, teacher_name = ?, proctor_pin_hash = ?,
                        max_exits = ?, student_access_code = ?, updated_at = ?
                    WHERE school_id = ?
                    """,
                ),
                (school_name, teacher_name, new_hash, max_exits, access_code, _utc_iso(), school_id),
            )
            conn.commit()
            updated = conn.execute(
                _sql(mode, "SELECT * FROM school_profiles WHERE school_id = ?"),
                (school_id,),
            ).fetchone()
            return 200, {"ok": True, "profile": _format_profile_public(dict(updated))}, None

        if route == "school/schedule-save":
            raw_cfg = body.get("schedule") if isinstance(body.get("schedule"), dict) else body
            cfg = _normalize_schedule_config(raw_cfg)
            conn.execute(
                _sql(mode, "UPDATE school_schedules SET config_json = ?, updated_at = ? WHERE school_id = ?"),
                (json.dumps(cfg, ensure_ascii=False), _utc_iso(), school_id),
            )
            conn.commit()
            return 200, {"ok": True, "schedule": cfg}, None

        if route == "school/questions-save":
            action = str(body.get("action") or "").strip()
            grade = str(body.get("grade") or "").strip()
            subject_id = str(body.get("subjectId") or "").strip()
            now_str = _utc_iso()

            if action in ("create", "update"):
                q_text = str(body.get("q") or "").strip()
                options = body.get("options")
                try:
                    answer = int(body.get("answer"))
                except (TypeError, ValueError):
                    answer = -1

                if not q_text:
                    return 400, {"error": "Teks soal wajib diisi."}, None
                if not isinstance(options, list) or len(options) < 2 or len(options) > 5:
                    return 400, {"error": "Pilihan jawaban harus berjumlah 2 s.d. 5 opsi."}, None
                cleaned_opts = [str(o).strip() for o in options]
                if any(not o for o in cleaned_opts):
                    return 400, {"error": "Semua teks pilihan jawaban wajib diisi."}, None
                if answer < 0 or answer >= len(cleaned_opts):
                    return 400, {"error": "Kunci jawaban tidak valid."}, None

                if action == "create":
                    if grade not in ("7", "8", "9") or not subject_id:
                        return 400, {"error": "Kelas dan mata pelajaran wajib dipilih."}, None
                    max_row = conn.execute(
                        _sql(
                            mode,
                            "SELECT COALESCE(MAX(sort_order), 0) AS m FROM school_questions WHERE school_id = ? AND grade = ? AND subject_id = ?",
                        ),
                        (school_id, grade, subject_id),
                    ).fetchone()
                    next_order = int((max_row["m"] if isinstance(max_row, dict) else max_row[0]) or 0) + 1
                    insert_sql = _sql(
                        mode,
                        """
                        INSERT INTO school_questions
                            (school_id, grade, subject_id, question_text, options_json, correct_index, sort_order, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                    )
                    params = (
                        school_id,
                        grade,
                        subject_id,
                        q_text,
                        json.dumps(cleaned_opts, ensure_ascii=False),
                        answer,
                        next_order,
                        now_str,
                        now_str,
                    )
                    if mode == "postgres":
                        row = conn.execute(insert_sql + " RETURNING id", params).fetchone()
                        new_id = row["id"]
                    else:
                        cur = conn.cursor()
                        cur.execute(insert_sql, params)
                        new_id = cur.lastrowid
                    conn.commit()
                    return 200, {"ok": True, "id": new_id, "counts": _get_question_counts(conn, mode, school_id)}, None

                # update
                try:
                    qid = int(body.get("id") or 0)
                except (TypeError, ValueError):
                    qid = 0
                if qid <= 0:
                    return 400, {"error": "ID soal tidak valid."}, None
                conn.execute(
                    _sql(
                        mode,
                        """
                        UPDATE school_questions
                        SET question_text = ?, options_json = ?, correct_index = ?, updated_at = ?
                        WHERE id = ? AND school_id = ?
                        """,
                    ),
                    (q_text, json.dumps(cleaned_opts, ensure_ascii=False), answer, now_str, qid, school_id),
                )
                conn.commit()
                return 200, {"ok": True, "counts": _get_question_counts(conn, mode, school_id)}, None

            if action == "delete":
                try:
                    qid = int(body.get("id") or 0)
                except (TypeError, ValueError):
                    qid = 0
                if qid <= 0:
                    return 400, {"error": "ID soal tidak valid."}, None
                conn.execute(
                    _sql(mode, "DELETE FROM school_questions WHERE id = ? AND school_id = ?"),
                    (qid, school_id),
                )
                conn.commit()
                return 200, {"ok": True, "counts": _get_question_counts(conn, mode, school_id)}, None

            if action == "clear_subject":
                if grade not in ("7", "8", "9") or not subject_id:
                    return 400, {"error": "Kelas dan mata pelajaran wajib dipilih."}, None
                conn.execute(
                    _sql(mode, "DELETE FROM school_questions WHERE school_id = ? AND grade = ? AND subject_id = ?"),
                    (school_id, grade, subject_id),
                )
                conn.commit()
                return 200, {"ok": True, "counts": _get_question_counts(conn, mode, school_id)}, None

            if action == "seed_defaults":
                if grade not in ("7", "8", "9") or not subject_id:
                    return 400, {"error": "Kelas dan mata pelajaran wajib dipilih."}, None
                if body.get("replaceExisting"):
                    conn.execute(
                        _sql(mode, "DELETE FROM school_questions WHERE school_id = ? AND grade = ? AND subject_id = ?"),
                        (school_id, grade, subject_id),
                    )
                inserted = _seed_questions_for_school(conn, mode, school_id, grade_filter=grade, subject_filter=subject_id)
                conn.commit()
                return 200, {"ok": True, "inserted": inserted, "counts": _get_question_counts(conn, mode, school_id)}, None

            if action == "import_bulk":
                if grade not in ("7", "8", "9") or not subject_id:
                    return 400, {"error": "Kelas dan mata pelajaran wajib dipilih."}, None
                items = body.get("items")
                if not isinstance(items, list) or len(items) == 0:
                    return 400, {"error": "Daftar soal impor kosong atau tidak valid."}, None
                if body.get("replaceExisting"):
                    conn.execute(
                        _sql(mode, "DELETE FROM school_questions WHERE school_id = ? AND grade = ? AND subject_id = ?"),
                        (school_id, grade, subject_id),
                    )
                max_row = conn.execute(
                    _sql(
                        mode,
                        "SELECT COALESCE(MAX(sort_order), 0) AS m FROM school_questions WHERE school_id = ? AND grade = ? AND subject_id = ?",
                    ),
                    (school_id, grade, subject_id),
                ).fetchone()
                base_order = int((max_row["m"] if isinstance(max_row, dict) else max_row[0]) or 0)
                to_insert = []
                for idx, item in enumerate(items):
                    if not isinstance(item, dict):
                        continue
                    qt = str(item.get("q") or "").strip()
                    opts = item.get("options")
                    try:
                        ans = int(item.get("answer"))
                    except (TypeError, ValueError):
                        ans = -1
                    if not qt or not isinstance(opts, list) or len(opts) < 2 or len(opts) > 5:
                        continue
                    c_opts = [str(o).strip() for o in opts]
                    if any(not o for o in c_opts) or ans < 0 or ans >= len(c_opts):
                        continue
                    to_insert.append(
                        (
                            school_id,
                            grade,
                            subject_id,
                            qt,
                            json.dumps(c_opts, ensure_ascii=False),
                            ans,
                            base_order + idx + 1,
                            now_str,
                            now_str,
                        )
                    )
                if not to_insert:
                    return 400, {"error": "Tidak ada soal valid yang dapat diimpor. Periksa format soal & kunci jawaban."}, None
                insert_sql = _sql(
                    mode,
                    """
                    INSERT INTO school_questions
                        (school_id, grade, subject_id, question_text, options_json, correct_index, sort_order, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                )
                if mode == "postgres":
                    with conn.cursor() as cur:
                        cur.executemany(insert_sql, to_insert)
                else:
                    conn.executemany(insert_sql, to_insert)
                conn.commit()
                return 200, {"ok": True, "inserted": len(to_insert), "counts": _get_question_counts(conn, mode, school_id)}, None

            return 400, {"error": "Aksi soal tidak dikenali."}, None

        if route == "school/submissions-delete":
            if body.get("deleteAll"):
                conn.execute(_sql(mode, "DELETE FROM school_submissions WHERE school_id = ?"), (school_id,))
                conn.commit()
                return 200, {"ok": True}, None
            try:
                subm_id = int(body.get("id") or 0)
            except (TypeError, ValueError):
                subm_id = 0
            if subm_id <= 0:
                return 400, {"error": "ID hasil ujian tidak valid."}, None
            conn.execute(
                _sql(mode, "DELETE FROM school_submissions WHERE id = ? AND school_id = ?"),
                (subm_id, school_id),
            )
            conn.commit()
            return 200, {"ok": True}, None

        return 404, {"error": "Endpoint sekolah tidak ditemukan."}, None
    finally:
        if should_close:
            conn.close()
