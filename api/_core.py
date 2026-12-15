"""
Logika bersama Aplikasi Pembeli SAS SMP Anti-Curang — mendukung
Vercel Serverless (Postgres) dan server lokal (SQLite).
Terhubung ke database billing yang sama dengan Panel Pemilik.
"""
import datetime
import http.cookies
import json
import os
import secrets
import sqlite3
import threading
import time
import urllib.parse

from api._school import (
    handle_school_get,
    handle_school_post,
    init_school_tables_pg,
    init_school_tables_sqlite,
)
from api._school_portal import (
    handle_portal_get,
    handle_portal_post,
    init_portal_tables_pg,
    init_portal_tables_sqlite,
)
from api._teacher import (
    handle_exam_get,
    handle_exam_post,
    handle_teacher_get,
    handle_teacher_post,
    init_teacher_tables_pg,
    init_teacher_tables_sqlite,
)

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
DB_PATH = os.environ.get("SAS_BILLING_DB", os.path.join(DATA_DIR, "sas_billing.db"))
QUESTIONS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "_questions")

DEFAULT_PRICE_IDR = 300000
DEFAULT_DURATION_DAYS = 30
SESSION_COOKIE_NAME = "sas_session"

DEFAULT_SUBSCRIPTION_PLANS = [
    {
        "id": "1_month",
        "label": "1 Bulan",
        "periodSuffix": "/bulan",
        "durationDays": 30,
        "priceIdr": 300000,
        "badge": "",
        "enabled": True,
    },
    {
        "id": "6_months",
        "label": "6 Bulan",
        "periodSuffix": "/6 bulan",
        "durationDays": 180,
        "priceIdr": 1350000,
        "badge": "Hemat 1,5 bulan / 25%",
        "enabled": True,
    },
    {
        "id": "1_year",
        "label": "1 Tahun (12 bulan)",
        "periodSuffix": "/12 bulan",
        "durationDays": 365,
        "priceIdr": 2500000,
        "badge": "Hemat >3,5 bulan / ~30%",
        "enabled": True,
    },
]

DEFAULT_SETTINGS = {
    "price_idr": str(DEFAULT_PRICE_IDR),
    "duration_days": str(DEFAULT_DURATION_DAYS),
    "subscription_plans": json.dumps(DEFAULT_SUBSCRIPTION_PLANS, ensure_ascii=False),
    "bank_info": "Bank BCA 1234-567-890 a.n. Pengelola SAS SMP",
    "bank_accounts": json.dumps(
        [{"bankName": "Bank BCA", "accountNumber": "1234-567-890", "accountHolder": "Pengelola SAS SMP"}],
        ensure_ascii=False,
    ),
    "ewallet_info": "QRIS",
    "qris_image": "",
    "whatsapp_admin": "6281200000000",
}


def parse_subscription_plans(raw_val):
    if not raw_val:
        return [dict(p) for p in DEFAULT_SUBSCRIPTION_PLANS]
    try:
        items = json.loads(raw_val) if isinstance(raw_val, str) else raw_val
    except Exception:
        return [dict(p) for p in DEFAULT_SUBSCRIPTION_PLANS]
    if not isinstance(items, list) or not items:
        return [dict(p) for p in DEFAULT_SUBSCRIPTION_PLANS]
    cleaned = []
    for idx, item in enumerate(items[:10]):
        if not isinstance(item, dict):
            continue
        pid = str(item.get("id") or f"plan_{idx + 1}").strip()[:40]
        label = str(item.get("label") or f"Paket {idx + 1}").strip()[:60]
        suffix = str(item.get("periodSuffix") or "").strip()[:30]
        if pid == "1_year" and suffix.lower() in ("", "/tahun"):
            suffix = "/12 bulan"
        try:
            days = max(1, int(item.get("durationDays") or 30))
        except (TypeError, ValueError):
            days = 30
        try:
            price = max(1000, int(item.get("priceIdr") or DEFAULT_PRICE_IDR))
        except (TypeError, ValueError):
            price = DEFAULT_PRICE_IDR
        badge = str(item.get("badge") or "").strip()[:80]
        enabled = bool(item.get("enabled", True))
        cleaned.append(
            {
                "id": pid,
                "label": label,
                "periodSuffix": suffix,
                "durationDays": days,
                "priceIdr": price,
                "badge": badge,
                "enabled": enabled,
            }
        )
    return cleaned or [dict(p) for p in DEFAULT_SUBSCRIPTION_PLANS]


def parse_bank_accounts(raw_val):
    if not raw_val:
        return []
    try:
        items = json.loads(raw_val) if isinstance(raw_val, str) else raw_val
    except Exception:
        return []
    if not isinstance(items, list):
        return []
    cleaned = []
    for item in items[:20]:
        if not isinstance(item, dict):
            continue
        bank_name = str(item.get("bankName") or "").strip()[:80]
        acc_num = str(item.get("accountNumber") or "").strip()[:60]
        acc_holder = str(item.get("accountHolder") or "").strip()[:100]
        if bank_name or acc_num:
            cleaned.append(
                {
                    "bankName": bank_name,
                    "accountNumber": acc_num,
                    "accountHolder": acc_holder,
                }
            )
    return cleaned

