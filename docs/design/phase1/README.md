# 1단계 결과 — 데이터를 올리고 값을 대조했다

2026-12-17에 Databricks 무료판에서 실행했다. **세 가지 대조가 모두 통과했다.**
설계는 [databricks-lakehouse-design.md](../databricks-lakehouse-design.md) 10장에, 0단계 결과는 [phase0/README.md](../phase0/README.md)에 있다.

## 통과 기준과 결과

| 기준 | 통과 조건 | 결과 |
|---|---|---|
| ① 행 수 | 8개 표가 원본과 같다 | **같다.** 99,441 / 112,650 / 103,886 / 99,224 / 99,441 / 32,951 / 3,095 / 71 |
| ① 내용 | 컬럼마다 NULL 수, 고유 개수, 합, 최소, 최대가 원본과 같다 | **같다.** 컬럼 47개에서 다른 값 0개 |
| dbt | `dbt build` 성공, 키 검사 통과 | **통과.** 표 8개 + 검사 19개, 24초 |
| ② 지표 | 예상값이 있는 지표 17개가 허용 오차 안 | **통과.** 어긋난 예상값 0건(허용 오차는 정의 파일에 지표마다 적힌 값). 지표 28개 전체를 SQLite와 비교해도 최대 차이 0.000006 |
| ③ 정답 SQL | Databricks 판 49개가 저장된 정답과 일치 | **49개 일치.** 22개는 원문 그대로, 27개는 고쳐 씀 |
| 회귀 | `text2sql-plugin` 기존 테스트 통과 | **통과.** 고치기 전 200개, 고친 뒤 201개 통과(4개 건너뜀은 그대로) |

②에서 지표 정의 파일은 한 글자도 고치지 않았다. 정의 번호 12, 버전 지문도 SQLite 때와 같다.

대조는 모두 읽기 전용 토큰으로 돌렸다.

## 지금 Databricks에 있는 것

| 위치 | 내용 |
|---|---|
| `olist` 카탈로그 | 새로 만들었다 (12장 결정 9를 제안대로) |
| `olist.bronze` | 표 8개. 값은 전부 문자열 + `_ingested_at` |
| `olist.bronze.landing` | 올린 Parquet 파일 8개 |
| `olist.silver` | 표 8개. 날짜 8개 컬럼은 `TIMESTAMP_NTZ`, 금액 3개 컬럼은 `DECIMAL(12,2)`, 정수는 `INT`, 상품 치수는 `DOUBLE` |

`workspace` 카탈로그는 건드리지 않았다.

## 저장소에 생긴 것

| 위치 | 내용 |
|---|---|
| [examples/olist/](../../../examples/olist/README.md) | 올리는 스크립트, dbt 프로젝트, 값 대조 스크립트 |
| `scripts/phase1/` (git이 무시하는 로컬 폴더) | 정답 SQL의 Databricks 판 27개와 그 대조 스크립트. **이 저장소에는 넣지 않는다.** 비공개 평가 저장소에 있는 정답을 고친 것이라서다 |
| [t2s-check.databricks.json](t2s-check.databricks.json) | Databricks에서 돌린 `t2s check` 결과 |
| [graph-plan.databricks.json](graph-plan.databricks.json) | Databricks 기준 그래프 적재 계획(쓰지는 않았다) |
| [patches/text2sql-plugin-databricks.patch](patches/text2sql-plugin-databricks.patch) | `text2sql-plugin`에 넣을 변경. 아직 그 저장소에 반영하지 않았다 |

커밋한 것은 없다. 기존 코드는 고치지 않았다.

## 알게 된 것

### 1. Databricks가 틀린 결과를 내는 SQL 모양이 있다

"정렬해서 몇 개만 뽑은 CTE"에 "SELECT 안의 하위 쿼리"를 붙이면 CTE의 정렬이 무시된다. 상위 5개가 아니라 아무 5개가 나온다. 오류는 나지 않는다.

- 평가 문항 하나(hard-001)의 원문이 이 모양이라 저장된 정답과 달랐다. 조인으로 바꿔 쓰니 일치했다.
- 5줄짜리 쿼리로 다시 나온다(예제 README에 적어 두었다). 고객이 많은 주 5곳(SP, RJ, MG, RS, PR)이 나와야 하는데 MG, BA, CE, MT, PI가 나온다. 같은 내용을 `LEFT JOIN`으로 쓰면 맞게 나온다.
- 실행 계획을 보면 CTE 안의 "정렬 후 5개"가 "그냥 5개"로 바뀌어 있다.
- 확인한 버전은 DBSQL 2026.48이다. 알려진 문제인지는 찾아보지 않았다.

