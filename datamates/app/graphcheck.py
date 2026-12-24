"""지표 정의 읽기 — 어긋남 확인, 탐색, 지표 값 미리보기, 수정 영향도.

정의(Ossie yaml)는 앱 데이터 폴더의 파일이다(ossie.py). 이 모듈은 읽기만 한다.

  drift()    정의가 읽는 컬럼 중 창고에 없는 것. dbt 모델에서 컬럼 이름을 바꾸거나 지운 뒤에 생긴다.
  explore()  승인된 정의의 데이터셋·필드·지표와, 지표가 읽는 컬럼과 그 상류.
  preview()  지표 값. t2s 가 정의대로 SQL 을 만들고 그 SQL 을 창고에서 돌린다. LLM 을 쓰지 않는다.
  impact()   모델 SQL 을 저장하기 전에, 정의가 읽는 컬럼이 없어지는지.
"""

from __future__ import annotations

import json
import re
import subprocess
import time
from pathlib import Path
from typing import Any

import sqlglot
from ruamel.yaml import YAML
from sqlglot import exp
from sqlglot.errors import SqlglotError
from sqlglot.lineage import lineage

from . import collineage, manifest, warehouse
from .config import LAKE, T2S_CMD, dbt_env
from .errors import ApiError

MAX_ROWS = 200
_METRIC = re.compile(r"^[A-Za-z_]\w*(\.[A-Za-z_]\w*)?$")
_BY = re.compile(r"^[A-Za-z_]\w*\.[A-Za-z_]\w*(__(day|week|month|quarter|year))?$")
# 파일(경로·수정 시각) → 읽은 정의. 파일은 저장할 때만 바뀐다.
_DOCS: dict[tuple[str, float], dict[str, Any]] = {}


def _file() -> Path | None:
    """승인된 정의 파일."""
    from . import ossie
    return ossie.published_path()


def configured() -> bool:
    return _file() is not None


def load(p: Path) -> dict[str, Any]:
    key = (str(p), p.stat().st_mtime)
    doc = _DOCS.get(key)
    if doc is None:
        doc = YAML(typ="safe").load(p.read_text(encoding="utf-8"))
        _DOCS.clear()
        _DOCS[key] = doc
    return doc


def _ext(item: dict[str, Any]) -> dict[str, Any]:
    """TEXT2SQL 확장 값(승인 상태 등). t2s 와 같은 규칙으로 읽는다."""
    for key in ("nonportable_extensions", "custom_extensions"):
        for entry in item.get(key) or []:
            if entry.get("vendor_name") == "TEXT2SQL":
                data = entry.get("data") or {}
                return json.loads(data) if isinstance(data, str) else dict(data)
    return {}


# ---------------------------------------------------------------- 정의 → 물리 컬럼

def sql_of(item: dict[str, Any], key: str = "expression") -> str:
    e = item.get(key)
    if isinstance(e, dict):
        e = e.get("sql") or next((d["expression"] for d in e.get("dialects") or []), "")
    return str(e or "")


def _phys(table: str) -> str:
    """정의의 테이블 이름(orders) → 창고의 위치(silver.orders). 모르는 이름은 그대로 둔다."""
    e = manifest.get(table)
    return e["phys"] if e else table


def _source_columns(ds: dict[str, Any], names: set[str]) -> dict[str, list[str]]:
    """데이터셋의 컬럼 이름 → 창고의 컬럼(«스키마.테이블.컬럼»). source 는 테이블 이름이거나 SELECT 다."""
    source = sql_of(ds, "source")
    if not re.search(r"\s", source.strip()):
        return {n: [f"{_phys(source)}.{n}"] for n in names}
    out: dict[str, list[str]] = {}
    for n in names:
        try:
            leaves = [x for x in lineage(n, source, schema={}, dialect="duckdb").walk() if isinstance(x.expression, exp.Table)]
        except (SqlglotError, ValueError):      # source 가 내놓지 않는 이름
            continue
        out[n] = [f"{_phys(x.expression.name)}.{x.name.split('.')[-1]}" for x in leaves]
    return out


