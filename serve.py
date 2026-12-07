#!/usr/bin/env python3
"""地形3Dをブラウザで開くための、ローカル用の小さなサーバー。

python3 -m http.server と同じだが、次を足している。
- ブラウザが古いプログラムを使い回さないよう、毎回最新のファイルを読むように指示する
- 書き出した動画を少しずつ受け取り、このフォルダの video/ に保存する(ブラウザは決まったフォルダへ直接書けないため)
  書き出し中は 名前.mp4.part に書き足し、進み具合を 名前.mp4.job.json に残す(途中から再開できるように)。
  最後まで書けたら 名前.mp4 に名前を変える。

使い方: python3 serve.py [ポート番号(省略時 8000)]
ブラウザで http://localhost:8000/ を開く(localhost で開くと、地域のデータを保存できる)。
"""
import http.server
import json
import re
import sys
from functools import partial
from pathlib import Path
from urllib.parse import parse_qs, urlparse

DEFAULT_PORT = 8000
ROOT = Path(__file__).resolve().parent
VIDEO_DIR = ROOT / "video"
API_PREFIX = "/api/video/"                 # program/settings.js の EXPORT.SERVER_API と同じ
PART_SUFFIX, JOB_SUFFIX = ".part", ".job.json"
SAFE_NAME = re.compile(r"^[\w\-]+\.mp4$")  # 扱えるファイル名(フォルダの外へ書かせない)
CHUNK_BYTES = 1 << 20                      # 受け取るときに一度に読む量(1MB)
HTTP_OK, HTTP_BAD_REQUEST, HTTP_NOT_FOUND = 200, 400, 404


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    # ------------------------------------------------------------ 窓口
    def do_GET(self):
        url = urlparse(self.path)
        if url.path == API_PREFIX + "jobs":
            self._json(self._list_jobs())
            return
        super().do_GET()

    def do_POST(self):
        url = urlparse(self.path)
        action = url.path[len(API_PREFIX):] if url.path.startswith(API_PREFIX) else ""
        query = parse_qs(url.query)
        name = query.get("name", [""])[0]
        if not SAFE_NAME.match(name):
            self.send_error(HTTP_BAD_REQUEST, "bad file name")
            return
        VIDEO_DIR.mkdir(exist_ok=True)
        part, job, final = VIDEO_DIR / (name + PART_SUFFIX), VIDEO_DIR / (name + JOB_SUFFIX), VIDEO_DIR / name
        if action == "write":
            # offset の位置に書く。truncate=1 なら、先にその位置より後ろを捨てる(再開のとき)
            offset = int(query.get("offset", ["0"])[0])
            with open(part, "r+b" if part.exists() else "wb") as f:
                if query.get("truncate", ["0"])[0] == "1":
                    f.truncate(offset)
                f.seek(offset)
                self._copy_body(f)
            self._json({"ok": True})
        elif action == "job":
            tmp = job.with_suffix(".tmp")
            with open(tmp, "wb") as f:
                self._copy_body(f)
            tmp.replace(job)   # 書きかけの記録が残らないよう、書き終えてから置き換える
            self._json({"ok": True})
        elif action == "finish":
            if not part.exists():
                self.send_error(HTTP_NOT_FOUND, "no part file")
                return
            part.replace(final)
            job.unlink(missing_ok=True)
            self._json({"path": str(final)})
        elif action == "discard":
            part.unlink(missing_ok=True)
            job.unlink(missing_ok=True)
            self._json({"ok": True})
        else:
            self.send_error(HTTP_BAD_REQUEST, "unknown action")

    # ------------------------------------------------------------ 下請け
    def _copy_body(self, f):
        remaining = int(self.headers.get("Content-Length", 0))
        while remaining > 0:
            chunk = self.rfile.read(min(CHUNK_BYTES, remaining))
            if not chunk:
                break
            f.write(chunk)
            remaining -= len(chunk)

    def _list_jobs(self):
        if not VIDEO_DIR.exists():
            return []
        jobs = []
        for p in sorted(VIDEO_DIR.glob("*" + JOB_SUFFIX)):
            try:
                jobs.append(json.loads(p.read_text(encoding="utf-8")))
            except (OSError, ValueError):
                continue
        return jobs

    def _json(self, data):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(HTTP_OK)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main() -> None:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_PORT
    handler = partial(Handler, directory=str(ROOT))
    with http.server.ThreadingHTTPServer(("localhost", port), handler) as server:
        print(f"http://localhost:{port}/ を開いてください(書き出した動画は {VIDEO_DIR} に保存されます。止めるときは Ctrl+C)")
        server.serve_forever()


if __name__ == "__main__":
    main()
