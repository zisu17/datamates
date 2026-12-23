# 서울 아파트 실거래가

국토교통부의 아파트 매매·전월세 실거래 자료로 거래량, 중위 가격, 전세가율을 내는 데이터셋이다. Olist 예제와 나란히 켜 둘 수 있다.

| 위치 | 내용 |
|---|---|
| `bronze` | 원본 그대로. 값은 전부 문자열이다 |
| `silver` | 타입을 입히고 겹친 기록을 접은 거래·계약 |
| `gold` | `fct_apt_trade`(매매 1건), `fct_apt_rent`(전월세 1건), `fct_gap_complex`(단지·면적대별 매매·전세 비교), `dim_region`(자치구), `mart_market_monthly`(월별 거래량·가격), `mart_gap_by_region`(구별 전세가율) |

## 앱에 넣기

앱을 끈 뒤 원본 테이블(`<폴더>/bronze/apt_trade.parquet`, `apt_rent.parquet`)과 지표 정의(`<폴더>/*.ossie.yaml`)를 넣는다.

```bash
python desktop/setup_home.py --dataset examples/seoul_apt <폴더>
```

앱을 다시 켜고 `datamates → 설정…`에서 데이터셋을 고른다.

## 알아 둘 것

- 신고 기한이 계약 뒤 30일이라 이번 달과 지난달 값은 더 바뀐다. `is_provisional`로 표시한다.
- 전세가율은 모델을 돌린 날부터 거꾸로 센 기간(6·12·24개월)으로 낸다. 새 자료 없이 다시 돌리면 표본이 줄어든다.
- 매매 자료에는 단지 번호가 없어 전월세와 단지 이름으로 잇는다(`macros/realestate.sql`). 면적대가 같아도 같은 집이 아닐 수 있어, 단지 하나의 전세가율은 참고로만 본다.
- 자료의 이용 조건은 «제한 없음»이다. 출처는 국토교통부 실거래가 공개 자료다.
