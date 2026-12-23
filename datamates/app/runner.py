"""실행기 — 파이프라인과 수집을 이 앱 안에서 돌린다. 예약·순서·재시도·로그를 맡는다.

실행 하나가 스레드 하나다. dbt 는 파이프라인마다 한 번만 띄우고, dbt 가 흘려보내는
JSON 로그로 모델별 상태를 따라간다 — 모델마다 새로 띄우면 기동 시간(수 초)이 모델 수만큼 든다.

  예약        _tick 이 20초마다 본다. 컴퓨터가 꺼져 있어 놓친 예약은 켜진 뒤 **마지막 것 한 번만** 돈다.
  겹침        같은 작업의 실행은 줄을 선다(_job_lock). 창고에 쓰는 일은 전체에서 하나씩이다(warehouse.WRITE).
  재시도      실패한 모델과 그 뒤만 다시 돌린다.
  이어 실행   파이프라인 성공 → 그것을 선행으로 둔 파이프라인. 갱신된 데이터 → 그것을 감시하는 파이프라인.

  데이터셋    기록과 예약은 데이터셋마다 따로다(config.tenant). 예약을 살피는 스레드 하나가 전부를 돈다.

함수 이름과 답의 모양은 예전 Airflow 클라이언트를 따른다(dag_id = datamates_<파이프라인·수집 id>).
"""

from __future__ import annotations

import contextvars
import json
import logging
import shutil
import subprocess
import threading
import time
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Callable
from zoneinfo import ZoneInfo

from . import config, daggen, graph, manifest, runlog, store, warehouse
from .config import DAG_PREFIX, DBT_CMD, TIMEZONE, dbt_env

logger = logging.getLogger(__name__)

TZ = ZoneInfo(TIMEZONE)
TICK = 20.0
RETRY_WAIT = 60.0
# 수집에서 남은 구간을 이어 부르는 최대 횟수. 무한 반복을 막는 안전장치다.
MAX_ROUNDS = 40
ACTIVE = ("queued", "running")

# 실행이 끝날 때 부른다: fn(이름, 성공 여부, dag_id). 맥 앱이 알림을 띄우는 자리다.
LISTENERS: list[Callable[[str, bool, str], None]] = []

_job_lock: dict[str, threading.Lock] = defaultdict(threading.Lock)
_procs: set[subprocess.Popen] = set()
_stop = threading.Event()


class RunnerError(RuntimeError):
    def __init__(self, message: str, status: int = 0):
        super().__init__(message)
        self.status = status


# ---------------------------------------------------------------- 예약 시각

def _match(cron: str, t: datetime) -> bool:
    m, h, _d, _mo, dow = cron.split()
    return (m == "*" or int(m) == t.minute) and (h == "*" or int(h) == t.hour) \
        and (dow == "*" or int(dow) % 7 == t.isoweekday() % 7)


def slot(cron: str, now: float, step: int) -> float:
    """now 이전(step=-1, now 포함) 또는 이후(step=1)의 가장 가까운 예약 시각.

    화면의 일정은 여섯 가지(daggen.FREQ_CRON)이고 전부 «분 고정» 이라 한 시간씩 건너뛰며 찾는다."""
    t = datetime.fromtimestamp(now, TZ).replace(second=0, microsecond=0, minute=int(cron.split()[0]))
    if step < 0 and t.timestamp() > now or step > 0 and t.timestamp() <= now:
        t += timedelta(hours=step)
    while not _match(cron, t):
        t += timedelta(hours=step)
    return t.timestamp()


def _jobs() -> list[dict[str, Any]]:
    return store.pipelines() + [j for j in store.ingest_jobs() if j["kind"] == "api"]


def _job(dag_id: str) -> dict[str, Any] | None:
    jid = dag_id.removeprefix(DAG_PREFIX)
    return store.pipeline_get(jid) or store.ingest_get(jid)


def _cron(job: dict[str, Any]) -> str | None:
    return daggen.FREQ_CRON.get(job.get("freq") or "") if (job.get("trigger_type") or "schedule") == "schedule" else None