_PG_INITIALIZED = False
_SQLITE_INITIALIZED_PATH = None
_PG_TLS = threading.local()


class _ReusablePGConn:
    """Wrapper koneksi psycopg agar socket TLS tetap hangat per-thread tanpa bocor transaksi."""

    def __init__(self, raw):
        self._raw = raw

    def __getattr__(self, name):
        return getattr(self._raw, name)

    def execute(self, *args, **kwargs):
        try:
            _PG_TLS.last_used = time.monotonic()
            return self._raw.execute(*args, **kwargs)
        except Exception as exc:
            err_msg = str(exc).lower()
            is_conn_err = (
                getattr(self._raw, "closed", False)
                or "closed" in err_msg
                or "ssl" in err_msg
                or "eof" in err_msg
                or "broken pipe" in err_msg
                or "connection" in err_msg
                or "timeout" in err_msg
                or "server closed" in err_msg
                or exc.__class__.__name__ in ("OperationalError", "InterfaceError")
            )
            if is_conn_err:
                try:
                    self._raw.close()
                except Exception:
                    pass
                _PG_TLS.conn = None
            raise

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        try:
            if exc_type is not None or getattr(self._raw.info, "transaction_status", 0) != 0:
                self._raw.rollback()
        except Exception:
            try:
                self._raw.close()
            except Exception:
                pass
            _PG_TLS.conn = None
        return False

    def close(self):
        try:
            if not self._raw.closed and getattr(self._raw.info, "transaction_status", 0) != 0:
                self._raw.rollback()
        except Exception:
            _PG_TLS.conn = None


def utc_now():
    return datetime.datetime.now(datetime.timezone.utc)


def utc_iso(dt=None):
    if dt is None:
        dt = utc_now()
    return dt.replace(microsecond=0).isoformat()


def parse_iso(val):
    if not val:
        return None
    if isinstance(val, datetime.datetime):
        return val if val.tzinfo else val.replace(tzinfo=datetime.timezone.utc)
    try:
        dt = datetime.datetime.fromisoformat(str(val))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.timezone.utc)
        return dt
    except Exception:
        return None


def generate_license_key():
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    parts = ["".join(secrets.choice(alphabet) for _ in range(4)) for _ in range(3)]
    return "SAS-" + "-".join(parts)


def generate_invoice_id():
    stamp = utc_now().strftime("%Y%m%d")
    suffix = "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(5))
    return f"INV-{stamp}-{suffix}"


def get_postgres_dsn():
    for key in (
        "DATABASE_URL",
        "POSTGRES_URL_POOLED",
        "POSTGRES_URL",
        "POSTGRES_PRISMA_URL",
        "SUPABASE_DB_URL",
    ):
        val = (os.environ.get(key) or "").strip()
        if val:
            if val.startswith("postgres://"):
                val = "postgresql://" + val[len("postgres://"):]
            return val
    return ""


def get_storage_mode():
    if get_postgres_dsn():
        return "postgres"
    if os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"):
        return "ephemeral"
    return "sqlite"


