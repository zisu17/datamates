"""서울 아파트 실거래가 데이터셋 준비 — 카탈로그를 만들고 Data Mates 에 수집 커넥터를 등록한다.

    DATA_GO_KR_KEY=… python examples/seoul_apt/setup_dataset.py [http://localhost:8000]

환경변수: DATABRICKS_HOST, DATABRICKS_HTTP_PATH, DATABRICKS_TOKEN(쓰기), DATA_GO_KR_KEY(공공데이터포털 일반 인증키)
키는 파일에 적지 않는다. Data Mates 의 자격증명으로만 저장되고, 커넥터는 그 자격증명을 가리킨다.
다시 돌려도 이미 있는 것은 건드리지 않는다.
"""
import os
import sys

import httpx
from databricks import sql

CATALOG = "seoul_apt"
API = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000") + "/api/v1"
START = "2024-12-01"            # 처음 받을 계약월. 24개월치 전세가율을 내는 데 필요한 만큼이다
GU = ("11110 11140 11170 11200 11215 11230 11260 11290 11305 11320 11350 11380 11410 11440 11470 "
      "11500 11530 11545 11560 11590 11620 11650 11680 11710 11740").split()
JOBS = [("아파트 매매 실거래", "apt_trade", "RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade"),
        ("아파트 전월세 실거래", "apt_rent", "RTMSDataSvcAptRent/getRTMSDataSvcAptRent")]


def main() -> None:
    with sql.connect(server_hostname=os.environ["DATABRICKS_HOST"], http_path=os.environ["DATABRICKS_HTTP_PATH"],
                     access_token=os.environ["DATABRICKS_TOKEN"]) as con, con.cursor() as cur:
        cur.execute(f"CREATE CATALOG IF NOT EXISTS {CATALOG} COMMENT '서울 아파트 실거래가 — 국토교통부 공개 자료 (DataMates 예제)'")
    print("카탈로그", CATALOG)

    c = httpx.Client(headers={"X-Catalog": CATALOG}, timeout=120)

    def call(method: str, path: str, body: dict | None = None) -> dict:
        r = c.request(method, API + path, json=body)
        if r.status_code >= 400:
            sys.exit(f"{method} {path}: {r.status_code} {r.text[:500]}")
        return r.json()

    creds = {x["name"]: x["id"] for x in call("GET", "/credentials")["items"]}
    name = "공공데이터포털 서비스키"
    cid = creds.get(name) or call("POST", "/credentials", {
        "name": name, "kind": "param", "param": "serviceKey", "secret": os.environ["DATA_GO_KR_KEY"],
        "note": "data.go.kr 일반 인증키. 국토교통부 아파트 실거래가에 쓴다."})["id"]
    have = {j["target"] for j in call("GET", "/ingest/jobs")["items"]}
    for title, target, path in JOBS:
        if target in have:
            print("커넥터 있음", target)
            continue
        cfg = {"method": "GET", "url": f"https://apis.data.go.kr/1613000/{path}?_type=json",
               "record_path": "response.body.items.item",
               "auth": {"kind": "param", "name": "serviceKey", "credential_id": cid},
               "page": {"param": "pageNo", "start": 1, "size_param": "numOfRows", "size": 1000,
                        "total_path": "response.body.totalCount"}}
        # 달마다 25개 구를 돈다. 신고가 늦게 들어오고 해제도 되므로 실행할 때마다 지난 두 달을 다시 받는다.
        scope = {"mode": "incremental", "shape": "point", "unit": "month", "param": "DEAL_YMD", "format": "YYYYMM",
                 "initial_start": START, "overlap": 2, "max_calls_per_run": 500, "fanout": {"param": "LAWD_CD", "values": GU}}
        probe = {**cfg, "url": cfg["url"] + f"&LAWD_CD=11680&DEAL_YMD={START[:7].replace('-', '')}"}
        cols = call("POST", "/ingest/preview", {"kind": "api", "config": probe})["columns"]
        call("POST", "/ingest/jobs", {"name": title, "kind": "api", "target": target, "mode": "append", "config": cfg,
                                      "columns": cols, "scope": scope, "freq": "매일 06:00", "trigger_type": "manual", "retry": 2})
        print("커넥터", target, f"컬럼 {len(cols)}개")


if __name__ == "__main__":
    main()