def register(dag_id: str) -> None:
    """정의를 저장할 때마다 부른다. 지금을 기준으로 다시 잡아서, 바꾸기 전 시각의 예약이 뒤늦게 돌지 않게 한다."""
    with store.db() as conn:
        conn.execute("INSERT INTO job_state (job_id, last_slot) VALUES (?, ?) "
                     "ON CONFLICT(job_id) DO UPDATE SET last_slot = excluded.last_slot", (dag_id, time.time()))


def _state(dag_id: str) -> dict[str, Any]:
    with store.db() as conn:
        conn.execute("INSERT INTO job_state (job_id, last_slot) VALUES (?, ?) ON CONFLICT DO NOTHING", (dag_id, time.time()))
        return conn.execute("SELECT * FROM job_state WHERE job_id = ?", (dag_id,)).fetchone()


def _tick(now: float) -> None:
    for job in _jobs():
        dag_id = daggen.dag_id_of(job["id"])
        st, cron = _state(dag_id), _cron(job)
        if not cron:
            continue
        due = slot(cron, now, -1)
        if due <= st["last_slot"]:
            continue
        with store.db() as conn:
            conn.execute("UPDATE job_state SET last_slot = ? WHERE job_id = ?", (due, dag_id))
        # 꺼 둔 동안 지나간 예약은 돌리지 않는다. 이미 도는 중이면 겹쳐 세우지 않는다.
        if not st["paused"] and not any(r["state"] in ACTIVE for r in dag_runs(dag_id, 1)):
            trigger(dag_id, kind="scheduled")


def _loop() -> None:
    while not _stop.wait(TICK):
        for cat in config.tenants():
            try:
                with config.use(cat):
                    _tick(time.time())
            except Exception:      # noqa: BLE001 — 한 번 실패했다고 예약이 영영 멈추면 안 된다
                logger.exception("예약 확인 실패: %s", cat)


def start() -> None:
    """서버가 뜰 때 한 번."""
    for cat in config.tenants():
        with config.use(cat):
            _close_stale()
    _stop.clear()
    threading.Thread(target=_loop, name="scheduler", daemon=True).start()


def _close_stale() -> None:
    """지난번에 끝을 못 본 실행은 실패로 닫는다 — 이어서 돌릴 수 없다."""
    now = time.time()
    with store.db() as conn:
        stale = [r["run_id"] for r in conn.execute("SELECT run_id FROM job_run WHERE state IN ('queued', 'running')")]
        conn.execute("UPDATE job_run SET state = 'failed', end_at = ? WHERE state IN ('queued', 'running')", (now,))
        conn.execute("UPDATE job_task SET state = 'failed', end_at = ? WHERE state IN ('queued', 'running', 'up_for_retry')", (now,))
    for run_id in stale:
        _log(run_id, None, "앱이 종료되어 실행이 중단되었습니다.")


def stop() -> None:
    """앱이 끝날 때. 돌고 있는 dbt 를 남겨 두지 않는다."""
    _stop.set()
    for p in list(_procs):
        p.terminate()


def _each(fn: Callable[[], Any]) -> list[tuple[str, Any]]:
    """데이터셋마다 한 번씩 부른다. [(카탈로그, 답)]"""
    out = []
    for cat in config.tenants():
        with config.use(cat):
            out.append((cat, fn()))
    return out


def busy() -> bool:
    """어느 데이터셋이든 도는 실행이 있는가."""
    return any(ids for _, ids in _each(_active_ids))


# ---------------------------------------------------------------- 조회

def dag_get(dag_id: str) -> dict[str, Any] | None:
    job = _job(dag_id)
    if not job:
        return None
    st, cron = _state(dag_id), _cron(job)
    return {"dag_id": dag_id, "is_paused": bool(st["paused"]),
            "next_dagrun_run_after": store.iso(slot(cron, time.time(), 1)) if cron else None}


