# 2단계 결과 — DataMates가 Databricks를 본다

2026-12-17에 실행했다. **DataMates의 일곱 화면이 쓰는 기능이 모두 Databricks에서 돈다.** DuckDB·DuckLake·MinIO·Iceberg를 부르는 코드는 앱에서 빠졌다.
설계는 [databricks-lakehouse-design.md](../databricks-lakehouse-design.md) 4.1절과 10장에, 앞 단계 결과는 [phase0](../phase0/README.md)·[phase1](../phase1/README.md)에 있다.

## 통과 기준과 결과

확인은 두 번 했다. 앱을 호스트에서 띄워 한 번, 새 이미지(`zisu17/datamates:2.0.0`)의 컨테이너로 띄워 한 번. Airflow와 Superset은 두 번 모두 새 이미지 컨테이너였다.

| 기준 | 통과 조건 | 결과 |
|---|---|---|
| 수집 | CSV를 올리면 같은 행 수로 들어간다. 교체 두 번이면 행 수가 같다. 덧붙이면 두 배다. 컬럼이 다르면 거절한다 | **통과.** 판매자 CSV 3,095행 → 교체 두 번 3,095 → 덧붙임 6,190 → 컬럼이 다른 파일은 거절, 행 수 그대로. 들어간 값도 원본과 같다(우편번호 합계가 Silver의 정확히 두 배). 적재 한 번에 6~8초. 올린 임시 파일은 남지 않는다 |
| 모델 | 화면에서 만들고 고치면 dbt 파일이 바뀌고 카탈로그·계보에 나온다. 컬럼 계보에 unknown이 없다 | **통과.** 만든 모델이 `models/marts/`에 쓰이고 카탈로그에 `gold.<이름>`으로 나온다. 계보 63줄(Silver 47, Gold 16), 확인 불가 0개 |
| 파이프라인 | Gold 파이프라인이 Airflow에서 성공한다. 모델별 상태·소요·행 수가 나온다. 실패 지점부터 재실행이 된다 | **통과(행 수 빼고).** 모델 8개가 성공했다(6분 23초). 상태·소요는 나온다. 행 수는 비어 있다 — Databricks가 테이블 새로 만들기(CTAS)의 행 수를 dbt에 알려 주지 않는다. 화면은 이 경우를 이미 빈칸으로 다룬다. 중간부터 다시 실행하면 그 모델만 2번째 시도로 돈다 |
| 품질 | 규칙을 만들면 schema.yml에 쓰인다. 결과와 위반 행이 나온다. 추이가 쌓인다 | **통과.** 허용값 규칙 → 경고 5건이 바로 화면에 반영, 위반 행 5줄(주문 상태별 건수), 통과율 추이 96% |
| 분석 | 데이터셋 동기화가 된다. Gold 마트로 차트를 만들어 저장하고 대시보드로 본다 | **통과.** 월별 매출 합계 13,494,400.74 — 시맨틱 정의의 `revenue` 지표와 같다. 중앙값 집계도 된다. 차트·대시보드를 저장했고 화면 안에서 그려진다 |
| 홈·이력 | 홈 수치와 실행 이력이 오류 없이 나온다 | **통과.** 이력 API 11개 모두 200. 시각이 한국 시간으로 맞다. 홈의 합친 조회와 개별 조회 값이 같다(`/home/summary:verify`) |
| 정리 | 컴포즈에 `minio`, `iceberg-rest`가 없다. 앱 코드에 DuckDB 등을 부르는 코드가 0건 | **통과.** 이미지의 앱·Superset 가상환경에도 duckdb가 없다 |
| 응답 | 창고가 깨어 있을 때 미리보기 2초 안. 깨어나는 시간을 기록한다 | **통과.** 0.6~1.3초(스레드의 첫 조회는 연결까지 2.3초). 창고가 꺼져 있으면 첫 조회까지 8.5초(접속 3.5초 + 깨우며 조회 5.1초). 창고는 쉰 지 10분 뒤 꺼진다 |
| 회귀 | `tests/test_semantic.py` 통과 | **통과.** 10개 |
| 보안 | `.env`가 무시 목록에 있다. 토큰이 저장소·이미지·DAG에 없다 | **통과.** 저장소 파일 0, DAG 0, 이미지 설정 0. 빌드 컨텍스트도 requirements 두 파일만 들어간다 |

