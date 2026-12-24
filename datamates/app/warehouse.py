"""창고 — 이 컴퓨터의 DuckLake(Parquet 파일 + SQLite 목록)를 DuckDB 로 읽는다.

dbt 를 거치지 않는 이유: `dbt show` 는 호출마다 프로세스를 새로 띄워 기동에만 수 초가 든다.
미리보기처럼 눌렀을 때 바로 나와야 하는 조회는 **서버 프로세스 안에서** 끝낸다.

**읽는 길은 읽기만 한다.** query() 는 SELECT 만 받는다. 테이블을 만들고 바꾸는 것은
dbt(모델)와 ingest(수집)의 일이다. 수집은 cursor() 로 받은 커서에 직접 쓴다.

**쓰기는 한 번에 하나다.** dbt 빌드·원천 적재·수집이 WRITE 를 잡고 돈다. DuckLake 는
겹친 커밋을 거절하는데, 혼자 쓰는 앱에서는 줄을 세우는 편이 다시 시도하는 것보다 간단하다.
읽기는 기다리지 않는다 — 커밋이 끝나기 전까지 이전 판을 본다.
"""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

from . import config
from .config import DUCKDB_EXT_DIR, LAKE, TIMEZONE
from .errors import ApiError

WRITE = threading.RLock()

_lock = threading.Lock()          # 첫 연결을 만드는 동안만
_cons: dict[str, Any] = {}        # 카탈로그 → 연결. 창고가 데이터셋마다 따로다


def _connect() -> Any:
    """데이터셋마다 루트 연결 하나. 질의는 cursor() 로 한다."""
    with _lock:
        if config.CATALOG not in _cons:
            import duckdb
            config.LAKE_FILES.mkdir(parents=True, exist_ok=True)
            con = duckdb.connect(config={"extension_directory": str(DUCKDB_EXT_DIR)})
            con.execute(f"SET GLOBAL TimeZone = '{TIMEZONE}'")
            con.execute("LOAD ducklake; LOAD sqlite;")
            # OVERRIDE_DATA_PATH: 폴더를 옮겨도(새 맥, 백업) 지금 위치의 파일을 읽는다.
            # WAL: 화면이 읽는 동안에도 dbt 가 커밋할 수 있다. dbt 프로필도 같은 값이다.
            con.execute(f"ATTACH 'ducklake:sqlite:{_lit(config.LAKE_CATALOG)}' AS {LAKE} "
                        f"(DATA_PATH '{_lit(config.LAKE_FILES)}', OVERRIDE_DATA_PATH true, "
                        "META_JOURNAL_MODE 'WAL', META_BUSY_TIMEOUT 30000)")
            _cons[config.CATALOG] = con
        return _cons[config.CATALOG]


def _lit(v: Any) -> str:
    return (v.as_posix() if isinstance(v, Path) else str(v)).replace("'", "''")


def cursor() -> Any:
    """질의용 커서. 연결 하나를 여러 스레드가 나눠 쓰면 뒤 질의가 앞 결과를 밀어낸다 —
    커서는 같은 창고에 붙은 별도 연결이라 그 문제가 없다."""
    return _connect().cursor()


def _json_safe(v: Any) -> Any:
    """Decimal·date·datetime 을 그대로 내보내면 JSON 직렬화에서 막힌다."""
    import datetime
    import decimal
    if isinstance(v, decimal.Decimal):
        return float(v)
    if isinstance(v, (datetime.date, datetime.datetime, datetime.time)):
        return v.isoformat()
    if isinstance(v, (bytes, bytearray)):
        return v.hex()
    return v


def _fetch(sql: str, params: list[Any] | None = None, *, with_types: bool = False) -> dict[str, Any]:
    cur = cursor()
    try:
        cur.execute(sql, params or [])
        cols = [d[0] for d in cur.description or []]
        types = [str(d[1]) for d in cur.description or []] if with_types else []
        return {"columns": cols, "rows": [[_json_safe(v) for v in r] for r in cur.fetchall()],
                **({"types": types} if with_types else {})}
    finally:
        cur.close()