def dag_set_paused(dag_id: str, paused: bool) -> dict[str, Any]:
    """예약만 끄고 켠다. 수동 실행은 그대로 되고, 돌고 있는 실행도 멈추지 않는다."""
    register(dag_id)
    with store.db() as conn:
        conn.execute("UPDATE job_state SET paused = ? WHERE job_id = ?", (int(paused), dag_id))
    return {"is_paused": paused}


def _auto_ids() -> list[str]:
    """사람이 누르지 않아도 도는 작업. 예약뿐 아니라 선행 완료·데이터 갱신으로 깨는 것도 든다."""
    return [daggen.dag_id_of(j["id"]) for j in _jobs() if (j.get("trigger_type") or "schedule") != "manual"]


def hold_all(on: bool) -> None:
    """모든 데이터셋의 예약을 한꺼번에 멈추거나 되돌린다. 한꺼번에 멈춘 것은 2 로 적어, 따로 꺼 둔 것(1)은 되돌릴 때
    건드리지 않는다."""
    _each(lambda: _hold(on))


def _hold(on: bool) -> None:
    ids = [i for i in _auto_ids() if not _state(i)["paused"]] if on else []
    with store.db() as conn:
        for i in ids:
            conn.execute("UPDATE job_state SET paused = 2 WHERE job_id = ?", (i,))
        if not on:      # 멈춘 동안 지나간 예약이 되돌리자마자 돌지 않게 지금부터 다시 센다
            conn.execute("UPDATE job_state SET paused = 0, last_slot = ? WHERE paused = 2", (time.time(),))


def glance() -> dict[str, Any]:
    """메뉴 막대가 보여 줄 것 — 모든 데이터셋에서 도는 작업, 마지막 실행, 가장 가까운 예약, 한꺼번에 멈췄는지."""
    got = _each(_glance)
    lasts = [{**g["last"], "catalog": c} for c, g in got if g["last"]]
    nexts = [{**g["next"], "catalog": c} for c, g in got if g["next"]]
    return {"running": [n for _, g in got for n in g["running"]],
            "last": max(lasts, key=lambda x: x["at"], default=None), "next": min(nexts, key=lambda x: x["at"], default=None),
            "held": any(g["held"] for _, g in got), "can_hold": any(g["can_hold"] for _, g in got)}


def _glance() -> dict[str, Any]:
    now = time.time()
    with store.db() as conn:
        runs = conn.execute("SELECT * FROM job_run ORDER BY queued_at DESC LIMIT 50").fetchall()
        held = bool(conn.execute("SELECT 1 FROM job_state WHERE paused = 2 LIMIT 1").fetchone())
    name = lambda dag_id: (_job(dag_id) or {}).get("name") or dag_id.removeprefix(DAG_PREFIX)      # noqa: E731
    live = [i for i in _auto_ids() if not _state(i)["paused"]]
    crons = [(slot(c, now, 1), i) for i in live if (c := _cron(_job(i)))]
    last = next((r for r in runs if r["state"] not in ACTIVE), None)
    return {
        "running": [name(r["job_id"]) for r in runs if r["state"] in ACTIVE],
        "last": last and {"dag_id": last["job_id"], "name": name(last["job_id"]), "ok": last["state"] == "success",
                          "at": last["start_at"] or last["queued_at"],
                          "took": last["end_at"] - last["start_at"] if last["end_at"] and last["start_at"] else None},
        "next": (lambda n: {"at": n[0], "dag_id": n[1], "name": name(n[1])})(min(crons)) if crons else None,
        "held": held, "can_hold": bool(live),
    }


def dag_delete(dag_id: str) -> None:
    with store.db() as conn:
        runs = [r["run_id"] for r in conn.execute("SELECT run_id FROM job_run WHERE job_id = ?", (dag_id,))]
        conn.execute("DELETE FROM job_run WHERE job_id = ?", (dag_id,))
        conn.execute("DELETE FROM job_state WHERE job_id = ?", (dag_id,))
    for run_id in runs:
        shutil.rmtree(config.LOGS_DIR / daggen.safe_run_id(run_id), ignore_errors=True)
        shutil.rmtree(daggen.run_results_dir("", run_id), ignore_errors=True)


