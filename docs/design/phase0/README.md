# 0단계 — 사전 확인과 기준선 고정: 결과와 실행 안내

> 설계 문서: [databricks-lakehouse-design.md](../databricks-lakehouse-design.md) 10장 0단계, 2.6절
> 상태(2026-12-17): **무료판에서 실제로 돌렸다. 막히는 항목이 없다.** 남은 것은 5장에 있다.

## 1. 결과 한눈에

| # | 확인한 것 | 결과 | 근거 |
|---|---|---|---|
| 1 | 토큰으로 내 컴퓨터에서 SQL 창고에 붙는가 | **예** | 자동 점검 |
| 2 | 새 카탈로그를 만들 수 있는가 | **예** | 만들고 지웠다. 지울 때는 `CASCADE`가 필요하다. 기본 카탈로그는 `workspace` |
| 3 | dbt가 붙고 설명·키·테스트가 되는가 | **예** | dbt-core 1.12.0 + dbt-databricks 1.13.1. `dbt debug` 통과. 모델 1개 + 테스트 2개 통과(약 16~18초). 설명·타입·PK가 `information_schema`에 들어갔다 |
| 3b | Elementary가 도는가 | **예** | 0.25.1. 모델 31개가 오류 없이 만들어졌다(약 2분) |
| 4 | SQLAlchemy로 컬럼·설명·PK·FK가 읽히는가 | **예** | 전부 읽힌다. 타입은 공통 이름(`VARCHAR`·`DATETIME`·`NUMERIC`)으로 온다 |
| 5 | 볼륨 업로드 → `read_files` → `INSERT BY NAME` | **예** | NULL과 빈 문자열이 구분된 채 들어간다. `DESCRIBE DETAIL`·`DESCRIBE HISTORY`·`last_altered`도 된다 |
| 6 | 계보·쿼리 이력 테이블이 조회되는가 | **예 (조회)** | 세 테이블 모두 조회된다. 점검용 표의 계보는 아직 0건이다(늦게 기록된다) → 5장 |
| 7 | 읽기만 되는 접속을 만들 수 있는가 | **예 (더 쉬운 방법으로)** | 토큰의 SQL 권한을 "Restricted query"로 만들면 접속이 읽기 전용이 된다. 서비스 주체 추가 버튼도 화면에 있다(만들지는 않았다) |
| 8 | Superset 5.0.0 조건에서 붙는가 | **예** | SQLAlchemy 1.4.54 + `databricks-sqlalchemy` 1.0.5, `databricks://…?http_path=…&catalog=…` |
| 9 | 응답 시간 | 측정함 | 창고가 깨어 있을 때 `SELECT 1` 0.28초, 건수 0.34초, 미리보기 0.59초. 깨어나는 시간은 못 쟀다 |
| 10 | 하루 한도 | 걸리지 않음 | 오늘 점검 전체(쿼리 100여 건, dbt 빌드 2회, Elementary 1회)를 돌리는 동안 멈추지 않았다. 정확한 사용량은 보지 않았다 |
| 문법 | 설계가 가정한 SQL 동작 9가지 | **예 (9/9)** | 자동 점검 |

자동 점검의 원본 결과는 [databricks-check.json](databricks-check.json)에 있다. 토큰은 들어 있지 않다.

### 설계가 바뀌는 점 세 가지

1. **읽기 전용은 토큰 설정으로 해결된다.** "Restricted query" 토큰으로 테이블 만들기·행 넣기·행 지우기·테이블 지우기를 시도하니 Databricks가 모두 거절했다(`OP_NOT_SUPPORTED_READ_ONLY`). `t2s`와 Superset에는 이 토큰을, dbt와 수집에는 쓰기 토큰을 준다. 전용 계정을 만들 필요가 없다.
2. **전용 카탈로그를 쓸 수 있다.** `workspace.olist_silver` 대신 `olist.silver`처럼 둘 수 있다. 설계 문서 12장 결정 9로 올렸다.
3. **Superset은 드라이버를 따로 써야 한다.** Superset 5.0.0은 SQLAlchemy 1.4다. 앱과 dbt가 쓰는 2.x 드라이버가 아니라 1.x 줄(`databricks-sqlalchemy` 1.0.5)을 넣는다. 이 조합은 pyarrow 16.1.0을 끌고 온다. 이미지를 만들 때 Superset의 고정 버전과 맞는지 봐야 한다.

## 2. 지금 Databricks에 있는 것

| 무엇 | 상태 |
|---|---|
| 작업공간 | 무료판. `dbc-75c1ad63-f1ad.cloud.databricks.com` |
| SQL 창고 | "Serverless Starter Warehouse", 2X-Small, 1개(더 만들 수 없다) |
| 토큰 `datamates-phase0-rw` | 쓰기용. 범위: `sql` Full access, `files` Full access, `unity-catalog` Read. **2026-12-31 만료** |
| 토큰 `datamates-phase0` | 읽기 전용. 범위: `sql` Restricted query, `files` Full access, `unity-catalog` Read. **2026-12-31 만료** |
| 점검이 만든 스키마·카탈로그 | 모두 지웠다. `workspace`에는 `default`와 `information_schema`만 남아 있다 |

토큰 두 개는 `scripts/phase0/.env`에 있다. 이 파일은 git이 무시하고 본인만 읽을 수 있다. 값은 화면이나 대화에 표시된 적이 없다.