def _names(sql: str) -> set[str]:
    """식이 읽는 컬럼 이름. 날짜 차이의 단위(DATEDIFF(day, …))는 컬럼이 아니다."""
    tree = sqlglot.parse_one(sql, dialect="duckdb")
    return {c.name for c in tree.find_all(exp.Column)}


def _definition_columns(p: Path | None = None) -> list[dict[str, Any]]:
    """정의가 읽는 창고 컬럼과, 그 컬럼을 쓰는 필드·지표."""
    p = p or _file()
    if not p:
        return []
    cols: dict[str, dict[str, Any]] = {}
    for ds in load(p).get("datasets") or []:
        fields = {f["name"]: _names(sql_of(f)) for f in ds.get("fields") or []}
        metrics = {m["name"]: (m, _names(sql_of(m))) for m in ds.get("metrics") or []}

        def base(names: set[str]) -> set[str]:      # 필드 이름을 그 필드가 읽는 컬럼으로 바꾼다
            return set().union(*(fields[n] if n in fields else {n} for n in names)) if names else set()

        phys = _source_columns(ds, set().union(*fields.values(), *(base(n) for _m, n in metrics.values())))

        def add(names: set[str], kind: str, value: Any) -> None:
            for col in sorted({c for n in names for c in phys.get(n, [])}):
                cols.setdefault(col, {"fields": [], "metrics": []})[kind].append(value)

        for name, used in fields.items():
            add(used, "fields", f"{ds['name']}.{name}")
        for name, (m, used) in metrics.items():
            add(base(used), "metrics", {"dataset": ds["name"], "metric": name, "status": _ext(m).get("status", "draft")})
    out = []
    for col, use in cols.items():
        parts = col.split(".")
        if len(parts) == 3:
            out.append({"schema": parts[0], "table": parts[1], "column": parts[2], **use})
    return out


# ---------------------------------------------------------------- 어긋남

def drift(refresh: bool = False) -> dict[str, Any]:
    """{configured, checked, missing:[{schema, table, column, fields, metrics}], checkedAt}."""
    if not configured():
        return {"configured": False, "missing": []}
    wanted = _definition_columns()
    have = {t: set(warehouse.columns(t)) for t in {f"{c['schema']}.{c['table']}" for c in wanted}}
    missing = [c for c in wanted if c["column"] not in have[f"{c['schema']}.{c['table']}"]]
    return {"configured": True, "checked": len(wanted), "missing": missing, "checkedAt": time.time()}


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


def _derived(sql: str) -> bool:
    """집계 결과끼리 또는 집계 결과와 상수를 사칙연산한 식을 분류한다."""
    try:
        tree = sqlglot.parse_one(sql, read="snowflake")
    except SqlglotError:
        return False
    return any(node.find(exp.AggFunc) is not None for node in tree.walk()
               if isinstance(node, (exp.Add, exp.Sub, exp.Mul, exp.Div)))