def _run_view(r: dict[str, Any]) -> dict[str, Any]:
    return {"dag_run_id": r["run_id"], "state": r["state"], "run_type": r["kind"],
            "queued_at": store.iso(r["queued_at"]), "start_date": store.iso(r["start_at"]), "end_date": store.iso(r["end_at"])}


def dag_runs(dag_id: str, limit: int = 20) -> list[dict[str, Any]]:
    with store.db() as conn:
        return [_run_view(r) for r in conn.execute(
            "SELECT * FROM job_run WHERE job_id = ? ORDER BY queued_at DESC LIMIT ?", (dag_id, int(limit)))]


def dag_run(dag_id: str, run_id: str) -> dict[str, Any]:
    with store.db() as conn:
        r = conn.execute("SELECT * FROM job_run WHERE job_id = ? AND run_id = ?", (dag_id, run_id)).fetchone()
    if not r:
        raise RunnerError("실행 기록을 찾지 못했습니다.", 404)
    return _run_view(r)


def task_instances(dag_id: str, run_id: str) -> list[dict[str, Any]]:
    with store.db() as conn:
        return [{"task_id": t["task_id"], "state": t["state"], "try_number": t["try_number"],
                 "start_date": store.iso(t["start_at"]), "end_date": store.iso(t["end_at"]),
                 "duration": round(t["end_at"] - t["start_at"], 2) if t["end_at"] and t["start_at"] else None}
                for t in conn.execute("SELECT * FROM job_task WHERE run_id = ?", (run_id,))]


def _log_path(run_id: str, task_id: str | None, attempt: int = 1) -> Path:
    base = config.LOGS_DIR / daggen.safe_run_id(run_id)
    return base / "run.log" if task_id is None else base / task_id / f"{attempt}.log"


def _log(run_id: str, task_id: str | None, text: str, attempt: int = 1) -> None:
    p = _log_path(run_id, task_id, attempt)
    p.parent.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(TZ).strftime("%H:%M:%S")
    with p.open("a", encoding="utf-8") as f:
        f.writelines(f"{stamp}  {line}\n" for line in text.rstrip().splitlines())


def task_log(dag_id: str, run_id: str, task_id: str, try_number: int = 1) -> str:
    """태스크의 로그. 시작도 못 한 태스크는 실행 전체의 로그를 준다 — 원인이 거기 있다."""
    for p in (_log_path(run_id, task_id, try_number), _log_path(run_id, None)):
        if p.exists():
            return p.read_text(encoding="utf-8")
    return "기록된 로그가 없습니다."


# ---------------------------------------------------------------- 실행

def _set_run(run_id: str, **kv: Any) -> None:
    with store.db() as conn:
        conn.execute(f"UPDATE job_run SET {', '.join(f'{k} = ?' for k in kv)} WHERE run_id = ?", (*kv.values(), run_id))


def _set_task(run_id: str, task_id: str, state: str, attempt: int = 1) -> None:
    now = time.time()
    with store.db() as conn:
        conn.execute(
            "INSERT INTO job_task (run_id, task_id, state, try_number, start_at) VALUES (?, ?, ?, ?, ?) "
            "ON CONFLICT(run_id, task_id) DO UPDATE SET state = excluded.state, try_number = excluded.try_number, "
            "start_at = CASE WHEN excluded.state = 'running' THEN excluded.start_at ELSE start_at END, "
            "end_at = CASE WHEN excluded.state IN ('success', 'failed', 'skipped', 'upstream_failed') THEN ? END",
            (run_id, task_id, state, attempt, now if state == "running" else None, now))


