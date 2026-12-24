"""분석 API — 대시보드 목록·보기·만들기.

어느 대시보드가 어느 데이터 모델을 쓰는지, 그 모델이 언제 적재됐는지를 함께 준다.
그 연결이 없으면 분석과 카탈로그가 두 제품이 된다.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from .. import manifest, store, warehouse
from ..analytics import board
from ..analytics import query as qbuild
from ..errors import ApiError, not_found

router = APIRouter(prefix="/analytics", tags=["analytics"])


def _load_times() -> dict[str, str]:
    """모델 id → 마지막 적재 시각. 못 읽으면 빈 값이다 — 있으면 좋고 없어도 되는 정보다."""
    try:
        by_phys = warehouse.load_times()
    except Exception:      # noqa: BLE001
        return {}
    return {mid: by_phys[e["phys"]] for mid, e in manifest.all_entries().items() if e["phys"] in by_phys}


def _upstream_load(model_id: str, times: dict[str, str],
                   _seen: set[str] | None = None) -> str:
    """이 모델의 상류 전체에서 가장 최근 적재 시각.

    직속 상류만 보면 안 된다. 원천이 갱신됐는데 중간 모델도 함께 밀려 있으면
    직속 비교로는 「같다」가 나와 갱신 필요를 놓친다. 뿌리까지 훑는다.
    """
    seen = _seen if _seen is not None else set()
    if model_id in seen:
        return ""                       # 순환은 dbt 가 막지만 방어해 둔다
    seen.add(model_id)
    entries = manifest.all_entries()
    best = ""
    for up in (entries.get(model_id) or {}).get("upstream") or []:
        best = max(best, times.get(up, ""), _upstream_load(up, times, seen))
    return best


def _models(ids: list[str], times: dict[str, str]) -> list[dict[str, Any]]:
    """대시보드가 쓰는 모델. 상류가 더 최신이면 stale — 숫자는 그려지는데 원천보다 오래된 것이
    가장 조용한 실패라 화면이 「갱신 필요」를 띄운다."""
    entries, out = manifest.all_entries(), []
    for mid in dict.fromkeys(ids):
        e = entries.get(mid)
        if not e:
            continue
        mine, up = times.get(mid, ""), _upstream_load(mid, times)
        out.append({"id": mid, "name": e["name"], "phys": e["phys"], "group": e["group"], "kind": e["kind"],
                    "lastLoad": mine, "upstreamLoad": up, "stale": bool(mine and up and up > mine)})
    return out


@router.get("/status")
def status() -> dict[str, Any]:
    return {"ok": True}


@router.get("/assets")
def assets() -> dict[str, Any]:
    """첫 화면이 한 번에 받는 것 — 대시보드와 차트 목록."""
    times, entries = _load_times(), manifest.all_entries()
    dashboards = []
    for d in board.dashboards():
        models = _models(d["modelIds"], times)
        stale = [m["name"] for m in models if m["stale"]]
        dashboards.append({
            "kind": "dashboard", "id": d["id"], "name": d["title"],
            "desc": ", ".join(m["name"] for m in models) or "연결된 데이터 없음",
            "changedAt": store.iso(d["updated_at"]), "favorite": bool(d["favorite"]), "models": models,
            "dataUpdated": max((m["lastLoad"] for m in models), default=""),
            "staleModels": stale, "needsRefresh": bool(stale)})
    charts = [{"kind": "chart", "id": c["id"], "name": c["name"], "modelId": c["model_id"],
               "desc": (entries.get(c["model_id"]) or {}).get("name") or "연결된 데이터 없음",
               "changedAt": store.iso(c["updated_at"]), "favorite": bool(c["favorite"])} for c in board.charts()]
    recent = sorted(dashboards, key=lambda x: x["changedAt"], reverse=True)[:6]
    return {"recent": recent, "dashboards": dashboards, "charts": charts, "shared": [], "sharingAvailable": False}


def _kind(kind: str) -> str:
    if kind not in ("dashboard", "chart"):
        raise ApiError("INVALID_ARGUMENT", f"{kind} 는 지원하지 않습니다.")
    return kind


@router.post("/assets/{kind}/{obj_id}/favorite")
def toggle_favorite(kind: str, obj_id: int, body: dict[str, Any]) -> dict[str, Any]:
    on = bool(body.get("on"))
    board.set_favorite(_kind(kind), obj_id, on)
    return {"kind": kind, "id": obj_id, "favorite": on}


@router.delete("/assets/{kind}/{obj_id}")
def delete_asset(kind: str, obj_id: int) -> dict[str, Any]:
    """데이터는 건드리지 않는다 — 분석 자산만 지운다."""
    board.delete(_kind(kind), obj_id)
    return {"deleted": True, "kind": kind, "id": obj_id}


@router.get("/dashboards/{dash_id}/charts")
def dashboard_charts(dash_id: int) -> dict[str, Any]:
    """대시보드의 차트와 지금 값(ui/dash.html 이 그린다). 하나가 실패해도 나머지는 나온다."""
    d = board.dashboard(dash_id)
    if not d:
        raise not_found("대시보드")
    items = []
    for c in board.items(dash_id):
        item = {"id": c["id"], "name": c["name"], "wide": bool(c["wide"]), "viz": c["spec"].get("viz") or "table", "error": ""}
        try:
            item.update(qbuild.run(c["spec"]))
        except ApiError as e:
            item["error"] = e.message
        items.append(item)
    return {"dashboardId": dash_id, "title": d["title"], "items": items, "total": len(items)}


@router.put("/dashboards/{dash_id}")
def put_dashboard(dash_id: int, body: dict[str, Any]) -> dict[str, Any]:
    """이름과 차트 배치를 바꾼다. body = {title?, items?: [{id, wide}]}. items 에서 빠진 차트는 대시보드에서 내려간다."""
    if not board.dashboard(dash_id):
        raise not_found("대시보드")
    title = body.get("title")
    if title is not None and not str(title).strip():
        raise ApiError("INVALID_ARGUMENT", "대시보드 이름을 입력해 주세요.")
    board.arrange(dash_id, title and str(title).strip(), body.get("items"))
    return {"id": dash_id}


@router.get("/build/options")
def build_options() -> dict[str, Any]:
    """화면 C 가 처음 한 번 받는 것 — 고를 수 있는 것들의 목록.

    시각화·집계·연산자를 서버가 주는 이유는 규칙이 한 곳에만 있어야 하기 때문이다.
    화면에 하드코딩하면 서버 검증과 어긋나는 순간 사용자가 이유를 알 수 없게 된다.

    **고를 수 있는 것은 DATA MART 뿐이다.** SOURCE 나 중간 데이터 모델을 열어
    두면 분석마다 다른 가공 단계를 보게 되고, 같은 지표가 화면마다 다른 값으로
    나온다. 무엇을 분석에 내보낼지는 데이터 모델 화면에서 «마트로 지정» 하는
    한 번의 결정으로 정한다.
    """
    marts = store.marts()
    models = []
    for mid, e in manifest.all_entries().items():
        if mid not in marts:
            continue          # 마트가 아닌 모델은 분석에서 고를 수 없다
        models.append({
            "id": mid, "name": e.get("name"), "phys": e.get("phys"),
            "group": "DATA MART", "kind": e.get("kind"),
            "desc": (e.get("desc") or "").strip(),
            # 목록 화면의 「분석 대상 데이터」 표가 쓴다. 행 수를 주지 않는 이유는
            # 마트마다 count 질의를 돌려야 해서다 — 목록 한 번에 마트 수만큼
            # 웨어하우스 왕복이 생긴다. 컬럼 수는 manifest 에 이미 있다.
            "cols": len(e.get("cols") or []),
        })
    models.sort(key=lambda m: m["name"] or "")
    return {
        "models": models,
        "martCount": len(marts),
        "viz": [{"key": k, "label": v["label"],
                 "dims": list(v["dims"]), "metrics": list(v["metrics"])}
                for k, v in qbuild.VIZ.items()],
        "agg": [{"key": k, "label": v} for k, v in qbuild.AGG.items()],
        "ops": [{"key": k, "label": v,
                 "needsValue": k not in qbuild.NO_VALUE_OPS}
                for k, v in qbuild.OPS.items()],
    }


@router.get("/build/models/{model_id}/columns")
def build_columns(model_id: str) -> dict[str, Any]:
    e = manifest.all_entries().get(model_id)
    if not e:
        return {"modelId": model_id, "columns": [], "known": False}
    return {"modelId": model_id, "name": e["name"], "columns": qbuild.columns(model_id), "known": True}


@router.post("/build/run")
def build_run(spec: dict[str, Any]) -> dict[str, Any]:
    """분석 실행. 저장과 분리돼 있다 — 사용자가 결과를 먼저 보고 저장할지 정한다."""
    return qbuild.run(spec)


@router.post("/build/save")
def build_save(body: dict[str, Any]) -> dict[str, Any]:
    """차트를 저장하고, 원하면 대시보드에 올린다. body = { name, spec, dashboardId?, newDashboardTitle? }"""
    spec, name = body.get("spec") or {}, (body.get("name") or "").strip()
    if not name:
        raise ApiError("INVALID_ARGUMENT", "차트 이름을 입력해 주세요.")
    if spec.get("semantic") is True:
        # 승인 정의로 다시 검증한다. 클라이언트의 SQL과 모델 ID는 저장하지 않는다.
        spec = {k: spec[k] for k in ("semantic", "metrics", "dimensions", "filters", "viz") if k in spec}
        result = qbuild.run(spec)
        spec.update(modelId=result["modelId"], modelIds=result["models"])
    else:
        qbuild.validate(spec)
    title, dash_id = (body.get("newDashboardTitle") or "").strip(), body.get("dashboardId")
    if title:
        dash_id = board.create_dashboard(title)
    elif dash_id and not board.dashboard(int(dash_id)):
        raise not_found("대시보드")
    chart_id = board.create_chart(name, spec, int(dash_id) if dash_id else None)
    return {"chartId": chart_id, "dashboardId": int(dash_id) if dash_id else None, "name": name}


def model_analyses(model_id: str) -> dict[str, Any]:
    """이 모델(= DATA MART)을 쓰는 분석. 마트 지정 해제를 막는 근거다."""
    return {"analyses": [{"id": c["id"], "name": c["name"]} for c in board.charts() if model_id in c["modelIds"]],
            "dashboards": []}


@router.get("/models/{model_id}/usage")
def model_usage(model_id: str) -> dict[str, Any]:
    """이 모델을 사용하는 대시보드."""
    if model_id not in manifest.all_entries():
        return {"modelId": model_id, "dashboards": [], "known": False}
    return {"modelId": model_id, "known": True,
            "dashboards": [{"id": d["id"], "title": d["title"]} for d in board.dashboards() if model_id in d["modelIds"]]}
