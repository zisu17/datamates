# 서울 아파트 실거래가 (Databricks)

국토교통부의 아파트 매매·전월세 실거래 자료를 매일 받아 거래량, 중위 가격, 전세가율을 내는 데이터셋이다. 카탈로그는 `seoul_apt`이고, Olist 예제와 나란히 켜 둘 수 있다([데이터셋을 여럿 쓰기](../../docs/SETUP.md)).

| 위치 | 내용 |
|---|---|
| `seoul_apt.bronze` | 원본 그대로. 데이터 수집이 넣는다. 값은 전부 문자열이다 |
| `seoul_apt.silver` | 타입을 입히고 겹친 기록을 접은 거래·계약 |
| `seoul_apt.gold` | `fct_apt_trade`(매매 1건), `fct_apt_rent`(전월세 1건), `fct_gap_complex`(단지·면적대별 매매·전세 비교), `dim_region`(자치구), `mart_market_monthly`(월별 거래량·가격), `mart_gap_by_region`(구별 전세가율) |
| `seoul_apt.ops` | Elementary 실행 이력 |

## 준비

공공데이터포털에서 «아파트 매매 실거래가 자료»와 «아파트 전월세 실거래가 자료»의 활용 신청을 하고 일반 인증키를 받는다.

```bash
cd examples/seoul_apt && dbt deps --profiles-dir profiles && dbt run --profiles-dir profiles --select elementary
```

Data Mates를 `DATAMATES_TENANTS_DIR=examples`로 띄운 뒤 카탈로그와 커넥터를 만든다. 키는 Data Mates의 자격증명으로만 저장된다.

```bash
DATA_GO_KR_KEY=... python examples/seoul_apt/setup_dataset.py
```

그다음 데이터 수집 화면에서 두 커넥터를 실행하고, 파이프라인으로 모델을 돌린다.

## 알아 둘 것

- 신고 기한이 계약 뒤 30일이라 이번 달과 지난달 값은 더 바뀐다. `is_provisional`로 표시한다.
- 실행할 때마다 지난 두 달을 다시 받아 늦게 들어온 신고와 해제를 반영한다. 그보다 오래된 거래의 해제는 놓친다.
- 매매 자료에는 단지 번호가 없어 전월세와 단지 이름으로 잇는다(`macros/realestate.sql`). 면적대가 같아도 같은 집이 아닐 수 있어, 단지 하나의 전세가율은 참고로만 본다.
- 자료의 이용 조건은 «제한 없음»이다. 출처는 국토교통부 실거래가 공개 자료다.
