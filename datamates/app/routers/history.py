"""실행 이력 — dbt 가 돌 때마다 쌓아 둔 결과(runlog.py)를 자른다.

한 줄이 dbt 노드 하나다. 파이프라인 단위 이력은 /pipelines/{id}/runs 쪽이고,
여기는 무엇이 얼마나 걸렸나를 모델·테스트 단위로 본다. 창고에 묻지 않는다.

시각은 epoch 초로 저장하고 내보낼 때 플랫폼 시간대의 ISO 문자열로 바꾼다(_view).
"""

from __future__ import annotations

import time
from statistics import quantiles
from typing import Any

from fastapi import APIRouter, Query

from .. import manifest, store
from ..errors import not_found

router = APIRouter(prefix="/history", tags=["history"])

NODE = "resource_type IN ('model', 'seed', 'snapshot')"
TEST = "resource_type IN ('test', 'unit_test')"
BAD = "status NOT IN ('success', 'pass')"
# 시각을 담는 답의 이름. 여기 있는 것만 문자열로 바꾼다.
_TIMES = ("firstRun", "lastRun", "startedAt", "completedAt", "ranAt", "lastRunAt", "lastIssueAt")


def _since(days: int) -> float:
    return time.time() - days * 86400


def _rows(sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
    with store.db() as conn:
        rows = conn.execute(sql, params).fetchall()
    for r in rows:
        for k in _TIMES:
            if k in r:
                r[k] = store.iso(r[k])
    return rows


def _pct(a: float, b: float) -> float | None:
    return round(a / b * 100, 1) if b else None


# ---------------------------------------------------------------- 요약

@router.get("/summary")
def summary(days: int = Query(30, ge=1, le=365)) -> dict[str, Any]:
    since = _since(days)
    inv = _rows("SELECT count(*) runs, min(started_at) firstRun, max(started_at) lastRun "
                "FROM dbt_invocation WHERE started_at >= ?", (since,))[0]
    n = _rows(f"""
        SELECT count(*) FILTER (WHERE {NODE}) nodeRuns,
               count(*) FILTER (WHERE {NODE} AND {BAD}) nodeFails,
               round(sum(execution_time) FILTER (WHERE {NODE}), 1) buildSeconds,
               count(*) FILTER (WHERE {TEST}) testRuns,
               count(*) FILTER (WHERE {TEST} AND status = 'pass') testPass,
               count(*) FILTER (WHERE {TEST} AND status = 'warn') testWarn,
               count(*) FILTER (WHERE {TEST} AND status IN ('fail', 'error')) testFail
        FROM dbt_result WHERE at >= ?""", (since,))[0]
    return {
        "days": days, **inv,
        "nodeRuns": n["nodeRuns"], "nodeFails": n["nodeFails"],
        "successRate": _pct(n["nodeRuns"] - n["nodeFails"], n["nodeRuns"]),
        "buildSeconds": n["buildSeconds"],
        "test": {"runs": n["testRuns"], "pass": n["testPass"], "warn": n["testWarn"], "fail": n["testFail"],
                 "passRate": _pct(n["testPass"], n["testRuns"])},
        "note": "실행은 dbt invocation 단위입니다. 파이프라인 한 번에 여러 번 생길 수 있습니다.",
    }


# ---------------------------------------------------------------- 실행 목록

@router.get("/runs")
def runs(days: int = Query(30, ge=1, le=365),
         limit: int = Query(50, ge=1, le=500),
         command: str | None = None) -> dict[str, Any]:
    """dbt 실행 목록 — 무엇을 어떤 설정으로 돌렸나."""
    items = _rows(f"""
        SELECT i.invocation_id invocationId, i.command, i.dbt_version dbtVersion, i.target_name targetName,
               i.threads, i.full_refresh fullRefresh, i.selected, i.vars, i.orchestrator,
               i.started_at startedAt, i.completed_at completedAt,
               round(i.completed_at - i.started_at, 1) wallSeconds,
               count(r.unique_id) nodes, count(r.unique_id) FILTER (WHERE r.{BAD}) fails,
               round(sum(r.execution_time), 2) execSeconds
        FROM dbt_invocation i LEFT JOIN dbt_result r ON r.invocation_id = i.invocation_id
        WHERE i.started_at >= ? {"AND i.command = ?" if command else ""}
        GROUP BY i.invocation_id ORDER BY i.started_at DESC LIMIT ?""",
                  (_since(days), *([command] if command else []), limit))
    return {"items": items, "total": len(items)}


@router.get("/runs/{invocation_id}")
def run_detail(invocation_id: str) -> dict[str, Any]:
    """실행 1건 — 노드별 결과. compile / execute 구간을 나눠 어디서 시간이 갔는지 본다."""
    head = _rows("""SELECT invocation_id invocationId, command, dbt_version dbtVersion, target_name targetName, threads,
                           full_refresh fullRefresh, selected, vars, started_at startedAt, completed_at completedAt
                    FROM dbt_invocation WHERE invocation_id = ?""", (invocation_id,))
    if not head:
        raise not_found(invocation_id)
    nodes = _rows("""SELECT name, unique_id uniqueId, resource_type resourceType, status,
                            round(execution_time, 3) executionTime, compile_seconds compileSeconds,
                            execute_seconds executeSeconds, rows_affected rowsAffected, materialization, failures,
                            message, thread_id threadId
                     FROM dbt_result WHERE invocation_id = ? ORDER BY execution_time DESC""", (invocation_id,))
    return {**head[0], "nodes": nodes, "nodeCount": len(nodes)}


# ---------------------------------------------------------------- 모델별

@router.get("/models")
def models(days: int = Query(30, ge=1, le=365),
           limit: int = Query(100, ge=1, le=500)) -> dict[str, Any]:
    """모델별 실행 통계 — 평균만 보면 가끔 튀는 모델을 놓쳐서 p95 와 max 를 함께 준다."""
    since = _since(days)
    items = _rows(f"""
        SELECT name, unique_id uniqueId, resource_type resourceType, count(*) runs,
               count(*) FILTER (WHERE {BAD}) fails, round(avg(execution_time), 2) avgSeconds,
               round(max(execution_time), 2) maxSeconds, round(sum(execution_time), 1) totalSeconds,
               max(at) lastRunAt, max(materialization) materialization
        FROM dbt_result WHERE at >= ? AND {NODE}
        GROUP BY unique_id ORDER BY totalSeconds DESC LIMIT ?""", (since, limit))
    times: dict[str, list[float]] = {}
    for r in _rows(f"SELECT unique_id u, execution_time s FROM dbt_result WHERE at >= ? AND {NODE}", (since,)):
        times.setdefault(r["u"], []).append(r["s"] or 0.0)
    entries = manifest.all_entries()
    for i in items:
        # 백분위는 값이 둘 이상일 때만 나눌 수 있다. 하나면 그 값이다.
        s = times[i["uniqueId"]]
        q = quantiles(s, n=20, method="inclusive") if len(s) > 1 else s * 19
        i["p50Seconds"], i["p95Seconds"] = round(q[9], 2), round(q[18], 2)
        e = entries.get(i["name"])
        i["exists"] = e is not None          # 지워진 모델의 이력도 남아 있다
        i["phys"] = e["phys"] if e else None
        i["failRate"] = _pct(i["fails"], i["runs"]) or 0
    return {"items": items, "total": len(items), "days": days}


@router.get("/models/{model_id}")
def model_history(model_id: str,
                  days: int = Query(30, ge=1, le=365),
                  limit: int = Query(100, ge=1, le=500)) -> dict[str, Any]:
    """모델 1개의 실행 시계열. 느려지는 추세를 보려는 용도다."""
    if not manifest.get(model_id):
        raise not_found(model_id)
    items = _rows("""
        SELECT r.at ranAt, r.status, round(r.execution_time, 3) executionTime, r.compile_seconds compileSeconds,
               r.execute_seconds executeSeconds, r.rows_affected rowsAffected, r.materialization,
               i.full_refresh fullRefresh, r.invocation_id invocationId, r.message
        FROM dbt_result r JOIN dbt_invocation i ON i.invocation_id = r.invocation_id
        WHERE r.name = ? AND r.at >= ? ORDER BY r.at DESC LIMIT ?""", (model_id, _since(days), limit))
    return {"modelId": model_id, "items": items, "total": len(items), "days": days}


# ---------------------------------------------------------------- 추이 · 순위

@router.get("/daily")
def daily(days: int = Query(14, ge=1, le=365)) -> dict[str, Any]:
    """일자별 추이. 실행이 없는 날은 항목을 만들지 않는다 — 0으로 채우면 전부 실패로 읽힌다."""
    items = _rows(f"""
        SELECT day(at) date, count(*) FILTER (WHERE {NODE}) nodeRuns,
               count(*) FILTER (WHERE {NODE} AND {BAD}) nodeFails,
               round(sum(execution_time) FILTER (WHERE {NODE}), 1) buildSeconds,
               count(*) FILTER (WHERE {TEST}) testRuns,
               count(*) FILTER (WHERE {TEST} AND status = 'pass') testPass,
               count(DISTINCT invocation_id) invocations
        FROM dbt_result WHERE at >= ? GROUP BY 1 ORDER BY 1""", (_since(days),))
    for d in items:
        d["successRate"] = _pct(d["nodeRuns"] - d["nodeFails"], d["nodeRuns"])
        d["testPassRate"] = _pct(d["testPass"], d["testRuns"])
    return {"items": items, "total": len(items), "days": days}


@router.get("/slowest")
def slowest(days: int = Query(30, ge=1, le=365),
            limit: int = Query(10, ge=1, le=100)) -> dict[str, Any]:
    """느린 모델 순위 — 총 소요 기준. 한 번 느린 것보다 자주 × 느린 것이 먼저다.

    동점일 때는 이름으로 끊는다. 기준이 없으면 소요가 같은 모델들의 순서가 실행마다
    달라지고, limit 로 자르는 자리에서는 «어제는 있던 모델이 오늘은 없는» 목록이 된다.
    """
    items = _rows(f"""
        SELECT name, count(*) runs, round(sum(execution_time), 1) totalSeconds,
               round(avg(execution_time), 2) avgSeconds, round(max(execution_time), 2) maxSeconds
        FROM dbt_result WHERE at >= ? AND {NODE}
        GROUP BY 1 ORDER BY totalSeconds DESC, name LIMIT ?""", (_since(days), limit))
    total = sum(i["totalSeconds"] or 0 for i in items)
    for i in items:
        i["share"] = round((i["totalSeconds"] or 0) / total * 100, 1) if total else 0
    return {"items": items, "total": len(items), "days": days}


@router.get("/failures")
def failures(days: int = Query(30, ge=1, le=365),
             limit: int = Query(50, ge=1, le=200)) -> dict[str, Any]:
    """최근 실패 — 모델과 테스트를 한 줄기로 본다. 원인을 좇을 때 둘을 오가야 하므로."""
    items = _rows("""
        SELECT at ranAt, name, unique_id uniqueId, resource_type resourceType, status, failures,
               round(execution_time, 2) executionTime, message, invocation_id invocationId
        FROM dbt_result WHERE at >= ? AND status IN ('error', 'fail', 'warn', 'skipped')
        ORDER BY at DESC LIMIT ?""", (_since(days), limit))
    return {"items": items, "total": len(items), "days": days}


# ---------------------------------------------------------------- 테스트

@router.get("/tests")
def tests(days: int = Query(30, ge=1, le=365),
          limit: int = Query(200, ge=1, le=500)) -> dict[str, Any]:
    """규칙별 검사 이력 — 통과율과 마지막 실패 시각."""
    items = _rows(f"""
        SELECT unique_id testUniqueId, name testName, max(model_unique_id) modelUniqueId, max(table_name) tableName,
               max(column_name) columnName, max(test_type) testType, max(severity) severity, count(*) runs,
               count(*) FILTER (WHERE status = 'pass') passes, count(*) FILTER (WHERE status = 'warn') warns,
               count(*) FILTER (WHERE status IN ('fail', 'error')) fails, max(failures) maxFailures,
               max(at) lastRunAt, max(at) FILTER (WHERE status IN ('fail', 'error', 'warn')) lastIssueAt
        FROM dbt_result WHERE at >= ? AND {TEST}
        GROUP BY unique_id ORDER BY fails DESC, warns DESC, runs DESC LIMIT ?""", (_since(days), limit))
    for t in items:
        t["passRate"] = round((t["passes"] or 0) / t["runs"] * 100, 1) if t["runs"] else None
    return {"items": items, "total": len(items), "days": days}


@router.get("/tests/daily")
def tests_daily(days: int = Query(14, ge=1, le=365)) -> dict[str, Any]:
    items = _rows(f"""
        SELECT day(at) date, count(*) runs, count(*) FILTER (WHERE status = 'pass') passes,
               count(*) FILTER (WHERE status = 'warn') warns,
               count(*) FILTER (WHERE status IN ('fail', 'error')) fails
        FROM dbt_result WHERE at >= ? AND {TEST} GROUP BY 1 ORDER BY 1""", (_since(days),))
    for d in items:
        d["passRate"] = round((d["passes"] or 0) / d["runs"] * 100, 1) if d["runs"] else None
    return {"items": items, "total": len(items), "days": days}


# 정적 경로(/tests/daily)보다 뒤에 둔다 — FastAPI 는 선언 순서로 맞추므로
# 이 규칙이 앞에 오면 daily 가 test_name 으로 잡힌다.
@router.get("/tests/{test_name}")
def test_history(test_name: str,
                 days: int = Query(30, ge=1, le=365),
                 limit: int = Query(100, ge=1, le=500)) -> dict[str, Any]:
    """규칙 1개의 실행 시계열. /models/{model_id} 와 같은 구조다.

    /tests 는 규칙별로 **묶은** 값(기간 통과율·최근 실행)을 주는데, 품질 화면의
    규칙 상세 「실행 이력」 탭은 실행 한 줄씩이 필요하다. 같은 테이블을 묶지 않고
    읽는다.

    없는 이름이어도 404 를 내지 않는다. 규칙을 지워도 이력은 남으므로 «지운 규칙의
    이력 조회» 가 정상 요청이다 — 모델과 달리 지금 존재하는지가 조건이 아니다.
    """
    items = _rows(f"""
        SELECT at ranAt, status, failures, severity, test_type testType, table_name tableName,
               column_name columnName, unique_id testUniqueId
        FROM dbt_result WHERE name = ? AND at >= ? AND {TEST} ORDER BY at DESC LIMIT ?""",
                  (test_name, _since(days), limit))
    return {"testName": test_name, "items": items, "total": len(items), "days": days}
