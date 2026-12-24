"""분석 스펙 → SQL.

화면이 이해시켜야 하는 흐름은 하나다.

    데이터 선택 → 시각화 선택 → 차원·측정값 설정 → 결과 확인 → 저장

스펙 (화면이 보내는 것이자, 저장된 차트가 갖는 것의 전부):

    {"modelId": "mart_sales_monthly",
     "viz": "bar",                                   # table|bar|line|pie|kpi
     "dimensions": ["order_month"],
     "metrics": [{"col": "revenue", "agg": "SUM"}],
     "filters": [{"col": "order_count", "op": ">=", "val": 10}],
     "limit": 100}

값은 저장하지 않는다. 대시보드를 열 때마다 같은 스펙으로 다시 계산한다.
"""

from __future__ import annotations

from typing import Any

from .. import manifest, warehouse
from ..errors import ApiError

# 지원 시각화. 늘리지 않는다 — 흐름을 이해시키는 것이 목적이고,
# 옵션이 늘면 그 흐름이 보이지 않는다.
VIZ = {
    "table": {"label": "테이블", "dims": (0, 8), "metrics": (0, 8)},
    "bar":   {"label": "막대",   "dims": (1, 2), "metrics": (1, 4)},
    "line":  {"label": "선",     "dims": (1, 2), "metrics": (1, 4)},
    "pie":   {"label": "원",     "dims": (1, 1), "metrics": (1, 1)},
    "kpi":   {"label": "숫자",   "dims": (0, 0), "metrics": (1, 1)},
}

# 집계 함수. 설명이 필요 없는 것만 둔다.
#
# MEDIAN 을 넣는 이유는, 평균만 있으면 **틀린 답을 주기 때문이다.** 가격·소득·체류시간
# 처럼 오른쪽 꼬리가 긴 분포에서 평균은 소수의 큰 값에 끌려간다. 실거래가로 보면
# 강남구 한 달 매매가의 평균과 중위가 억 단위로 갈린다. 시각화 종류를 늘리지 않는
# 것과 달리, 이것은 «다른 화면» 이 아니라 «맞는 값» 의 문제다.
AGG = {"SUM": "합계", "AVG": "평균", "MEDIAN": "중위값", "MIN": "최소", "MAX": "최대",
       "COUNT": "건수", "COUNT_DISTINCT": "고유 개수"}

# 필터 연산자. 화면에 그대로 나가는 라벨을 함께 둔다.
OPS = {"==": "같음", "!=": "다름", ">": "초과", ">=": "이상",
       "<": "미만", "<=": "이하", "LIKE": "포함", "IS NOT NULL": "값 있음",
       "IS NULL": "값 없음"}
NO_VALUE_OPS = {"IS NOT NULL", "IS NULL"}


def _entry(model_id: str) -> dict[str, Any]:
    e = manifest.all_entries().get(model_id)
    if not e:
        raise ApiError("NOT_FOUND", f"데이터 모델 {model_id} 를 찾을 수 없습니다.", status=404)
    return e


def columns(model_id: str) -> list[dict[str, Any]]:
    """그 모델의 컬럼. 표시 이름은 dbt meta.label, 없으면 컬럼명이다.

    있고 없고의 기준은 창고다 — manifest 에는 문서화된 컬럼만 있다. 순서는 문서화된 것이 먼저다.
    role 은 화면이 차원·측정값 후보를 나누는 힌트다. 강제하지 않는다.
    """
    e = _entry(model_id)
    types = warehouse.columns(e["phys"])
    labels = {c[0]: (c[1] or c[0]) for c in e.get("cols") or []}
    order = [n for n in labels if n in types] + [n for n in types if n not in labels] if types else list(labels)
    out = []
    for name in order:
        t = types.get(name, "").upper()
        role = ("time" if "DATE" in t or "TIME" in t else
                "measure" if any(k in t for k in ("INT", "DEC", "DOUBLE", "FLOAT", "REAL")) else "dimension")
        out.append({"name": name, "label": labels.get(name, name), "type": types.get(name, ""),
                    "desc": (e.get("col_desc") or {}).get(name, ""), "role": role})
    return out


