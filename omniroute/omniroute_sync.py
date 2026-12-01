#!/usr/bin/env python3
"""OmniRoute /app/data <-> Hugging Face private dataset sync.

Modes:
  restore    download dataset snapshot into /app/data (or start fresh)
  loop       restore-retry watchdog + periodic push every SYNC_INTERVAL seconds
  push-once  single push attempt (used on SIGTERM)
"""
import hashlib
import os
import shutil
import sqlite3
import sys
import time
from pathlib import Path

DATA = Path(os.environ.get("DATA_DIR", "/app/data"))
REPO = os.environ.get("SYNC_REPO", "").strip()
TOKEN = os.environ.get("HF_TOKEN", "").strip()
INTERVAL = int(os.environ.get("SYNC_INTERVAL", "300"))

STAGE = Path("/tmp/omniroute-stage")
STATE = Path("/tmp/omniroute.sync.state")
LAST = Path("/tmp/omniroute.sync.hash")

SQLITE_EXT = {".db", ".sqlite", ".sqlite3", ".db3"}
SKIP_PARTS = {".cache", ".locks", ".git", "logs", "node_modules"}
SKIP_SUFFIXES = ("-wal", "-shm", "-journal", ".lock", ".locks", ".tmp", ".log")


def log(msg):
    print("[sync] " + msg, flush=True)


def api():
    from huggingface_hub import HfApi

    return HfApi(token=TOKEN)


def skip_file(rel: Path) -> bool:
    if any(part in SKIP_PARTS for part in rel.parts):
        return True
    return rel.name.lower().endswith(SKIP_SUFFIXES)


def walk_files():
    if not DATA.exists():
        return []
    out = []
    for p in DATA.rglob("*"):
        if p.is_file() and not skip_file(p.relative_to(DATA)):
            out.append(p)
    return out


def read_state() -> str:
    try:
        return STATE.read_text().strip()
    except OSError:
        return "failed"


def set_state(value: str) -> None:
    try:
        STATE.write_text(value)
    except OSError:
        pass


def hash_data() -> str:
    h = hashlib.sha256()
    files = sorted(walk_files(), key=lambda p: str(p.relative_to(DATA)))
    for p in files:
        rel = str(p.relative_to(DATA)).replace("\\", "/")
        st = p.stat()
        if p.suffix.lower() in SQLITE_EXT:
            # Live SQLite bytes are racy (WAL/checkpoint), use size+mtime instead.
            h.update(("%s|%d|%d\n" % (rel, st.st_size, st.st_mtime_ns)).encode())
        else:
            h.update(("%s|" % rel).encode())
            with open(p, "rb") as f:
                for chunk in iter(lambda: f.read(1 << 20), b""):
                    h.update(chunk)
    return h.hexdigest()


def copy_sqlite(src: Path, dst: Path) -> bool:
    try:
        con = sqlite3.connect(str(src), timeout=30)
        try:
            out = sqlite3.connect(str(dst))
            try:
                con.backup(out)
            finally:
                out.close()
        finally:
            con.close()
        return True
    except Exception as exc:  # noqa: BLE001
        log("push: sqlite copy skipped (%s: %s)" % (src.name, type(exc).__name__))
        return False


def build_stage() -> int:
    shutil.rmtree(STAGE, ignore_errors=True)
    STAGE.mkdir(parents=True, exist_ok=True)
    n = 0
    for src in walk_files():
        rel = src.relative_to(DATA)
        dst = STAGE / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        if src.suffix.lower() in SQLITE_EXT:
            if not copy_sqlite(src, dst):
                continue
        else:
            shutil.copy2(src, dst)
        n += 1
    return n


def restore() -> bool:
    if not REPO:
        log("restore: empty, starting fresh (SYNC_REPO unset)")
        set_state("empty")
        return True
    try:
        remote = api().list_repo_files(REPO, repo_type="dataset")
    except Exception as exc:  # noqa: BLE001
        log("restore: repo listing failed (%s), starting fresh, will retry" % type(exc).__name__)
        set_state("failed")
        return False
    if not remote:
        log("restore: empty, starting fresh")
        set_state("empty")
        return True
    try:
        from huggingface_hub import snapshot_download

        snapshot_download(
            repo_id=REPO,
            repo_type="dataset",
            local_dir=str(DATA),
            token=TOKEN,
            max_workers=4,
        )
        n = len(walk_files())
        log("restore: ok (%d files)" % n)
        set_state("ok")
        LAST.write_text(hash_data())
        return True
    except Exception as exc:  # noqa: BLE001
        log("restore: failed (%s), starting fresh, will retry" % type(exc).__name__)
        set_state("failed")
        return False


def push_once() -> None:
    if not REPO:
        log("push: skipped (SYNC_REPO unset)")
        return
    state = read_state()
    if state == "failed":
        log("push: skipped (restore not confirmed)")
        return
    files = walk_files()
    if not files:
        log("push: skipped (no data yet)")
        return
    if state == "empty" and not any(p.suffix.lower() in SQLITE_EXT for p in files):
        log("push: skipped (no data yet)")
        return
    current = hash_data()
    try:
        if LAST.read_text().strip() == current:
            log("push: no change")
            return
    except OSError:
        pass
    n = build_stage()
    if n == 0:
        log("push: skipped (nothing to upload)")
        return
    from huggingface_hub import CommitOperationAdd, CommitOperationDelete

    try:
        remote = set(api().list_repo_files(REPO, repo_type="dataset"))
    except Exception as exc:  # noqa: BLE001
        log("push: failed (%s)" % type(exc).__name__)
        return
    local = {
        str(p.relative_to(STAGE)).replace("\\", "/")
        for p in STAGE.rglob("*")
        if p.is_file()
    }
    ops = [
        CommitOperationAdd(path_in_repo=rel, path_or_fileobj=str(STAGE / rel))
        for rel in sorted(local)
    ]
    for rel in sorted(remote):
        if rel not in local and rel not in (".gitattributes", "README.md"):
            ops.append(CommitOperationDelete(path_in_repo=rel))
    try:
        api().create_commit(
            repo_id=REPO,
            repo_type="dataset",
            operations=ops,
            commit_message="omniroute data sync "
            + time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        )
    except Exception as exc:  # noqa: BLE001
        log("push: failed (%s)" % type(exc).__name__)
        return
    LAST.write_text(current)
    log("push: changed (%d files)" % len(local))


def loop() -> None:
    while True:
        if read_state() == "failed":
            log("push: restore retry in 60s")
            time.sleep(60)
            restore()
            continue
        push_once()
        time.sleep(INTERVAL)


def main() -> int:
    mode = sys.argv[1] if len(sys.argv) > 1 else "loop"
    DATA.mkdir(parents=True, exist_ok=True)
    if mode == "restore":
        restore()
    elif mode == "push-once":
        push_once()
    elif mode == "loop":
        loop()
    else:
        print("usage: omniroute_sync.py [restore|loop|push-once]", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
