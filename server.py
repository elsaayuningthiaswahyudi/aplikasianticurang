#!/usr/bin/env python3
"""
Server HTTP Aplikasi Pembeli/Sekolah — SAS SMP Anti-Curang.
Menyediakan:
- Gerbang langganan berbayar Rp 100.000 / bulan (30 hari) berbasis SQLite.
- Proteksi server-side terhadap bank soal (/api/questions/*.js) agar tidak dapat diakses tanpa langganan aktif.
- Tidak memuat Panel Pemilik maupun endpoint admin pemilik (terpisah di folder sas-smp-panel-pemilik).
"""
import datetime
import http.cookies
import http.server
import json
import os
import secrets
import socketserver
import sqlite3
import sys
import urllib.parse
import webbrowser
from functools import partial

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
DB_PATH = os.path.join(DATA_DIR, "sas_billing.db")

DEFAULT_PRICE_IDR = 100000
DEFAULT_DURATION_DAYS = 30


def utc_now():
    return datetime.datetime.now(datetime.timezone.utc)


def utc_iso(dt=None):
    if dt is None:
        dt = utc_now()
    return dt.replace(microsecond=0).isoformat()


def parse_iso(val):
    if not val:
        return None
    try:
        dt = datetime.datetime.fromisoformat(val)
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


def get_db():
    os.makedirs(DATA_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def init_db():
    conn = get_db()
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
            price_idr INTEGER NOT NULL DEFAULT 100000,
            starts_at TEXT,
            expires_at TEXT,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS invoices (
            invoice_id TEXT PRIMARY KEY,
            subscription_id INTEGER NOT NULL,
            amount_idr INTEGER NOT NULL,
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

    # Bersihkan sisa tabel/data kredensial owner jika ada dari versi sebelumnya
    cur.execute("DROP TABLE IF EXISTS owner_sessions")
    cur.execute("DELETE FROM settings WHERE key = 'owner_password'")

    defaults = {
        "price_idr": str(DEFAULT_PRICE_IDR),
        "duration_days": str(DEFAULT_DURATION_DAYS),
        "bank_info": "Bank BCA 1234-567-890 a.n. Pengelola SAS SMP",
        "ewallet_info": "QRIS / DANA / GoPay / OVO: 0812-0000-0000",
        "whatsapp_admin": "6281200000000",
    }
    for k, v in defaults.items():
        cur.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, v))

    conn.commit()
    conn.close()


def get_settings(conn):
    rows = conn.execute("SELECT key, value FROM settings").fetchall()
    return {r["key"]: r["value"] for r in rows}


def refresh_expiration(conn, sub_row):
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


class SASHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        super().end_headers()

    def send_json(self, code, payload, extra_headers=None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def read_json_body(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > 1024 * 1024:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return {}

    def get_cookie(self, name):
        raw_cookie = self.headers.get("Cookie", "")
        if not raw_cookie:
            return None
        c = http.cookies.SimpleCookie()
        try:
            c.load(raw_cookie)
        except Exception:
            return None
        return c[name].value if name in c else None

    def get_active_subscription_from_request(self, conn):
        token = self.get_cookie("sas_session") or self.headers.get("X-SAS-Session")
        if not token:
            return None, "Belum ada sesi langganan aktif."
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
        sub = refresh_expiration(conn, row)
        if sub["status"] == "expired":
            return sub, "Masa langganan 1 bulan (30 hari) telah habis. Silakan perpanjang Rp 100.000/bulan."
        if sub["status"] == "suspended":
            return sub, "Akses lisensi sedang dinonaktifkan oleh pengelola aplikasi."
        if sub["status"] != "active":
            return sub, "Pembayaran belum diverifikasi / status langganan belum aktif."
        return sub, None

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path.startswith("/data/") or path in (
            "/js/questions-7.js",
            "/js/questions-8.js",
            "/js/questions-9.js",
        ):
            self.send_json(403, {"error": "Akses langsung dilarang. Gunakan jalur berlangganan resmi."})
            return

        if path == "/api/billing/info":
            conn = get_db()
            settings = get_settings(conn)
            conn.close()
            self.send_json(
                200,
                {
                    "priceIdr": int(settings.get("price_idr", DEFAULT_PRICE_IDR)),
                    "durationDays": int(settings.get("duration_days", DEFAULT_DURATION_DAYS)),
                    "bankInfo": settings.get("bank_info", ""),
                    "ewalletInfo": settings.get("ewallet_info", ""),
                    "whatsappAdmin": settings.get("whatsapp_admin", ""),
                },
            )
            return

        if path == "/api/subscription/status":
            conn = get_db()
            sub, err = self.get_active_subscription_from_request(conn)
            conn.close()
            if err:
                self.send_json(
                    200,
                    {
                        "subscribed": False,
                        "reason": err,
                        "subscription": format_sub_public(sub),
                    },
                )
            else:
                self.send_json(
                    200,
                    {
                        "subscribed": True,
                        "reason": None,
                        "subscription": format_sub_public(sub),
                    },
                )
            return

        if path == "/api/billing/invoice-status":
            qs = urllib.parse.parse_qs(parsed.query)
            invoice_id = (qs.get("invoiceId") or [""])[0].strip()
            if not invoice_id:
                self.send_json(400, {"error": "invoiceId wajib diisi"})
                return
            conn = get_db()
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
                self.send_json(404, {"error": "Tagihan tidak ditemukan"})
                return

            extra_headers = []
            paid_active = inv["status"] == "paid" and inv["sub_status"] == "active"
            if paid_active:
                exp = parse_iso(inv["expires_at"])
                if exp and exp > utc_now():
                    sess_token = secrets.token_urlsafe(32)
                    conn.execute(
                        "INSERT INTO sessions (token, subscription_id, created_at) VALUES (?, ?, ?)",
                        (sess_token, inv["subscription_id"], utc_iso()),
                    )
                    conn.commit()
                    extra_headers.append(
                        ("Set-Cookie", f"sas_session={sess_token}; HttpOnly; Path=/; SameSite=Lax")
                    )

            conn.close()
            self.send_json(
                200,
                {
                    "invoiceId": inv["invoice_id"],
                    "invoiceStatus": inv["status"],
                    "amountIdr": inv["amount_idr"],
                    "paymentMethod": inv["payment_method"],
                    "paid": paid_active,
                    "licenseKey": inv["license_key"] if paid_active else None,
                    "expiresAt": inv["expires_at"] if paid_active else None,
                },
                extra_headers=extra_headers,
            )
            return

        if path in ("/api/questions/7.js", "/api/questions/8.js", "/api/questions/9.js"):
            conn = get_db()
            sub, err = self.get_active_subscription_from_request(conn)
            conn.close()
            if err:
                self.send_json(402, {"error": "Berlangganan Rp 100.000/bulan diperlukan", "reason": err})
                return
            grade = path.split("/")[-1].replace(".js", "")
            q_file = os.path.join(BASE_DIR, "js", f"questions-{grade}.js")
            with open(q_file, "rb") as f:
                data = f.read()
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        return super().do_GET()

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        body = self.read_json_body()

        if path == "/api/billing/create-invoice":
            name = (body.get("customerName") or "").strip()
            email = (body.get("email") or "").strip().lower()
            phone = (body.get("phone") or "").strip()
            method = (body.get("paymentMethod") or "QRIS").strip()
            if len(name) < 2 or "@" not in email:
                self.send_json(400, {"error": "Nama lengkap/sekolah dan email valid wajib diisi."})
                return

            conn = get_db()
            settings = get_settings(conn)
            price = int(settings.get("price_idr", DEFAULT_PRICE_IDR))
            license_key = generate_license_key()
            invoice_id = generate_invoice_id()
            now_str = utc_iso()

            cur = conn.cursor()
            cur.execute(
                """
                INSERT INTO subscriptions (customer_name, email, phone, license_key, status, price_idr, created_at)
                VALUES (?, ?, ?, ?, 'pending', ?, ?)
                """,
                (name, email, phone, license_key, price, now_str),
            )
            sub_id = cur.lastrowid
            cur.execute(
                """
                INSERT INTO invoices (invoice_id, subscription_id, amount_idr, payment_method, status, created_at)
                VALUES (?, ?, ?, ?, 'waiting_payment', ?)
                """,
                (invoice_id, sub_id, price, method, now_str),
            )
            conn.commit()
            conn.close()

            self.send_json(
                200,
                {
                    "invoiceId": invoice_id,
                    "amountIdr": price,
                    "durationDays": int(settings.get("duration_days", DEFAULT_DURATION_DAYS)),
                    "paymentMethod": method,
                    "bankInfo": settings.get("bank_info", ""),
                    "ewalletInfo": settings.get("ewallet_info", ""),
                    "whatsappAdmin": settings.get("whatsapp_admin", ""),
                },
            )
            return

        if path == "/api/billing/confirm-payment":
            invoice_id = (body.get("invoiceId") or "").strip()
            proof_note = (body.get("proofNote") or "").strip()
            if not invoice_id or len(proof_note) < 3:
                self.send_json(400, {"error": "Nomor tagihan dan catatan/referensi transfer wajib diisi."})
                return
            conn = get_db()
            inv = conn.execute("SELECT * FROM invoices WHERE invoice_id = ?", (invoice_id,)).fetchone()
            if not inv:
                conn.close()
                self.send_json(404, {"error": "Tagihan tidak ditemukan."})
                return
            conn.execute(
                "UPDATE invoices SET proof_note = ?, status = 'waiting_verification' WHERE invoice_id = ?",
                (proof_note, invoice_id),
            )
            conn.commit()
            conn.close()
            self.send_json(
                200,
                {
                    "ok": True,
                    "invoiceId": invoice_id,
                    "status": "waiting_verification",
                    "message": "Konfirmasi pembayaran diterima. Menunggu verifikasi pengelola aplikasi.",
                },
            )
            return

        if path == "/api/billing/activate":
            license_key = (body.get("licenseKey") or "").strip().upper()
            email = (body.get("email") or "").strip().lower()
            if not license_key:
                self.send_json(400, {"error": "Kode lisensi wajib diisi."})
                return

            conn = get_db()
            row = conn.execute("SELECT * FROM subscriptions WHERE UPPER(license_key) = ?", (license_key,)).fetchone()
            if not row:
                conn.close()
                self.send_json(404, {"error": "Kode lisensi tidak ditemukan."})
                return

            sub = refresh_expiration(conn, row)
            if email and sub["email"].lower() != email:
                conn.close()
                self.send_json(403, {"error": "Email tidak cocok dengan pemilik kode lisensi tersebut."})
                return

            if sub["status"] == "expired":
                conn.close()
                self.send_json(402, {"error": "Masa aktif kode lisensi (1 bulan) sudah habis. Silakan perpanjang Rp 100.000/bulan."})
                return
            if sub["status"] != "active":
                conn.close()
                self.send_json(402, {"error": f"Lisensi belum aktif (status: {sub['status']}). Selesaikan pembayaran Rp 100.000 terlebih dahulu."})
                return

            sess_token = secrets.token_urlsafe(32)
            conn.execute(
                "INSERT INTO sessions (token, subscription_id, created_at) VALUES (?, ?, ?)",
                (sess_token, sub["id"], utc_iso()),
            )
            conn.commit()
            conn.close()

            self.send_json(
                200,
                {
                    "ok": True,
                    "subscription": format_sub_public(sub),
                },
                extra_headers=[
                    ("Set-Cookie", f"sas_session={sess_token}; HttpOnly; Path=/; SameSite=Lax")
                ],
            )
            return

        if path == "/api/billing/logout":
            token = self.get_cookie("sas_session")
            if token:
                conn = get_db()
                conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
                conn.commit()
                conn.close()
            self.send_json(
                200,
                {"ok": True},
                extra_headers=[("Set-Cookie", "sas_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax")],
            )
            return

        self.send_json(404, {"error": "Endpoint tidak ditemukan"})


def main():
    init_db()
    handler = partial(SASHandler, directory=BASE_DIR)
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", PORT), handler) as httpd:
        url = f"http://localhost:{PORT}"
        print(f"SAS SMP Anti-Curang (Berbayar Rp 100.000/bulan) berjalan di {url}")
        print("Tekan Ctrl+C untuk menghentikan server.")
        if "--open" in sys.argv:
            webbrowser.open(url)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServer dihentikan.")


if __name__ == "__main__":
    main()
