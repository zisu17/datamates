from __future__ import annotations

import re
import time
from typing import Any

import sqlglot
from sqlglot import exp
from sqlglot.errors import SqlglotError

from .. import graphcheck, warehouse
from ..config import LAKE
from ..errors import ApiError


def _refs(spec: dict, key: str, minimum: int, maximum: int) -> list[str]:
    refs = spec.get(key, [])
    if (not isinstance(refs, list) or not minimum <= len(refs) <= maximum
            or not all(isinstance(r, str) and graphcheck._BY.fullmatch(r) for r in refs)
            or len(set(refs)) != len(refs)):
        raise ApiError("INVALID_ARGUMENT", "중복 없이 지표 1~4개와 차원 최대 2개를 선택해 주세요.")
    return refs


def _filters(filters: list, fields: dict) -> list[str]:
    from t2s.ossie import READ

    if not isinstance(filters, list) or len(filters) > 8:
        raise ApiError("INVALID_ARGUMENT", "필터는 최대 8개까지 추가할 수 있습니다.")
    where = []
    for f in filters:
        if not isinstance(f, dict):
            raise ApiError("INVALID_ARGUMENT", "필터 형식을 확인해 주세요.")
        ref, op, value = f.get("field"), f.get("op"), f.get("value")
        if (not isinstance(ref, str) or not graphcheck._METRIC.fullmatch(ref)
                or tuple(ref.split(".")) not in fields or op not in ("=", "!=", "<", "<=", ">", ">=")
                or not isinstance(value, str) or not value.strip() or len(value) > 500 or "\0" in value):
            raise ApiError("INVALID_ARGUMENT", "필터의 차원, 연산자, 값을 확인해 주세요.")
        dtype = fields[tuple(ref.split("."))].get("datatype")
        if dtype in ("Integer", "Decimal", "Float", "Double"):
            if not re.fullmatch(r"-?\d+(?:\.\d+)?", value):
                raise ApiError("INVALID_ARGUMENT", f"{ref} 필터에 숫자를 입력해 주세요.")
            literal = value
        elif dtype == "Boolean":
            if value.lower() not in ("true", "false"):
                raise ApiError("INVALID_ARGUMENT", f"{ref} 필터에 true 또는 false를 입력해 주세요.")
            literal = value.upper()
        else:
            literal = exp.Literal.string(value).sql(dialect=READ)
        where.append(f"{ref} {op} {literal}")
    return where


def _labels(model, dims: list[str], metrics: list[str], rows: list[list]) -> list[str]:
    """차트와 표가 같은 업무 용어와 시간 단위를 쓴다."""
    grains = {"day": "일", "week": "주", "month": "월", "quarter": "분기", "year": "연"}
    labels = []
    for i, ref in enumerate(dims + metrics):
        key, _, grain = ref.rpartition("__")
        if i >= len(dims) or grain not in grains:
            key, grain = ref, ""
        item = model.metrics[ref] if i >= len(dims) else model.fields[tuple(key.split("."))]
        name = (item.get("description") or "").strip().split(". ", 1)[0].rstrip(".")
        label = name if name and len(name) <= 30 and not name.endswith("다") else item["name"]
        if grain:
            label += f" ({grains[grain]})"
            for row in rows:
                if row[i] is None:
                    continue
                date = str(row[i])
                if grain == "quarter":
                    row[i] = f"{date[:4]} Q{(int(date[5:7]) - 1) // 3 + 1}"
                else:
                    row[i] = date[:{"year": 4, "month": 7}.get(grain, 10)]
        labels.append(label)
    return [label if labels.count(label) == 1 else ref for ref, label in zip(dims + metrics, labels)]


def run(spec: dict[str, Any]) -> dict[str, Any]:
    from t2s.engine import SemanticModel

    started = time.monotonic()
    p = graphcheck._file()
    if not p:
        raise ApiError("INVALID_ARGUMENT", "승인된 시맨틱 정의 파일이 없습니다.")
    metrics = _refs(spec, "metrics", 1, 4)
    dims = _refs(spec, "dimensions", 0, 2)
    viz = spec.get("viz", "table")
    if viz != "table" and not (dims and viz in ("line", "bar") or not dims and len(metrics) == 1 and viz == "kpi"):
        raise ApiError("INVALID_ARGUMENT", "지표와 차원에 맞는 차트 유형을 선택해 주세요.")
    cap = graphcheck.MAX_ROWS
    try:
        model = SemanticModel.load(str(p))
        if any(m not in model.metrics or graphcheck._ext(model.metrics[m]).get("status") != "approved" for m in metrics):
            raise ApiError("INVALID_ARGUMENT", "승인된 지표만 사용할 수 있습니다. 지표와 승인 상태를 확인해 주세요.")
        where = _filters(spec.get("filters", []), model.fields)
        compiled = model.compile(metrics=metrics, dimensions=dims, where=where, order_by=dims,
                                 dialect="duckdb", limit=cap + 1, allow_draft=False, draft_joins=False)
        sql = graphcheck._placed(compiled, LAKE)
        tree = sqlglot.parse_one(sql, dialect="duckdb")
        ctes = {c.alias for c in tree.find_all(exp.CTE)}
        models = list(dict.fromkeys(t.name for t in tree.find_all(exp.Table) if t.db or t.name not in ctes))
    except (ValueError, SqlglotError, KeyError) as e:
        raise ApiError("INVALID_ARGUMENT", f"지표와 차원을 함께 계산할 수 없습니다. {e}") from e
    result = warehouse.query(sql)
    rows = [list(r) for r in result["rows"][:cap]]
    headers = _labels(model, dims, metrics, rows)
    return {"columns": result["columns"], "headers": headers, "dims": len(dims), "rows": rows,
            "viz": viz, "rowCount": len(rows), "truncated": len(result["rows"]) > cap, "sql": sql,
            "models": models, "modelId": models[0] if models else metrics[0].split(".")[0],
            "elapsed": round(time.monotonic() - started, 2)}
