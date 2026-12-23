"""서울 아파트 실거래가 데이터셋을 시연할 수 있게 채운다 — 수집 커넥터 둘, 자격증명 자리, 대시보드 둘.

    앱을 끄고:  python examples/seoul_apt/setup_demo.py          (데이터 폴더는 DATAMATES_HOME)

여러 번 돌려도 된다. 이미 있는 것은 건드리지 않는다.
서비스키는 여기서 넣지 않는다. 앱의 「데이터 수집 → 자격증명 관리」에서 사람이 직접 넣는다.
커넥터는 수동 실행이다. 예약은 켜지 않는다.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from datamates.app import config, dbtproj, store, warehouse           # noqa: E402
from datamates.app.analytics import board                              # noqa: E402
from datamates.app.routers import analytics, ingest as ingest_router   # noqa: E402

CATALOG = "seoul_apt"
CRED = "공공데이터포털 서비스키"
GU = ("11110 11140 11170 11200 11215 11230 11260 11290 11305 11320 11350 11380 11410 11440 11470 "
      "11500 11530 11545 11560 11590 11620 11650 11680 11710 11740").split()
JOBS = [("아파트 매매 실거래", "apt_trade", "RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade"),
        ("아파트 전월세 실거래", "apt_rent", "RTMSDataSvcAptRent/getRTMSDataSvcAptRent")]
# 원본 테이블은 이 달까지 받아 둔 것이다. 여기서부터 이어 받게 해 두지 않으면 첫 실행이 2년치(요청 700번)를 다시 받는다.
WATERMARK = "2026-12-01"

SEOUL, ALL = {"col": "sigungu_name", "op": "==", "val": "서울 전체"}, {"col": "area_band", "op": "==", "val": "전체"}
YEAR = {"col": "window_months", "op": "==", "val": 12}
BOARDS = {
    "서울 아파트 시장": [
        ("월별 매매 거래량", "mart_market_monthly", "bar", ["deal_month"], [("trade_count", "SUM")], [SEOUL], True),
        ("매매가 · 전세가 중위", "mart_market_monthly", "line", ["deal_month"], [("trade_median_manwon", "MAX"), ("jeonse_median_manwon", "MAX")], [SEOUL], False),
        ("전세 비중", "mart_market_monthly", "line", ["deal_month"], [("jeonse_share", "MAX")], [SEOUL], False),
        ("월별 전월세 거래량", "mart_market_monthly", "bar", ["deal_month"], [("rent_count", "SUM")], [SEOUL], False),
        ("매매 해제율", "mart_market_monthly", "line", ["deal_month"], [("cancel_rate", "MAX")], [SEOUL], False),
    ],
    "전세가율": [
        ("서울 전세가율", "mart_gap_by_region", "kpi", [], [("jeonse_ratio", "MAX")], [YEAR, SEOUL, ALL], False),
        ("서울 매매 · 전세 차이", "mart_gap_by_region", "kpi", [], [("gap_manwon", "MAX")], [YEAR, SEOUL, ALL], False),
        ("자치구별 전세가율", "mart_gap_by_region", "bar", ["sigungu_name"], [("jeonse_ratio", "MAX")],
         [YEAR, ALL, {"col": "sigungu_name", "op": "!=", "val": "서울 전체"}], True),
        ("면적대별 전세가율", "mart_gap_by_region", "bar", ["area_band"], [("jeonse_ratio", "MAX")],
         [YEAR, SEOUL, {"col": "area_band", "op": "!=", "val": "전체"}], False),
        ("자치구별 매매 · 전세 차이", "mart_gap_by_region", "bar", ["sigungu_name"], [("gap_manwon", "MAX")],
         [YEAR, ALL, {"col": "sigungu_name", "op": "!=", "val": "서울 전체"}], False),
    ],
}


def main() -> None:
    with config.use(CATALOG):
        # ── 자격증명: 자리만 만든다. 인증 값은 비워 둔다
        cred = next((c for c in store.credentials() if c["name"] == CRED), None)
        if not cred:
            cred = store.credential_upsert(f"cred{int(__import__('time').time() * 1000)}", {
                "name": CRED, "kind": "param", "param": "serviceKey", "secret": "",
                "note": "data.go.kr 일반 인증키(Decoding). 국토교통부 아파트 매매 · 전월세 실거래가에 쓴다."})
            print("자격증명", cred["name"], "(인증 값 없음)")

        # ── 커넥터: 받아 둔 원본 테이블을 이어받는다
        have = {j["target"] for j in store.ingest_jobs()}
        for title, target, path in JOBS:
            if target in have:
                continue
            cols = [{"name": n, "type": "string"} for n in warehouse.columns(f"{config.RAW_SCHEMA}.{target}") if n != "_ingested_at"]
            job = ingest_router.create_job(ingest_router.JobIn(
                name=title, kind="api", target=target, mode="append", columns=cols, freq="매일 06:00", trigger_type="manual", retry=2,
                config={"method": "GET", "url": f"https://apis.data.go.kr/1613000/{path}?_type=json", "record_path": "response.body.items.item",
                        "auth": {"kind": "param", "name": "serviceKey", "credential_id": cred["id"]},
                        "page": {"param": "pageNo", "start": 1, "size_param": "numOfRows", "size": 1000, "total_path": "response.body.totalCount"}},
                # 달마다 25개 구를 돈다. 신고가 늦게 들어오고 해제도 되므로 실행할 때마다 지난 두 달을 다시 받는다.
                scope={"mode": "incremental", "shape": "point", "unit": "month", "param": "DEAL_YMD", "format": "YYYYMM",
                       "initial_start": "2024-12-01", "overlap": 2, "max_calls_per_run": 500, "fanout": {"param": "LAWD_CD", "values": GU}}))
            store.ingest_mark(job["id"], WATERMARK)
            print("커넥터", title, f"컬럼 {len(cols)}개 · 이어받는 달 {WATERMARK[:7]}")

        # ── 대시보드
        titles = {d["title"] for d in board.dashboards()}
        for title, charts in BOARDS.items():
            if title in titles:
                continue
            dash, wide = None, []
            for name, model, viz, dims, mets, filters, big in charts:
                spec = {"modelId": model, "viz": viz, "dimensions": dims, "metrics": [{"col": c, "agg": a} for c, a in mets], "filters": filters, "limit": 100}
                out = analytics.build_save({"name": name, "spec": spec, **({"dashboardId": dash} if dash else {"newDashboardTitle": title})})
                dash = out["dashboardId"]
                wide.append({"id": out["chartId"], "wide": big})
            board.arrange(dash, None, wide)
            print("대시보드", title, f"차트 {len(charts)}개")
        if not config.MANIFEST_PATH.exists():
            dbtproj.reparse()


if __name__ == "__main__":
    main()
