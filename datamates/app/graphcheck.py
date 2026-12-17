"""시맨틱 정의와 창고가 어긋났는지 — 정의가 읽는 컬럼이 창고에 아직 있는가.

시맨틱 정의(Ossie)의 정본은 Git 이고, 그래프(Neo4j)에 게시된 활성 버전을 Graph MCP 서버가
읽어 준다. 이 모듈은 그 서버의 `POST /read/definition-columns` 로 «활성 정의가 읽는 물리 컬럼»
목록을 받고, Unity Catalog 의 information_schema.columns 와 견준다. 정의에 있는데 창고에
없는 컬럼이 어긋남이다 — dbt 모델에서 컬럼 이름을 바꾸거나 지운 뒤에 생긴다.

**그래프에는 쓰지 않는다.** 그래프에 쓰는 주체는 semantic-definitions 의 게시기 하나다. 어긋난
상태에서는 게시기가 게시를 거절하므로(plan 의 diagnostics), 그래프는 마지막으로 맞았던 정의에
머문다. 그래서 여기서 사람에게 먼저 알려야 한다 — 그대로 두면 에이전트가 없는 컬럼으로 SQL 을 만든다.

그래프 서버 주소(DATAMATES_GRAPH_URL)가 없으면 아무것도 하지 않는다(configured=false).
"""

from __future__ import annotations

import os
import time
from typing import Any

import httpx

from . import warehouse

# 파이프라인은 분 단위로 돈다. 홈이 그릴 때마다 묻지 않도록 짧게 캐시한다.
_CACHE: dict[str, Any] = {"at": 0.0, "data": None}
_TTL = 300.0


def _definition_columns() -> dict[str, Any]:
    url = os.environ["DATAMATES_GRAPH_URL"].rstrip("/").removesuffix("/mcp")
    resp = httpx.post(f"{url}/read/definition-columns", json={}, timeout=15.0,
                      headers={"Authorization": f"Bearer {os.environ.get('DATAMATES_GRAPH_TOKEN', '')}"})
    resp.raise_for_status()
    return resp.json()


def drift(refresh: bool = False) -> dict[str, Any]:
    """{configured, versionId, checked, missing:[{schema, table, column, fields, metrics}], checkedAt}."""
    if not os.environ.get("DATAMATES_GRAPH_URL"):
        return {"configured": False, "missing": []}
    now = time.time()
    if not refresh and _CACHE["data"] and now - _CACHE["at"] < _TTL:
        return _CACHE["data"]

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


if __name__ == "__main__":
    # 자가 점검: 그래프가 말하는 컬럼 중 창고에 없는 것만 남는지 (네트워크 없이).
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
            patch.object(warehouse, "query", return_value={"rows": [["silver", "orders", "order_id"]]}):
        got = drift(refresh=True)
    assert got["checked"] == 2, got
    assert [m["column"] for m in got["missing"]] == ["gone"], got
    with patch.dict(os.environ, {"DATAMATES_GRAPH_URL": ""}):
        assert drift(refresh=True) == {"configured": False, "missing": []}
    print("graphcheck OK")
