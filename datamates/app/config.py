"""경로·접속 설정.

dbt 프로젝트 파일이 단일 진실 원천(SSoT)이므로, 이 모듈이 잡는 경로가 곧
플랫폼이 다루는 세계의 경계다. 메타스토어(Postgres)는 dbt 가 모르는 것만 담는다
— 파이프라인·수집 커넥터·폴더·마트 지정·변경 이력·비즈니스 시멘틱 정의.

Postgres 인스턴스 하나가 데이터베이스를 나눠 쓴다:
  datamates  메타스토어        airflow   Airflow 메타DB

웨어하우스는 Databricks 다. 데이터는 Delta 테이블, 물리 메타데이터는 Unity Catalog 에
있고, 이 서버는 SQL 창고(warehouse)를 거쳐서만 읽고 쓴다(warehouse.py · ingest.py).

경로는 두 뿌리로 갈린다.
  PROJECT_DIR  저장소 루트. 플랫폼이 소유하는 것 — 화면·DAG·메타스토어·venv.
  DBT_DIR      dbt 프로젝트. dbt 가 소유하는 것 — 모델·프로필·산출물.
manifest 가 돌려주는 경로(`models/...`)는 전부 DBT_DIR 기준이고,
dbt 서브프로세스도 DBT_DIR 에서 돌려야 dbt_project.yml 을 찾는다.

DBT_DIR은 저장소 밖의 경로도 사용할 수 있다. `DBT_PROJECT_DIR`을 지정하지 않으면
저장소 안의 dbt/를 사용한다.

**데이터셋(테넌트)의 경계는 Unity Catalog 의 카탈로그다.** `카탈로그.스키마.테이블` 세 단계에서
카탈로그가 데이터셋, 스키마가 단계(bronze·silver·gold·ops), 테이블이 모델이다. 카탈로그 이름
하나가 나머지를 모두 정한다 — 아래 «데이터셋» 절 참고. 데이터셋마다 달라지는 값(DBT_DIR ·
RAW_SCHEMA · DATABASE_URL …)은 상수가 아니라 부를 때 정해지므로 `from .config import DBT_DIR`
로 가져오지 말고 `config.DBT_DIR` 로 읽는다.
"""

from __future__ import annotations

import contextvars
import json
import os
import re
from contextlib import contextmanager
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterator
from urllib.parse import urlsplit, urlunsplit

# datamates/app/config.py → datamates/ → 저장소 루트
PROJECT_DIR = Path(__file__).resolve().parents[2]

DAGS_DIR = PROJECT_DIR / "dags"

# dbt 실행 파일. 호스트에서는 저장소의 .venv 를 쓴다.
# 컨테이너에서는 이 값을 이미지 안의 dbt venv(/opt/dbt-venv/bin/dbt)로 갈아 끼운다 —
# 저장소를 통째로 마운트하므로 .venv 도 같이 들어오지만 그 안은 macOS 바이너리라
# 리눅스 컨테이너에서 실행되지 않는다. 조용히 «dbt 를 못 찾는다»로 끝나지 않도록
# 경로 자체를 환경변수로 분기한다.
DBT_BIN = Path(os.environ.get("DATAMATES_DBT_BIN")
               or PROJECT_DIR / ".venv" / "bin" / "dbt")

# 실행 산출물(수집 로그 등). dbt 산출물과 섞이지 않도록 target/ 바깥에 둔다
# (dbt clean 이 target/ 을 통째로 지운다).
DATA_DIR = PROJECT_DIR / ".datamates"

# 메타스토어는 Airflow 메타DB와 카탈로그가 사용하는 Postgres 인스턴스에 연결한다.
# 서버는 호스트에서 도는데(datamates/run.sh) 컨테이너 안에서 돌릴 때도 있어서
# 호스트 이름을 환경변수로 뺀다 — 컨테이너에서는 postgres, 호스트에서는 localhost.
_DATABASE_URL = os.environ.get(
    "DATAMATES_DATABASE_URL",
    "postgresql://{u}:{p}@{h}:{port}/datamates".format(
        u=os.environ.get("POSTGRES_USER", "datamates"),
        p=os.environ.get("POSTGRES_PASSWORD", "datamates"),
        h=os.environ.get("POSTGRES_HOST", "localhost"),
        port=os.environ.get("POSTGRES_PORT", "5432")))



@lru_cache(maxsize=None)
def _project_name(dbt_dir: Path) -> str:
    """dbt_project.yml 의 name. manifest 에서 우리 노드와 패키지(elementary 등)를 가르는 기준이다.

    dbt 프로젝트는 저장소 밖에서 오므로 이름을 박아 두면 다른 프로젝트를 붙이는 순간
    카탈로그가 통째로 빈다. 파일이 없으면 예전 기본값을 쓴다(파싱 전 화면이 죽지 않게).
    """
    try:
        text = (dbt_dir / "dbt_project.yml").read_text(encoding="utf-8")
    except OSError:
        return "analytics"
    m = re.search(r"^name:\s*['\"]?([A-Za-z0-9_]+)", text, re.M)
    return m.group(1) if m else "analytics"

