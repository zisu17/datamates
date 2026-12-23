"""실행 단위의 이름과 예약 규칙, 실행 결과 읽기. 실제로 돌리는 것은 runner.py 다."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from . import config
from .config import DAG_PREFIX

# 화면의 실행 일정 선택지 → cron. None 이면 예약 없이 수동 실행만 한다.
FREQ_CRON: dict[str, str | None] = {
    "수동 실행": None,
    "1시간마다": "0 * * * *",
    "매일 04:30": "30 4 * * *",
    "매일 05:00": "0 5 * * *",
    "매일 06:00": "0 6 * * *",
    "매주 월 06:00": "0 6 * * 1",
}

def safe_run_id(run_id: str) -> str:
    """run_id 에는 ':' 와 '+' 가 들어간다. 폴더 이름으로 쓸 수 있게 씻는다."""
    return run_id.replace(":", "-").replace("+", "-")


def dag_id_of(pipeline_id: str) -> str:
    return f"{DAG_PREFIX}{pipeline_id}"


def task_id_of(model_id: str) -> str:
    return f"build__{model_id}"


def ingest_task_id(target: str) -> str:
    return f"ingest__{target}"


# 갱신 이벤트를 내는 카탈로그 항목의 dbt 종류.
#   model  — 소유 파이프라인이 그 모델을 성공으로 끝냈을 때
#   seed   — 카탈로그의 다시 적재가 성공했을 때
#   source — 데이터 수집이 새 행을 적재했을 때
#
# source 는 종류만으로 판단하면 안 된다. 플랫폼이 적재하지 않는 외부 테이블은
# 이벤트를 낼 사람이 없어서, 그것만 감시하는 파이프라인은 영영 돌지 않는다.
# 그래서 «수집 작업이 대상으로 삼은 source» 만 감시 대상에 넣는다.
_EVENT_KINDS = ("seed",)


def data_event_watch(flow: dict[str, Any]) -> list[str]:
    """데이터 이벤트가 감시할 입력들.

    · 조회 전용 입력 — 소유 파이프라인에서 그 모델 태스크가 성공할 때
    · 원천 CSV(seed) — 카탈로그의 다시 적재가 성공할 때
    · 원천 테이블(source) — 데이터 수집이 적재했을 때. 수집이 맡은 것만이다.
    """
    from . import store
    ingested = {j["target"] for j in store.ingest_jobs()}

    watch = list(flow.get("inputs") or [])
    for nd in flow.get("nodes") or []:
        rtype = nd.get("dbt_type")
        if nd["id"] in watch:
            continue
        if rtype in _EVENT_KINDS or (rtype == "source" and nd["id"] in ingested):
            watch.append(nd["id"])
    return watch


def run_results_dir(pipeline_id: str, run_id: str) -> Path:
    return config.RUNS_DIR / safe_run_id(run_id)


def read_run_results(pipeline_id: str, run_id: str) -> dict[str, dict[str, Any]]:
    """실행 산출물에서 모델별 결과를 모은다.

    실행기의 태스크 상태는 성공/실패만 알려준다. 처리 행수·소요·테스트 결과는
    dbt 가 쓴 run_results.json 에만 있어서 이쪽을 함께 읽는다.
    다시 시도한 실행은 폴더가 여럿이라(try01, try02 …) 순서대로 덮어 합친다.
    """
    base = run_results_dir(pipeline_id, run_id)
    out: dict[str, dict[str, Any]] = {}
    if not base.exists():
        return out
    for rr in sorted(base.glob("*/run_results.json")):
        try:
            data = json.loads(rr.read_text())
        except (json.JSONDecodeError, OSError):
            continue
        for res in data.get("results", []):
            uid = res.get("unique_id") or ""
            parts = uid.split(".")
            if len(parts) < 3:
                continue
            kind, name = parts[0], parts[-1]
            entry = out.setdefault(name if kind in ("model", "seed") else uid, {})
            entry.update({
                "unique_id": uid,
                "resource_type": kind,
                "status": res.get("status"),
                "execution_time": res.get("execution_time"),
                "message": res.get("message"),
                "rows_affected": (res.get("adapter_response") or {}).get("rows_affected"),
                "failures": res.get("failures"),
            })
    return out
