"""웨어하우스 직접 조회 — 화면이 기다릴 수 있는 시간 안에 답한다.

웨어하우스는 Databricks SQL 창고다. dbt 를 거치지 않는 이유는 예전과 같다 —
`dbt show` 는 호출마다 프로세스를 새로 띄워 기동에만 수 초가 든다. 미리보기처럼
눌렀을 때 바로 나와야 하는 조회는 **서버 프로세스 안에서** 끝내고, 커넥션 수명과
읽기 전용 규약도 여기서만 관리한다.

  측정 (무료판 2X-Small 창고가 깨어 있을 때, 2026-12-17)
    첫 접속 + 조회   2.7 초      — 스레드마다 한 번만 든다(아래 _conn 참고)
    SELECT 1        0.28 초
    미리보기 20행     0.59 초
  창고가 꺼져 있으면 첫 조회가 창고를 깨우는 시간만큼 더 걸린다.

**읽기 전용이다.** 조회는 읽기 전용 토큰(DATABRICKS_TOKEN_READONLY)으로 붙는다.
SQL 권한을 «Restricted query» 로 만든 토큰이면 접속 자체가 읽기 전용이라, 이 경로로
쓰기가 들어와도 Databricks 가 거절한다(DuckDB 시절의 READ_ONLY ATTACH 와 같은 장치).
테이블을 만들고 바꾸는 것은 dbt(모델)와 ingest(수집)의 일이다 — 수집에는
open_connection(write=True) 로 쓰기 토큰 연결을 내주지만, 이 모듈은 그 연결로 쓰지 않는다.
"""

from __future__ import annotations

import contextvars
import os
import threading
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Iterable

from . import config
from .config import DATABRICKS_ENV, TIMEZONE
from .errors import ApiError

_local = threading.local()

# 테이블마다 한 번씩 물어야 하는 조회(건수·크기)를 겹쳐 돌리는 스레드. 살려 두는 이유는
# 연결이 스레드에 묶여 있어서다(_conn) — 매번 새 스레드면 매번 새로 붙는다.
_POOL = ThreadPoolExecutor(max_workers=8, thread_name_prefix="warehouse")


def parallel(fn: Callable[[str], Any], items: Iterable[str]) -> list[Any]:
    """items 마다 fn 을 겹쳐 돌린다. 한 번에 0.3~0.5초인 왕복을 테이블 수만큼 줄 세우지 않는다."""
    # 스레드는 지금 데이터셋을 물려받지 않으므로 맥락을 함께 넘긴다
    jobs = [_POOL.submit(contextvars.copy_context().run, fn, x) for x in items]
    return [j.result() for j in jobs]


def settings() -> dict[str, str]:
    """접속 값. 빠진 것이 있으면 무엇이 빠졌는지 그대로 말한다."""
    have = {**{k: os.environ.get(k, "") for k in DATABRICKS_ENV}, "DATABRICKS_CATALOG": config.CATALOG}
    missing = [k for k in DATABRICKS_ENV if not have[k]]
    if missing:
        raise ApiError("UPSTREAM_UNAVAILABLE",
                       f"Databricks 접속 값이 없습니다: {', '.join(missing)}. "
                       ".env 에 채우고 서버를 다시 띄워 주세요.", status=503)
    return have


def catalog() -> str:
    return settings()["DATABRICKS_CATALOG"]


def open_connection(write: bool = False, staging_dir: str | None = None) -> Any:
    """새 연결. write=True 는 쓰기 토큰이다 — 수집만 쓴다.

    staging_dir 는 PUT(볼륨에 파일 올리기)이 읽어도 되는 로컬 폴더다. 커넥터는 이 폴더
    밖의 파일은 올리지 않는다.
    """
    s = settings()
    token = s["DATABRICKS_TOKEN"] if write else (
        os.environ.get("DATABRICKS_TOKEN_READONLY") or s["DATABRICKS_TOKEN"])
    try:
        from databricks import sql
    except ImportError as e:      # pragma: no cover
        raise ApiError("UPSTREAM_UNAVAILABLE",
                       "웨어하우스 드라이버(databricks-sql-connector)가 설치되어 있지 않습니다.",
                       status=503) from e
    extra = {"staging_allowed_local_path": staging_dir} if staging_dir else {}
    return sql.connect(server_hostname=s["DATABRICKS_HOST"],
                       http_path=s["DATABRICKS_HTTP_PATH"],
                       access_token=token,
                       catalog=s["DATABRICKS_CATALOG"],
                       # 시각을 화면과 같은 시간대로 받는다. TIMESTAMP_NTZ 는 영향이 없다.
                       session_configuration={"TIMEZONE": TIMEZONE},
                       **extra)