**영향:** 에이전트가 이런 모양의 SQL을 쓰면 조용히 틀린 답이 나온다. 4단계(정답률 평가) 전에 대응을 정해야 한다. 설계 문서 11장 위험 12번으로 올렸다.

### 2. 오류 없이 값이 달라지는 문법은 정수 나눗셈 하나였다

정수끼리 나눠 분기를 구하는 문항 2개(kmk-002, kmk-004)가 오류 없이 다른 결과를 냈다. 분기가 1, 2 대신 1.33, 1.67로 나뉘어 행 수가 60 → 174로 늘었다. `DIV`로 바꾸니 일치한다. 나머지 25개는 모두 오류가 나서 바로 알 수 있었다.

### 3. 금액 타입(DECIMAL)은 문제가 없었다

반올림 경계에서 0.01이 어긋날 수 있다고 걱정했다(위험 7). 49문항과 지표 28개에서 한 건도 없었다. `DECIMAL(12,2)`로 확정해도 된다.

### 4. 초 단위 날짜 차이는 Databricks 쪽이 더 정확하다

지표 2개(`avg_delivery_days_exact`, `avg_review_answer_days`)가 SQLite보다 0.0000058일 크다. 건마다 평균 0.5초다. SQLite 쪽 변환이 초를 구할 때 소수를 버려서 생긴 차이다. 직접 계산한 값(12.5582170980)과 맞는 쪽은 Databricks(12.55821709818)다. 허용 오차 안이라 통과에는 영향이 없다.

### 5. `t2s`는 한 곳만 고치면 된다

- 접속, 표 목록, 컬럼 타입 읽기, 조회 실행은 고치지 않고 됐다.
- 실행 시간 제한만 없었다. `SET STATEMENT_TIMEOUT`을 넣었다. 3초로 걸면 3.5초에 끊긴다. 읽기 전용 접속에서도 이 설정은 받아들여진다.
- 읽기 전용 토큰으로 `CREATE TABLE`을 시도하면 Databricks가 거절한다.
- 패치에는 테스트 2개와 README 안내도 들어 있다.

### 6. 계보는 늦게 기록될 뿐, 기록된다 (0단계 숙제)

dbt가 표를 만든 지 30분쯤 뒤에 계보 테이블을 보니 Bronze → Silver 8쌍이 모두 있다. 컬럼 계보도 47개 컬럼 전부 있다.

### 7. 그래프 적재 계획은 SQLite 때와 똑같다 (3단계 미리 보기)

Databricks를 보고 계획을 뽑으니 노드 수(모델 1, 데이터셋 10, 필드 63, 표 8, 컬럼 47, 지표 28)와 관계 수가 같고 진단 0건이다. 그래프에 쓰지는 않았다.

## 아직 남은 것

| 남은 것 | 왜 |
|---|---|
| `text2sql-plugin` 패치를 그 저장소에 반영 | 다른 저장소라 여쭙고 진행한다 |
| 정답 SQL의 Databricks 판을 둘 곳 | 지금은 로컬 `scripts/phase1/gold_sql/`에만 있다. 공개 저장소인 datamates에는 넣지 않는다. 평가 저장소(`text-to-sql-study`)에 넣을지는 스터디와 정한다 |
| `t2s run`·`t2s sql`을 Databricks에서 끝까지 돌리기 | 이 명령은 그래프 서버에서 정의를 읽는다. 그래프에 Databricks 기준 정의를 올리는 3단계 뒤에 된다 |
| `t2s`가 금액을 글자(`"13591643.70"`)로 출력하는 것 | DECIMAL 값이 JSON에서 글자가 된다. SQLite에서는 숫자였다. 4단계 채점 전에 정한다 |
| Silver에 설명과 키 선언 넣기 | 정답률을 같은 조건으로 한 번 잰 뒤에 넣는다 (설계 9.1절) |
| 창고가 꺼져 있다가 깨어나는 시간, 하루 한도 | 오늘 작업 전체를 돌리는 동안 멈추지 않았다. 수치는 아직 모른다 |

## 다시 돌리는 방법

[examples/olist/README.md](../../../examples/olist/README.md)의 세 명령을 순서대로 돌린다.
정답 SQL 대조는 로컬에서 `scripts/phase1/verify_gold_sql.py`에 평가 저장소 경로를 주어 돌린다.
`t2s check`는 접속 주소를 아래 모양으로 준다. 토큰은 읽기 전용 것을 쓴다.

```
DATABASE_URL=databricks://token:<토큰>@<호스트>?http_path=<창고 경로>&catalog=olist&schema=silver
DB_SCHEMA=silver
```