def trigger(dag_id: str, conf: dict[str, Any] | None = None, note: str | None = None,
            kind: str = "manual") -> dict[str, Any]:
    job = _job(dag_id)
    if not job:
        raise RunnerError("실행할 작업을 찾지 못했습니다.", 404)
    now = time.time()
    run_id = f"{kind}__{datetime.fromtimestamp(now, TZ).isoformat(timespec='milliseconds')}"
    with store.db() as conn:
        conn.execute("INSERT INTO job_run (run_id, job_id, kind, state, queued_at) VALUES (?, ?, ?, 'queued', ?)",
                     (run_id, dag_id, kind, now))
    _spawn(dag_id, run_id, job, None, (conf or {}).get("from_node"))
    return dag_run(dag_id, run_id)


def clear_tasks(dag_id: str, run_id: str, task_ids: list[str]) -> None:
    """끝난 실행에서 고른 모델만 다시 돌린다. 같은 실행 기록에 이어 적는다."""
    if dag_run(dag_id, run_id)["state"] in ACTIVE:
        raise RunnerError("실행이 끝난 뒤에 다시 실행할 수 있습니다.", 409)
    _set_run(run_id, state="queued", end_at=None)
    _spawn(dag_id, run_id, _job(dag_id), [t.removeprefix("build__") for t in task_ids], None)


def _spawn(dag_id: str, run_id: str, job: dict[str, Any], only: list[str] | None, from_node: str | None) -> None:
    def work() -> None:
        ok, fresh = False, []
        with _job_lock[f"{config.CATALOG}/{dag_id}"]:
            _set_run(run_id, state="running", start_at=time.time())
            try:
                ok, fresh = _run_ingest(run_id, job) if "target" in job else _run_pipeline(run_id, job, only, from_node)
            except Exception as e:      # noqa: BLE001 — 원인을 로그에 남기고 실패로 닫는다
                logger.exception("실행 실패: %s", run_id)
                _log(run_id, None, f"실행 중 오류: {e}")
            _set_run(run_id, state="success" if ok else "failed", end_at=time.time())
        from . import state
        state.invalidate()
        _follow(job, ok, fresh)
        for fn in LISTENERS:
            try:
                fn(job.get("name") or job["id"], ok, dag_id)
            except Exception:      # noqa: BLE001
                logger.exception("실행 알림 실패")

    # 새 스레드는 어느 데이터셋인지 모른 채 시작한다. 부른 쪽의 것을 들려 보낸다.
    threading.Thread(target=contextvars.copy_context().run, args=(work,), name=run_id, daemon=True).start()


def _follow(job: dict[str, Any], ok: bool, fresh: list[str]) -> None:
    """이 실행이 깨울 파이프라인들. 꺼 둔 것은 건너뛴다."""
    pipes = store.pipelines()
    for p in pipes:
        if p["id"] == job["id"]:
            continue
        hit = ok and p["trigger_type"] == "upstream" and p.get("upstream_pipeline_id") == job["id"]
        hit = hit or (p["trigger_type"] == "data_event" and bool(fresh)
                      and bool(set(fresh) & set(daggen.data_event_watch(graph.flow_for(p, pipes)))))
        dag_id = daggen.dag_id_of(p["id"])
        if hit and not _state(dag_id)["paused"]:
            trigger(dag_id, kind="event")


def data_event(model_id: str) -> bool:
    """실행기 밖에서 데이터가 바뀌었다(원천 CSV 다시 적재 · 파일 올리기). 깨운 것이 있으면 True."""
    before = len(_active_ids())
    _follow({"id": ""}, False, [model_id])
    return len(_active_ids()) > before


def _active_ids() -> list[str]:
    with store.db() as conn:
        return [r["run_id"] for r in conn.execute("SELECT run_id FROM job_run WHERE state IN ('queued', 'running')")]


# ---------------------------------------------------------------- 수집

