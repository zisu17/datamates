"""Olist 원본(SQLite) → Databricks Bronze. 값은 모두 문자열로, 가공 없이 올린다.

    python examples/olist/load_bronze.py /경로/text-to-sql-study/data/olist.db

환경변수: DATABRICKS_HOST, DATABRICKS_HTTP_PATH, DATABRICKS_TOKEN (SQL 쓰기 권한),
         DATABRICKS_CATALOG (없으면 olist)
만드는 것: 카탈로그, 스키마 bronze, 볼륨 bronze.landing, bronze 테이블 8개.
다시 돌려도 결과가 같다 (파일 덮어쓰기 + CREATE OR REPLACE).
"""
import hashlib
import os
import sqlite3
import sys
import tempfile
from datetime import datetime, timezone

import pyarrow as pa
import pyarrow.parquet as pq
from databricks import sql as dbsql

# 평가셋 v0.3 이 고정한 원본 지문 (text-to-sql-study/evals/combined/manifest.v0.3.json 의 db_sha256).
# 다른 파일을 올리면 평가 기준과 다른 데이터가 된다.
EXPECTED_SHA256 = "be98591c197c11499b40ade1fe276bec13164c2548ee6cf588b8843d10b7a043"
INGESTED_AT = "_ingested_at"  # datamates/app/ingest.py 와 같은 이름, 같은 규칙(문자열)


def main(db_path: str) -> None:
    digest = hashlib.sha256(open(db_path, "rb").read()).hexdigest()
    if digest != EXPECTED_SHA256:
        sys.exit(f"원본 지문이 다릅니다: {digest}")
    catalog = os.environ.get("DATABRICKS_CATALOG", "olist")
    src = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    tmp = tempfile.mkdtemp(prefix="olist_bronze_")
    con = dbsql.connect(server_hostname=os.environ["DATABRICKS_HOST"],
                        http_path=os.environ["DATABRICKS_HTTP_PATH"],
                        access_token=os.environ["DATABRICKS_TOKEN"],
                        staging_allowed_local_path=tmp)
    cur = con.cursor()
    cur.execute(f"CREATE CATALOG IF NOT EXISTS `{catalog}` COMMENT 'Olist 공개 데이터 (DataMates 예제)'")
    cur.execute(f"CREATE SCHEMA IF NOT EXISTS `{catalog}`.bronze COMMENT '원본 그대로. 값은 전부 문자열'")
    cur.execute(f"CREATE VOLUME IF NOT EXISTS `{catalog}`.bronze.landing")
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    tables = [r[0] for r in src.execute(
        "select name from sqlite_master where type = 'table' order by name")]
    for t in tables:
        rs = src.execute(f'select * from "{t}"')
        names = [d[0] for d in rs.description]
        data = rs.fetchall()
        cols = {}
        for i, name in enumerate(names):
            values = []
            for row in data:
                # NULL 은 NULL 로 둔다. str(float) 은 다시 읽어도 같은 값이 되는 가장 짧은 표기다.
                values.append(None if row[i] is None else str(row[i]))
            cols[name] = pa.array(values, pa.string())
        cols[INGESTED_AT] = pa.array([now] * len(data), pa.string())
        local = os.path.join(tmp, f"{t}.parquet")
        pq.write_table(pa.table(cols), local)
        remote = f"/Volumes/{catalog}/bronze/landing/{t}.parquet"
        cur.execute(f"PUT '{local}' INTO '{remote}' OVERWRITE")
        # schemaEvolutionMode => 'none': read_files 가 기본으로 붙이는 여분 컬럼을 막는다.
        cur.execute(f"CREATE OR REPLACE TABLE `{catalog}`.bronze.`{t}` AS SELECT * FROM "
                    f"read_files('{remote}', format => 'parquet', schemaEvolutionMode => 'none')")
        cur.execute(f"SELECT count(*) FROM `{catalog}`.bronze.`{t}`")
        loaded = cur.fetchone()[0]
        print(f"{t}: 원본 {len(data)} 행 → bronze {loaded} 행")
        if loaded != len(data):
            sys.exit(f"{t}: 행 수가 다릅니다")
    con.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
