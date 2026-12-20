#!/usr/bin/env python3
"""
六本豆 (Liubendou) v0.7.0 轻量零知识中继 & 秒级 SSE 推送服务
- 零第三方依赖（仅 Python 3 标准库 + SQLite WAL）
- 仅监听 127.0.0.1:18765，由 Nginx 反向代理暴露到 /liubendou/api/
- 零知识原则：服务端绝不接收或解密用户的私人暗号、聊天记录或灵魂快照，所有 /sync 与 /pager 字段均为不透明密文
"""

import hashlib
import hmac
import json
import os
import re
import sqlite3
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

HOST = os.environ.get("LBD_HOST", "127.0.0.1")
PORT = int(os.environ.get("LBD_PORT", "18765"))
DB_PATH = os.environ.get("LBD_DB_PATH", "/var/lib/liubendou-relay/relay.db")
ADMIN_TOKEN = os.environ.get("LBD_ADMIN_TOKEN", "")
MAX_SYNC_BYTES = 3 * 1024 * 1024
MAX_PAGER_BYTES = 16 * 1024

RE_MAILBOX = re.compile(r"^[0-9a-f]{16,64}$")
RE_CODE = re.compile(r"^[A-Z0-9]{8}$")
ALLOWED_CARD_KINDS = {"note", "snack_bomb", "jealous_stamp", "night_owl_badge"}

os.makedirs(os.path.dirname(DB_PATH) or ".", exist_ok=True)
DB_LOCK = threading.Lock()