def _run_ingest(run_id: str, job: dict[str, Any]) -> tuple[bool, list[str]]:
    """원천에서 읽어 적재한다. 한 번에 못 도는 큰 범위는 남은 데부터 이어서 부른다."""
    from . import ingest
    task, tries = daggen.ingest_task_id(job["target"]), int(job.get("retry") or 0) + 1
    total = calls = 0
    for attempt in range(1, tries + 1):
        _set_task(run_id, task, "running", attempt)
        try:
            for round_no in range(1, MAX_ROUNDS + 1):
                res = ingest.run_job(store.ingest_get(job["id"]) or job)      # 회차마다 새로 읽어야 이어 갈 자리가 맞는다
                _log(run_id, task, f"적재 결과 ({round_no}회차): {json.dumps(res, ensure_ascii=False)}", attempt)
                total += res.get("rows") or 0
                calls += res.get("calls") or 0
                if not res.get("remaining"):
                    break
            else:
                _log(run_id, task, f"남은 구간이 있지만 {MAX_ROUNDS}회에서 멈춥니다. 다음 실행이 이어 갑니다.", attempt)
            _log(run_id, task, f"합계: 행 {total} · 호출 {calls}" + ("" if total else " — 새로 들어온 행이 없습니다."), attempt)
            _set_task(run_id, task, "success" if total else "skipped", attempt)
            return True, [job["target"]] if total else []
        except Exception as e:      # noqa: BLE001 — 원천의 오류는 무엇이든 재시도 대상이다
            _log(run_id, task, f"적재 실패: {getattr(e, 'message', None) or e}", attempt)
            if getattr(e, "code", "") == "INVALID_ARGUMENT":      # 설정이 틀린 것(자격증명에 값이 없음 등)은 다시 해도 같다
                break
            if attempt < tries:
                _set_task(run_id, task, "up_for_retry", attempt)
                _log(run_id, task, f"{RETRY_WAIT:.0f}초 뒤 다시 시도합니다.", attempt)
                _stop.wait(RETRY_WAIT)
    _set_task(run_id, task, "failed", attempt)
    return False, []


# ---------------------------------------------------------------- 파이프라인

def _run_pipeline(run_id: str, p: dict[str, Any], only: list[str] | None,
                  from_node: str | None) -> tuple[bool, list[str]]:
    """(전부 성공했는가, 성공한 모델들)."""
    flow = graph.flow_for(p, store.pipelines())
    todo = [m for m in flow["order"] if only is None or m in only]
    if from_node:
        todo = [m for m in graph.downstream_of(flow["order"], from_node, flow["edges"]) if m in todo]
    if not todo:
        _log(run_id, None, "실행할 모델이 없습니다.")
        return False, []
    single = p["task_mode"] == "single"
    task = (lambda m: "build__all") if single else daggen.task_id_of
    for t in dict.fromkeys(map(task, todo)):
        _set_task(run_id, t, "queued", _next_try(run_id, t))

    good: list[str] = []
    for left in range(int(p.get("retry") or 0), -1, -1):
        states = _dbt_build(run_id, p, todo, task)
        good += [m for m in todo if states[m] == "success"]
        todo = [m for m in todo if states[m] != "success"]
        if not todo:
            return True, good
        if left and not _stop.is_set():
            _log(run_id, None, f"{len(todo)}개 모델을 {RETRY_WAIT:.0f}초 뒤 다시 시도합니다.")
            for t in dict.fromkeys(map(task, todo)):
                _set_task(run_id, t, "up_for_retry", _next_try(run_id, t) - 1)
            _stop.wait(RETRY_WAIT)
            for t in dict.fromkeys(map(task, todo)):
                _set_task(run_id, t, "queued", _next_try(run_id, t))
    return False, good


def _next_try(run_id: str, task_id: str) -> int:
    with store.db() as conn:
        r = conn.execute("SELECT try_number FROM job_task WHERE run_id = ? AND task_id = ?", (run_id, task_id)).fetchone()
    return r["try_number"] + 1 if r else 1


