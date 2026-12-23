"""경로 설정 — 이 컴퓨터 한 대에서 전부 돈다.

dbt 프로젝트 파일이 단일 진실 원천(SSoT)이므로, 이 모듈이 잡는 경로가 곧
플랫폼이 다루는 세계의 경계다. 메타스토어(SQLite)는 dbt 가 모르는 것만 담는다
— 파이프라인·수집 커넥터·폴더·마트 지정·변경 이력·실행 이력·대시보드.

경로는 두 뿌리로 갈린다.
  PROJECT_DIR  프로그램. 화면과 서버 코드. 맥 앱에서는 앱 꾸러미 안이라 읽기만 한다.
  DATA_DIR     사용자의 것. 맥 앱은 ~/Library/Application Support/DataMates 를 준다.

**데이터셋(테넌트) 하나가 폴더 하나다.** 기본 데이터셋은 DATA_DIR 자체이고, 나머지는 DATA_DIR/datasets/<이름>/ 이다.
어느 쪽이든 안의 모양이 같다.
                 datamates.db   메타스토어
                 warehouse/     창고(DuckLake) — catalog.db 와 Parquet 파일
                 project/       dbt 프로젝트. datamates.yml 에 데이터셋 이름을 적는다
                 semantic/      지표 정의
                 runs/ · logs/  실행 산출물과 로그
요청은 X-Catalog 머리말로 데이터셋을 고른다(main.py). 데이터셋마다 달라지는 값(DBT_DIR · DB_PATH …)은 상수가 아니라
부를 때 정해지므로 `from .config import DBT_DIR` 로 가져오지 말고 `config.DBT_DIR` 로 읽는다(tests/test_tenants.py 가 본다).
manifest 가 돌려주는 경로(`models/...`)는 전부 DBT_DIR 기준이고,
dbt 서브프로세스도 DBT_DIR 에서 돌려야 dbt_project.yml 을 찾는다.
"""

from __future__ import annotations

import contextvars
import os
import re
import sys
from contextlib import contextmanager
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterator

# pyarrow 가 기본으로 쓰는 메모리 관리(mimalloc)는 이 앱에서 죽는다 — 수집 실행마다 새 스레드를 쓰는데, 두 번째 실행의
# 스레드가 첫 할당에서 SIGSEGV 로 끝난다(macOS 27 · pyarrow 25, mi_thread_init). pyarrow 를 불러오기 전에 정해야 한다.
os.environ.setdefault("ARROW_DEFAULT_MEMORY_POOL", "system")

# datamates/app/config.py → datamates/ → 저장소 루트
PROJECT_DIR = Path(__file__).resolve().parents[2]

DATA_DIR = Path(os.environ.get("DATAMATES_HOME") or (PROJECT_DIR / ".datamates")).expanduser().resolve()

# dbt 와 지표 계산기(t2s)를 돌릴 파이썬. 맥 앱의 실행 파일은 파이썬이 아니라서
# (desktop/launcher.c) 꾸러미 안의 파이썬을 따로 알려 준다.
PYTHON = os.environ.get("DATAMATES_PYTHON") or sys.executable
DBT_CMD = [PYTHON, "-c", "from dbt.cli.main import cli; cli()"]
T2S_CMD = [PYTHON, "-m", "t2s.cli"]

# ── 창고 ────────────────────────────────────────────────────────
#
# DuckLake: 데이터는 Parquet 파일, 목록은 SQLite 파일(catalog.db). DuckDB 파일 하나로 두지
# 않는 이유는 dbt 가 별도 프로세스이기 때문이다 — DuckDB 파일은 한 프로세스만 쓸 수 있어서,
# 빌드하는 동안 화면이 아무것도 못 읽는다. SQLite 목록은 여러 프로세스가 함께 붙는다.
# 창고를 붙이는 이름. dbt 프로필의 attach 별칭과 같아야 한다. 창고마다 연결이 따로라 이름은 하나로 둔다.
LAKE = "lake"
# 확장(ducklake · sqlite) 파일이 있는 곳. 앱에 함께 담아 인터넷 없이 켜진다.
DUCKDB_EXT_DIR = Path(os.environ.get("DATAMATES_DUCKDB_EXT") or (PROJECT_DIR / ".build" / "duckdb_ext"))

