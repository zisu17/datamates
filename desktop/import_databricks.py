"""Databricks 의 Bronze 테이블을 이 컴퓨터의 창고로 한 번 복사한다.

읽기 전용 토큰으로 SELECT 만 한다. 접속 값은 환경변수로 받는다
(DATABRICKS_HOST · DATABRICKS_HTTP_PATH · DATABRICKS_TOKEN_READONLY · DATABRICKS_CATALOG).
Silver·Gold 는 옮기지 않는다 — 옮긴 Bronze 로 dbt 가 다시 만든다.

  python desktop/import_databricks.py <받을 폴더>     # 테이블마다 Parquet 하나
그 폴더를 앱의 창고에 넣는 것은 desktop/setup_home.py 다.
"""
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.parquet as pq
from databricks import sql

SCHEMA = os.environ.get("DATAMATES_RAW_SCHEMA", "bronze")
out = Path(sys.argv[1]) / SCHEMA
out.mkdir(parents=True, exist_ok=True)


def run(q):
    with sql.connect(server_hostname=os.environ["DATABRICKS_HOST"], http_path=os.environ["DATABRICKS_HTTP_PATH"],
                     access_token=os.environ["DATABRICKS_TOKEN_READONLY"], catalog=os.environ["DATABRICKS_CATALOG"]) as c, c.cursor() as cur:
        cur.execute(q)
        return cur.fetchall_arrow()


def copy(name):
    t = run(f"SELECT * FROM `{SCHEMA}`.`{name}`")
    pq.write_table(t, out / f"{name}.parquet")
    return f"{name} {t.num_rows:,}행"


names = run(f"SELECT table_name FROM information_schema.tables WHERE table_schema = '{SCHEMA}'").column(0).to_pylist()
with ThreadPoolExecutor(4) as pool:
    for line in pool.map(copy, sorted(names)):
        print(line, flush=True)