## 바꾼 것

| 무엇 | 어떻게 |
|---|---|
| 창고 조회 (`warehouse.py`) | `databricks-sql-connector`. 함수 이름은 그대로. 연결은 스레드마다 하나를 다시 쓴다. 조회는 읽기 전용 토큰으로 붙는다 |
| 수집 적재 (`ingest.py`) | 행 → Parquet → 볼륨에 올림 → `read_files`로 만들기·교체(`CREATE OR REPLACE`)·덧붙이기(`INSERT BY NAME`) → 올린 파일 지움. 적재 스키마는 `DATAMATES_RAW_SCHEMA`(기본 raw) |
| 이력·홈·품질 쿼리 | DuckDB 문법을 옮김: `date_diff` → `timestampdiff`, `quantile_cont` → `percentile_cont`, `epoch` → `unix_timestamp`, `INTERVAL` 표기. Elementary 위치는 manifest에서 읽는다 |
| 적재 시각 | DuckLake 메타 테이블 → Unity Catalog `information_schema.tables.last_altered` |
| 저장소 화면 | MinIO를 세던 코드 → 테이블마다 `DESCRIBE DETAIL`. 지난 판(VACUUM 전 파일)은 셀 수 없어 «회수 가능 용량»은 뺐다 |
| Superset | 접속마다 `ATTACH`하던 훅을 지웠다. 연결은 앱이 기동할 때 `databricks://` 주소(읽기 전용 토큰)로 만들거나 갱신한다. 예전 DuckDB 연결은 건드리지 않는다 |
| 컨테이너 | `minio`, `minio-init`, `iceberg-rest` 서비스와 `docker/iceberg-rest`, `scripts/bootstrap_catalog.sh`를 지웠다. 예전 볼륨은 지우지 않는다 |
| 이미지 | dbt: `dbt-databricks 1.13.1`, 앱: `databricks-sql-connector 4.11.0`, Superset: `databricks-sqlalchemy 1.0.5`(SQLAlchemy 1.4 줄). 태그 `2.0.0` |
| 설정 | `DATABRICKS_*`, `DATAMATES_RAW_SCHEMA`, `DATAMATES_TIMEZONE`. 값은 루트 `.env`(무시 목록에 추가). 예시는 `.env.example` |
| Olist 예제 | DataMates가 바로 쓰는 dbt 프로젝트가 됐다. `profiles/`, Elementary(`ops`), 스키마 이름 규칙, Gold 마트 2개 |

## 알게 된 것

### 1. 하는 김에 고친 기존 버그 다섯 개

엔진을 바꾸며 드러난 것들이다. 예전 구성에서도 같은 조건이면 틀렸을 것이다.

| 버그 | 증상 | 고친 것 |
|---|---|---|
| dbt 프로젝트 이름을 `analytics`로 박아 둠 | 다른 이름의 프로젝트를 붙이면 카탈로그가 통째로 빈다 | `dbt_project.yml`의 `name`을 읽는다 |
| 원천의 실제 테이블 이름(`identifier`)을 안 읽음 | 원천 이름과 테이블 이름이 다르면 미리보기가 엉뚱한 테이블을 찾는다 | `identifier`를 읽는다 |
| 중앙값 측정값이 컬럼을 큰따옴표로 감쌈 | Databricks에서 `"x"`는 컬럼이 아니라 글자다 | 백틱으로 감싼다 |
| 「다시 검증」 결과가 서버를 다시 띄울 때까지 안 보임 | 검증을 눌러도 규칙이 «모름»으로 남는다 | 검증 직후 Elementary 기록을 규칙 이력으로 옮긴다 |
| 실패 행 테이블 위치를 `<스키마>_test_failures`로 짐작 | 프로젝트가 스키마 이름 규칙을 바꾸면 위반 행이 안 보인다 | 테스트 노드의 실제 위치를 manifest에서 읽는다 |