def get_sqlite_db():
    os.makedirs(DATA_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=15000")
    conn.execute("PRAGMA synchronous=NORMAL")
    return conn


def get_pg_conn():
    import psycopg
    from psycopg.rows import dict_row

    dsn = get_postgres_dsn()
    raw = getattr(_PG_TLS, "conn", None)
    cached_dsn = getattr(_PG_TLS, "dsn", None)
    if raw is not None and cached_dsn == dsn and not getattr(raw, "closed", True):
        try:
            if getattr(raw.info, "transaction_status", 0) != 0:
                raw.rollback()
            if time.monotonic() - getattr(_PG_TLS, "last_used", 0.0) > 25.0:
                raw.execute("SELECT 1").fetchone()
                raw.rollback()
            _PG_TLS.last_used = time.monotonic()
            return _ReusablePGConn(raw)
        except Exception:
            try:
                raw.close()
            except Exception:
                pass
            _PG_TLS.conn = None

    raw = psycopg.connect(dsn, row_factory=dict_row, connect_timeout=5)
    _PG_TLS.conn = raw
    _PG_TLS.dsn = dsn
    _PG_TLS.last_used = time.monotonic()
    return _ReusablePGConn(raw)


def init_sqlite_db():
    global _SQLITE_INITIALIZED_PATH
    if _SQLITE_INITIALIZED_PATH == DB_PATH:
        return
    os.makedirs(DATA_DIR, exist_ok=True)
    conn = get_sqlite_db()
    conn.execute("PRAGMA journal_mode=WAL")
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS subscriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_name TEXT NOT NULL,
            email TEXT NOT NULL,
            phone TEXT DEFAULT '',
            license_key TEXT UNIQUE NOT NULL,
            status TEXT NOT NULL,
            price_idr INTEGER NOT NULL DEFAULT 300000,
            duration_days INTEGER NOT NULL DEFAULT 30,
            plan_label TEXT DEFAULT '',
            starts_at TEXT,
            expires_at TEXT,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS invoices (
            invoice_id TEXT PRIMARY KEY,
            subscription_id INTEGER NOT NULL,
            amount_idr INTEGER NOT NULL,
            duration_days INTEGER NOT NULL DEFAULT 30,
            plan_label TEXT DEFAULT '',
            payment_method TEXT NOT NULL,
            proof_note TEXT DEFAULT '',
            status TEXT NOT NULL,
            created_at TEXT NOT NULL,
            verified_at TEXT,
            FOREIGN KEY (subscription_id) REFERENCES subscriptions(id)
        );

        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            subscription_id INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (subscription_id) REFERENCES subscriptions(id)
        );
        """
    )
    for tbl, col, ddl in (
        ("subscriptions", "duration_days", "INTEGER NOT NULL DEFAULT 30"),
        ("subscriptions", "plan_label", "TEXT DEFAULT ''"),
        ("invoices", "duration_days", "INTEGER NOT NULL DEFAULT 30"),
        ("invoices", "plan_label", "TEXT DEFAULT ''"),
    ):
        cols = {r[1] for r in cur.execute(f"PRAGMA table_info({tbl})").fetchall()}
        if col not in cols:
            cur.execute(f"ALTER TABLE {tbl} ADD COLUMN {col} {ddl}")
    cur.execute("DROP TABLE IF EXISTS owner_sessions")
    cur.execute("DELETE FROM settings WHERE key = 'owner_password'")
    init_school_tables_sqlite(conn)
    init_teacher_tables_sqlite(conn)
    init_portal_tables_sqlite(conn)
    for k, v in DEFAULT_SETTINGS.items():
        cur.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, v))
    conn.commit()
    conn.close()
    _SQLITE_INITIALIZED_PATH = DB_PATH


def init_pg_db():
    global _PG_INITIALIZED
    if _PG_INITIALIZED:
        return
    with get_pg_conn() as conn:
        try:
            chk = conn.execute(
                "SELECT to_regclass('public.portal_exam_tokens') IS NOT NULL AS ready, "
                "to_regclass('public.portal_live_sessions') IS NOT NULL AS has_live, "
                "to_regclass('public.portal_rtc_signals') IS NOT NULL AS has_rtc, "
                "to_regclass('public.idx_portal_submissions_nisn') IS NOT NULL AS has_nisn_idx, "
                "EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'portal_schedules' AND column_name = 'exam_title') AS has_title"
            ).fetchone()
            if chk and chk.get("ready") and chk.get("has_title") and chk.get("has_nisn_idx") and chk.get("has_live") and chk.get("has_rtc"):
                conn.commit()
                _PG_INITIALIZED = True
                return
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
        with conn.cursor() as cur:
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS subscriptions (
                    id SERIAL PRIMARY KEY,
                    customer_name TEXT NOT NULL,
                    email TEXT NOT NULL,
                    phone TEXT DEFAULT '',
                    license_key TEXT UNIQUE NOT NULL,
                    status TEXT NOT NULL,
                    price_idr INTEGER NOT NULL DEFAULT 300000,
                    duration_days INTEGER NOT NULL DEFAULT 30,
                    plan_label TEXT DEFAULT '',
                    starts_at TEXT,
                    expires_at TEXT,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS invoices (
                    invoice_id TEXT PRIMARY KEY,
                    subscription_id INTEGER NOT NULL REFERENCES subscriptions(id),
                    amount_idr INTEGER NOT NULL,
                    duration_days INTEGER NOT NULL DEFAULT 30,
                    plan_label TEXT DEFAULT '',
                    payment_method TEXT NOT NULL,
                    proof_note TEXT DEFAULT '',
                    status TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    verified_at TEXT
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    token TEXT PRIMARY KEY,
                    subscription_id INTEGER NOT NULL REFERENCES subscriptions(id),
                    created_at TEXT NOT NULL
                );
                ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS duration_days INTEGER NOT NULL DEFAULT 30;
                ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS plan_label TEXT DEFAULT '';
                ALTER TABLE invoices ADD COLUMN IF NOT EXISTS duration_days INTEGER NOT NULL DEFAULT 30;
                ALTER TABLE invoices ADD COLUMN IF NOT EXISTS plan_label TEXT DEFAULT '';
                """
            )
            init_school_tables_pg(cur)
            init_teacher_tables_pg(cur)
            init_portal_tables_pg(cur)
            for k, v in DEFAULT_SETTINGS.items():
                cur.execute(
                    "INSERT INTO settings (key, value) VALUES (%s, %s) ON CONFLICT (key) DO NOTHING",
                    (k, v),
                )
        conn.commit()
    _PG_INITIALIZED = True


def init_db():
    mode = get_storage_mode()
    if mode == "sqlite":
        init_sqlite_db()
    elif mode == "postgres":
        init_pg_db()


