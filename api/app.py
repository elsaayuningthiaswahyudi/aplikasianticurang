"""Vercel Python Serverless Function untuk seluruh endpoint /api/* pada Aplikasi Anti-Curang."""
import http.server
import json
import os
import sys

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from api._core import handle_api_get, handle_api_post, resolve_route  # noqa: E402


class handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        try:
            super().log_message(format, *args)
        except OSError:
            pass

    def _send_json(self, code, payload, extra_headers=None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _send_js(self, code, raw_bytes):
        self.send_response(code)
        self.send_header("Content-Type", "application/javascript; charset=utf-8")
        self.send_header("Content-Length", str(len(raw_bytes)))
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.end_headers()
        self.wfile.write(raw_bytes)

    def _read_json_body(self):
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
        route, qs = resolve_route(self.path)
        if route is None:
            self._send_json(404, {"error": "Endpoint tidak ditemukan"})
            return
        try:
            code, payload, extra_headers = handle_api_get(route, qs, self.headers)
        except Exception as exc:
            self._send_json(500, {"error": f"Kesalahan server: {exc}"})
            return
        if extra_headers and extra_headers[0][0] == "__raw_js__":
            self._send_js(code, payload)
            return
        self._send_json(code, payload, extra_headers)

    def do_POST(self):
        route, _ = resolve_route(self.path)
        if route is None:
            self._send_json(404, {"error": "Endpoint tidak ditemukan"})
            return
        body = self._read_json_body()
        try:
            code, payload, extra_headers = handle_api_post(route, self.headers, body)
        except Exception as exc:
            self._send_json(500, {"error": f"Kesalahan server: {exc}"})
            return
        self._send_json(code, payload, extra_headers)
