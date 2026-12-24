"""DATA MATES — dbt 를 실행 엔진으로 쓰는 데이터 플랫폼의 백엔드.

원칙 하나: dbt 프로젝트 파일이 단일 진실 원천이다.
모델의 SQL·컬럼·설명·의존관계는 models/ 아래 파일에만 있고, API 는 그 파일을
쓰고 manifest.json 을 읽어 화면 모양으로 바꿔 줄 뿐이다. 메타스토어(SQLite)에는
dbt 가 모르는 것 — 파이프라인·폴더·설정·비즈니스 시멘틱 정의 — 만 둔다.

인터페이스는 API 인터페이스 설계서(2026-08-07)를 따른다.
"""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from . import config, dbtproj, errors, manifest, runner, state, store
from .config import PROJECT_DIR
from .routers import (analytics, bootstrap, catalog, credentials, history,
                      ingest,
                      lineage, mart, models, models_extra, pipelines,
                      pipelines_extra, quality, semantic, storage)

API_PREFIX = "/api/v1"

app = FastAPI(
    title="Data Mates API",
    version="1.0.0",
    description=("데이터 모델 · 파이프라인 · 품질 API. "
                 "실행 엔진은 dbt, 창고는 이 컴퓨터의 DuckDB(DuckLake)."),
    openapi_url=f"{API_PREFIX}/openapi.json",
    docs_url="/docs",
)

errors.install(app)


@app.middleware("http")
async def same_origin(request: Request, call_next):
    """이 앱의 화면이 보낸 요청만 받는다.

    로그인이 없는 서버가 사용자의 컴퓨터에 늘 떠 있다. 막지 않으면 브라우저로 연 아무 웹사이트나
    127.0.0.1 로 요청을 보내 데이터를 읽거나 파이프라인을 돌릴 수 있다. 브라우저는 다른 사이트가
    보낸 요청에 Origin 을 반드시 붙이고, 이름을 바꿔 들어오는 수법(DNS rebinding)은 Host 로 드러난다."""
    host = request.headers.get("host", "")
    origin = request.headers.get("origin")
    if host.rsplit(":", 1)[0] not in ("127.0.0.1", "localhost") or (origin and origin != f"http://{host}"):
        return JSONResponse(status_code=403, content={"code": "FORBIDDEN", "message": "이 앱의 화면에서만 쓸 수 있습니다."})
    return await call_next(request)


@app.middleware("http")
async def context_headers(request: Request, call_next):
    """요청이 볼 데이터셋(카탈로그)을 정한다. 이 아래의 모든 코드는 그 데이터셋만 본다(config.tenant).

    고르지 않은 요청은 기본 데이터셋이다. 모르는 이름은 기본으로 넘기지 않고 거절한다 —
    오타 하나로 다른 데이터셋에 저장되면 안 된다. 파일 내려받기는 머리말을 붙일 수 없어 주소의 ?catalog= 로 받는다.
    """
    cat = request.headers.get("X-Catalog") or request.query_params.get("catalog") or next(iter(config.tenants()))
    if cat not in config.tenants():
        # 화면 파일은 그대로 준다. 화면이 떠야 없어진 데이터셋에서 빠져나올 수 있다.
        if request.url.path.startswith(API_PREFIX):
            return JSONResponse({"code": "CATALOG_NOT_FOUND", "message": f"데이터셋 {cat} 이(가) 없습니다."}, status_code=404)
        cat = next(iter(config.tenants()))
    with config.use(cat):
        response = await call_next(request)
    rid = request.headers.get("X-Request-Id")
    if rid:
        response.headers["X-Request-Id"] = rid
    return response


@app.on_event("startup")
def _startup() -> None:
    for cat in config.tenants():
        with config.use(cat):
            store.init()
            _first_parse()
            _sync_ingest()
    runner.start()


@app.on_event("shutdown")
def _shutdown() -> None:
    runner.stop()