def _conn() -> Any:
    """스레드마다 연결 하나를 두고 다시 쓴다.

    연결 하나를 여러 스레드가 나눠 쓰면 안 된다(커넥터가 보장하지 않는다). FastAPI 는
    동기 엔드포인트를 스레드풀에서 돌리고, 홈 화면은 조회 여섯 개를 동시에 부른다.
    요청마다 새로 붙으면 매번 수 초를 문다 — 스레드에 묶어 두면 첫 요청만 문다.
    """
    cons = _local.__dict__.setdefault("cons", {})      # 카탈로그마다 하나
    if cons.get(config.CATALOG) is None:
        cons[config.CATALOG] = open_connection()
    return cons[config.CATALOG]


def _drop() -> None:
    con = _local.__dict__.get("cons", {}).pop(config.CATALOG, None)
    if con is not None:
        try:
            con.close()
        except Exception:      # noqa: BLE001 — 이미 끊긴 연결이면 닫을 것도 없다
            pass


def _is_sql_error(e: Exception) -> bool:
    """질의가 틀려서 난 오류(구문·없는 테이블)인가. 그때는 다시 붙어도 같은 답이다.

    세션이 만료된 것도 ServerOperationError 로 오므로 메시지로 가른다.
    """
    return type(e).__name__ == "ServerOperationError" and "session" not in str(e).lower()


def _fetch(sql: str, params: list[Any] | None = None) -> dict[str, Any]:
    """모든 조회의 단일 진입점. 연결이 낡았으면 한 번만 다시 붙는다."""
    for attempt in (1, 2):
        try:
            with _conn().cursor() as cur:
                cur.execute(sql, params)
                cols = [d[0] for d in cur.description] if cur.description else []
                rows = cur.fetchall() if cur.description else []
            return {"columns": cols, "rows": [[_json_safe(v) for v in r] for r in rows]}
        except ApiError:
            raise
        except Exception as e:      # noqa: BLE001
            if attempt == 2 or _is_sql_error(e):
                raise
            _drop()
    raise AssertionError("unreachable")      # pragma: no cover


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


def qualified(phys: str) -> str:
    """silver.orders → `olist`.`silver`.`orders` (카탈로그는 DATABRICKS_CATALOG)."""
    parts = [p for p in phys.split(".") if p]
    if len(parts) != 2:
        raise ApiError("INVALID_ARGUMENT",
                       f"{phys} 는 스키마.테이블 형식이 아닙니다.")
    return ".".join(f"`{p}`" for p in (catalog(), *parts))


def preview(phys: str, limit: int = 20) -> dict[str, Any]:
    """상위 N행. 컬럼 목록은 결과에서 그대로 가져온다."""
    try:
        out = _fetch(f"select * from {qualified(phys)} limit ?", [int(limit)])
    except ApiError:
        raise
    except Exception as e:      # noqa: BLE001
        raise ApiError(
            "UPSTREAM_UNAVAILABLE",
            f"{phys} 를 불러오지 못했습니다. 생성되지 않은 테이블일 수 있습니다.",
            {"error": str(e)[:400]}, status=503) from e
    return {**out, "totalRows": len(out["rows"]), "phys": phys, "engine": "databricks"}


def count(phys: str) -> int | None:
    try:
        return int(_fetch(f"select count(*) from {qualified(phys)}")["rows"][0][0])
    except Exception:      # noqa: BLE001 — 건수는 있으면 좋고 없어도 되는 정보다
        return None


def table_detail(phys: str) -> dict[str, Any] | None:
    """Delta 테이블의 지금 판(version)이 쓰는 파일 수와 바이트. 못 읽으면 None.

    sizeInBytes 는 «지금 판» 만 센다. 지난 판의 파일은 VACUUM 전까지 남아 있지만
    그 크기는 SQL 로 알 수 없다 — 저장소 화면은 지금 판 기준으로만 말한다.
    """
    try:
        out = _fetch(f"describe detail {qualified(phys)}")
    except Exception:      # noqa: BLE001
        return None
    row = dict(zip(out["columns"], out["rows"][0])) if out["rows"] else {}
    if "sizeInBytes" not in row:
        return None
    return {"bytes": int(row["sizeInBytes"] or 0), "files": int(row.get("numFiles") or 0)}


def query(sql: str, params: list[Any] | None = None) -> dict[str, Any]:
    """임의 SELECT. 이력 통계 집계에 쓴다.

    쓰기를 막는 것은 호출부 책임이 아니라 여기서 한다 — 실수로라도 이 경로로
    테이블을 바꾸면 dbt 가 관리하는 상태와 어긋난다. 토큰이 읽기 전용이면 Databricks 가
    한 번 더 막는다.
    """
    low = sql.strip().lower()
    if not (low.startswith("select") or low.startswith("with")):
        raise ApiError("INVALID_ARGUMENT",
                       "이 경로는 조회 전용입니다. SELECT 만 실행할 수 있습니다.")
    try:
        return _fetch(sql, params)
    except ApiError:
        raise
    except Exception as e:      # noqa: BLE001
        raise ApiError("UPSTREAM_UNAVAILABLE", "조회에 실패했습니다.",
                       {"error": str(e)[:400]}, status=503) from e
