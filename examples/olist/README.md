# Olist 예제 (Databricks)

Olist 공개 데이터를 Databricks에 올리고, 타입을 입히고, 원본과 같은지 확인하는 예제다.
설계는 [docs/design/databricks-lakehouse-design.md](../../docs/design/databricks-lakehouse-design.md)에, 실제로 돌린 결과는 [docs/design/phase1/README.md](../../docs/design/phase1/README.md)에 있다.

## 만들어지는 것

| 위치 | 내용 |
|---|---|
| `olist.bronze` 테이블 8개 | 원본 그대로. 값은 전부 문자열이고 `_ingested_at`만 붙는다 |
| `olist.bronze.landing` 볼륨 | 올린 원본 파일(Parquet) |
| `olist.silver` 테이블 8개 | 타입을 입힌 표. 테이블·컬럼 이름은 원본과 같다 |

카탈로그 이름은 `DATABRICKS_CATALOG`로 바꿀 수 있다(없으면 `olist`).

## 준비

1. 원본 파일: Kaggle의 Olist CSV 8개를 SQLite 파일 하나로 합친 `olist.db`. 평가셋이 이 파일의 지문을 고정해 두어서 스크립트가 지문을 확인한다. 데이터 파일은 이 저장소에 없다(아래 «데이터 출처와 이용 조건»).
2. 패키지: `pip install -r examples/olist/requirements.txt`
3. 환경변수: `DATABRICKS_HOST`, `DATABRICKS_HTTP_PATH`, `DATABRICKS_TOKEN`
   - 올리기와 dbt에는 SQL 권한이 "Full access"인 토큰이 필요하다.
   - 대조(`verify_parity.py`)는 "Restricted query" 토큰으로 충분하다. 이 토큰으로 붙으면 접속이 읽기 전용이다.
   - 토큰은 파일에 적지 않는다. 채팅창에도 붙이지 않는다.

## 순서

```bash
python examples/olist/load_bronze.py /경로/olist.db
```

```bash
cd examples/olist && dbt build --profiles-dir .
```

```bash
python examples/olist/verify_parity.py /경로/olist.db
```

| 스크립트 | 하는 일 | 통과 조건 |
|---|---|---|
| `load_bronze.py` | SQLite 8개 표를 문자열 Parquet으로 올리고 Bronze 표를 만든다 | 표마다 행 수가 원본과 같다 |
| `dbt build` | Silver 8개를 만들고 키 검사 19개를 돌린다 | 모두 PASS |
| `verify_parity.py` | 컬럼 47개의 NULL 수·고유 개수·합·최소·최대를 원본과 대조한다 | 다른 값 0개 |

모두 다시 돌려도 결과가 같다.

## SQLite 문법과 다른 점

SQLite용으로 쓴 SQL을 Databricks로 옮길 때 고쳐야 했던 것이다. SQL 49개를 옮기며 확인했다. 22개는 그대로 돌았고 27개를 고쳤다.

| SQLite | Databricks | 그대로 두면 |
|---|---|---|
| `julianday(a) - julianday(b)` | `timestampdiff(SECOND, b, a) / 86400e0` | 오류 |
| `SUM(조건)` | `SUM(CAST(조건 AS INT))` | 오류 |
| `strftime`, `date(x, '+1 day')`, `DATETIME(x, '+30 days')` | `date_format`, `date_add`, `x + INTERVAL 30 DAYS` | 오류 |
| `WITH x AS MATERIALIZED (` | `WITH x AS (` | 오류 |
| 집계 옆의 일반 컬럼, `MIN(a, b)` | `GROUP BY`에 적기, `LEAST(a, b)` | 오류 |
| 정수 `/` 정수 | `DIV` | **오류 없이 다른 값** (분기가 1.33처럼 나뉜다) |

## 알아 둘 것

- **설명과 키 선언은 아직 없다.** 원본(SQLite)에 없던 정보라, 에이전트 정답률을 같은 조건으로 잰 뒤에 넣는다. 그래서 `_silver.yml`에는 키 검사만 있다.
- **우편번호 앞자리 0이 빠져 있다.** 원본이 정수라서 그렇다. 값 대조가 끝난 뒤에 고친다.
- **무료판에는 공개 데이터만 올린다.** Databricks 무료판은 비상업 용도 전용이다.
- **Databricks가 틀린 결과를 내는 SQL 모양이 하나 있다** (DBSQL 2026.48, 2026-12-17 확인). "정렬해서 몇 개만 뽑은 CTE"에 "SELECT 안의 하위 쿼리"를 붙이면 CTE의 정렬이 무시된다. 아래는 고객이 많은 주 5곳(SP, RJ, MG, RS, PR)이 나와야 하는데 MG, BA, CE, MT, PI가 나온다. 하위 쿼리를 `LEFT JOIN`으로 바꾸면 맞게 나온다.

```sql
WITH g AS (SELECT customer_state AS st, COUNT(*) AS n FROM customers GROUP BY customer_state),
top5 AS (SELECT st, n FROM g ORDER BY n DESC LIMIT 5)
SELECT t.st, t.n, (SELECT COUNT(*) FROM sellers s WHERE s.seller_state = t.st) AS sellers
FROM top5 t ORDER BY t.n DESC
```

## 데이터 출처와 이용 조건

- 데이터: [Brazilian E-Commerce Public Dataset by Olist](https://www.kaggle.com/datasets/olistbr/brazilian-ecommerce) (Olist, Kaggle)
- 이용 조건: [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.ko). 출처를 밝히고, 상업 목적으로 쓰지 않고, 고쳐서 공유할 때는 같은 조건으로 공유한다.
- 이 저장소에는 데이터 파일을 넣지 않는다. 표와 컬럼의 이름, 집계 수치(행 수·합계)만 나온다.
- 이 예제는 학습과 검증 용도다. 상업 용도로는 쓰지 않는다.