# 예약 실행과 화면의 시각이 쓰는 시간대.
TIMEZONE = os.environ.get("DATAMATES_TIMEZONE", "Asia/Seoul")


# ── 데이터셋(테넌트) = 카탈로그 ─────────────────────────────────

@dataclass(frozen=True)
class Tenant:
    catalog: str          # 화면과 저장 위치에 쓰는 이름(카탈로그.스키마.테이블)
    name: str             # 사람이 읽는 이름
    home: Path
    dbt_dir: Path
    raw_schema: str


# 카탈로그 이름은 폴더 이름과 주소에, 스키마 이름은 SQL 에 들어간다. 그대로 써도 안전한 글자만 받는다.
_CATALOG_RE = re.compile(r"^[a-z][a-z0-9_]{0,49}$")


def _project_name(dbt_dir: Path) -> str:
    """dbt_project.yml 의 name. manifest 에서 우리 노드와 패키지를 가르는 기준이다.

    dbt 프로젝트는 사용자가 바꿔 끼울 수 있으므로 이름을 박아 두면 다른 프로젝트를 붙이는
    순간 카탈로그가 통째로 빈다. 파일이 없으면 예전 기본값을 쓴다(파싱 전 화면이 죽지 않게).
    """
    try:
        text = (dbt_dir / "dbt_project.yml").read_text(encoding="utf-8")
    except OSError:
        return "analytics"
    m = re.search(r"^name:\s*['\"]?([A-Za-z0-9_]+)", text, re.M)
    return m.group(1) if m else "analytics"


def read_yaml(f: Path) -> dict[str, Any]:
    from ruamel.yaml import YAML
    return (YAML(typ="safe").load(f.read_text(encoding="utf-8")) if f.exists() else None) or {}


def check_name(v: str) -> str:
    if not _CATALOG_RE.match(v):
        raise ValueError(f"카탈로그와 스키마 이름은 영소문자로 시작하고 영소문자·숫자·밑줄만 쓸 수 있습니다 — {v}")
    return v


@lru_cache(maxsize=1)
def tenants() -> dict[str, Tenant]:
    """{카탈로그: 데이터셋}. 기본 데이터셋이 맨 앞이다. 폴더를 더했으면 앱을 다시 켠다."""
    out: dict[str, Tenant] = {}
    more = sorted(d.parent.parent for d in (DATA_DIR / "datasets").glob("*/project/dbt_project.yml"))
    for home in [DATA_DIR, *more]:
        base = home == DATA_DIR
        d = Path((base and os.environ.get("DBT_PROJECT_DIR")) or (home / "project")).expanduser().resolve()
        c = read_yaml(d / "datamates.yml")
        cat = check_name(str(c.get("catalog") or (_project_name(d).lower() if base else home.name)))
        raw = check_name(str(c.get("raw_schema") or os.environ.get("DATAMATES_RAW_SCHEMA") or "bronze").lower())
        if cat in out:
            raise ValueError(f"{home}: 카탈로그 {cat} 이(가) {out[cat].home} 와 겹칩니다.")
        out[cat] = Tenant(cat, str(c.get("name") or cat), home, d, raw)
    return out


_current: contextvars.ContextVar[str | None] = contextvars.ContextVar("catalog", default=None)


def tenant() -> Tenant:
    """지금 요청이 보는 데이터셋."""
    ts = tenants()
    return ts[_current.get() or next(iter(ts))]


@contextmanager
def use(catalog: str) -> Iterator[Tenant]:
    """이 블록 안에서는 그 데이터셋을 본다. 모르는 이름이면 KeyError."""
    t = tenants()[catalog]
    tok = _current.set(catalog)
    try:
        yield t
    finally:
        _current.reset(tok)