def _sync_ingest() -> None:
    """수집이 등록한 원천 목록을 지금 정의로 맞춘다. reparse 는 하지 않는다 —
    기동을 늦추고, 어차피 첫 저장이나 첫 조회에서 갱신된다."""
    from . import ingest
    try:
        jobs = store.ingest_jobs()
        dbtproj.write_sources(ingest.source_tables(jobs))
    except Exception as e:                       # noqa: BLE001
        print(f"[datamates] 원천 목록 갱신 실패 (기동은 계속): {e}")


def _first_parse() -> None:
    """dbt 프로젝트를 처음 연결했으면 카탈로그를 한 번 만든다."""
    if config.DBT_DIR.joinpath("dbt_project.yml").exists() and not config.MANIFEST_PATH.exists():
        try:
            dbtproj.reparse()
        except Exception as e:                   # noqa: BLE001
            print(f"[datamates] dbt 프로젝트를 읽지 못했습니다 (기동은 계속): {e}")


# ---------------------------------------------------------------- 상태

@app.get(f"{API_PREFIX}/health", tags=["meta"])
def health() -> dict[str, Any]:
    """스택이 통하는지 한 번에 본다 — manifest 가 읽히는지."""
    out: dict[str, Any] = {"project_dir": str(PROJECT_DIR), "dbt_dir": str(config.DBT_DIR),
                           "catalog": config.CATALOG, "catalogs": list(config.tenants())}
    try:
        out["manifest"] = manifest.meta()
    except Exception as e:  # noqa: BLE001 — 원인을 그대로 보여주는 게 목적이다
        out["manifest"] = {"error": str(e)}
    return out


@app.post(f"{API_PREFIX}/reparse", tags=["meta"])
def reparse() -> dict[str, Any]:
    """dbt 프로젝트를 밖에서 손댔을 때 카탈로그를 새로 읽는다."""
    dbtproj.reparse()
    state.invalidate()
    return {"ok": True, "manifest": manifest.meta()}


# ---------------------------------------------------------------- 라우터
#
# 등록 순서가 중요하다. models_extra 의 /models/graph 는 models 의 /models/{id} 보다
# 먼저 등록돼야 "graph" 가 model_id 로 잡히지 않는다.
# 마찬가지로 pipelines_extra 의 고정 경로(/pipelines/{id}/config 등)를 먼저 둔다.
for r in (bootstrap.router,
          mart.router, models_extra.router, models.router,
          pipelines_extra.router, pipelines.router,
          ingest.router, catalog.router, quality.router, history.router,
          credentials.router,
          lineage.router, semantic.router, analytics.router, storage.router):
    app.include_router(r, prefix=API_PREFIX)


# 화면을 같은 서버에서 내보낸다 — 설치형이라 진입점이 하나여야 한다.
# (라우터를 모두 등록한 뒤에 마운트해야 "/" 가 API 경로를 가리지 않는다)
UI_DIR = PROJECT_DIR / "ui"


class _FreshStatic(StaticFiles):
    """UI 파일은 매번 재검증하게 한다.

    no-cache는 캐시된 파일을 사용하기 전에 서버에서 변경 여부를 확인하게 한다.
    ETag 가 같으면 304(본문 없음)라 비용은 사실상 없다.
    """

    def file_response(self, *args, **kwargs):
        resp = super().file_response(*args, **kwargs)
        resp.headers["Cache-Control"] = "no-cache"
        return resp


studio = PROJECT_DIR / "desktop" / "studio" / "dist"
if studio.is_dir() and UI_DIR.is_dir():
    # 두 데스크톱 앱이 홈과 서비스 UI를 공유한다. 목록과 검색 모듈만 추가로 제공한다.
    app.mount("/studio/assets", _FreshStatic(directory=studio), name="studio-assets")
    app.mount("/studio", _FreshStatic(directory=UI_DIR, html=True), name="studio")

if UI_DIR.is_dir():
    app.mount("/", _FreshStatic(directory=UI_DIR, html=True), name="ui")