def open_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False, timeout=15)
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS sync_blobs (
            mailbox_id TEXT PRIMARY KEY,
            device_id TEXT NOT NULL,
            blob TEXT NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS pager_msgs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            mailbox_id TEXT NOT NULL,
            direction TEXT NOT NULL,
            cipher TEXT NOT NULL,
            created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_pager_mb ON pager_msgs(mailbox_id, id);
        CREATE TABLE IF NOT EXISTS friend_cards (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            to_code TEXT NOT NULL,
            from_name TEXT NOT NULL,
            message TEXT NOT NULL,
            mood TEXT NOT NULL DEFAULT 'happy',
            card_kind TEXT NOT NULL DEFAULT 'note',
            stamp TEXT NOT NULL DEFAULT '',
            created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_friend_code ON friend_cards(to_code, id);
        """
    )
    # v0.13.0 幂等迁移 friend_cards：新增 card_kind 与 stamp（兼容旧库）
    for alter_sql in (
        "ALTER TABLE friend_cards ADD COLUMN card_kind TEXT NOT NULL DEFAULT 'note'",
        "ALTER TABLE friend_cards ADD COLUMN stamp TEXT NOT NULL DEFAULT ''",
    ):
        try:
            conn.execute(alter_sql)
        except sqlite3.OperationalError as exc:
            if "duplicate column" not in str(exc).lower():
                raise
    return conn


CONN = open_db()


class EventHub:
    def __init__(self) -> None:
        self._cond = threading.Condition()
        self._seq = 0
        # (seq, event_name, channel_tag_or_empty_for_global, data_json)
        self._events: list[tuple[int, str, str, str]] = []

    def publish(self, event_name: str, payload: dict, channel: str = "") -> int:
        data = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        with self._cond:
            self._seq += 1
            self._events.append((self._seq, event_name, channel, data))
            if len(self._events) > 160:
                self._events = self._events[-100:]
            self._cond.notify_all()
            return self._seq

    def wait_since(
        self, last_seq: int, channel: str = "", timeout: float = 25.0
    ) -> list[tuple[int, str, str]]:
        def _match(e: tuple[int, str, str, str]) -> bool:
            return e[0] > last_seq and (e[2] == "" or (channel != "" and e[2] == channel))

        with self._cond:
            items = [(e[0], e[1], e[3]) for e in self._events if _match(e)]
            if items:
                return items
            self._cond.wait(timeout=timeout)
            return [(e[0], e[1], e[3]) for e in self._events if _match(e)]

    @property
    def seq(self) -> int:
        with self._cond:
            return self._seq


HUB = EventHub()
SSE_SEM = threading.BoundedSemaphore(256)


def mailbox_sse_channel(mb: str) -> str:
    return hashlib.sha256(f"lbd-sse-chan-v2:{mb}".encode("utf-8")).hexdigest()[:32]


# 简单滑动窗口 IP 限流（防滥用 + 定期回收过期桶防内存增长）
RATE_LOCK = threading.Lock()
RATE_BUCKETS: dict[str, list[float]] = {}
LAST_SWEEP: float = 0.0


def allow_rate(ip: str, limit: int = 120, window: float = 60.0) -> bool:
    global LAST_SWEEP
    now = time.monotonic()
    with RATE_LOCK:
        if now - LAST_SWEEP > 120.0 or len(RATE_BUCKETS) > 4096:
            LAST_SWEEP = now
            stale = [k for k, v in RATE_BUCKETS.items() if not v or now - v[-1] >= window]
            for k in stale:
                RATE_BUCKETS.pop(k, None)
        arr = [t for t in RATE_BUCKETS.get(ip, []) if now - t < window]
        if len(arr) >= limit:
            RATE_BUCKETS[ip] = arr
            return False
        arr.append(now)
        RATE_BUCKETS[ip] = arr
        return True


def read_admin_token() -> str:
    if ADMIN_TOKEN:
        return ADMIN_TOKEN.strip()
    token_file = "/etc/liubendou/admin.token"
    if os.path.exists(token_file):
        try:
            return open(token_file, "r", encoding="utf-8").read().strip()
        except OSError:
            return ""
    return ""


class RelayHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 20

    def log_message(self, fmt: str, *args) -> None:
        return

    def _client_ip(self) -> str:
        # 仅当请求来自本机反向代理 (127.0.0.1/::1) 时才信任 X-Real-IP，杜绝伪造 X-Forwarded-For 绕过限流
        peer = self.client_address[0]
        if peer in ("127.0.0.1", "::1"):
            real_ip = (self.headers.get("X-Real-IP") or "").strip()
            if real_ip:
                return real_ip
        return peer

    def _send_json(self, code: int, obj: dict) -> None:
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Admin-Token")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self, max_bytes: int) -> dict | None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return None
        if length <= 0 or length > max_bytes:
            return None
        raw = self.rfile.read(length)
        try:
            val = json.loads(raw.decode("utf-8"))
            return val if isinstance(val, dict) else None
        except Exception:
            return None

    def do_OPTIONS(self) -> None:
        self._send_json(200, {"ok": True})

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        if path == "/api/health":
            self._send_json(200, {"ok": True, "service": "liubendou-relay", "version": "0.13.0"})
            return

        if not allow_rate(self._client_ip(), 180, 60.0):
            self._send_json(429, {"error": "rate_limited"})
            return

        if path == "/api/events":
            chan = str(qs.get("ch", [""])[0]).strip()
            if chan and not RE_MAILBOX.match(chan):
                self._send_json(400, {"error": "invalid_channel"})
                return
            self._handle_sse(chan)
            return

        if path.startswith("/api/sync/"):
            mb = path[len("/api/sync/"):]
            if not RE_MAILBOX.match(mb):
                self._send_json(400, {"error": "invalid_mailbox"})
                return
            with DB_LOCK:
                row = CONN.execute(
                    "SELECT device_id, blob, updated_at FROM sync_blobs WHERE mailbox_id = ?",
                    (mb,),
                ).fetchone()
            if not row:
                self._send_json(200, {"exists": False, "blob": "", "updated_at": 0})
            else:
                self._send_json(200, {"exists": True, "device_id": row[0], "blob": row[1], "updated_at": row[2]})
            return

        if path.startswith("/api/pager/"):
            mb = path[len("/api/pager/"):]
            if not RE_MAILBOX.match(mb):
                self._send_json(400, {"error": "invalid_mailbox"})
                return
            try:
                after = int(qs.get("after", ["0"])[0])
            except ValueError:
                after = 0
            with DB_LOCK:
                rows = CONN.execute(
                    "SELECT id, direction, cipher, created_at FROM pager_msgs WHERE mailbox_id = ? AND id > ? ORDER BY id ASC LIMIT 80",
                    (mb, after),
                ).fetchall()
            items = [{"id": r[0], "direction": r[1], "cipher": r[2], "ts": r[3]} for r in rows]
            self._send_json(200, {"items": items})
            return

        if path.startswith("/api/friend/inbox/"):
            code = path[len("/api/friend/inbox/"):].upper()
            if not RE_CODE.match(code):
                self._send_json(400, {"error": "invalid_code"})
                return
            try:
                after = int(qs.get("after", ["0"])[0])
            except ValueError:
                after = 0
            cutoff = int(time.time()) - 7 * 86400
            with DB_LOCK:
                CONN.execute("DELETE FROM friend_cards WHERE created_at < ?", (cutoff,))
                rows = CONN.execute(
                    "SELECT id, from_name, message, mood, card_kind, stamp, created_at FROM friend_cards WHERE to_code = ? AND id > ? ORDER BY id ASC LIMIT 30",
                    (code, after),
                ).fetchall()
            items = [
                {
                    "id": r[0],
                    "from_name": r[1],
                    "message": r[2],
                    "mood": r[3],
                    "card_kind": r[4] or "note",
                    "stamp": r[5] or "",
                    "ts": r[6],
                }
                for r in rows
            ]
            self._send_json(200, {"items": items})
            return

        self._send_json(404, {"error": "not_found"})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/admin/broadcast-update":
            if self.client_address[0] not in ("127.0.0.1", "::1"):
                self._send_json(403, {"error": "loopback_only"})
                return
            expected = read_admin_token()
            got = (self.headers.get("X-Admin-Token") or "").strip()
            if not expected or not hmac.compare_digest(got.encode("utf-8"), expected.encode("utf-8")):
                self._send_json(403, {"error": "invalid_token"})
                return
            data = self._read_json(4096) or {}
            ver = str(data.get("version", "")).strip()[:24]
            seq = HUB.publish("update", {"type": "update", "version": ver, "ts": int(time.time())})
            self._send_json(200, {"ok": True, "seq": seq, "version": ver})
            return

        if not allow_rate(self._client_ip(), 90, 60.0):
            self._send_json(429, {"error": "rate_limited"})
            return

        if path.startswith("/api/sync/"):
            mb = path[len("/api/sync/"):]
            if not RE_MAILBOX.match(mb):
                self._send_json(400, {"error": "invalid_mailbox"})
                return
            data = self._read_json(MAX_SYNC_BYTES)
            if not data or not isinstance(data.get("blob"), str) or not data["blob"]:
                self._send_json(400, {"error": "invalid_payload"})
                return
            dev = str(data.get("device_id", ""))[:64]
            now = int(time.time())
            stale_cutoff = now - 60 * 86400
            with DB_LOCK:
                CONN.execute("DELETE FROM sync_blobs WHERE updated_at < ?", (stale_cutoff,))
                CONN.execute(
                    """
                    INSERT INTO sync_blobs (mailbox_id, device_id, blob, updated_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(mailbox_id) DO UPDATE SET
                        device_id = excluded.device_id,
                        blob = excluded.blob,
                        updated_at = excluded.updated_at
                    """,
                    (mb, dev, data["blob"], now),
                )
                CONN.commit()
            HUB.publish("mailbox", {"type": "sync"}, channel=mailbox_sse_channel(mb))
            self._send_json(200, {"ok": True, "updated_at": now})
            return

        if path.startswith("/api/pager/"):
            rest = path[len("/api/pager/"):]
            direction = None
            mb = ""
            if rest.endswith("/send"):
                direction = "phone"
                mb = rest[:-5]
            elif rest.endswith("/reply"):
                direction = "pc"
                mb = rest[:-6]
            if not direction or not RE_MAILBOX.match(mb):
                self._send_json(400, {"error": "invalid_mailbox"})
                return
            data = self._read_json(MAX_PAGER_BYTES)
            if not data or not isinstance(data.get("cipher"), str) or not data["cipher"]:
                self._send_json(400, {"error": "invalid_cipher"})
                return
            now = int(time.time())
            with DB_LOCK:
                cur = CONN.execute(
                    "INSERT INTO pager_msgs (mailbox_id, direction, cipher, created_at) VALUES (?, ?, ?, ?)",
                    (mb, direction, data["cipher"], now),
                )
                msg_id = cur.lastrowid
                # 每个信箱仅保留最近 200 条密文
                CONN.execute(
                    """
                    DELETE FROM pager_msgs WHERE mailbox_id = ? AND id NOT IN (
                        SELECT id FROM pager_msgs WHERE mailbox_id = ? ORDER BY id DESC LIMIT 200
                    )
                    """,
                    (mb, mb),
                )
                CONN.commit()
            HUB.publish("mailbox", {"type": "pager", "dir": direction, "id": msg_id}, channel=mailbox_sse_channel(mb))
            self._send_json(200, {"ok": True, "id": msg_id})
            return

        if path == "/api/friend/send":
            data = self._read_json(2048)
            if not data:
                self._send_json(400, {"error": "invalid_payload"})
                return
            code = str(data.get("to_code", "")).strip().upper()
            from_name = str(data.get("from_name", "隔壁小狗")).strip()[:24]
            message = str(data.get("message", "")).strip()[:100]
            mood = str(data.get("mood", "happy")).strip()[:16]
            raw_kind = str(data.get("card_kind", "note")).strip()
            card_kind = raw_kind if raw_kind in ALLOWED_CARD_KINDS else "note"
            stamp = str(data.get("stamp", "")).strip()[:12]
            if not RE_CODE.match(code) or not message:
                self._send_json(400, {"error": "invalid_fields"})
                return
            now = int(time.time())
            cutoff = now - 7 * 86400
            with DB_LOCK:
                CONN.execute("DELETE FROM friend_cards WHERE created_at < ?", (cutoff,))
                cur = CONN.execute(
                    "INSERT INTO friend_cards (to_code, from_name, message, mood, card_kind, stamp, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (code, from_name, message, mood, card_kind, stamp, now),
                )
                cid = cur.lastrowid
                CONN.commit()
            self._send_json(200, {"ok": True, "id": cid})
            return

        self._send_json(404, {"error": "not_found"})

    def _handle_sse(self, channel: str = "") -> None:
        if not SSE_SEM.acquire(blocking=False):
            self._send_json(503, {"error": "sse_busy"})
            return
        try:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache, no-store")
            self.send_header("Connection", "keep-alive")
            self.send_header("X-Accel-Buffering", "no")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()

            last_seq = HUB.seq
            self.wfile.write(b": connected\n\n")
            self.wfile.flush()
            while True:
                events = HUB.wait_since(last_seq, channel=channel, timeout=25.0)
                if not events:
                    self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
                    continue
                for seq, ev_name, data in events:
                    last_seq = seq
                    chunk = f"id: {seq}\nevent: {ev_name}\ndata: {data}\n\n".encode("utf-8")
                    self.wfile.write(chunk)
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            return
        finally:
            SSE_SEM.release()


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), RelayHandler)
    server.daemon_threads = True
    print(f"[liubendou-relay] listening on http://{HOST}:{PORT} (db={DB_PATH})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