# API 가 만든 모델이 들어갈 디렉터리. 손으로 쓴 모델과 섞이지 않게 분리한다.
# dbt 는 models/ 아래면 어디에 있든 같게 취급하므로 동작에는 차이가 없다.
AUTHORED_SUBDIR = "marts"

# 생성한 DAG 파일 접두사. 이 접두사가 붙은 파일만 API 가 지우고 다시 쓴다.
# 손으로 만든 DAG(dbt_smoke.py 등)을 건드리지 않기 위한 안전장치다.
DAG_PREFIX = "datamates_"

AIRFLOW_BASE_URL = os.environ.get("AIRFLOW_BASE_URL", "http://localhost:8080")
AIRFLOW_USER = os.environ.get("AIRFLOW_USER", "admin")

# ── 분석(Superset) ─────────────────────────────────────────────
#
# 사용자는 Superset 주소를 모른다. 브라우저는 이 서버의 /superset/* 만 부르고,
# 그 요청을 analytics/proxy.py 가 아래 주소로 중계한다.
#
# 기본값이 localhost 인 것은 **이 서버가 호스트에서 돌기 때문**이다(datamates/run.sh).
# 그래서 compose 는 8088 을 127.0.0.1 에만 묶어 둔다 — 다른 기기에서는 닿지 않지만
# 같은 기기에서는 닿는다. 이 서버까지 컨테이너로 옮기면
# SUPERSET_BASE_URL=http://superset:8088 로 바꾸고 포트 바인딩을 지울 수 있다.
SUPERSET_BASE_URL = os.environ.get("SUPERSET_BASE_URL", "http://localhost:8088")
SUPERSET_USER = os.environ.get("SUPERSET_ADMIN_USER", "admin")

# 프록시가 브라우저에게 노출하는 접두사. Superset 이 만드는 절대 경로도
# 이 값이 붙어 나오도록 X-Forwarded-Prefix 로 함께 넘긴다.
SUPERSET_PREFIX = "/superset"


def superset_password() -> str:
    """서비스 계정 비밀번호. 권한 모델이 없으므로 계정은 이 하나뿐이다."""
    return os.environ.get("SUPERSET_ADMIN_PASSWORD", "admin")

# 컨테이너 안에서 dbt 를 실행할 때 쓰는 경로. dags/ 가 생성하는 DAG 이 이 값을 쓴다.
CONTAINER_DBT_BIN = "/opt/dbt-venv/bin/dbt"

# 컨테이너에서 본 Data Mates API. 수집 DAG 이 이 주소로 적재를 시킨다
# (적재는 API 가 하고, Airflow 는 언제 돌릴지와 끝났다는 사실을 알리는 일만 맡는다).
CONTAINER_API_BASE = os.environ.get(
    "DATAMATES_CONTAINER_API", "http://host.docker.internal:8000/api/v1")
# 컨테이너는 저장소 루트를 /opt/project 로 마운트한다(docker-compose 참고).
CONTAINER_PROJECT_DIR = "/opt/project"


# standalone Airflow 가 기동할 때 admin 비밀번호를 적어 두는 파일. Airflow 홈 안이다.
PASSWORD_FILE = os.environ.get(
    "AIRFLOW_PASSWORD_FILE",
    "/opt/airflow/simple_auth_manager_passwords.json.generated")


def airflow_password() -> str:
    """standalone Airflow 가 생성한 admin 비밀번호를 읽는다.

    환경변수 → 파일 → docker exec 순으로 찾는다.
    파일이 중간에 끼는 이유: 컨테이너 안에는 docker CLI 가 없어서 마지막 수단을 쓸 수
    없다. compose 가 airflow-home 볼륨을 읽기전용으로 걸어 주면 Airflow 가 쓴 파일을
    그대로 읽으면 된다. 호스트에서 띄웠을 때는 그 경로가 없으니 docker exec 로 내려간다.
    비밀번호는 컨테이너를 다시 만들면 바뀌므로 어느 경로에서도 파일에 박아두지 않는다.
    """
    env = os.environ.get("AIRFLOW_PASSWORD")
    if env:
        return env

    path = Path(PASSWORD_FILE)
    if path.exists():
        return json.loads(path.read_text())[AIRFLOW_USER]

    import subprocess

    out = subprocess.run(
        ["docker", "exec", "airflow", "cat", PASSWORD_FILE],
        capture_output=True, text=True, timeout=15,
    )
    if out.returncode != 0:
        raise RuntimeError(
            "Airflow 비밀번호를 읽지 못했습니다. AIRFLOW_PASSWORD 를 직접 지정하거나, "
            f"airflow 컨테이너가 떠서 {PASSWORD_FILE} 을 만들었는지 확인하세요."
        )
    return json.loads(out.stdout)[AIRFLOW_USER]


