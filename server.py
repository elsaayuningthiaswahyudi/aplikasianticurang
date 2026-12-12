#!/usr/bin/env python3
"""
Server HTTP Aplikasi Pembeli/Sekolah — SAS SMP Anti-Curang.
Menyediakan:
- Gerbang langganan berbayar Rp 300.000 / bulan (30 hari) berbasis SQLite (lokal) atau Postgres (cloud).
- Proteksi server-side terhadap bank soal (/api/questions/*.js) agar tidak dapat diakses tanpa langganan aktif.
- Berbagi logika API yang sama dengan Vercel Serverless Function di api/app.py.
"""
import errno
import http.server
import json
import os
import socket
import sys
import threading
import urllib.parse
import webbrowser
from functools import partial

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from api._core import (  # noqa: E402
    get_storage_mode,
    handle_api_get,
    handle_api_post,
    init_db,
    resolve_route,
)

PORT = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 8080


def safe_print(*args, **kwargs):
    try:
        print(*args, **kwargs)
    except OSError:
        pass


class SASHTTPServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def handle_error(self, request, client_address):
        try:
            super().handle_error(request, client_address)
        except OSError:
            pass


class SASHTTPServerV6(SASHTTPServer):
    address_family = socket.AF_INET6

    def server_bind(self):
        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
        super().server_bind()


class SASHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".m4a": "audio/mp4",
        ".wav": "audio/wav",
    }

    def log_message(self, format, *args):
        try:
            super().log_message(format, *args)
        except OSError:
            pass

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
        if length <= 0 or length > 12 * 1024 * 1024:
            return {}
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return

        if path.startswith("/data/") or path.startswith("/api/_") or path in (
            "/js/questions-7.js",
            "/js/questions-8.js",
            "/js/questions-9.js",
        ):
            self.send_json(403, {"error": "Akses langsung dilarang. Gunakan jalur berlangganan resmi."})
            return

        if path.startswith("/api/"):
            route, qs = resolve_route(self.path)
            if route is None:
                self.send_json(404, {"error": "Endpoint tidak ditemukan"})
                return
            try:
                code, payload, extra_headers = handle_api_get(route, qs, self.headers)
            except Exception as exc:
                self.send_json(500, {"error": f"Kesalahan server: {exc}"})
                return
            if extra_headers and extra_headers[0][0] == "__raw_js__":
                self.send_response(code)
                self.send_header("Content-Type", "application/javascript; charset=utf-8")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            self.send_json(code, payload, extra_headers)
            return

        return super().do_GET()

    def do_POST(self):
        route, _ = resolve_route(self.path)
        if route is None:
            self.send_json(404, {"error": "Endpoint tidak ditemukan"})
            return
        body = self.read_json_body()
        try:
            code, payload, extra_headers = handle_api_post(route, self.headers, body)
        except Exception as exc:
            self.send_json(500, {"error": f"Kesalahan server: {exc}"})
            return
        self.send_json(code, payload, extra_headers)


def main():
    init_db()
    handler = partial(SASHandler, directory=BASE_DIR)
    url = f"http://localhost:{PORT}"
    try:
        httpd = SASHTTPServer(("127.0.0.1", PORT), handler)
    except OSError as exc:
        if exc.errno == errno.EADDRINUSE:
            safe_print(f"Port {PORT} sudah digunakan. Membuka {url} ...")
            if "--open" in sys.argv:
                webbrowser.open(url)
            return
        raise

    httpd_v6 = None
    try:
        httpd_v6 = SASHTTPServerV6(("::1", PORT), handler)
        t_v6 = threading.Thread(target=httpd_v6.serve_forever, daemon=True)
        t_v6.start()
    except OSError:
        httpd_v6 = None

    with httpd:
        safe_print(f"SAS SMP Anti-Curang (Berbayar Rp 300.000/bulan) berjalan di {url}")
        safe_print(f"Mode penyimpanan: {get_storage_mode()}")
        safe_print("Tekan Ctrl+C untuk menghentikan server.")
        if "--open" in sys.argv:
            webbrowser.open(url)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            safe_print("\nServer dihentikan.")
        finally:
            if httpd_v6 is not None:
                httpd_v6.shutdown()
                httpd_v6.server_close()


if __name__ == "__main__":
    main()