_PER_TENANT = {
    "CATALOG": lambda t: t.catalog,
    "DBT_DIR": lambda t: t.dbt_dir,
    "MODELS_DIR": lambda t: t.dbt_dir / "models",
    "TARGET_DIR": lambda t: t.dbt_dir / "target",
    "MANIFEST_PATH": lambda t: t.dbt_dir / "target" / "manifest.json",
    # `dbt docs generate` 가 만든다. 컬럼의 실제 물리 타입이 여기 있다 — 없어도 동작한다.
    "CATALOG_PATH": lambda t: t.dbt_dir / "target" / "catalog.json",
    "DBT_PROJECT_NAME": lambda t: _project_name(t.dbt_dir),
    "DB_PATH": lambda t: t.home / "datamates.db",
    "RUNS_DIR": lambda t: t.home / "runs",
    "LOGS_DIR": lambda t: t.home / "logs",
    "LAKE_CATALOG": lambda t: t.home / "warehouse" / "catalog.db",
    "LAKE_FILES": lambda t: t.home / "warehouse" / "files",
    # 지표 정의(Ossie yaml 하나). published/ 에 있는 같은 이름의 파일이 «승인된 정의» 다.
    "SEMANTIC_DIR": lambda t: t.home / "semantic",
    # 수집이 적재하는 스키마. dbt 는 이 스키마를 source 로만 읽는다.
    "RAW_SCHEMA": lambda t: t.raw_schema,
}


def __getattr__(name: str) -> Any:
    if name in _PER_TENANT:
        return _PER_TENANT[name](tenant())
    raise AttributeError(name)


class Scoped:
    """데이터셋마다 따로 갖는 캐시. 지금 데이터셋의 dict 처럼 쓴다."""

    def __init__(self, **init: Any) -> None:
        self._init, self._all = init, {}

    def _d(self) -> dict[str, Any]:
        return self._all.setdefault(tenant().catalog, dict(self._init))

    def __getitem__(self, k: str) -> Any:
        return self._d()[k]

    def __setitem__(self, k: str, v: Any) -> None:
        self._d()[k] = v

    def update(self, **kw: Any) -> None:
        self._d().update(kw)


# API 가 만든 모델이 들어갈 디렉터리. 손으로 쓴 모델과 섞이지 않게 분리한다.
# dbt 는 models/ 아래면 어디에 있든 같게 취급하므로 동작에는 차이가 없다.
AUTHORED_SUBDIR = "marts"

# 실행 단위 id 의 접두사. 파이프라인은 datamates_pl…, 수집은 datamates_ing… 이 된다.
DAG_PREFIX = "datamates_"


def dbt_env() -> dict[str, str]:
    """dbt 서브프로세스에 넘길 환경변수. 프로필(profiles.yml)이 창고 위치를 여기서 읽는다."""
    env, t = dict(os.environ), tenant()
    env.setdefault("DBT_TARGET", "local")
    env.update(DBT_PROFILES_DIR=str(t.dbt_dir / "profiles"), DATAMATES_RAW_SCHEMA=t.raw_schema,
               DATAMATES_LAKE_CATALOG=str(t.home / "warehouse" / "catalog.db"), DATAMATES_LAKE_FILES=str(t.home / "warehouse" / "files"),
               DATAMATES_DUCKDB_EXT=str(DUCKDB_EXT_DIR), DATAMATES_TIMEZONE=TIMEZONE)
    # 익명 통계 수집이 켜져 있으면 profiles 디렉터리에 .user.yml 을 쓰려 든다.
    env["DO_NOT_TRACK"] = "1"
    env["DBT_USE_COLORS"] = "false"           # 마지막 줄을 화면에 그대로 보여 준다
    env["PYTHONDONTWRITEBYTECODE"] = "1"      # 앱 꾸러미 안에 파일을 쓰면 서명이 깨진다
    return env
