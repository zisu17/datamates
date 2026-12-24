"""지표 정의 API (Ossie yaml).

  /semantic/graph*  승인된 정의 읽기, 지표 값 미리보기, 모델 수정 영향도 (graphcheck.py)
  /semantic/local*  지표·테이블 설명 초안 쓰기, 저장 전 값 계산, 승인 (ossie.py)
  /semantic/drift   정의가 읽는 컬럼이 창고에 아직 있는지
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query

from .. import graphcheck, ossie
from ..errors import ApiError

router = APIRouter(prefix="/semantic", tags=["semantic"])


@router.get("/graph")
def get_graph(refresh: bool = Query(False, description="쓰지 않는다. 파일이 바뀌면 늘 새로 읽는다")) -> dict[str, Any]:
    """승인된 지표 정의. 데이터 시맨틱 화면이 그린다."""
    return graphcheck.explore(refresh)


@router.post("/graph/preview")
def post_graph_preview(body: dict[str, Any]) -> dict[str, Any]:
    """지표 값 미리보기 — t2s compile --run. body = {metric: "데이터셋.지표", by?: "데이터셋.필드[__month]", local?: true, run?: false}.

    local 이면 승인된 정의 대신 고치는 중인 정의(초안 포함)로 계산한다. run 이 false 면 SQL 만 만든다."""
    p = ossie.path() if body.get("local") else None
    if body.get("local") and not p:
        raise ApiError("UPSTREAM_UNAVAILABLE", "지표 정의 파일이 없습니다.", status=503)
    return graphcheck.preview(str(body.get("metric") or ""), body.get("by") or None, str(p) if p else None,
                              run=body.get("run") is not False)


@router.post("/graph/impact")
def post_graph_impact(body: dict[str, Any]) -> dict[str, Any]:
    """모델 SQL 을 저장하기 전에, 정의가 읽는 컬럼이 없어지는지. body = {modelId, sql}."""
    return graphcheck.impact(str(body.get("modelId") or ""), str(body.get("sql") or ""))


@router.get("/drift")
def get_drift(refresh: bool = Query(False, description="캐시를 무시하고 다시 견준다")) -> dict[str, Any]:
    """지표 정의가 읽는 컬럼 중 창고에 없는 것."""
    return graphcheck.drift(refresh)


@router.get("/local")
def get_local() -> dict[str, Any]:
    """고치는 중인 정의와, 승인된 정의와의 차이."""
    return ossie.state()


@router.get("/history")
def get_history() -> list[dict]:
    return ossie.history()


@router.post("/local/approve")
def post_local_approve() -> dict[str, Any]:
    """초안을 모두 승인한다. 승인된 정의가 화면의 지표와 홈의 어긋남 확인에 쓰인다."""
    return ossie.approve()


@router.put("/local/datasets/{dataset}")
def put_local_description(dataset: str, body: dict[str, Any]) -> dict[str, Any]:
    """테이블 설명 초안 쓰기. body = {description}. 설명만 바뀐다."""
    return ossie.save_description(dataset, body)


@router.put("/local/metrics/{dataset}/{name}")
def put_local_metric(dataset: str, name: str, body: dict[str, Any]) -> dict[str, Any]:
    """지표 초안 쓰기. body = {expression, description, datatype, synonyms[]}. 승인된 지표도 고치면 초안이 된다."""
    return ossie.save_metric(dataset, name, body)


@router.post("/local/metrics/{dataset}/{name}/preview")
def post_local_metric_preview(dataset: str, name: str, body: dict[str, Any]) -> dict[str, Any]:
    """저장하지 않고 지표 값을 계산한다. body = PUT 과 같은 값 + by?. 정의 파일은 바뀌지 않는다."""
    return ossie.preview_metric(dataset, name, body)


@router.delete("/local/metrics/{dataset}/{name}")
def delete_local_metric(dataset: str, name: str) -> dict[str, Any]:
    """초안 지표만 지운다."""
    return ossie.delete_metric(dataset, name)
