"""Tauri가 실행하는 로컬 데이터 엔진. stdin이 닫히면 예약 실행기도 종료한다."""
from __future__ import annotations

import json
import os
import socket
import sys
import threading
import time
from pathlib import Path

LOCAL = Path(os.environ["LOCALAPPDATA"]) if os.name == "nt" else Path.home() / "Library/Application Support"
HOME = Path(os.environ.setdefault("DATAMATES_HOME", str(LOCAL / "DataMates")))
# 화면이 기억하는 것(접은 메뉴 등)은 주소에 묶인다. 켤 때마다 포트가 바뀌면 매번 잊는다.
PORT = 47615


def _listen() -> socket.socket:
    """듣기까지 마친 소켓. 포트 번호만 골라 두면 서버가 쓰기 전에 다른 프로그램이 가져갈 수 있다."""
    for p in (PORT, 0):
        s = socket.socket()
        s.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE if os.name == "nt" else socket.SO_REUSEADDR, 1)
        try:
            s.bind(("127.0.0.1", p))
            s.listen(128)
            return s
        except OSError:
            s.close()
    raise RuntimeError("쓸 수 있는 포트가 없습니다.")


def _serve(sock: socket.socket) -> None:
    import uvicorn
    from datamates.app.main import app
    server = uvicorn.Server(uvicorn.Config(app, log_level="warning", access_log=False))
    server.install_signal_handlers = lambda: None      # 메인 스레드는 제어 파이프를 읽는다
    thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, name="server", daemon=True)
    thread.start()
    while not server.started:
        if not thread.is_alive():
            raise RuntimeError("서버가 켜지지 않았습니다.")
        time.sleep(0.05)


def main() -> None:
    # stdout은 앱 전용 JSON Lines 채널이다. dbt 등에서 출력하는 글은 로그로 보낸다.
    out = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
    os.dup2(2, 1)
    guard = threading.Lock()

    def send(**message) -> None:
        with guard:
            out.write(json.dumps(message, ensure_ascii=False) + "\n")

    HOME.mkdir(parents=True, exist_ok=True)
    lock = (HOME / "app.lock").open("a+b")
    try:
        if os.name == "nt":
            import msvcrt
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except (BlockingIOError, PermissionError):
        send(error="이 데이터 폴더를 사용하는 앱이 이미 열려 있습니다. 기존 앱을 종료하고 다시 시도하세요.")
        return

    from desktop.setup_home import prepare
    from datamates.app import runner, state
    from datamates.app.config import DAG_PREFIX

    def notify(name: str, ok: bool, dag_id: str) -> None:
        if not ok and (runner._job(dag_id) or {}).get("notify", True):
            send(failure=name)

    def status() -> None:
        info = runner.glance()
        for key in ("last", "next"):
            if info[key]:
                info[key]["time"] = time.strftime("%m/%d %H:%M", time.localtime(info[key]["at"]))
                info[key]["id"] = info[key]["dag_id"].removeprefix(DAG_PREFIX)
        send(status=info)

    prepare()
    sock = _listen()
    runner.LISTENERS.append(notify)
    _serve(sock)
    send(port=sock.getsockname()[1])
    try:
        for command in sys.stdin:
            action = command.strip()
            if action == "stop":
                break
            try:
                if action == "checkQuit":
                    send(busy=runner.busy())
                elif action in ("pause", "resume", "status"):
                    if action != "status":
                        runner.hold_all(action == "pause")
                        state.invalidate()
                    status()
            except Exception:
                import traceback
                traceback.print_exc()
                if action == "checkQuit":
                    send(busy=True)
    finally:
        runner.stop()
        sys.stderr.flush()
        # 백그라운드 스레드와 DuckDB의 인터프리터 종료 순서 충돌을 피한다.
        os._exit(0)


if __name__ == "__main__":
    main()