def _get_settings_dict(rows):
    return {r["key"]: r["value"] for r in rows}


def _refresh_expiration_sqlite(conn, sub_row):
    if not sub_row:
        return None
    sub = dict(sub_row)
    if sub["status"] == "active" and sub["expires_at"]:
        exp = parse_iso(sub["expires_at"])
        if exp and exp <= utc_now():
            conn.execute("UPDATE subscriptions SET status = 'expired' WHERE id = ?", (sub["id"],))
            conn.commit()
            sub["status"] = "expired"
    return sub


def _refresh_expiration_pg(conn, sub_row):
    if not sub_row:
        return None
    sub = dict(sub_row)
    if sub["status"] == "active" and sub["expires_at"]:
        exp = parse_iso(sub["expires_at"])
        if exp and exp <= utc_now():
            conn.execute("UPDATE subscriptions SET status = 'expired' WHERE id = %s", (sub["id"],))
            conn.commit()
            sub["status"] = "expired"
    return sub


def format_sub_public(sub):
    if not sub:
        return None
    days_left = 0
    if sub["expires_at"]:
        exp = parse_iso(sub["expires_at"])
        if exp:
            diff = exp - utc_now()
            days_left = max(0, int((diff.total_seconds() + 86399) // 86400))
    return {
        "id": sub["id"],
        "customerName": sub["customer_name"],
        "email": sub["email"],
        "phone": sub["phone"],
        "licenseKey": sub["license_key"],
        "status": sub["status"],
        "priceIdr": sub["price_idr"],
        "startsAt": sub["starts_at"],
        "expiresAt": sub["expires_at"],
        "daysLeft": days_left,
    }


def get_cookie_from_headers(headers, name):
    raw_cookie = headers.get("Cookie", "")
    if not raw_cookie:
        return None
    c = http.cookies.SimpleCookie()
    try:
        c.load(raw_cookie)
    except Exception:
        return None
    return c[name].value if name in c else None


def is_https_request(headers) -> bool:
    proto = (headers.get("X-Forwarded-Proto") or "").split(",")[0].strip().lower()
    return proto == "https" or bool(os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"))


def build_cookie_header(value: str, max_age: int, secure: bool) -> str:
    parts = [
        f"{SESSION_COOKIE_NAME}={value}",
        "HttpOnly",
        "Path=/",
        "SameSite=Lax",
        f"Max-Age={max_age}",
    ]
    if secure:
        parts.append("Secure")
    return "; ".join(parts)


def resolve_route(raw_path: str):
    parsed = urllib.parse.urlparse(raw_path)
    path = parsed.path.rstrip("/") or "/"
    qs = urllib.parse.parse_qs(parsed.query)
    if "route" in qs and qs["route"]:
        return qs["route"][0].strip("/"), qs
    prefix = "/api/"
    if path.startswith(prefix):
        return path[len(prefix):], qs
    return None, qs


def _get_active_subscription(headers, conn=None, mode=None):
    token = get_cookie_from_headers(headers, SESSION_COOKIE_NAME) or headers.get("X-SAS-Session")
    if not token:
        return None, "Belum ada sesi langganan aktif."
    mode = mode or get_storage_mode()
    if mode == "ephemeral":
        return None, "Database cloud (Postgres) belum dihubungkan di Vercel."

    if mode == "postgres":
        if conn is not None:
            row = conn.execute(
                """
                SELECT s.* FROM sessions sess
                JOIN subscriptions s ON s.id = sess.subscription_id
                WHERE sess.token = %s
                """,
                (token,),
            ).fetchone()
            if not row:
                return None, "Sesi tidak ditemukan atau sudah keluar."
            sub = _refresh_expiration_pg(conn, row)
        else:
            init_pg_db()
            with get_pg_conn() as pg_conn:
                row = pg_conn.execute(
                    """
                    SELECT s.* FROM sessions sess
                    JOIN subscriptions s ON s.id = sess.subscription_id
                    WHERE sess.token = %s
                    """,
                    (token,),
                ).fetchone()
                if not row:
                    return None, "Sesi tidak ditemukan atau sudah keluar."
                sub = _refresh_expiration_pg(pg_conn, row)
    else:
        if conn is not None:
            row = conn.execute(
                """
                SELECT s.* FROM sessions sess
                JOIN subscriptions s ON s.id = sess.subscription_id
                WHERE sess.token = ?
                """,
                (token,),
            ).fetchone()
            if not row:
                return None, "Sesi tidak ditemukan atau sudah keluar."
            sub = _refresh_expiration_sqlite(conn, row)
        else:
            init_sqlite_db()
            sq_conn = get_sqlite_db()
            row = sq_conn.execute(
                """
                SELECT s.* FROM sessions sess
                JOIN subscriptions s ON s.id = sess.subscription_id
                WHERE sess.token = ?
                """,
                (token,),
            ).fetchone()
            if not row:
                sq_conn.close()
                return None, "Sesi tidak ditemukan atau sudah keluar."
            sub = _refresh_expiration_sqlite(sq_conn, row)
            sq_conn.close()

    if sub["status"] == "expired":
        return sub, "Masa langganan 1 bulan (30 hari) telah habis. Silakan perpanjang Rp 300.000/bulan."
    if sub["status"] == "suspended":
        return sub, "Akses lisensi sedang dinonaktifkan oleh pengelola aplikasi."
    if sub["status"] != "active":
        return sub, "Pembayaran belum diverifikasi / status langganan belum aktif."
    return sub, None


def _ephemeral_error():
    return (
        503,
        {
            "error": (
                "Database cloud (Postgres) belum dihubungkan di Vercel. "
                "Tambahkan environment variable DATABASE_URL yang sama dengan Panel Pemilik agar pembelian langsung masuk ke Panel Pemilik."
            )
        },
        None,
    )


def _reset_pg_conn():
    raw = getattr(_PG_TLS, "conn", None)
    _PG_TLS.conn = None
    if raw is not None:
        try:
            raw.close()
        except Exception:
            pass


def _is_transient_pg_error(exc: Exception) -> bool:
    name = exc.__class__.__name__
    msg = str(exc).lower()
    return name in ("OperationalError", "InterfaceError") or any(
        k in msg for k in ("closed", "eof", "ssl", "connection", "broken pipe", "timeout", "terminating connection")
    )


def handle_api_get(route: str, qs: dict, headers):
    mode = get_storage_mode()
    if mode == "postgres":
        for attempt in (0, 1):
            try:
                return _handle_api_get_inner(route, qs, headers, mode)
            except Exception as exc:
                if attempt == 0 and _is_transient_pg_error(exc):
                    _reset_pg_conn()
                    continue
                raise
    return _handle_api_get_inner(route, qs, headers, mode)


def _handle_api_get_inner(route: str, qs: dict, headers, mode: str):
    secure = is_https_request(headers)

    if route == "billing/info":
        if mode == "ephemeral":
            plans = [p for p in parse_subscription_plans(DEFAULT_SETTINGS["subscription_plans"]) if p["enabled"]]
            return (
                200,
                {
                    "priceIdr": int(plans[0]["priceIdr"]) if plans else int(DEFAULT_SETTINGS["price_idr"]),
                    "durationDays": int(plans[0]["durationDays"]) if plans else int(DEFAULT_SETTINGS["duration_days"]),
                    "subscriptionPlans": plans,
                    "bankInfo": DEFAULT_SETTINGS["bank_info"],
                    "bankAccounts": parse_bank_accounts(DEFAULT_SETTINGS["bank_accounts"]),
                    "ewalletInfo": DEFAULT_SETTINGS["ewallet_info"],
                    "qrisImage": DEFAULT_SETTINGS["qris_image"],
                    "whatsappAdmin": DEFAULT_SETTINGS["whatsapp_admin"],
                    "storageMode": "ephemeral",
                },
                None,
            )
        if mode == "postgres":
            init_pg_db()
            with get_pg_conn() as conn:
                settings = _get_settings_dict(conn.execute("SELECT key, value FROM settings").fetchall())
        else:
            init_sqlite_db()
            conn = get_sqlite_db()
            settings = _get_settings_dict(conn.execute("SELECT key, value FROM settings").fetchall())
            conn.close()
        plans = [p for p in parse_subscription_plans(settings.get("subscription_plans", "")) if p["enabled"]]
        if not plans:
            plans = parse_subscription_plans("")
        return (
            200,
            {
                "priceIdr": int(plans[0]["priceIdr"]) if plans else int(settings.get("price_idr", DEFAULT_PRICE_IDR)),
                "durationDays": int(plans[0]["durationDays"]) if plans else int(settings.get("duration_days", DEFAULT_DURATION_DAYS)),
                "subscriptionPlans": plans,
                "bankInfo": settings.get("bank_info", ""),
                "bankAccounts": parse_bank_accounts(settings.get("bank_accounts", "")),
                "ewalletInfo": settings.get("ewallet_info", ""),
                "qrisImage": settings.get("qris_image", ""),
                "whatsappAdmin": settings.get("whatsapp_admin", ""),
                "storageMode": mode,
            },
            None,
        )

    if route == "subscription/status":
        if mode == "ephemeral":
            return (
                200,
                {
                    "subscribed": False,
                    "reason": (
                        "Database cloud (Postgres) belum dihubungkan di Vercel. "
                        "Tambahkan DATABASE_URL yang sama dengan Panel Pemilik lalu Redeploy."
                    ),
                    "subscription": None,
                },
                None,
            )
        sub, err = _get_active_subscription(headers)
        return (
            200,
            {
                "subscribed": err is None,
                "reason": err,
                "subscription": format_sub_public(sub),
            },
            None,
        )

    if route == "billing/invoice-status":
        if mode == "ephemeral":
            return _ephemeral_error()
        invoice_id = (qs.get("invoiceId") or [""])[0].strip()
        if not invoice_id:
            return 400, {"error": "invoiceId wajib diisi"}, None

        extra_headers = []
        settings = {}
        if mode == "postgres":
            init_pg_db()
            with get_pg_conn() as conn:
                settings = _get_settings_dict(conn.execute("SELECT key, value FROM settings").fetchall())
                inv = conn.execute(
                    """
                    SELECT i.*, s.customer_name, s.email, s.phone, s.license_key, s.status AS sub_status,
                           s.starts_at, s.expires_at, s.price_idr
                    FROM invoices i
                    JOIN subscriptions s ON s.id = i.subscription_id
                    WHERE i.invoice_id = %s
                    """,
                    (invoice_id,),
                ).fetchone()
                if not inv:
                    return 404, {"error": "Tagihan tidak ditemukan"}, None
                paid_active = inv["status"] == "paid" and inv["sub_status"] == "active"
        else:
            init_sqlite_db()
            conn = get_sqlite_db()
            settings = _get_settings_dict(conn.execute("SELECT key, value FROM settings").fetchall())
            inv = conn.execute(
                """
                SELECT i.*, s.customer_name, s.email, s.phone, s.license_key, s.status AS sub_status,
                       s.starts_at, s.expires_at, s.price_idr
                FROM invoices i
                JOIN subscriptions s ON s.id = i.subscription_id
                WHERE i.invoice_id = ?
                """,
                (invoice_id,),
            ).fetchone()
            if not inv:
                conn.close()
                return 404, {"error": "Tagihan tidak ditemukan"}, None
            paid_active = inv["status"] == "paid" and inv["sub_status"] == "active"
            conn.close()

        return (
            200,
            {
                "invoiceId": inv["invoice_id"],
                "invoiceStatus": inv["status"],
                "amountIdr": inv["amount_idr"],
                "durationDays": inv["duration_days"] if "duration_days" in inv.keys() else int(settings.get("duration_days", DEFAULT_DURATION_DAYS)),
                "planLabel": inv["plan_label"] if "plan_label" in inv.keys() else "",
                "paymentMethod": inv["payment_method"],
                "paid": paid_active,
                "licenseKey": inv["license_key"] if paid_active else None,
                "expiresAt": inv["expires_at"] if paid_active else None,
                "bankInfo": settings.get("bank_info", ""),
                "bankAccounts": parse_bank_accounts(settings.get("bank_accounts", "")),
                "ewalletInfo": settings.get("ewallet_info", ""),
                "qrisImage": settings.get("qris_image", ""),
                "whatsappAdmin": settings.get("whatsapp_admin", ""),
            },
            extra_headers or None,
        )

    if route in ("questions/7.js", "questions/8.js", "questions/9.js"):
        _, err = _get_active_subscription(headers)
        if err:
            return 402, {"error": "Berlangganan Rp 300.000/bulan diperlukan", "reason": err}, None
        grade = route.split("/")[-1].replace(".js", "")
        q_file = os.path.join(QUESTIONS_DIR, f"questions-{grade}.js")
        if not os.path.isfile(q_file):
            q_file = os.path.join(BASE_DIR, "js", f"questions-{grade}.js")
        with open(q_file, "rb") as f:
            return 200, f.read(), [("__raw_js__", "1")]

    if route.startswith("school/"):
        deps = {
            "get_storage_mode": get_storage_mode,
            "get_active_subscription": _get_active_subscription,
            "get_pg_conn": get_pg_conn,
            "get_sqlite_db": get_sqlite_db,
            "ephemeral_error": _ephemeral_error,
            "is_https_request": is_https_request,
        }
        return handle_school_get(route, qs, headers, deps)

    if route.startswith("teacher/"):
        deps = {
            "get_storage_mode": get_storage_mode,
            "get_active_subscription": _get_active_subscription,
            "get_pg_conn": get_pg_conn,
            "get_sqlite_db": get_sqlite_db,
            "ephemeral_error": _ephemeral_error,
        }
        return handle_teacher_get(route, qs, headers, deps)

    if route.startswith("exam/"):
        deps = {
            "get_storage_mode": get_storage_mode,
            "get_pg_conn": get_pg_conn,
            "get_sqlite_db": get_sqlite_db,
            "ephemeral_error": _ephemeral_error,
        }
        return handle_exam_get(route, qs, deps)

    if route.startswith("portal/"):
        init_db()
        deps = {
            "get_storage_mode": get_storage_mode,
            "get_active_subscription": _get_active_subscription,
            "get_pg_conn": get_pg_conn,
            "get_sqlite_db": get_sqlite_db,
            "ephemeral_error": _ephemeral_error,
        }
        return handle_portal_get(route, qs, headers, deps)

    return 404, {"error": "Endpoint tidak ditemukan"}, None


def handle_api_post(route: str, headers, body: dict):
    mode = get_storage_mode()
    secure = is_https_request(headers)

    if route == "billing/logout":
        token = get_cookie_from_headers(headers, SESSION_COOKIE_NAME)
        if token and mode == "postgres":
            init_pg_db()
            with get_pg_conn() as conn:
                conn.execute("DELETE FROM sessions WHERE token = %s", (token,))
                conn.commit()
        elif token and mode == "sqlite":
            init_sqlite_db()
            conn = get_sqlite_db()
            conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
            conn.commit()
            conn.close()
        return 200, {"ok": True}, [("Set-Cookie", build_cookie_header("", 0, secure))]

    if mode == "ephemeral":
        return _ephemeral_error()

    if route == "billing/create-invoice":
        name = (body.get("customerName") or "").strip()
        email = (body.get("email") or "").strip().lower()
        phone = (body.get("phone") or "").strip()
        method = (body.get("paymentMethod") or "QRIS").strip()
        plan_id = (body.get("planId") or "").strip()
        if len(name) < 2 or "@" not in email:
            return 400, {"error": "Nama lengkap/sekolah dan email valid wajib diisi."}, None

        license_key = generate_license_key()
        invoice_id = generate_invoice_id()
        now_str = utc_iso()

        def _pick_plan(settings_dict):
            plans = [p for p in parse_subscription_plans(settings_dict.get("subscription_plans", "")) if p["enabled"]]
            if not plans:
                plans = parse_subscription_plans("")
            chosen = next((p for p in plans if p["id"] == plan_id), None) if plan_id else None
            if not chosen:
                chosen = plans[0]
            return int(chosen["priceIdr"]), int(chosen["durationDays"]), chosen["label"]

        if mode == "postgres":
            init_pg_db()
            with get_pg_conn() as conn:
                settings = _get_settings_dict(conn.execute("SELECT key, value FROM settings").fetchall())
                price, duration_days, plan_label = _pick_plan(settings)
                row = conn.execute(
                    """
                    INSERT INTO subscriptions (customer_name, email, phone, license_key, status, price_idr, duration_days, plan_label, created_at)
                    VALUES (%s, %s, %s, %s, 'pending', %s, %s, %s, %s)
                    RETURNING id
                    """,
                    (name, email, phone, license_key, price, duration_days, plan_label, now_str),
                ).fetchone()
                sub_id = row["id"]
                conn.execute(
                    """
                    INSERT INTO invoices (invoice_id, subscription_id, amount_idr, duration_days, plan_label, payment_method, status, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, 'waiting_payment', %s)
                    """,
                    (invoice_id, sub_id, price, duration_days, plan_label, method, now_str),
                )
                conn.commit()
        else:
            init_sqlite_db()
            conn = get_sqlite_db()
            settings = _get_settings_dict(conn.execute("SELECT key, value FROM settings").fetchall())
            price, duration_days, plan_label = _pick_plan(settings)
            cur = conn.cursor()
            cur.execute(
                """
                INSERT INTO subscriptions (customer_name, email, phone, license_key, status, price_idr, duration_days, plan_label, created_at)
                VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?)
                """,
                (name, email, phone, license_key, price, duration_days, plan_label, now_str),
            )
            sub_id = cur.lastrowid
            cur.execute(
                """
                INSERT INTO invoices (invoice_id, subscription_id, amount_idr, duration_days, plan_label, payment_method, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 'waiting_payment', ?)
                """,
                (invoice_id, sub_id, price, duration_days, plan_label, method, now_str),
            )
            conn.commit()
            conn.close()

        return (
            200,
            {
                "invoiceId": invoice_id,
                "amountIdr": price,
                "durationDays": duration_days,
                "planLabel": plan_label,
                "paymentMethod": method,
                "bankInfo": settings.get("bank_info", ""),
                "bankAccounts": parse_bank_accounts(settings.get("bank_accounts", "")),
                "ewalletInfo": settings.get("ewallet_info", ""),
                "qrisImage": settings.get("qris_image", ""),
                "whatsappAdmin": settings.get("whatsapp_admin", ""),
            },
            None,
        )

    if route == "billing/confirm-payment":
        invoice_id = (body.get("invoiceId") or "").strip()
        proof_note = (body.get("proofNote") or "").strip()
        if not invoice_id or len(proof_note) < 3:
            return 400, {"error": "Nomor tagihan dan catatan/referensi transfer wajib diisi."}, None

        if mode == "postgres":
            init_pg_db()
            with get_pg_conn() as conn:
                inv = conn.execute("SELECT * FROM invoices WHERE invoice_id = %s", (invoice_id,)).fetchone()
                if not inv:
                    return 404, {"error": "Tagihan tidak ditemukan."}, None
                conn.execute(
                    "UPDATE invoices SET proof_note = %s, status = 'waiting_verification' WHERE invoice_id = %s",
                    (proof_note, invoice_id),
                )
                conn.commit()
        else:
            init_sqlite_db()
            conn = get_sqlite_db()
            settings = _get_settings_dict(conn.execute("SELECT key, value FROM settings").fetchall())
            inv = conn.execute("SELECT * FROM invoices WHERE invoice_id = ?", (invoice_id,)).fetchone()
            if not inv:
                conn.close()
                return 404, {"error": "Tagihan tidak ditemukan."}, None
            conn.execute(
                "UPDATE invoices SET proof_note = ?, status = 'waiting_verification' WHERE invoice_id = ?",
                (proof_note, invoice_id),
            )
            conn.commit()
            conn.close()

        return (
            200,
            {
                "ok": True,
                "invoiceId": invoice_id,
                "status": "waiting_verification",
                "message": "Konfirmasi pembayaran diterima. Menunggu verifikasi pengelola aplikasi di Panel Pemilik.",
            },
            None,
        )

    if route == "billing/activate":
        license_key = (body.get("licenseKey") or "").strip().upper()
        email = (body.get("email") or "").strip().lower()
        if not license_key:
            return 400, {"error": "Kode lisensi wajib diisi."}, None

        sess_token = secrets.token_urlsafe(32)
        if mode == "postgres":
            init_pg_db()
            with get_pg_conn() as conn:
                row = conn.execute(
                    "SELECT * FROM subscriptions WHERE UPPER(license_key) = %s", (license_key,)
                ).fetchone()
                if not row:
                    return 404, {"error": "Kode lisensi tidak ditemukan."}, None
                sub = _refresh_expiration_pg(conn, row)
                if email and sub["email"].lower() != email:
                    return 403, {"error": "Email tidak cocok dengan pemilik kode lisensi tersebut."}, None
                if sub["status"] == "expired":
                    return 402, {"error": "Masa aktif kode lisensi (1 bulan) sudah habis. Silakan perpanjang Rp 300.000/bulan."}, None
                if sub["status"] != "active":
                    return 402, {"error": f"Lisensi belum aktif (status: {sub['status']}). Selesaikan pembayaran Rp 300.000 terlebih dahulu."}, None
                conn.execute(
                    "INSERT INTO sessions (token, subscription_id, created_at) VALUES (%s, %s, %s)",
                    (sess_token, sub["id"], utc_iso()),
                )
                conn.commit()
        else:
            init_sqlite_db()
            conn = get_sqlite_db()
            row = conn.execute(
                "SELECT * FROM subscriptions WHERE UPPER(license_key) = ?", (license_key,)
            ).fetchone()
            if not row:
                conn.close()
                return 404, {"error": "Kode lisensi tidak ditemukan."}, None
            sub = _refresh_expiration_sqlite(conn, row)
            if email and sub["email"].lower() != email:
                conn.close()
                return 403, {"error": "Email tidak cocok dengan pemilik kode lisensi tersebut."}, None
            if sub["status"] == "expired":
                conn.close()
                return 402, {"error": "Masa aktif kode lisensi (1 bulan) sudah habis. Silakan perpanjang Rp 300.000/bulan."}, None
            if sub["status"] != "active":
                conn.close()
                return 402, {"error": f"Lisensi belum aktif (status: {sub['status']}). Selesaikan pembayaran Rp 300.000 terlebih dahulu."}, None
            conn.execute(
                "INSERT INTO sessions (token, subscription_id, created_at) VALUES (?, ?, ?)",
                (sess_token, sub["id"], utc_iso()),
            )
            conn.commit()
            conn.close()

        return (
            200,
            {"ok": True, "subscription": format_sub_public(sub)},
            [("Set-Cookie", build_cookie_header(sess_token, 30 * 24 * 3600, secure))],
        )

    if route.startswith("school/"):
        deps = {
            "get_storage_mode": get_storage_mode,
            "get_active_subscription": _get_active_subscription,
            "get_pg_conn": get_pg_conn,
            "get_sqlite_db": get_sqlite_db,
            "ephemeral_error": _ephemeral_error,
            "is_https_request": is_https_request,
        }
        return handle_school_post(route, headers, body, deps)

    if route.startswith("teacher/"):
        deps = {
            "get_storage_mode": get_storage_mode,
            "get_active_subscription": _get_active_subscription,
            "get_pg_conn": get_pg_conn,
            "get_sqlite_db": get_sqlite_db,
            "ephemeral_error": _ephemeral_error,
        }
        return handle_teacher_post(route, headers, body, deps)

    if route.startswith("exam/"):
        deps = {
            "get_storage_mode": get_storage_mode,
            "get_pg_conn": get_pg_conn,
            "get_sqlite_db": get_sqlite_db,
            "ephemeral_error": _ephemeral_error,
        }
        return handle_exam_post(route, body, deps)

    if route.startswith("portal/"):
        init_db()
        deps = {
            "get_storage_mode": get_storage_mode,
            "get_active_subscription": _get_active_subscription,
            "get_pg_conn": get_pg_conn,
            "get_sqlite_db": get_sqlite_db,
            "ephemeral_error": _ephemeral_error,
        }
        return handle_portal_post(route, headers, body, deps)

    return 404, {"error": "Endpoint tidak ditemukan"}, None
