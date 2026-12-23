"""시맨틱 그래프 읽기 — 어긋남 확인, 시맨틱 탐색, 지표 미리보기, 수정 영향도.

시맨틱 정의(Ossie)의 정본은 Git 이고, 그래프(Neo4j)에 게시된 활성 버전을 Graph MCP 서버가
읽어 준다. 이 모듈은 그 서버의 HTTP 경로 두 개만 쓴다.
  POST /read/definition-columns  활성 정의가 읽는 물리 컬럼 + 그 위의 필드·지표
  POST /definition               이름을 준 데이터셋들의 정의(Ossie 문서 조각)

**그래프에는 쓰지 않는다.** 그래프에 쓰는 주체는 semantic-definitions 의 게시기 하나다.
정의를 고치는 것도 여기서 하지 않는다 — 고치는 곳은 Git(semantic-definitions PR)이다.

그래프 서버 주소(DATAMATES_GRAPH_URL)가 없으면 아무것도 하지 않는다(configured=false).

  drift()    정의가 읽는 컬럼 중 창고에 없는 것. dbt 모델에서 컬럼 이름을 바꾸거나 지운 뒤에 생긴다.
             어긋난 상태에서는 게시기가 게시를 거절하므로 그래프는 마지막으로 맞았던 정의에 머문다 —
             그래서 여기서 사람에게 먼저 알린다. 그대로 두면 에이전트가 없는 컬럼으로 SQL 을 만든다.
  explore()  데이터셋·필드·지표와 승인 상태, 지표가 읽는 Silver 컬럼과 그 상류(Bronze).
  preview()  지표 값. t2s compile --run 을 서브프로세스로 돌린다(dbt 를 부르는 것과 같은 방식).
             LLM 을 쓰지 않는다 — 정의된 지표를 정의된 대로 계산한다.
  impact()   모델 SQL 을 저장하기 전에, 정의가 읽는 컬럼이 없어지는지.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import time
from typing import Any
from urllib.parse import quote

import httpx

from . import collineage, config, manifest, warehouse
from .config import TIMEZONE
from .errors import ApiError

# 파이프라인은 분 단위로 돈다. 홈이 그릴 때마다 묻지 않도록 짧게 캐시한다.
_CACHE = config.Scoped(at=0.0, data=None)
_TTL = 300.0
# 그래프 응답 자체의 캐시. 정의는 게시할 때만 바뀌므로 화면을 오가는 동안은 같다.
_GRAPH = config.Scoped()
_GRAPH_TTL = 60.0

# t2s 실행 파일. 컨테이너는 이미지 안의 /opt/t2s-venv/bin/t2s 를 쓴다.
T2S_BIN = os.environ.get("DATAMATES_T2S_BIN", "t2s")
_METRIC = re.compile(r"^[A-Za-z_]\w*(\.[A-Za-z_]\w*)?$")
_BY = re.compile(r"^[A-Za-z_]\w*\.[A-Za-z_]\w*(__(day|week|month|quarter|year))?$")


def configured() -> bool:
    return bool(config.tenant_env("DATAMATES_GRAPH_URL"))


def _base() -> str:
    return config.tenant_env("DATAMATES_GRAPH_URL").rstrip("/").removesuffix("/mcp")


def _token() -> str:
    return config.tenant_env("DATAMATES_GRAPH_TOKEN") or os.environ.get("DATAMATES_GRAPH_TOKEN", "")


def _post(path: str, body: dict[str, Any]) -> dict[str, Any]:
    key = path + json.dumps(body, sort_keys=True)
    hit = _GRAPH.get(key)
    if hit and time.time() - hit[0] < _GRAPH_TTL:
        return hit[1]
    try:
        resp = httpx.post(f"{_base()}{path}", json=body, timeout=15.0,
                          headers={"Authorization": f"Bearer {_token()}"})
    except httpx.HTTPError as e:
        raise ApiError("UPSTREAM_UNAVAILABLE", f"시맨틱 그래프 서버에 닿지 않습니다: {type(e).__name__}",
                       status=503) from e
    if resp.status_code != 200:
        try:
            msg = resp.json()["error"]["message"]
        except Exception:      # noqa: BLE001
            msg = resp.text[:200]
        raise ApiError("UPSTREAM_UNAVAILABLE", f"시맨틱 그래프 서버 오류 {resp.status_code}: {msg}", status=503)
    data = resp.json()
    _GRAPH[key] = (time.time(), data)
    return data


def _definition_columns() -> dict[str, Any]:
    return _post("/read/definition-columns", {})


def _ext(item: dict[str, Any]) -> dict[str, Any]:
    """TEXT2SQL 확장 값(승인 상태 등). t2s·게시기와 같은 규칙으로 읽는다."""
    for key in ("nonportable_extensions", "custom_extensions"):
        for entry in item.get(key) or []:
            if entry.get("vendor_name") == "TEXT2SQL":
                data = entry.get("data") or {}
                return json.loads(data) if isinstance(data, str) else dict(data)
    return {}


# ---------------------------------------------------------------- 어긋남

def drift(refresh: bool = False) -> dict[str, Any]:
    """{configured, versionId, checked, missing:[{schema, table, column, fields, metrics}], checkedAt}."""
    if not configured():
        return {"configured": False, "missing": []}
    now = time.time()
    if not refresh and _CACHE["data"] and now - _CACHE["at"] < _TTL:
        return _CACHE["data"]
    if refresh:
        _GRAPH.clear()

    graph = _definition_columns()
    catalog = warehouse.catalog()
    # 이 창고(카탈로그)의 컬럼만 견준다. 다른 원천을 가리키는 정의는 여기서 판정할 수 없다.
    wanted = [c for c in graph.get("columns") or [] if c.get("catalog") == catalog]
    schemas = sorted({c["schema"] for c in wanted})
    have: set[tuple[str, str, str]] = set()
    if schemas:
        marks = ", ".join("?" for _ in schemas)
        out = warehouse.query(
            f"SELECT table_schema, table_name, column_name FROM `{catalog}`.information_schema.columns "
            f"WHERE table_schema IN ({marks})", schemas)
        have = {tuple(r) for r in out["rows"]}
    missing = [{k: c.get(k) for k in ("schema", "table", "column", "fields", "metrics")}
               for c in wanted if (c["schema"], c["table"], c["column"]) not in have]
    data = {"configured": True, "versionId": graph.get("version_id"), "model": graph.get("model"),
            "checked": len(wanted), "missing": missing, "checkedAt": now}
    _CACHE.update(at=now, data=data)
    return data


# ---------------------------------------------------------------- 탐색

def _upstream(phys_col: str, edges: dict[str, list[str]], depth: int = 8) -> list[str]:
    """«schema.table.column» 에서 dbt 계보를 거슬러 올라간 컬럼들(가까운 것부터)."""
    out: list[str] = []
    frontier = [phys_col]
    for _ in range(depth):
        nxt = [up for col in frontier for up in edges.get(col, []) if up not in out]
        if not nxt:
            break
        out += nxt
        frontier = nxt
    return out


def explore(refresh: bool = False) -> dict[str, Any]:
    """Git 의 시맨틱 정의(그래프의 활성 버전) — 화면의 «시맨틱 탐색» 탭이 그린다."""
    if not configured():
        return {"configured": False}
    if refresh:
        _GRAPH.clear()
    cols = _definition_columns()
    names = sorted({f.split(".")[0] for c in cols.get("columns") or [] for f in c.get("fields") or []})
    doc = _post("/definition", {"datasets": names})
    definition = doc.get("definition") or {}

    # 정의 쪽: 필드·지표 → 그 필드·지표가 읽는 물리 컬럼
    by_field: dict[str, list[str]] = {}
    by_metric: dict[tuple[str, str], list[str]] = {}
    for c in cols.get("columns") or []:
        key = f"{c['schema']}.{c['table']}.{c['column']}"
        for f in c.get("fields") or []:
            by_field.setdefault(f, []).append(key)
        for m in c.get("metrics") or []:
            by_metric.setdefault((m.get("dataset") or "", m["metric"]), []).append(key)

    # 물리 쪽: dbt 계보(DataMates 의 컬럼 계보)로 Silver 컬럼의 상류를 잇는다.
    lin = collineage.compute()
    phys = {n["id"]: n["phys"] for n in lin["nodes"]}
    edges: dict[str, list[str]] = {}
    for e in lin["columnEdges"]:
        if e["toId"] in phys and e["fromId"] in phys:
            edges.setdefault(f"{phys[e['toId']]}.{e['toCol']}", []).append(f"{phys[e['fromId']]}.{e['fromCol']}")
    upstream = {col: _upstream(col, edges) for cols_ in (*by_field.values(), *by_metric.values())
                for col in cols_}

    def metric(ds: str, m: dict[str, Any]) -> dict[str, Any]:
        expr = m.get("expression")
        columns = sorted(set(by_metric.get((ds, m["name"]), [])))
        return {"dataset": ds, "name": m["name"], "ref": f"{ds}.{m['name']}" if ds else m["name"],
                "description": m.get("description") or "", "datatype": m.get("datatype") or "",
                "expression": expr.get("sql") if isinstance(expr, dict) else expr,
                "status": _ext(m).get("status", "draft"),
                "synonyms": (m.get("ai_context") or {}).get("synonyms") or [],
                "columns": [{"column": c, "upstream": upstream.get(c, [])} for c in columns]}

    datasets = []
    for ds in definition.get("datasets") or []:
        name = ds["name"]
        source = ds.get("source")
        datasets.append({
            "name": name, "description": ds.get("description") or "",
            "source": source.get("sql") if isinstance(source, dict) else source,
            "primaryKey": ds.get("primary_key") or [],
            "fields": [{"name": f["name"], "datatype": f.get("datatype") or "",
                        "description": f.get("description") or "",
                        "columns": sorted(set(by_field.get(f"{name}.{f['name']}", [])))}
                       for f in ds.get("fields") or []],
            "metrics": [metric(name, m) for m in ds.get("metrics") or []],
        })
    return {"configured": True, "model": doc.get("model"), "versionId": doc.get("version_id"),
            "revision": _ext(definition).get("revision"), "datasetsTotal": doc.get("datasets_total"),
            "datasets": datasets,
            "modelMetrics": [metric("", m) for m in definition.get("metrics") or []],
            "joins": [{"name": j.get("name"), "from": j.get("from"), "to": j.get("to"),
                       "status": _ext(j).get("status", "draft")} for j in definition.get("relationships") or []]}


# ---------------------------------------------------------------- 지표 미리보기

def _database_env() -> tuple[str, dict[str, str]]:
    """(읽기 전용 토큰, t2s 가 창고에 붙는 환경 변수)."""
    s = warehouse.settings()
    catalog = s["DATABRICKS_CATALOG"]
    # 정의의 source 는 스키마 없는 이름(orders)이라, 그 테이블들이 사는 스키마를 접속의 기본 스키마로 준다.
    schemas = sorted({c["schema"] for c in _definition_columns().get("columns") or [] if c.get("catalog") == catalog})
    if len(schemas) != 1:
        raise ApiError("INVALID_ARGUMENT", f"정의가 읽는 스키마가 하나가 아닙니다: {', '.join(schemas) or '없음'}")
    token = os.environ.get("DATABRICKS_TOKEN_READONLY") or s["DATABRICKS_TOKEN"]
    return token, {"DATABASE_URL": (f"databricks://token:{quote(token, safe='')}@{s['DATABRICKS_HOST']}"
                                    f"?http_path={quote(s['DATABRICKS_HTTP_PATH'], safe='')}"
                                    f"&catalog={quote(catalog, safe='')}&schema={quote(schemas[0], safe='')}"),
                   "DB_SCHEMA": schemas[0], "MAX_ROWS": "200", "QUERY_TIMEOUT": "120"}


def preview(metric: str, by: str | None = None, definition: str | None = None, run: bool = True,
            draft: bool = False) -> dict[str, Any]:
    """지표 값 — `t2s compile <지표> [--by <필드>[__단위]] --run`. 쿼리는 읽기 전용 토큰으로 돈다.

    definition 을 주면 그래프가 아니라 그 정의 파일(게시 전 초안 포함)로 계산한다.
    run=False 면 창고에 묻지 않고 SQL 만 만든다.
    draft=True 면 승인 전 지표와 승인 전 연결을 함께 쓴다. 승인된 것만으로 되는 계산이 달라지지 않게 처음에는 켜지 않는다."""
    if not configured():
        raise ApiError("UPSTREAM_UNAVAILABLE", "시맨틱 그래프 서버(DATAMATES_GRAPH_URL)가 연결되지 않았습니다.",
                       status=503)
    if not _METRIC.match(metric or "") or (by and not _BY.match(by)):
        raise ApiError("INVALID_ARGUMENT", "지표는 «데이터셋.지표», 기준은 «데이터셋.필드[__month]» 모양이어야 합니다.")
    token = None
    env = {**os.environ, "TEXT2SQL_MCP_URL": _base(), "TZ": TIMEZONE,
           "TEXT2SQL_MCP_TOKEN": _token()}
    if run:
        token, db = _database_env()
        env.update(db)
    args = [T2S_BIN, "compile", metric, *(["--by", by] if by else []),
            *(["--run"] if run else ["--dialect", "databricks"]),
            *(["--definition", definition] if definition else []),
            *(["--allow-draft"] if definition or draft else [])]
    started = time.time()
    try:
        out = subprocess.run(args, env=env, capture_output=True, text=True, timeout=180)
    except FileNotFoundError as e:
        raise ApiError("UPSTREAM_UNAVAILABLE", f"t2s 실행 파일을 찾지 못했습니다({T2S_BIN}). "
                       "DATAMATES_T2S_BIN 을 확인해 주세요.", status=503) from e
    except subprocess.TimeoutExpired as e:
        raise ApiError("UPSTREAM_UNAVAILABLE", "지표 계산이 3분 안에 끝나지 않았습니다.", status=503) from e
    try:
        data = json.loads(out.stdout or "{}")
    except ValueError:
        data = {}
    err = data.get("error") or (None if out.returncode == 0 else {"message": (out.stderr or out.stdout)[-300:]})
    if err:
        # t2s 는 승인 전 지표를 스스로 열어 주지만, 연결이 승인 전이면 못 연다. 승인이 이유일 때만 둘 다 켜고 다시 한다.
        code = err.get("code") if isinstance(err, dict) else None
        if code in ("metric_not_approved", "relationship_not_approved") and not (definition or draft):
            return preview(metric, by, None, run, draft=True)
        msg = str(err.get("message") if isinstance(err, dict) else err)
        msg = msg.replace(token, "***") if token else msg
        raise ApiError("INVALID_ARGUMENT", f"지표를 계산하지 못했습니다: {msg}")
    result = data.get("result") or {}
    return {"metric": metric, "by": by, "sql": data.get("sql"), "columns": result.get("columns") or [],
            "rows": result.get("rows") or [], "truncated": bool(result.get("truncated")),
            "elapsed": round(time.time() - started, 2)}


# ---------------------------------------------------------------- 수정 영향도

def impact(model_id: str, sql: str) -> dict[str, Any]:
    """이 SQL 로 저장하면 없어지는, 정의가 읽는 컬럼과 그 위의 지표. 저장 전에 화면이 묻는다."""
    if not configured():
        return {"configured": False, "removed": []}
    entry = manifest.get(model_id)
    if not entry:
        return {"configured": True, "removed": [], "checked": 0}
    catalog = warehouse.catalog()
    used = {c["column"]: c for c in _definition_columns().get("columns") or []
            if c.get("catalog") == catalog and f"{c['schema']}.{c['table']}" == entry["phys"]}
    if not used:
        return {"configured": True, "removed": [], "checked": 0}
    outputs = collineage.output_columns(entry, sql)
    if outputs is None:
        return {"configured": True, "removed": [], "checked": len(used), "unknown": True}
    removed = [{"column": name, "fields": c.get("fields") or [], "metrics": c.get("metrics") or []}
               for name, c in sorted(used.items()) if name not in outputs]
    return {"configured": True, "removed": removed, "checked": len(used)}


if __name__ == "__main__":
    # 자가 점검 (네트워크 없이): 어긋남은 창고에 없는 컬럼만, 영향도는 SQL 에서 빠진 컬럼만 남는다.
    from unittest.mock import patch

    graph = {"version_id": "v1", "model": "m", "columns": [
        {"catalog": "olist", "schema": "silver", "table": "orders", "column": "order_id", "fields": [], "metrics": []},
        {"catalog": "olist", "schema": "silver", "table": "orders", "column": "gone", "fields": ["orders.gone"],
         "metrics": [{"dataset": "orders", "metric": "m1", "status": "approved"}]},
        {"catalog": "other", "schema": "x", "table": "y", "column": "z", "fields": [], "metrics": []},
    ]}
    with patch.dict(os.environ, {"DATAMATES_GRAPH_URL": "http://graph"}), \
            patch(f"{__name__}._definition_columns", return_value=graph), \
            patch.object(warehouse, "catalog", return_value="olist"), \
            patch.object(warehouse, "query", return_value={"rows": [["silver", "orders", "order_id"]]}), \
            patch.object(manifest, "get", return_value={"id": "orders", "phys": "silver.orders"}), \
            patch.object(collineage, "output_columns", return_value=["order_id"]):
        got = drift(refresh=True)
        assert got["checked"] == 2, got
        assert [m["column"] for m in got["missing"]] == ["gone"], got
        hit = impact("orders", "select order_id from x")
        assert [r["column"] for r in hit["removed"]] == ["gone"], hit
    assert _upstream("s.b.c", {"s.b.c": ["s.a.c"], "s.a.c": ["r.a.c"]}) == ["s.a.c", "r.a.c"]
    with patch.dict(os.environ, {"DATAMATES_GRAPH_URL": ""}):
        assert drift(refresh=True) == {"configured": False, "missing": []}
    # 미리보기: 승인이 이유로 막힌 것만 초안을 켜고 한 번 더 한다. 다른 오류는 그대로 알린다.
    for code, calls in (("metric_not_approved", 2), ("relationship_not_approved", 2), ("unknown_metric", 1)):
        ran: list[list[str]] = []

        def fake(args: list[str], **_: Any) -> Any:
            ran.append(args)
            out = {"sql": "select 1"} if "--allow-draft" in args else {"error": {"code": code, "message": "막힘"}}
            return subprocess.CompletedProcess(args, 0, json.dumps(out), "")
        with patch.dict(os.environ, {"DATAMATES_GRAPH_URL": "http://graph"}), patch.object(subprocess, "run", side_effect=fake):
            try:
                assert preview("d.m", run=False)["sql"] == "select 1" and calls == 2, code
            except ApiError:
                assert calls == 1, code
        assert len(ran) == calls, (code, ran)
    for bad in ("x; rm -rf /", "a.b.c", ""):
        assert not _METRIC.match(bad)
    assert _BY.match("orders.order_purchase_timestamp__month") and not _BY.match("orders.x; drop")
    print("graphcheck OK")