### 2. Elementary 시각은 시간대 없는 UTC 글자다

`run_started_at` 같은 값이 `'2026-12-17 06:06:25'`로 저장된다. 그대로 읽으면 세션 시간대(한국)로 해석돼 9시간 어긋난다. UTC로 못박아 읽게 했다. `detected_at` 하나만 진짜 시각 타입이라 그대로 쓴다.

### 3. 이미지를 새로 빌드하면 Superset이 안 뜬다 (이번 변경과 무관)

넉 달 사이 따라오는 패키지 버전이 바뀌었다.

- `marshmallow` 4.x가 깔려 Superset 5.0.0이 기동하지 못한다 → `marshmallow<4`로 고정했다.
- `superset` 명령줄 도구가 앱을 못 찾는다 → 컴포즈에 `FLASK_APP=superset`을 넣었다(Superset 설치 안내의 값).

### 4. 파이프라인 태스크 하나에 40초 안팎이 든다

모델 빌드는 4~5초이고 나머지는 dbt 기동, 창고 접속, Elementary 기록이다. 모델 8개를 한 줄로 세우면 6분이 넘는다. 무료판의 하루 사용 한도를 생각하면 모델이 많은 파이프라인은 태스크 단위를 `single`로 두는 편이 낫다.

### 5. 컬럼 계보에는 `dbt docs generate`가 한 번 필요하다

Bronze 원천처럼 yml에 컬럼을 적지 않은 테이블은, `dbt docs generate`가 Unity Catalog에서 읽어 온 `catalog.json`이 있어야 계보가 이어진다. 없으면 Silver 47개 컬럼의 흐름이 빠진다(오류 없이). 설치 안내에 순서를 넣었다.

### 6. 「중간부터 다시 실행」은 두 경로가 있다 (기존 동작)

`POST /pipelines/{id}/runs`에 `from_node`를 주면 새 실행이 **전부** 다시 돈다. 모델 하나만 다시 돌리는 것은 `POST /pipelines/{id}/runs/{실행}/rerun`(Airflow clear)이다. 엔진과 무관한 기존 동작이라 고치지 않았다.

## 확인용으로 만든 것과 남긴 것

| 무엇 | 지금 |
|---|---|
| 판매자 CSV 수집 작업, `bronze.sellers_csv` | 지웠다 |
| 화면에서 만든 모델 `mart_state_sales`, 허용값 규칙과 실패 행 테이블 | 지웠다 |
| 파이프라인 «Olist Gold 마트» | 남겼다(새 메타스토어 `datamates_olist`) |
| `mart_sales_monthly` DATA MART 지정, Superset 대시보드 «Olist 매출 (2단계 확인)» | 남겼다 |
| 예전 메타스토어가 만든 DAG 파일 8개 | `.datamates/backup-dags-20261217/`로 옮겼다(git 무시) |
| 예전 볼륨(`minio-data`, `datamates_postgres-data`의 `ducklake`·`iceberg`·`datamates` DB) | 그대로 |

## 아직 남은 것

| 남은 것 | 왜 |
|---|---|
| `docs/images/architecture.svg` | 그림에 아직 DuckLake·MinIO가 있다. 그림을 다시 그려야 한다 |
| 이미지 `2.0.0`을 Docker Hub에 올리기 | 컴포즈가 이 태그를 받는다. 지금은 이 컴퓨터에만 있다 |
| 행 수 표시 | Databricks가 CTAS 행 수를 안 준다. 필요하면 빌드 뒤 `count(*)`로 채운다 |
| Superset 컨테이너의 Databricks 엔진 설명 | 연결·조회·차트는 됐다. Superset 화면에서 직접 SQL Lab을 쓰는 것은 보지 않았다 |
| 하루 사용 한도 | 오늘 0·1·2단계를 모두 돌리는 동안 멈추지 않았다. 수치는 모른다 |