def explore(refresh: bool = False) -> dict[str, Any]:
    """승인된 지표 정의 — 데이터 시맨틱 화면이 그린다."""
    p = _file()
    if not p:
        return {"configured": False}
    doc = load(p)
    by_field: dict[str, list[str]] = {}
    by_metric: dict[tuple[str, str], list[str]] = {}
    for c in _definition_columns(p):
        key = f"{c['schema']}.{c['table']}.{c['column']}"
        for f in c["fields"]:
            by_field.setdefault(f, []).append(key)
        for m in c["metrics"]:
            by_metric.setdefault((m["dataset"], m["metric"]), []).append(key)

    # 물리 쪽: dbt 계보로 그 컬럼의 상류를 잇는다.
    lin = collineage.compute()
    phys = {n["id"]: n["phys"] for n in lin["nodes"]}
    edges: dict[str, list[str]] = {}
    for e in lin["columnEdges"]:
        if e["toId"] in phys and e["fromId"] in phys:
            edges.setdefault(f"{phys[e['toId']]}.{e['toCol']}", []).append(f"{phys[e['fromId']]}.{e['fromCol']}")

    def metric(ds: str, m: dict[str, Any]) -> dict[str, Any]:
        return {"dataset": ds, "name": m["name"], "ref": f"{ds}.{m['name']}",
                "description": m.get("description") or "", "datatype": m.get("datatype") or "",
                "expression": sql_of(m), "derived": _derived(sql_of(m)), "status": _ext(m).get("status", "draft"),
                "synonyms": (m.get("ai_context") or {}).get("synonyms") or [],
                "columns": [{"column": c, "upstream": _upstream(c, edges)}
                            for c in sorted(set(by_metric.get((ds, m["name"]), [])))]}

    datasets = [{
        "name": ds["name"], "description": ds.get("description") or "", "source": sql_of(ds, "source"),
        "primaryKey": ds.get("primary_key") or [],
        "uniqueKeys": ds.get("unique_keys") or [],
        "fields": [{"name": f["name"], "expression": sql_of(f),
                    "synonyms": (f.get("ai_context") or {}).get("synonyms") or [], "datatype": f.get("datatype") or "", "description": f.get("description") or "",
                    "columns": sorted(set(by_field.get(f"{ds['name']}.{f['name']}", [])))} for f in ds.get("fields") or []],
        "metrics": [metric(ds["name"], m) for m in ds.get("metrics") or []],
    } for ds in doc.get("datasets") or []]
    return {"configured": True, "model": doc.get("name"), "revision": _ext(doc).get("revision"),
            "datasetsTotal": len(datasets), "datasets": datasets, "modelMetrics": [],
            "joins": [{"name": j.get("name"), "from": j.get("from"), "to": j.get("to"),
                       "fromColumns": j.get("from_columns") or [], "toColumns": j.get("to_columns") or [],
                       "status": _ext(j).get("status", "draft")} for j in doc.get("relationships") or []]}


# ---------------------------------------------------------------- 지표 미리보기

def _placed(sql: str, catalog: str = "") -> str:
    """t2s 가 만든 SQL 의 테이블 이름에 창고 위치를 붙인다(orders → silver.orders)."""
    tree = sqlglot.parse_one(sql, dialect="duckdb")
    ctes = {c.alias for c in tree.find_all(exp.CTE)}
    for t in list(tree.find_all(exp.Table)):
        if t.db or t.name in ctes:
            continue
        schema, _, name = _phys(t.name).rpartition(".")
        if schema:
            new = exp.table_(name, db=schema, catalog=catalog or None, quoted=bool(catalog))
            new.set("alias", t.args.get("alias") or exp.TableAlias(this=exp.to_identifier(t.name)))
            t.replace(new)
    return tree.sql(dialect="duckdb", pretty=True)


def preview(metric: str, by: str | None = None, definition: str | None = None, run: bool = True) -> dict[str, Any]:
    """지표 값. definition 을 주면 승인된 정의가 아니라 그 파일(초안 포함)로 계산한다.
    run=False 면 창고에 묻지 않고 SQL 만 만든다."""
    p = definition or _file()
    if not p:
        raise ApiError("UPSTREAM_UNAVAILABLE", "지표 정의 파일이 없습니다.", status=503)
    if not _METRIC.match(metric or "") or (by and not _BY.match(by)):
        raise ApiError("INVALID_ARGUMENT", "지표는 «데이터셋.지표», 기준은 «데이터셋.필드[__month]» 모양이어야 합니다.")
    started = time.time()
    try:
        out = subprocess.run([*T2S_CMD, "compile", metric, *(["--by", by] if by else []), "--dialect", "duckdb",
                              "--definition", str(p), "--allow-draft"],
                             env=dbt_env(), capture_output=True, text=True, encoding="utf-8", timeout=60)
        data = json.loads(out.stdout or "{}")
    except (OSError, ValueError, subprocess.TimeoutExpired) as e:
        raise ApiError("UPSTREAM_UNAVAILABLE", f"지표 계산기를 실행하지 못했습니다: {type(e).__name__}", status=503) from e
    err = data.get("error") or (None if data.get("sql") else {"message": (out.stderr or out.stdout)[-300:]})
    if err:
        raise ApiError("INVALID_ARGUMENT", f"지표를 계산하지 못했습니다: {err.get('message') if isinstance(err, dict) else err}")
    result: dict[str, Any] = {"columns": [], "rows": []}
    if run:
        try:
            result = warehouse.query(f"SELECT * FROM ({_placed(data['sql'], LAKE)}) LIMIT {MAX_ROWS + 1}")
        except ApiError as e:
            raise ApiError("INVALID_ARGUMENT", f"지표를 계산하지 못했습니다: {(e.details or {}).get('error') or e.message}") from e
    return {"metric": metric, "by": by, "sql": _placed(data["sql"]), "columns": result["columns"],
            "rows": result["rows"][:MAX_ROWS], "truncated": len(result["rows"]) > MAX_ROWS,
            "elapsed": round(time.time() - started, 2)}