읽기 전용 토큰에도 `files` Full access가 들어 있다. SQL로는 못 쓰지만 볼륨의 파일은 고칠 수 있다. 2단계에서 `t2s`용 토큰을 새로 만들 때는 `files`를 뺀다.

토큰을 없애려면 설정 → Developer → Access tokens에서 지우면 된다. 수명은 화면 기본값(14일)이다. 2단계를 시작할 때 더 긴 수명으로 다시 만든다.

## 3. 저장해 둔 기준선

1단계에서 Databricks의 값과 이 파일들을 대조한다.

| 파일 | 내용 | 핵심 값 |
|---|---|---|
| [baseline/t2s-check.sqlite.json](baseline/t2s-check.sqlite.json) | SQLite에서 `t2s check` 결과. 지표 28개의 값 | 문제 0건, 예상값 어긋남 0건. 예: 유효 주문 수 98,207 · 전체 주문 수 99,441 · 매출 13,494,400.74 |
| [baseline/graph-plan.sqlite.json](baseline/graph-plan.sqlite.json) | `semantic-graph plan` 요약 | Model 1 · Dataset 10 · Field 63 · Metric 28 · Table 8 · Column 47. 관계 `HAS` 148 · `DERIVED_FROM` 150 · `JOINS` 9. 진단 0건 |
| [baseline/data-profile.sqlite.json](baseline/data-profile.sqlite.json) | 8개 테이블의 행 수와 컬럼 47개의 NULL 수·고유 개수, 숫자 컬럼의 합·최소·최대, 글자 컬럼의 길이 합(글자 값 자체는 싣지 않는다) | 행 수 99,441 / 112,650 / 103,886 / 99,224 / 99,441 / 32,951 / 3,095 / 71 |

만든 조건은 다음과 같다.

- 데이터: `text-to-sql-study/data/olist.db`. 해시가 평가셋 `manifest.v0.3.json`의 `db_sha256`과 일치한다.
- 정의: `semantic-definitions` 커밋 `3fff4a9`, 정의 번호 12, 버전 해시 `2aae6c0c…`.
- 실행기: `text2sql-plugin` 커밋 `0846327`(0.7.2)의 코드, sqlglot 30.25.0.
- 데이터 요약은 `scripts/phase0/baseline_sqlite.py`로 다시 만들 수 있다.

## 4. 다시 돌리는 방법

저장소 루트에서 실행한다. 가상환경과 `.env`는 이미 있다.

```bash
scripts/phase0/.venv/bin/python scripts/phase0/check_databricks.py
```

점검용 스키마 `dm_phase0_check`를 만들고 끝나면 지운다. `--keep`을 붙이면 남긴다. 남아 있을 때는 `--reuse`를 붙여야 다시 돈다.

```bash
sh scripts/phase0/run_dbt.sh
```

```bash
sh scripts/phase0/run_dbt.sh elementary
```

dbt는 `dm_phase0_dbt`(Elementary는 `dm_phase0_dbt_elementary`도)를 만든다. 지우는 명령은 실행이 끝날 때 화면에 나온다.

```bash
scripts/phase0/.venv-superset/bin/python scripts/phase0/check_superset_driver.py
```

환경을 처음부터 다시 만들려면 이렇게 한다.

```bash
python3.11 -m venv scripts/phase0/.venv && scripts/phase0/.venv/bin/pip install -r scripts/phase0/requirements.txt
```

```bash
python3.11 -m venv scripts/phase0/.venv-superset && scripts/phase0/.venv-superset/bin/pip install -r scripts/phase0/requirements-superset.txt
```

## 5. 아직 남은 것

| 남은 것 | 왜 남았나 | 언제 |
|---|---|---|
| 방금 만든 테이블의 계보가 실제로 기록되는지 | 계보는 늦게 들어온다. 점검 직후에는 0건이었다 | 1단계에서 Silver를 만든 뒤 계보 테이블을 다시 본다. 본 설계에는 영향이 없다(5단계 선택 항목) |
| 창고가 깨어나는 시간 | 점검 때 창고가 이미 깨어 있었다 | 창고가 자동으로 멈춘 뒤 점검을 다시 돌리면 `first_connect_and_query_s`로 나온다 |
| 하루 한도의 실제 크기 | 수치가 공개돼 있지 않다 | 1단계에서 전체 빌드를 돌려 보며 판단한다 |
| Superset 이미지 안에서의 동작 | 같은 조건의 드라이버만 확인했다 | 2단계에서 이미지를 새로 만들 때 |
| 49문항 SQLite 기준선 | 모델 호출 비용이 든다 | 플러그인을 올리기 전. 실행기는 `text2sql/evals/run_ask_comparison.py` |
| 화면 상단의 "Verify identity" 버튼 | 무엇을 여는지 눌러 보지 않았다 | 기능이 막히면 그때 확인한다 |

## 6. 점검하면서 고친 스크립트 잘못

실제 환경에서 처음 돌리면서 스크립트 쪽 잘못 세 가지를 찾아 고쳤다.

- 시험용 카탈로그를 `CASCADE` 없이 지우려 해서 빈 카탈로그가 하나 남았다. 직접 지웠고 스크립트를 고쳤다.
- 읽기 전용 토큰으로 돌리면 스키마를 못 만들어 중간에 죽었다. 이유를 알려 주고 멈추게 고쳤다.
- 타입 이름 비교가 너무 깐깐했다. SQLAlchemy는 공통 이름으로 돌려준다. 비교 기준을 고쳤다.