def validate(spec: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    """스펙을 검사하고 (시각화 키, 모델 엔트리)를 준다.

    화면도 같은 규칙으로 막지만 서버가 독립적으로 다시 본다 —
    오류 문장은 서버가 한국어 완성문으로 만든다(errors.py 규약).
    """
    viz = (spec.get("viz") or "table").lower()
    if viz not in VIZ:
        raise ApiError("INVALID_ARGUMENT", f"차트 종류 {viz} 는 지원하지 않습니다.")
    e = _entry(spec.get("modelId") or "")

    names = {c["name"] for c in columns(e["id"])}
    dims = [d for d in (spec.get("dimensions") or []) if d]
    mets = spec.get("metrics") or []

    for d in dims:
        if names and d not in names:
            raise ApiError("INVALID_ARGUMENT", f"{d} 는 이 모델의 컬럼이 아닙니다.")
    for m in mets:
        c = m.get("col")
        if c and names and c not in names:
            raise ApiError("INVALID_ARGUMENT", f"{c} 는 이 모델의 컬럼이 아닙니다.")

    rule = VIZ[viz]
    lo, hi = rule["dims"]
    if not (lo <= len(dims) <= hi):
        what = {"bar": "막대", "line": "선", "pie": "원", "kpi": "숫자",
                "table": "테이블"}[viz]
        raise ApiError("INVALID_ARGUMENT",
                       f"{what} 차트의 차원은 {lo}~{hi}개여야 합니다. "
                       f"현재 {len(dims)}개입니다.")
    lo, hi = rule["metrics"]
    if not (lo <= len(mets) <= hi):
        raise ApiError("INVALID_ARGUMENT",
                       f"측정값은 {lo}~{hi}개여야 합니다. 현재 {len(mets)}개입니다.")
    return viz, e


def _metric(m: dict[str, Any], labels: dict[str, str]) -> tuple[str, str]:
    """(SQL 식, 결과 컬럼 이름)."""
    agg, col = (m.get("agg") or "SUM").upper(), m.get("col")
    if agg not in AGG:
        raise ApiError("INVALID_ARGUMENT", f"집계 방식 {agg} 는 지원하지 않습니다.")
    if not col:
        if agg == "COUNT":
            return "count(*)", "건수"
        raise ApiError("INVALID_ARGUMENT", "측정값의 컬럼을 골라 주세요.")
    q = warehouse.quote(col)
    return (f"count(DISTINCT {q})" if agg == "COUNT_DISTINCT" else f"{agg.lower()}({q})",
            f"{labels.get(col, col)} {AGG[agg]}")


def _where(spec: dict[str, Any], types: dict[str, str]) -> tuple[str, list[Any]]:
    parts, params = [], []
    for f in spec.get("filters") or []:
        col, op = f.get("col"), (f.get("op") or "==").upper()
        if not col:
            continue
        if op not in OPS:
            raise ApiError("INVALID_ARGUMENT", f"필터 연산자 {op} 는 지원하지 않습니다.")
        if col not in types:
            raise ApiError("INVALID_ARGUMENT", f"{col} 는 이 모델의 컬럼이 아닙니다.")
        q = warehouse.quote(col)
        if op in NO_VALUE_OPS:
            parts.append(f"{q} {op}")
            continue
        v = f.get("val")
        if v is None or v == "":
            raise ApiError("INVALID_ARGUMENT", f"필터 「{col}」 의 값을 입력해 주세요.")
        params.append(str(v))
        parts.append(f"contains(lower(CAST({q} AS VARCHAR)), lower(?))" if op == "LIKE"
                     else f"{q} {'=' if op == '==' else op} CAST(? AS {types[col]})")
    return (" WHERE " + " AND ".join(parts) if parts else ""), params


def run(spec: dict[str, Any]) -> dict[str, Any]:
    """스펙을 계산한다 → {columns, headers, rows, rowCount, viz, dims}."""
    if spec.get("semantic") is True:
        from .semantic import run as semantic_run
        return semantic_run(spec)
    viz, e = validate(spec)
    cols = columns(e["id"])
    labels, types = {c["name"]: c["label"] for c in cols}, {c["name"]: c["type"] for c in cols}
    dims = [d for d in spec.get("dimensions") or [] if d]
    mets = [_metric(m, labels) for m in spec.get("metrics") or []]
    # 같은 이름의 측정값이 둘이면 결과 컬럼이 겹친다. 번호를 붙여 가른다.
    names: list[str] = []
    for _, n in mets:
        names.append(n if n not in names else f"{n} {names.count(n) + 1}")
    where, params = _where(spec, types)
    select = [warehouse.quote(d) for d in dims] + [f"{x} AS {warehouse.quote(n)}" for (x, _), n in zip(mets, names)]
    sql = f"SELECT {', '.join(select) or '*'} FROM {warehouse.qualified(e['phys'])}{where}"
    if mets and dims:
        sql += f" GROUP BY {', '.join(str(i + 1) for i in range(len(dims)))}"
    if viz in ("line", "bar") and dims and any(c["name"] == dims[0] and c["role"] == "time" for c in cols):
        sql += " ORDER BY 1"                                    # 시간 축은 시간 순
    elif mets and dims:
        sql += f" ORDER BY {len(dims) + 1} DESC NULLS LAST"      # 나머지는 큰 것부터
    out = warehouse.query(f"{sql} LIMIT {min(int(spec.get('limit') or 100), 1000)}", params)
    midnight = {i for i, c in enumerate(out["columns"]) if "TIME" in types.get(c, "").upper()}
    rows = [[str(v).replace("T", " ") if i in midnight and v is not None else v for i, v in enumerate(r)] for r in out["rows"]]
    return {"columns": out["columns"], "headers": [labels.get(c, c) for c in out["columns"]],
            "rows": rows, "rowCount": len(rows), "viz": viz, "dims": len(dims)}