# ---------------------------------------------------------------- 수정 영향도

def impact(model_id: str, sql: str) -> dict[str, Any]:
    """이 SQL 로 저장하면 없어지는, 정의가 읽는 컬럼과 그 위의 지표. 저장 전에 화면이 묻는다."""
    if not configured():
        return {"configured": False, "removed": []}
    entry = manifest.get(model_id)
    if not entry:
        return {"configured": True, "removed": [], "checked": 0}
    used = {c["column"]: c for c in _definition_columns() if f"{c['schema']}.{c['table']}" == entry["phys"]}
    if not used:
        return {"configured": True, "removed": [], "checked": 0}
    outputs = collineage.output_columns(entry, sql)
    if outputs is None:
        return {"configured": True, "removed": [], "checked": len(used), "unknown": True}
    removed = [{"column": name, "fields": c["fields"], "metrics": c["metrics"]}
               for name, c in sorted(used.items()) if name not in outputs]
    return {"configured": True, "removed": removed, "checked": len(used)}


if __name__ == "__main__":
    # 자가 점검 (창고 없이): 정의가 읽는 컬럼 찾기와 SQL 에 위치 붙이기.
    import tempfile
    from unittest.mock import patch
    doc = """
name: m
datasets:
  - {name: orders, source: orders, fields: [{name: id, expression: {sql: order_id}}],
     metrics: [{name: n, expression: {sql: "COUNT(id) FILTER (WHERE DATEDIFF(day, a, b) > 0)"}}]}
  - {name: lines, source: "SELECT i.price, o.status FROM items AS i LEFT JOIN orders AS o ON o.order_id = i.order_id",
     metrics: [{name: rev, expression: {sql: "SUM(price) FILTER (WHERE status = 'x')"}}]}
"""
    with tempfile.NamedTemporaryFile("w", suffix=".yaml") as f, \
            patch.object(manifest, "get", side_effect=lambda n: {"phys": f"silver.{n}"}):
        f.write(doc)
        f.flush()
        got = {f"{c['schema']}.{c['table']}.{c['column']}": [m["metric"] for m in c["metrics"]]
               for c in _definition_columns(Path(f.name))}
        assert got == {"silver.orders.order_id": ["n"], "silver.orders.a": ["n"], "silver.orders.b": ["n"],
                       "silver.items.price": ["rev"], "silver.orders.status": ["rev"]}, got
        assert _placed("SELECT orders.a FROM orders AS orders") == "SELECT\n  orders.a\nFROM silver.orders AS orders"
        assert '"silver"."orders" AS orders' in _placed("SELECT orders.a FROM orders", LAKE)
    assert _upstream("s.b.c", {"s.b.c": ["s.a.c"], "s.a.c": ["r.a.c"]}) == ["s.a.c", "r.a.c"]
    assert not _METRIC.match("x; rm -rf /") and not _BY.match("orders.x; drop")
    print("graphcheck OK")
