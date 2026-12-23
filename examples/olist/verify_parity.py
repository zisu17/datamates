"""Silver 가 원본(SQLite)과 같은지 대조한다 (설계 문서 7.3절의 ①).

    python examples/olist/verify_parity.py /경로/text-to-sql-study/data/olist.db

표마다 행 수를, 컬럼마다 NULL 수·고유 개수를 양쪽에서 재서 비교한다.
숫자 컬럼은 합·최소·최대를, 글자 컬럼은 길이 합·최소·최대를 더 본다.
날짜는 Silver 에서 날짜 타입이므로 원본과 같은 글자 모양으로 되돌려 비교한다.

환경변수: DATABRICKS_HOST, DATABRICKS_HTTP_PATH, DATABRICKS_TOKEN (읽기 전용이면 된다),
         DATABRICKS_CATALOG (없으면 olist)
"""
import os
import sqlite3
import sys
from decimal import Decimal

from databricks import sql as dbsql


def query(table: str, columns: list, dbx: bool) -> str:
    """한 표의 모든 측정값을 한 줄로 돌려주는 SQL. 양쪽 엔진이 같은 식을 쓴다."""
    parts = ["count(*)"]
    for name, decl in columns:
        c = f"`{name}`"
        parts += [f"sum(case when {c} is null then 1 else 0 end)", f"count(distinct {c})"]
        if decl in ("INTEGER", "REAL"):
            parts += [f"sum({c})", f"min({c})", f"max({c})"]
        else:
            text = f"cast({c} as string)" if dbx else c
            parts += [f"sum(length({text}))", f"min({text})", f"max({text})"]
    return f"select {', '.join(parts)} from {table}"


def norm(value):
    """합은 더하는 순서에 따라 끝자리가 흔들린다. 숫자는 소수 둘째 자리까지만 본다."""
    if isinstance(value, (int, float, Decimal)):
        return round(float(value), 2)
    return value


def main(db_path: str) -> int:
    catalog = os.environ.get("DATABRICKS_CATALOG", "olist")
    src = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    con = dbsql.connect(server_hostname=os.environ["DATABRICKS_HOST"],
                        http_path=os.environ["DATABRICKS_HTTP_PATH"],
                        access_token=os.environ["DATABRICKS_TOKEN"])
    cur = con.cursor()
    labels = ("NULL 수", "고유 개수", "합 또는 길이 합", "최소", "최대")
    bad = 0
    tables = [r[0] for r in src.execute(
        "select name from sqlite_master where type = 'table' order by name")]
    for t in tables:
        columns = [(r[1], r[2]) for r in src.execute(f'pragma table_info("{t}")')]
        want = src.execute(query(f"`{t}`", columns, dbx=False)).fetchone()
        cur.execute(query(f"`{catalog}`.silver.`{t}`", columns, dbx=True))
        got = cur.fetchone()
        diffs = []
        if want[0] != got[0]:
            diffs.append(f"행 수: 원본 {want[0]} / silver {got[0]}")
        for i, (name, _) in enumerate(columns):
            for j, label in enumerate(labels):
                a, b = norm(want[1 + i * 5 + j]), norm(got[1 + i * 5 + j])
                if a != b:
                    diffs.append(f"{name} {label}: 원본 {a!r} / silver {b!r}")
        print(f"{t}: {got[0]} 행, 컬럼 {len(columns)}개, 다른 값 {len(diffs)}개")
        for d in diffs:
            print(f"  - {d}")
        bad += len(diffs)
    con.close()
    print("모두 같습니다." if not bad else f"다른 값이 {bad}개 있습니다.")
    return 1 if bad else 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(main(sys.argv[1]))