def _dbt_build(run_id: str, p: dict[str, Any], models: list[str],
               task: Callable[[str], str]) -> dict[str, str]:
    """dbt build 한 번. 모델 → success | failed | upstream_failed."""
    entries = manifest.all_entries()
    owner = {entries[m]["unique_id"]: m for m in models}
    # 테스트는 그것이 달린 모델의 일이다. 여러 모델을 함께 보는 테스트는 마지막 모델에 붙인다 — 그때 돈다.
    owner.update({t["unique_id"]: m for m in models for t in entries[m]["tests"] if t.get("enabled", True)})
    with store.db() as conn:
        tries = {t["task_id"]: t["try_number"] for t in conn.execute("SELECT * FROM job_task WHERE run_id = ?", (run_id,))}
    base = daggen.run_results_dir(p["id"], run_id)
    out = base / f"try{len(list(base.glob('try*'))) + 1:02d}"
    out.mkdir(parents=True)
    if (config.TARGET_DIR / "partial_parse.msgpack").exists():      # 바뀐 것만 다시 읽게 해 기동을 줄인다
        shutil.copy2(config.TARGET_DIR / "partial_parse.msgpack", out)

    def log(uid: str | None, text: str) -> None:
        _log(run_id, None, text)
        if uid in owner:
            t = task(owner[uid])
            _log(run_id, t, text, tries[t])

    args = [*DBT_CMD, "--no-use-colors", "--log-format", "json", "--log-level", "info",
            *(["--fail-fast"] if p.get("on_fail") != "go" else []),
            "build", "--select", *models, "--target-path", str(out), "--target", p.get("env") or "local"]
    started: set[str] = set()
    with warehouse.WRITE:
        proc = subprocess.Popen(args, cwd=config.DBT_DIR, env=dbt_env(), stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                text=True, encoding="utf-8")
        _procs.add(proc)
        try:
            for line in proc.stdout:
                try:
                    ev = json.loads(line)
                    uid, msg = ((ev.get("data") or {}).get("node_info") or {}).get("unique_id"), ev["info"].get("msg") or ""
                except (ValueError, KeyError, AttributeError):
                    uid, msg = None, line.rstrip()
                if uid in owner and task(owner[uid]) not in started:
                    t = task(owner[uid])
                    started.add(t)
                    _set_task(run_id, t, "running", tries[t])
                if msg.strip():
                    log(uid, msg)
            proc.wait()
        finally:
            _procs.discard(proc)
    runlog.record(out / "run_results.json", "pipeline")

    results = {}
    try:
        results = {r["unique_id"]: r for r in json.loads((out / "run_results.json").read_text())["results"]}
    except (OSError, ValueError):
        pass                      # 파싱에서 멈췄다. 이유는 위 로그에 있다
    states = {}
    for m in models:
        mine = [results[u] for u, owner_m in owner.items() if owner_m == m and u in results]
        me = results.get(entries[m]["unique_id"])
        bad = [r for r in mine if r["status"] in ("error", "fail")]
        states[m] = "failed" if bad else "success" if me and me["status"] == "success" else "upstream_failed"
        for r in bad:
            if r.get("message"):
                log(r["unique_id"], r["message"])
    if not results:
        states[models[0]] = "failed"
    rank = ("failed", "upstream_failed", "success")
    for t in dict.fromkeys(map(task, models)):
        _set_task(run_id, t, min((states[m] for m in models if task(m) == t), key=rank.index), tries[t])
    return states


if __name__ == "__main__":
    # 자가 점검: 예약 시각 계산.
    at = lambda s: datetime.fromisoformat(s).replace(tzinfo=TZ).timestamp()      # noqa: E731
    now = at("2026-12-23T14:10:30")                                              # 수요일
    for cron, prev, nxt in (("0 * * * *", "2026-12-23T14:00", "2026-12-23T15:00"),
                            ("30 4 * * *", "2026-12-23T04:30", "2026-12-24T04:30"),
                            ("0 6 * * 1", "2026-12-21T06:00", "2026-12-28T06:00")):
        assert slot(cron, now, -1) == at(prev) and slot(cron, now, 1) == at(nxt), cron
    assert slot("0 5 * * *", at("2026-12-23T05:00"), -1) == at("2026-12-23T05:00")
    assert slot("0 5 * * *", at("2026-12-23T05:00"), 1) == at("2026-12-24T05:00")
    print("runner OK")
