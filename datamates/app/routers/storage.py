"""저장소 사용량 — 카탈로그의 Delta 테이블마다 지금 판(version)이 쓰는 바이트를 낸다.

**행 수(/catalog/volume)와 다른 질문이다.** 행 수는 «데이터가 얼마나 있나», 여기는
«저장소를 얼마나 쓰고 있나» 다.

재는 방법 — Unity Catalog 의 테이블 목록(information_schema.tables)을 읽고, 테이블마다
DESCRIBE DETAIL 의 sizeInBytes·numFiles 를 더한다. 카탈로그 전체를 본다 — dbt 가 모르는
테이블(수집 원천, Elementary 관측 테이블, 지워진 모델이 남긴 테이블)까지 세야
«남아 있는 전부» 를 말할 수 있다.

예전(MinIO)과 달리 **지난 판의 파일은 세지 못한다.** Delta 는 VACUUM 전까지 이전 판의
파일을 남기지만 그 크기를 SQL 로 물을 방법이 없다. 그래서 «회수 가능 용량» 은 내지 않고,
점유와 현재 판을 같은 값으로 둔다.
"""

from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter, Query

from .. import manifest, warehouse

router = APIRouter(tags=["storage"])

# 홈이 그릴 때마다 재지 않도록 짧게 캐시한다. 적재·빌드는 분 단위라 5분이면 화면이 뒤처지지 않는다.
_CACHE: dict[str, Any] = {"at": 0.0, "data": None}
_TTL = 300.0


@router.get("/storage")
def storage(refresh: bool = Query(False, description="캐시를 무시하고 다시 센다")) -> dict[str, Any]:
    now = time.time()
    if not refresh and _CACHE["data"] and now - _CACHE["at"] < _TTL:
        return _CACHE["data"]

    listed = warehouse.query(
        f"SELECT table_schema, table_name FROM `{warehouse.catalog()}`.information_schema.tables "
        "WHERE table_schema <> 'information_schema' AND table_type <> 'VIEW'")
    physs = [f"{s}.{t}" for s, t in listed["rows"]]
    details = dict(zip(physs, warehouse.parallel(warehouse.table_detail, physs)))

    entries = {e["phys"]: e for e in manifest.all_entries().values()}
    items = []
    for phys, d in details.items():
        if d is None:           # 그새 지워졌거나 Delta 가 아닌 테이블
            continue
        schema, _, table = phys.partition(".")
        e = entries.get(phys)
        items.append({
            "phys": phys, "schema": schema, "table": table,
            # catalog: dbt 가 아는 테이블(모델·원천). other: 관측(Elementary)·실패 행·잔여 테이블.
            "kind": "catalog" if e else "other",
            "id": e["id"] if e else None,
            "name": e["name"] if e else table,
            "group": e["group"] if e else None,
            "bytes": d["bytes"], "liveBytes": d["bytes"], "objects": d["files"],
        })
    items.sort(key=lambda x: -x["bytes"])

    # 스키마별 집계. 화면이 기본으로 보는 축이다 — 사람이 «내 데이터가 어디에 얼마나 있나» 를
    # 묻는 단위가 스키마다.
    by_schema: dict[str, dict[str, Any]] = {}
    for i in items:
        b = by_schema.setdefault(i["schema"], {
            "schema": i["schema"], "bytes": 0, "liveBytes": 0,
            "tables": 0, "catalogTables": 0, "objects": 0})
        b["bytes"] += i["bytes"]
        b["liveBytes"] += i["bytes"]
        b["tables"] += 1
        b["objects"] += i["objects"]
        b["catalogTables"] += i["kind"] == "catalog"
    for b in by_schema.values():
        # dbt 가 아는 테이블이 하나라도 있으면 이 플랫폼의 «주» 스키마다. 화면은 주 스키마만
        # 이름으로 세우고 나머지(Elementary 관측 스키마 등)를 «기타» 로 접는다.
        b["primary"] = b["catalogTables"] > 0

    total = sum(i["bytes"] for i in items)
    data = {
        "catalog": warehouse.catalog(),
        "totalBytes": total,
        "liveBytes": total,
        "objects": sum(i["objects"] for i in items),
        "bySchema": sorted(by_schema.values(), key=lambda x: -x["bytes"]),
        "items": items,
        "measuredAt": now,
        "note": "Delta 테이블의 지금 판 크기입니다. VACUUM 전까지 남아 있는 지난 판의 파일은 포함하지 않습니다.",
    }
    _CACHE.update(at=now, data=data)
    return data