# ── 웨어하우스(Databricks) ──────────────────────────────────────
#
# 접속 값은 환경변수로만 받는다. 토큰을 파일·DAG·이미지에 적지 않는다.
#   DATABRICKS_TOKEN           쓰기 — dbt 와 수집(ingest)이 쓴다
#   DATABRICKS_TOKEN_READONLY  읽기 — 미리보기·이력(warehouse.py)과 Superset 이 쓴다.
#                              SQL 권한을 «Restricted query» 로 만든 토큰이면 접속 자체가
#                              읽기 전용이라, 조회 경로로 쓰기가 새어 나가도 Databricks 가 막는다.
DATABRICKS_ENV = ("DATABRICKS_HOST", "DATABRICKS_HTTP_PATH", "DATABRICKS_TOKEN",
                  "DATABRICKS_CATALOG")

# 화면·Superset·미리보기가 시각을 보여 주는 시간대.
TIMEZONE = os.environ.get("DATAMATES_TIMEZONE", "Asia/Seoul")


# ── 데이터셋(테넌트) = 카탈로그 ─────────────────────────────────
#
# DATAMATES_TENANTS_DIR 아래에서 `datamates.yml` 이 있는 폴더 하나가 데이터셋 하나다. 폴더는 dbt
# 프로젝트이고, 데이터셋을 더하려면 폴더를 하나 더 두고 서버를 다시 띄우면 된다.
#
#     name: Olist 쇼핑몰          # 화면에 보이는 이름
#     catalog: olist             # 카탈로그 이름(없으면 폴더 이름)
#     raw_schema: bronze         # 원본이 들어가는 스키마
#     semantic: definitions/olist/sales.ossie.yaml     # 지표 정의 파일(없어도 된다)
#
# 카탈로그 이름이 나머지를 정한다.
#     메타스토어     datamates_<카탈로그> 데이터베이스 — 파이프라인·수집·폴더·마트 지정이 섞이지 않는다
#     실행 산출물    .datamates/runs/<카탈로그>/
#     Airflow        DAG 의 접속 환경과 Asset 주소에 카탈로그가 들어간다
#     Superset       카탈로그마다 연결이 하나다(analytics/sync.py)
# 요청은 X-Catalog 헤더로 고르고(main.py), 없으면 DATABRICKS_CATALOG 의 데이터셋이다.
#
# DATAMATES_TENANTS_DIR 을 주지 않으면 환경변수가 가리키는 데이터셋 하나만 쓴다.

@dataclass(frozen=True)
class Tenant:
    catalog: str
    name: str
    dbt_dir: Path
    raw_schema: str
    database_url: str
    container_dbt_dir: str
    semantic: str = ""
    single: bool = False         # DATAMATES_TENANTS_DIR 없이 하나만 쓰는 설치


# 카탈로그와 스키마 이름은 폴더·데이터베이스 이름과 셸 명령에 들어간다. 그대로 써도 안전한 글자만 받는다.
_CATALOG_RE = re.compile(r"^[a-z][a-z0-9_]{0,49}$")


@lru_cache(maxsize=1)
def tenants() -> dict[str, Tenant]:
    """{카탈로그: 데이터셋}. 기본 데이터셋이 맨 앞이다."""
    base = os.environ.get("DATABRICKS_CATALOG", "")
    root = os.environ.get("DATAMATES_TENANTS_DIR")      # 상대 경로면 저장소 기준
    if not root:
        d = Path(os.environ.get("DBT_PROJECT_DIR") or (PROJECT_DIR / "dbt")).expanduser().resolve()
        # Unity Catalog 는 이름을 소문자로 저장한다. information_schema 와 맞도록 낮춘다.
        return {base: Tenant(base, base, d, os.environ.get("DATAMATES_RAW_SCHEMA", "raw").lower(), _DATABASE_URL,
                             CONTAINER_PROJECT_DIR + "/dbt", os.environ.get("DATAMATES_SEMANTIC_DEFINITION", ""), True)}

    from ruamel.yaml import YAML
    out: dict[str, Tenant] = {}
    url = urlsplit(_DATABASE_URL)
    for f in sorted((PROJECT_DIR / Path(root).expanduser()).resolve().glob("*/datamates.yml")):
        c = YAML(typ="safe").load(f.read_text(encoding="utf-8")) or {}
        cat, raw = str(c.get("catalog") or f.parent.name), str(c.get("raw_schema") or "raw").lower()
        for v in (cat, raw):
            if not _CATALOG_RE.match(v):
                raise ValueError(f"{f}: 카탈로그와 스키마 이름은 영소문자로 시작하고 영소문자·숫자·밑줄만 쓸 수 있습니다 — {v}")
        if cat in out:
            raise ValueError(f"{f}: 카탈로그 {cat} 이(가) {out[cat].dbt_dir} 와 겹칩니다.")
        d = f.parent
        # Airflow 컨테이너는 저장소를 /opt/project 로 본다. 저장소 밖이면 거기서 닿지 않는다.
        inside = d.relative_to(PROJECT_DIR) if d.is_relative_to(PROJECT_DIR) else None
        out[cat] = Tenant(cat, str(c.get("name") or cat), d, raw,
                          urlunsplit(url._replace(path=f"/datamates_{cat}")),
                          f"{CONTAINER_PROJECT_DIR}/{inside}" if inside else str(d), str(c.get("semantic") or ""))
    if not out:
        raise ValueError(f"DATAMATES_TENANTS_DIR({root}) 아래에 datamates.yml 이 있는 폴더가 없습니다.")
    first = base if base in out else next(iter(out))
    return {first: out.pop(first), **out}