def quote(name: str) -> str:
    return '"' + str(name).replace('"', '""') + '"'


def qualified(phys: str) -> str:
    """silver.orders → lake."silver"."orders"."""
    parts = [p for p in phys.split(".") if p]
    if len(parts) != 2:
        raise ApiError("INVALID_ARGUMENT", f"{phys} 는 스키마.테이블 형식이 아닙니다.")
    return ".".join([LAKE, *map(quote, parts)])


def preview(phys: str, limit: int = 20) -> dict[str, Any]:
    """상위 N행. 컬럼 목록은 결과에서 그대로 가져온다."""
    try:
        out = _fetch(f"select * from {qualified(phys)} limit ?", [int(limit)], with_types=True)
    except ApiError:
        raise
    except Exception as e:      # noqa: BLE001
        raise ApiError(
            "UPSTREAM_UNAVAILABLE",
            f"{phys} 를 불러오지 못했습니다. 생성되지 않은 테이블일 수 있습니다.",
            {"error": str(e)[:400]}, status=503) from e
    return {**out, "totalRows": len(out["rows"]), "phys": phys, "engine": "duckdb"}


def count(phys: str) -> int | None:
    try:
        return int(_fetch(f"select count(*) from {qualified(phys)}")["rows"][0][0])
    except Exception:      # noqa: BLE001 — 건수는 있으면 좋고 없어도 되는 정보다
        return None


def columns(phys: str) -> dict[str, str]:
    """실제 컬럼 이름 → 타입. 없는 테이블이면 빈 값."""
    try:
        return {r[0]: r[1] for r in _fetch(f"describe {qualified(phys)}")["rows"]}
    except Exception:      # noqa: BLE001
        return {}


def table_sizes() -> dict[str, dict[str, int]]:
    """«스키마.테이블» → 지금 판이 쓰는 파일 수와 바이트."""
    out = _fetch(f"""
        select s.schema_name || '.' || t.table_name, t.file_count, t.file_size_bytes
        from ducklake_table_info('{LAKE}') t
        join __ducklake_metadata_{LAKE}.ducklake_schema s
          on s.schema_id = t.schema_id and s.end_snapshot is null""")
    return {r[0]: {"files": int(r[1] or 0), "bytes": int(r[2] or 0)} for r in out["rows"]}


def load_times() -> dict[str, str]:
    """«스키마.테이블» → 마지막으로 데이터가 들어온 시각(ISO)."""
    meta = f"__ducklake_metadata_{LAKE}"
    out = _fetch(f"""
        select s.schema_name || '.' || t.table_name, max(sn.snapshot_time)
        from {meta}.ducklake_data_file f
        join {meta}.ducklake_table t on t.table_id = f.table_id and t.end_snapshot is null
        join {meta}.ducklake_schema s on s.schema_id = t.schema_id and s.end_snapshot is null
        join {meta}.ducklake_snapshot sn on sn.snapshot_id = f.begin_snapshot
        group by 1""")
    return {r[0]: str(r[1] or "") for r in out["rows"]}


def query(sql: str, params: list[Any] | None = None) -> dict[str, Any]:
    """임의 SELECT. 쓰기를 막는 것은 호출부 책임이 아니라 여기서 한다 — 실수로라도 이 경로로
    테이블을 바꾸면 dbt 가 관리하는 상태와 어긋난다."""
    low = sql.strip().lower()
    if not (low.startswith("select") or low.startswith("with")):
        raise ApiError("INVALID_ARGUMENT",
                       "이 경로는 조회 전용입니다. SELECT 만 실행할 수 있습니다.")
    try:
        return _fetch(sql, params)
    except Exception as e:      # noqa: BLE001
        raise ApiError("UPSTREAM_UNAVAILABLE", "조회에 실패했습니다.",
                       {"error": str(e)[:400]}, status=503) from e