_current: contextvars.ContextVar[str | None] = contextvars.ContextVar("catalog", default=None)


def tenant() -> Tenant:
    """지금 요청이 보는 데이터셋."""
    ts = tenants()
    return ts[_current.get() or next(iter(ts))]


def is_default() -> bool:
    return tenant().catalog == next(iter(tenants()))


@contextmanager
def use(catalog: str) -> Iterator[Tenant]:
    """이 블록 안에서는 그 데이터셋을 본다. 모르는 이름이면 KeyError."""
    t = tenants()[catalog]
    tok = _current.set(catalog)
    try:
        yield t
    finally:
        _current.reset(tok)


def tenant_env(name: str) -> str:
    """데이터셋마다 다른 환경변수. `이름_카탈로그` 를 먼저 보고, 접미사 없는 값은 기본 데이터셋만 쓴다 —
    다른 데이터셋이 남의 지표 정의를 보지 않게 한다."""
    return os.environ.get(f"{name}_{tenant().catalog.upper()}") or (os.environ.get(name, "") if is_default() else "")


_PER_TENANT = {
    "CATALOG": lambda t: t.catalog,
    "DBT_DIR": lambda t: t.dbt_dir,
    "MODELS_DIR": lambda t: t.dbt_dir / "models",
    "TARGET_DIR": lambda t: t.dbt_dir / "target",
    "MANIFEST_PATH": lambda t: t.dbt_dir / "target" / "manifest.json",
    # `dbt docs generate` 가 만든다. 컬럼의 실제 물리 타입이 여기 있다 — 없어도 동작한다.
    "CATALOG_PATH": lambda t: t.dbt_dir / "target" / "catalog.json",
    "DBT_PROJECT_NAME": lambda t: _project_name(t.dbt_dir),
    # 수집이 적재하는 스키마. dbt 는 이 스키마를 source 로만 읽는다.
    "RAW_SCHEMA": lambda t: t.raw_schema,
    "DATABASE_URL": lambda t: t.database_url,
    # dbt 명령은 dbt_project.yml 이 있는 곳에서 돌아야 한다.
    "CONTAINER_DBT_DIR": lambda t: t.container_dbt_dir,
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

    def get(self, k: str, default: Any = None) -> Any:
        return self._d().get(k, default)

    def update(self, **kw: Any) -> None:
        self._d().update(kw)

    def clear(self) -> None:
        self._d().clear()


def dbt_env() -> dict[str, str]:
    """dbt 서브프로세스에 넘길 환경변수.

    env.sh 를 source 한 셸에서 서버를 띄우면 대부분 이미 들어와 있다.
    그렇지 않은 경우에도 최소한 파싱은 되도록 기본값을 채운다
    (parse 는 창고에 붙지 않으므로 접속 값이 비어 있어도 된다).
    """
    env, t = dict(os.environ), tenant()
    if not t.single:
        env.update(DATABRICKS_CATALOG=t.catalog, DATAMATES_RAW_SCHEMA=t.raw_schema,
                   DBT_PROJECT_DIR=str(t.dbt_dir), DBT_PROFILES_DIR=str(t.dbt_dir / "profiles"))
    env.setdefault("DBT_PROFILES_DIR", str(t.dbt_dir / "profiles"))
    env.setdefault("DBT_TARGET", "local")
    # 익명 통계 수집이 켜져 있으면 profiles 디렉터리에 .user.yml 을 쓰려 든다.
    env["DO_NOT_TRACK"] = "1"
    return env
