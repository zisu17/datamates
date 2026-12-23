# DataMates × Databricks Lakehouse · AI 분석 플랫폼 통합 설계

> 상태: **검토용 초안** (2026-12-17). 기존 코드는 고치지 않았다. 0단계(사전 확인)는 무료판에서 실제로 돌렸다 — 결과는 2.6절과 [phase0/README.md](phase0/README.md).
> 근거: 아래 여섯 저장소의 실제 코드와 Databricks 공식 문서. 확인하지 못한 것은 13장에 따로 적었다.

| 저장소 | 분석한 커밋 | 한 줄 역할 |
|---|---|---|
| `datamates` | `4c2b1f0` | 수집·모델·파이프라인·계보·품질·분석을 한 화면으로 묶는 플랫폼 |
| `text2sql` | `964a736` | 아래 세 저장소를 서브모듈로 묶는 상위 저장소 |
| `semantic-definitions` | `3fff4a9` | Ossie 시맨틱 정의(정본)와 Neo4j 게시기 |
| `text2sql-mcp` | `f63cf32` | Neo4j를 읽는 Graph MCP 서버 (v0.4.0) |
| `text2sql-plugin` | `0846327` | `t2s` 실행기와 스킬 (v0.7.2) |
| `text-to-sql-study` | `d55349f` | Olist 데이터와 평가셋, 실험 기록 |

---

## 0. 요약

**한 줄 결론:** 바꿀 곳은 생각보다 좁다. 두 프로젝트 모두 창고에 닿는 통로가 한두 곳으로 모여 있다. 화면, dbt 정본 구조, 시맨틱 정의, 그래프, MCP, 실행기는 거의 그대로 쓴다.

**무엇이 달라지나**

| | 지금 | 바꾼 뒤 |
|---|---|---|
| 데이터 | DataMates는 DuckLake + MinIO, Text-to-SQL은 SQLite 파일. **서로 다른 창고** | Delta 테이블 하나. 모두 같은 Unity Catalog 테이블을 본다 |
| 물리 메타데이터 | dbt 산출물, SQLite 스키마 | Unity Catalog |
| 지표 정의 | Ossie(Git)와 DataMates Postgres **두 곳** | Ossie(Git) 한 곳 |
| 계보 | dbt 계보와 지표 계보가 **끊겨 있음** | 지표 → Silver → Bronze가 그래프 하나로 이어짐 |
| 로컬 컨테이너 | 앱, Airflow, Superset, Postgres, MinIO, Iceberg REST | 앱, Airflow, Superset, Postgres |

**코드에서 확인한, 바꿀 지점**

- DataMates: 창고를 읽는 모듈 1개(`warehouse.py`), 적재 함수 1개(`ingest.load`), DuckDB 문법이 섞인 이력 쿼리, Superset 접속, 컴포즈와 이미지.
- Text-to-SQL: 접속 드라이버 설치와 실행 시간 제한 1곳(`t2s/db.py`). 정의 파일은 **고치지 않고** 접속 설정만 바꾼다.
- 그래프: 관계 1종(`BUILT_FROM`)과 도구 1개를 더한다. 물리 테이블 식별 키는 이미 카탈로그·스키마를 담고 있어 그대로 맞는다.

**Databricks 기능으로 넘기는 것:** 저장·테이블 형식·카탈로그, 조회·변환 엔진, 컬럼 설명과 키, 원본 파일 보관, 스냅샷·이력, 읽기 전용 권한, 실행 시간 제한.

**DataMates가 계속 하는 것:** 수집부터 분석까지의 한 화면 흐름, 실행 전에 나오는 컬럼 계보, 파이프라인 자동 구성(Airflow), dbt 테스트 기반 품질, Superset 자동 데이터셋, Ossie 정본 + 승인·버전 + Graph MCP + `t2s`. 여기에 **물리 컬럼 → 지표 영향도**가 새 차별점으로 생긴다.

**검증은 네 겹이다** (7.3절): ① 데이터가 같은가 ② 같은 정의가 같은 지표 값을 내는가(17개) ③ 새 문법의 정답 SQL이 저장된 결과와 같은가(49개) ④ 에이전트 정답률이 유지되는가. 앞의 셋은 LLM 없이 잰다.

**순서:** 0단계 사전 확인 → 1단계 데이터와 값 대조 → 2단계 DataMates 엔진 교체 / 3단계 그래프 통합(서로 독립) → 4단계 평가와 탐색 화면.

**0단계 결과:** 무료판에서 접속 토큰, 읽기 전용 접속, 계보 테이블, dbt, Elementary가 모두 된다는 것을 직접 확인했다(2.6절). 무료판으로 진행할 수 있다. 정해 주셔야 할 것은 12장에 있다.

**1단계 결과:** Olist 8개 표를 올렸고 검증 ①②③이 모두 통과했다(컬럼 47개 일치, 지표 예상값 17개 일치, 정답 SQL 49개 일치). 정의 파일은 고치지 않았다. Databricks가 틀린 결과를 내는 SQL 모양을 하나 찾았다(11장 위험 12). 자세한 내용은 [phase1/README.md](phase1/README.md)에 있다.

**2단계 결과:** DataMates가 DuckDB 대신 Databricks를 본다. 수집·모델·계보·파이프라인·품질·분석·홈 화면의 기준이 모두 통과했다(파이프라인의 행 수 표시만 빈칸). 컴포즈에서 MinIO·Iceberg REST가 빠졌고 이미지는 `2.0.0`이다. 자세한 내용은 [phase2/README.md](phase2/README.md)에 있다.

**3단계 결과:** 그래프가 dbt 계보(`BUILT_FROM`)로 Bronze부터 Gold까지 이어졌다. Bronze 컬럼을 물어도 영향 지표가 나오고, Silver 컬럼 이름을 바꾸면 게시가 막히고 DataMates 홈에 경고가 뜬다. 시험용 Neo4j에서 확인했고, 다른 두 저장소의 변경은 패치로 있다. 자세한 내용은 [phase3/README.md](phase3/README.md)에 있다.

---

## 1. AS-IS: 지금 구조

### 1.1 DataMates

```mermaid
flowchart LR
    subgraph UI[웹 화면 · Vanilla JS]
        H[홈] --- IN[데이터 수집] --- MD[데이터 모델] --- PL[파이프라인] --- QA[데이터 품질] --- MT[메타 관리] --- AN[데이터 분석]
    end
    UI --> API[FastAPI 앱]
    API -->|파일 쓰기 + dbt parse| DBT[(dbt 프로젝트 파일<br/>모델·테스트의 정본)]
    API -->|읽기 전용 조회| WH[warehouse.py<br/>DuckDB]
    API -->|적재| ING[ingest.py<br/>DuckDB]
    API -->|DAG 파일 생성 · REST| AF[Airflow 3.2]
    API -->|데이터셋 자동 동기화 · 프록시| SS[Superset 5.0]
    API --> PG[(Postgres<br/>datamates 메타스토어)]
    AF -->|dbt build| LAKE
    WH --> LAKE
    ING --> LAKE
    SS -->|DuckDB 엔진| LAKE
    subgraph LAKE[웨어하우스]
        DL[(DuckLake 카탈로그<br/>Postgres ducklake DB)]
        S3[(MinIO<br/>s3://warehouse Parquet)]
    end
```

코드에서 확인한 사실이다.

| 영역 | 지금 구현 | 근거 파일 |
|---|---|---|
| 저장·카탈로그 | DuckLake. 메타데이터는 Postgres `ducklake` DB, 데이터는 MinIO의 Parquet | `datamates/app/warehouse.py`, `docker/compose.yml` |
| 남아 있는 예전 경로 | Iceberg REST 카탈로그 컨테이너와 dbt-spark·PySpark 설정이 아직 남아 있다 | `docker/compose.yml`(iceberg-rest), `env.sh`, `requirements.txt` |
| 조회 엔진 | 앱 프로세스 안의 DuckDB 1.5.5. 읽기 전용으로 붙는다 | `warehouse.py` (`ATTACH ... READ_ONLY`) |
| 창고를 읽는 곳 | **한 모듈**이다. 바깥에서 직접 부르는 곳은 8곳뿐이다 (라우터 5개) | `warehouse.preview/count/query/file_sizes` 호출부 |
| 창고에 쓰는 곳 | **두 곳**뿐이다. 수집(`ingest.load`)과 dbt | `ingest.py`, `daggen.py` |
| 변환 | dbt-core 1.12.0 + dbt-duckdb 1.11.0. dbt 프로젝트는 저장소 밖 경로(`DBT_PROJECT_DIR`)를 연결한다. 저장소에는 모델이 없다 | `config.py`, `docs/SETUP.md` |
| 모델 정본 | dbt 파일. 저장 = `.sql`·`schema.yml` 쓰기 + `dbt parse`. 카탈로그·계보는 `manifest.json`에서 읽는다 | `dbtproj.py`, `manifest.py` |
| 컬럼 계보 | 모델 SQL을 sqlglot으로 분석한다. 실행 전에도 나온다. 방언은 `duckdb`로 고정 | `collineage.py` (`SQL_DIALECT`) |
| 수집 | HTTP API, CSV·JSON Lines 파일. 값은 전부 문자열로 두고 `_ingested_at`만 붙여 `raw` 스키마에 넣는다 | `ingest.py` (`RAW_SCHEMA`, `load`) |
| 파이프라인 | 파이프라인을 저장하면 Airflow DAG 파일을 만든다. 태스크는 `dbt build --select <모델>`이다 | `daggen.py`, `graph.py` |
| 품질 | dbt 테스트(필수값·중복·허용값·참조·범위)와 Elementary. 결과는 메타스토어 `rule_result`에 쌓는다 | `routers/quality.py`, `store.py` |
| 실행 이력 | 창고 안의 Elementary 테이블을 직접 집계한다. DuckDB 전용 문법이 섞여 있다 | `routers/history.py` |
| 분석 | Superset을 앱 뒤에 프록시로 숨기고 임베드한다. 데이터셋은 manifest에서 자동으로 만든다 | `analytics/sync.py`, `analytics/proxy.py`, `docker/superset/superset_config.py` |
| 시맨틱(자체) | 마트 모델 위에 차원·측정값·지표·용어집을 Postgres에 저장한다. 지표는 측정값 하나에 집계 하나다 | `semantic.py`, `store.py`(semantic_*), `routers/semantic.py` |
| 저장소 사용량 | MinIO를 boto3로 직접 센다 | `routers/storage.py` |
| 메타스토어 | Postgres 한 대가 DB 네 개를 나눠 쓴다: `datamates`, `ducklake`, `airflow`, `iceberg` | `config.py`, `docker/postgres/init.sql` |
| 배포 | 이미지 하나(`zisu17/datamates:1.0.0`)가 앱·Airflow·Superset 세 역할을 한다 | `docker/datamates/Dockerfile` |

눈여겨볼 설계 원칙 두 가지가 이미 코드에 있다. 이 원칙은 TO-BE에서도 그대로 쓴다.

1. **파일이 정본이고, 메타스토어는 dbt가 모르는 것만 담는다** (`store.py` 머리말).
2. **창고는 읽기 전용으로만 조회한다. 쓰는 주체는 수집과 dbt 둘뿐이다** (`warehouse.py` 머리말).

### 1.2 Text-to-SQL 스택

```mermaid
flowchart LR
    Y[Ossie YAML<br/>semantic-definitions · Git 정본] -->|semantic-graph plan → publish| G[(Neo4j AuraDB<br/>활성 모델 · 계보)]
    DB[(Olist DB<br/>지금은 SQLite 파일)] -->|SQLAlchemy 로 테이블·컬럼·FK 확인| Y
    G --> M[Graph MCP 서버<br/>Railway · 읽기 전용 도구 7개]
    M -->|검색 · 조인 경로 · 계보| A[에이전트<br/>Claude Code · Codex 스킬]
    M -->|POST /definition<br/>필요한 범위만| T[t2s 실행기]
    A --> T
    T -->|검증 후 읽기 전용 SELECT| DB
```

| 영역 | 지금 구현 | 근거 파일 |
|---|---|---|
| 정의 정본 | `definitions/olist/sales.ossie.yaml` (Apache Ossie 0.3.0.dev0). 정의 번호 12 | `semantic-definitions` |
| 정의 규모 | 데이터셋 10개(물리 테이블 8 + SQL 데이터셋 2), 필드 63개, 지표 28개(승인 27·초안 1), 조인 9개(모두 승인). 지표 17개에 예상값이 있다 | YAML을 직접 세어 확인 |
| 승인·버전 | 승인 상태는 `nonportable_extensions`의 `status`. 버전은 Ossie 파일 내용의 SHA-256. `ActiveVersion`을 한 트랜잭션에서 바꾼다 | `graphdb/plan.py`, `graphdb/neo4j_writer.py` |
| 그래프 스키마 | 노드 `Model·Dataset·Field·Metric`(+`Definition`), `Table·Column`, 운영 노드 `ActiveVersion·LoadRun·CatalogRun`. 관계 `HAS·DERIVED_FROM·JOINS·REFERENCES` | `docs/graphdb.md` |
| 물리 카탈로그 읽기 | **SQLAlchemy `inspect()`** 로 테이블·컬럼·PK·FK를 읽는다. `--catalog`, `--schema` 인자가 이미 있다 | `graphdb/cli.py`, `plan.py` |
| 온톨로지·매핑 | 파일은 있지만 그래프에는 넣지 않는다 | `docs/decisions.md` |
| MCP 도구 | `graph_list_models`, `graph_search_definitions`(BM25), `graph_get_dataset`, `graph_get_metric_lineage`, `graph_get_column_impact`, `graph_list_join_rules`, `graph_find_join_path` | `text2sql_mcp/server.py` |
| 토큰 절약 구조 | 모델 전체를 MCP 도구로 주지 않는다. 검색은 기본 1건. `t2s`는 `POST /definition`으로 명령이 쓰는 데이터셋 범위만 받는다 | `text2sql-mcp/README.md`, `t2s/graph_client.py` |
| 실행기 | `t2s` 명령 `context·schema·values·compile·sql·validate·run·check`. LLM을 쓰지 않는다 | `t2s/cli.py` |
| DB 접근 | **SQLAlchemy**로 접속한다. 읽기 전용 강제는 SQLite·PostgreSQL만 접속 옵션으로 하고, 그 밖은 계정 권한에 맡긴다 | `t2s/db.py` |
| SQL 방언 | 조립은 DuckDB 문법, 출력은 대상 DB 문법(sqlglot 30.25.0 고정). SQLite 전용 처리가 몇 곳 있다 | `t2s/engine.py`, `t2s/measures.py`, `t2s/guard.py` |
| 운영 | MCP는 Railway, 그래프는 Neo4j AuraDB. 정의 게시 CI는 사설 러너 + 변수로 켠다 | `docs/railway.md`, `.github/workflows/graphdb.yml` |

### 1.3 두 프로젝트를 겹쳐 보면

| 주제 | DataMates | Text-to-SQL 스택 | 판단 |
|---|---|---|---|
| 지표 정의 | Postgres `semantic_metric` (측정값 1개 + 집계 1개) | Ossie 지표 (식·필터·승인·버전·예상값) | **겹친다.** 정본을 하나로 정해야 한다 → 6.4 |
| 용어·동의어 | Postgres `business_glossary` | Ossie `ai_context.synonyms`, 온톨로지 | 겹친다 → 6.4 |
| 계보 | dbt 모델·컬럼 계보 (원천 → 마트 → 대시보드) | 지표 → 필드 → 물리 컬럼 | **이어 붙일 수 있다.** 지금은 끊겨 있다 → 6.2 |
| 물리 메타데이터 | `manifest.json` + `catalog.json` | SQLAlchemy inspector | 둘 다 Unity Catalog를 보게 하면 하나가 된다 |
| SQL 분석 도구 | sqlglot 30.14.0 | sqlglot 30.25.0 (고정) | 같은 도구다. 방언 이름만 `databricks`로 맞추면 된다 |
| 창고 엔진 | DuckDB(DuckLake) | SQLite 파일 | **서로 다른 데이터를 본다.** Databricks가 공통 창고가 된다 |

핵심은 마지막 줄이다. 지금은 두 프로젝트가 같은 Olist를 말하지만 실제로 보는 창고가 다르다. Databricks 전환은 두 프로젝트가 **처음으로 같은 테이블을 보게 만드는 작업**이다.

---

## 2. Databricks 공식 문서로 확인한 것

2026-12-17에 공식 문서를 읽어 확인했다. 주소 앞의 `D/`는 `https://docs.databricks.com/aws/en/`이다.
2.1~2.5절은 문서를 읽은 내용이다. 같은 날 무료판에서 직접 돌려 확인한 결과는 **2.6절**에 따로 적었다.

### 2.1 무료판(Free Edition)의 한계

| 항목 | 내용 | 출처 |
|---|---|---|
| 컴퓨트 | 서버리스만 된다. SQL 창고는 1개, 크기는 2X-Small까지 | `D/getting-started/free-edition-limitations` |
| 사용량 | 공정 사용 한도가 있다(수치 비공개). 넘으면 그날은 컴퓨트가 꺼진다. 데이터는 남는다 | 같은 문서 |
| 잡·파이프라인·앱 | 동시 잡 태스크 5개, 종류별 활성 파이프라인 1개, 앱 3개(24시간 뒤 자동 정지) | 같은 문서 |
| 바깥 접속 | 서버리스에서 나가는 인터넷은 "신뢰 도메인"으로 제한된다. 목록은 공개돼 있지 않다 | 같은 문서 |
| 관리 | 워크스페이스 1개, 메타스토어 1개. 계정 콘솔과 계정 단위 API가 없다 | 같은 문서 |
| 용도 | 비상업 용도만. Databricks가 데이터를 학습에 쓸 수 있다고 적혀 있다 | `D/getting-started/free-trial-vs-free-edition` |
| 저장소 | 기본 저장소는 바깥 도구(Iceberg·Delta 클라이언트)가 파일을 직접 읽을 수 없다 | `D/storage/default-storage` |
| Genie·대시보드 | 포함된다 | `D/getting-started/free-edition` |
| 문서에 없던 것 | 접속 토큰, 서비스 주체, 시스템 테이블, 계보, 새 카탈로그 → **직접 확인했다(2.6절).** 자동 최적화(Predictive optimization)와 저장 용량 한도는 아직 모른다 | 2.6절 |

이 표에서 설계에 바로 영향을 주는 점은 세 가지다.

1. **모든 읽기·쓰기는 SQL 창고를 거친다.** DuckDB가 Delta 파일을 직접 읽는 혼합 구성은 무료판에서 안 된다.
2. **Olist만 올린다.** Olist는 CC BY-NC-SA 4.0 공개 데이터라 문제없다. 회사 데이터는 무료판에 올리지 않는다.
3. **하루 한도가 있다.** dbt 전체 빌드와 평가 49문항을 같은 날 여러 번 돌리는 계획은 세우지 않는다.

### 2.2 연결과 도구 호환

| 항목 | 내용 | 출처 |
|---|---|---|
| dbt 어댑터 | dbt-databricks 최신 1.13.1. `dbt-core>=1.11.2,<1.12.8` 요구. DataMates의 dbt-core 1.12.0과 맞는다 | `github.com/databricks/dbt-databricks` (pyproject.toml) |
| dbt 기능 | 3단 이름(`catalog`), SQL 창고 `http_path`, 토큰·OAuth 인증. table·view·incremental(merge 기본)·materialized_view·metric_view | `docs.getdbt.com/reference/resource-configs/databricks-configs` |
| 설명·키 | `persist_docs`로 테이블·컬럼 설명을 UC에 쓴다. PK·FK는 선언만 되고 강제되지 않는다(계약이 켜진 table·incremental만) | `docs.getdbt.com/reference/resource-properties/constraints` |
| 파이썬 접속 | `databricks-sql-connector`(PEP 249). PAT, OAuth 지원 | `D/dev-tools/python-sql-connector` |
| SQLAlchemy | `databricks-sqlalchemy` 2.0.10. 방언 이름 `databricks`. `get_columns`(설명 포함)·`get_pk_constraint`·`get_foreign_keys`·`get_table_comment`·`get_view_names`를 구현한다. 키는 `DESCRIBE TABLE EXTENDED`를 읽어 얻는다 | `github.com/databricks/databricks-sqlalchemy` (base.py, README) |
| 접속 주소 | `databricks://token:<토큰>@<호스트>?http_path=<경로>&catalog=<카탈로그>&schema=<스키마>` | 같은 README |
| 토큰 수명 | PAT은 "레거시"로 표시돼 있다. 최대 1년, 90일 안 쓰면 폐기. 2026-12-17 이후 만든 계정은 수명을 안 정하면 기본 14일이다 | `D/dev-tools/auth/pat` |
| 파일 올리기 | UC 볼륨에 UI·CLI·SDK·Files API·SQL 커넥터로 올린다. 커넥터는 접속할 때 `staging_allowed_local_path`를 주고 `PUT '로컬' INTO '/Volumes/…' OVERWRITE`를 실행한다. `read_files()`와 `COPY INTO`가 SQL 창고에서 돈다 | `D/volumes/volume-files`, `D/dev-tools/python-sql-connector` |
| `read_files` | 구조용 컬럼(rescued data)을 **기본으로 붙인다.** `schemaEvolutionMode => 'none'`으로 뺀다. CSV·JSON은 타입을 추론한다(`inferColumnTypes` 기본 true) | `D/sql/language-manual/functions/read_files` |
| `INSERT … BY NAME` | Databricks SQL에서 된다. 쿼리에 없는 컬럼은 기본값이 들어간다 | `D/sql/language-manual/sql-ref-syntax-dml-insert-into` |
| Airflow | `apache-airflow-providers-databricks` 7.26.0에 Databricks 연산자들이 있다. Jobs에는 dbt 태스크가 있다 | `airflow.apache.org/docs/apache-airflow-providers-databricks`, `D/jobs/dbt` |
| Superset | DataMates가 쓰는 5.0.0은 `sqlalchemy>=1.4, <2`다. 그래서 `databricks-sqlalchemy` 2.x를 **같이 설치할 수 없다.** 5.0.0이 아는 접속 방식은 `databricks://…?http_path=…&catalog=…`(1.x 드라이버)와 `databricks+connector://…`(`sqlalchemy-databricks`) 두 가지이고 둘 다 카탈로그를 지원한다 | `github.com/apache/superset` 5.0.0 태그의 `pyproject.toml`, `db_engine_specs/databricks.py` |
| Neo4j | Neo4j Spark 커넥터는 서버리스를 지원하지 않는다. 그래프 적재는 Databricks **밖**에서 해야 한다(지금 구조와 같다) | `neo4j.com/docs/spark/current/databricks/` |

### 2.3 메타데이터·계보·이력

| 항목 | 내용 | 출처 |
|---|---|---|
| information_schema | `tables`(`last_altered` 포함), `columns`, `table_constraints`, `key_column_usage`, `referential_constraints`, 태그 뷰가 있다 | `D/sql/language-manual/sql-ref-information-schema` |
| 계보 | UC 테이블에 대한 Databricks SQL 쿼리는 테이블·컬럼 계보가 자동으로 잡힌다. 이름을 바꾸면 계보가 끊긴다 | `D/data-governance/unity-catalog/data-lineage` |
| 계보 테이블 | `system.access.table_lineage`, `column_lineage`. 스키마를 켜야 한다. 395일 보관 | `D/admin/system-tables/lineage` |
| 변경 알림 | 스키마 변경을 밀어 주는 기능은 찾지 못했다. `last_altered`나 감사 로그를 당겨 봐야 한다 | `D/admin/system-tables/audit-logs` |
| Delta 이력 | `DESCRIBE HISTORY`, `VERSION AS OF`, `RESTORE`. 기본 설정에서 믿고 쓸 수 있는 시간 여행은 7일 | `D/delta/history` |
| 실행 시간 제한 | `STATEMENT_TIMEOUT`(초). 세션에서 설정할 수 있다 | `D/sql/language-manual/parameters/statement_timeout` |
| 읽기 전용 | `USE CATALOG` + `USE SCHEMA` + `SELECT`만 주면 된다 | `D/data-governance/unity-catalog/manage-privileges/privileges` |

### 2.4 SQL 문법 차이 (지금 코드에 걸리는 것만)

| 차이 | 영향 받는 코드 | 출처 |
|---|---|---|
| 식별자는 백틱이다. **큰따옴표는 문자열**이다 | `warehouse._qualified`, `ingest.load`가 `"schema"."table"`을 쓴다 | `D/sql/language-manual/sql-ref-identifiers` |
| `TIMESTAMP`는 세션 시간대를 따른다. 시간대 없는 값은 `TIMESTAMP_NTZ`다 | Silver의 날짜 컬럼 타입 (3.3절) | `D/sql/language-manual/data-types/timestamp-ntz-type` |
| 정수 `/`는 실수를 돌려준다. 정수 몫은 `div` | SQLite용 정답 SQL을 그대로 옮기면 값이 달라진다 | `D/sql/language-manual/functions/slashsign` |
| 문자열 비교는 대소문자를 가린다. SQLite의 `LIKE`는 가리지 않는다 | `t2s values --like`, 평가 문항 | `D/sql/language-manual/sql-ref-collation` |
| `INTERVAL '1' DAY` 꼴. `EXTRACT(EPOCH ...)` 없음 | `routers/history.py` | `D/sql/language-manual/data-types/interval-type` |
| `FILTER (WHERE)`, `GROUP BY ALL`, `QUALIFY`, `datediff(unit, 시작, 끝)` 지원 | 지표 식 28개가 쓰는 함수는 모두 된다 | `D/sql/language-manual/sql-ref-syntax-qry-select-groupby` |

직접 돌려 본 것도 있다(sqlglot 30.14.0, 로컬).

- Ossie 지표 식은 Databricks 문법으로 잘 바뀐다. 예: `AVG(DATEDIFF(DAY, a, b)) FILTER(WHERE ...)`.
- `t2s`가 날짜 차이에 쓰는 식은 `DATEDIFF(DAY, CAST(a AS DATE), CAST(b AS DATE))`로 나온다.
- SQLite의 `JULIANDAY()`는 **바뀌지 않는다.** 평가 정답 SQL 49개 중 8개가 이 함수를 쓴다.
- DuckDB의 `quantile_cont(x, 0.95)`는 `PERCENTILE_CONT(x, 0.95)`로 나온다. Databricks에서는 틀린 꼴이다.

그래서 **SQL을 자동 변환해 그대로 쓰는 방식은 택하지 않는다.** 실행 이력 쿼리는 손으로 옮기고, 평가는 저장된 정답 결과와 대조한다.

### 2.5 Databricks의 시맨틱·AI 기능

| 기능 | 확인한 내용 | 우리 스택과의 관계 | 출처 |
|---|---|---|---|
| Metric view | YAML로 측정값을 정의하는 UC 객체. `MEASURE()`로 조회. 조인은 LEFT OUTER만. **승인 상태·정의 번호 칸이 없다** | Ossie를 대신할 수 없다. 내보내기 대상은 될 수 있다 | `D/uc-semantics/metric-views/yaml-reference` |
| Ossie 연동 | `export_to_ossie`, `import_from_ossie`가 오류 문서에만 나온다. 기본은 꺼져 있다 | 아직 기대지 않는다. 정식 문서가 나오면 다시 본다 | `D/error-messages/export-to-ossie-error-class` |
| Genie | UC 설명·예시 SQL·조인 관계를 써서 답한다. 객체 50개까지. 무료판 포함 | 비교 대상(기준선)으로만 쓴다 | `D/genie-agents/set-up` |
| 관리형 MCP | Genie·SQL·함수용 MCP가 있다(일부 Beta, 일부 Public Preview). Unity Ontology MCP는 검색 도구뿐이고 **조인 경로·영향도 도구가 없다** | Graph MCP가 하는 일을 대신하지 못한다 | `D/agents/mcp-tools/built-in-mcp-services`, `D/agents/mcp-tools/unity-ontology` |
| Apps | FastAPI를 올릴 수 있다. 무료판은 3개, 24시간 뒤 자동 정지 | DataMates를 올리지 않는다 | `D/dev-tools/databricks-apps/dependencies` |

### 2.6 무료판에서 직접 확인한 것 (2026-12-17)

점검 스크립트(`scripts/phase0/`)를 실제 무료판 작업공간에 돌린 결과다. 점검용으로 만든 스키마와 카탈로그는 모두 지웠다.

| 항목 | 결과 | 설계에 주는 뜻 |
|---|---|---|
| 접속 토큰 발급, 내 컴퓨터에서 SQL 창고 접속 | **된다** | 무료판으로 진행할 수 있다 |
| 토큰 권한 범위 | 토큰마다 API 범위를 고른다. SQL은 "Restricted query"와 "Full access" 두 단계다 | 아래 줄 |
| **"Restricted query" 토큰** | 읽기는 된다. 테이블 만들기·행 넣기·행 지우기·테이블 지우기는 모두 `OP_NOT_SUPPORTED_READ_ONLY`로 거절된다 | **읽기 전용을 Databricks가 보장한다.** `t2s`와 Superset에 이 토큰을 준다. 전용 계정이 필요 없다 |
| 새 카탈로그 만들기 | **된다.** 지울 때는 `CASCADE`가 필요하다(기본 스키마가 딸려 온다) | 전용 카탈로그를 쓸 수 있다 (결정 9) |
| 기본 카탈로그 | `workspace`. 그 밖에 `samples`, `system`이 보인다 | |
| SQL 창고 | "Serverless Starter Warehouse" 1개, 2X-Small. 새로 만들기 버튼은 꺼져 있다 | 문서와 같다 |
| dbt | dbt-core 1.12.0 + dbt-databricks 1.13.1로 `dbt debug`와 빌드가 통과한다. 모델 1개 + 테스트 2개에 약 16~18초 | 버전을 바꿀 필요가 없다 |
| dbt의 설명 쓰기·키 선언 | 테이블 설명, 컬럼 설명, `TIMESTAMP_NTZ` 타입, PK가 `information_schema`에 들어간다. PK 이름을 안 주면 해시 이름이 붙는다 | Silver 모델에서 제약 이름을 직접 준다 |
| Elementary 0.25.1 | 모델 31개가 오류 없이 만들어진다. 약 2분 | 품질·이력 화면을 그대로 쓸 수 있다. 처음 한 번은 사용량이 든다 |
| SQLAlchemy로 메타데이터 읽기 | 컬럼, 컬럼 설명, 테이블 설명, PK, FK, 뷰 목록이 모두 읽힌다 | `t2s`와 그래프 적재기를 고칠 필요가 없다 |
| SQLAlchemy가 주는 타입 이름 | 공통 이름으로 온다: `VARCHAR`, `DATETIME`, `NUMERIC(12, 2)`. 방언으로 다시 적으면 `STRING`, `TIMESTAMP_NTZ`, `DECIMAL(12, 2)` | `t2s`의 타입 묶음 규칙에는 그대로 맞는다. 그래프의 `raw_type`에는 공통 이름이 들어간다 |
| 볼륨 올리기 → 테이블 만들기 | `PUT` → `read_files(…, schemaEvolutionMode => 'none')`으로 원본과 똑같은 문자열 컬럼이 나온다. NULL과 빈 문자열이 구분된 채 들어간다 | 9.1절의 적재 방식이 성립한다 |
| `INSERT … BY NAME`, `DESCRIBE DETAIL`, `DESCRIBE HISTORY`, `last_altered` | 모두 된다 | 수집의 덧붙이기, 저장소 화면, 마지막 적재 시각을 설계대로 만들 수 있다 |
| 시스템 테이블 | `system.access.table_lineage`, `column_lineage`, `system.query.history`가 모두 조회된다. 쿼리 이력은 몇 분 뒤 들어온다 | 5단계의 계보 대조를 할 수 있다 |
| 서비스 주체 | 설정 화면에 추가 버튼이 있다. 만들어 보지는 않았다 | 지금은 필요 없다 |
| SQL 동작 9가지 (2.4절) | 모두 가정과 같다: 정수 나눗셈, `LIKE` 대소문자, 큰따옴표, 달력 일수, `FILTER`, `TIMESTAMP_NTZ`, 자리표시 두 가지, `STATEMENT_TIMEOUT` | 2.4절을 고칠 것이 없다 |
| Superset 조건의 접속 | SQLAlchemy 1.4.54 + `databricks-sqlalchemy` 1.0.5로 `databricks://…?http_path=…&catalog=…` 접속이 된다 | Superset 5.0.0을 올리지 않아도 된다 |
| 응답 시간 (창고가 깨어 있을 때) | `SELECT 1` 0.28초, 건수 세기 0.34초, 미리보기 0.59초, 접속 포함 첫 쿼리 2.7초 | DuckDB(0.014초)보다 느리지만 화면에서 쓸 만하다. 캐시는 유지한다 |

---

## 3. TO-BE: 바꾼 뒤 구조

### 3.1 책임 나누기

요청한 원칙을 표 하나로 고정한다. **한 가지 사실은 한 곳만 주인이다.**

| 무엇 | 주인(정본) | 쓰는 주체 | 읽는 주체 |
|---|---|---|---|
| 실제 데이터 | Delta 테이블 (UC 관리 테이블) | 수집(Bronze), dbt(Silver·Gold) | `warehouse.py`, Superset, `t2s` |
| 물리 메타데이터 (타입·설명·키) | Unity Catalog | dbt (`persist_docs`, constraints) | 그래프 적재기, `t2s schema`, DataMates |
| 모델 SQL·테스트·모델 계보 | dbt 파일 (Git) | DataMates 화면, 사람 | `manifest.json` → DataMates, 그래프 적재기 |
| 지표·조인·승인 상태·버전 | Ossie YAML (Git) | `define-metric` 스킬, 사람(PR) | 그래프 적재기 |
| 관계 탐색 (검색·조인 경로·영향도) | Neo4j — **파생물이다. 언제든 다시 만든다** | `semantic-graph publish` 하나뿐 | Graph MCP → 에이전트, `t2s`, DataMates |
| 운영 상태 (파이프라인·수집 설정·실행 기록) | Postgres 메타스토어 | DataMates | DataMates |

### 3.2 전체 그림

```mermaid
flowchart TB
    subgraph LOCAL[내 컴퓨터 · Docker Compose]
        UI[DataMates 화면] --> API[DataMates API]
        API --> PG[(Postgres<br/>메타스토어)]
        API -->|DAG 생성·실행 요청| AF[Airflow]
        API -->|데이터셋 동기화·임베드| SS[Superset]
        API -->|파일 쓰기 + dbt parse| DBTF[(dbt 프로젝트<br/>examples/olist)]
        T2S[t2s 실행기]
    end

    subgraph DBX[Databricks · Unity Catalog]
        WH{{서버리스 SQL 창고}}
        VOL[/볼륨 landing/]
        BR[(bronze<br/>원본 그대로 · 문자열)]
        SV[(silver<br/>타입 정리 · 원본과 같은 이름)]
        GD[(gold<br/>분석용 마트)]
        OPS[(ops<br/>Elementary · 테스트 실패 행)]
        VOL --> BR --> SV --> GD
    end

    subgraph GIT[Git]
        OSSIE[Ossie 정의<br/>semantic-definitions]
    end

    subgraph GRAPH[그래프]
        NEO[(Neo4j)] --> MCP[Graph MCP 서버]
    end

    API -->|조회 · 적재| WH
    AF -->|dbt build| WH
    SS -->|차트 쿼리| WH
    T2S -->|검증된 SELECT| WH
    WH --- BR & SV & GD & OPS

    OSSIE -->|semantic-graph publish| NEO
    WH -.->|테이블·컬럼·키 읽기| NEO
    DBTF -.->|manifest 의 모델 계보| NEO
    MCP --> T2S
    MCP --> AGENT[Claude Code · Codex 스킬]
    MCP --> API
    AGENT --> T2S
```

지금과 달라지는 것은 굵게 세 가지다.

- **창고가 하나가 된다.** DataMates, Superset, `t2s`, 그래프 적재기가 모두 같은 UC 테이블을 본다.
- **MinIO, DuckLake, Iceberg REST, DuckDB가 빠진다.** 로컬에는 앱·Airflow·Superset·Postgres만 남는다.
- **그래프가 dbt 계보를 받는다.** 지표에서 Bronze 컬럼까지 한 줄로 따라갈 수 있다.

### 3.3 Unity Catalog 구조와 Olist 계층

카탈로그 이름은 환경변수(`DATABRICKS_CATALOG`)로 둔다. 무료판의 기본 카탈로그는 `workspace`다. 새 카탈로그도 만들 수 있다(직접 확인). 아래 표는 기본 카탈로그를 쓰는 경우다. 전용 카탈로그를 만들면 스키마 이름에서 `olist_`를 뗄 수 있다 → 12장 결정 9.

**1단계에서 전용 카탈로그 `olist`를 만들었다.** 실제 이름은 `olist.bronze`, `olist.silver`다. 이 문서의 `olist_bronze`, `olist_silver`는 그렇게 읽는다.

| 스키마 | 주인 | 내용 | 테이블 |
|---|---|---|---|
| `olist_bronze` | 수집 | 원본 그대로. 값은 전부 문자열. `_ingested_at`만 붙인다 | `orders`, `order_items`, `order_payments`, `order_reviews`, `customers`, `products`, `sellers`, `product_category_name_translation` |
| `olist_silver` | dbt | 타입을 정리한 표. **테이블·컬럼 이름은 원본과 같다.** PK·FK를 선언한다 | 위와 같은 8개 |
| `olist_gold` | dbt | 분석용 마트. Superset과 DataMates 마트가 본다 | 예: `fct_order_lines`, `fct_reviews`, `mart_sales_monthly`, `dim_customer` |
| `olist_ops` | dbt | Elementary 테이블, 테스트 실패 행 | — |
| 볼륨 `olist_bronze.landing` | 수집 | 올린 원본 파일(Parquet·CSV). 지금 쓰이지 않는 MinIO `landing` 버킷 자리다 | — |

설계 결정과 이유다.

1. **Bronze는 DataMates 수집 규칙과 똑같다.** `ingest.py`는 지금도 "가공하지 않고 문자열로 넣는다". Bronze의 정의와 일치하므로 규칙을 새로 만들지 않는다.
2. **Silver는 원본과 이름을 똑같이 둔다.** Ossie 정의 63개 필드와 평가 49문항이 이 이름을 쓴다. 오타가 있는 `product_name_lenght`도 그대로 둔다. 이름을 고치면 정의와 평가셋을 모두 고쳐야 한다.
3. **시맨틱 정의는 Silver를 본다.** Gold는 BI용으로 모양을 바꾼 표라 지표 정의의 기준 행(주문 1건, 주문 상품 1줄)과 달라질 수 있다.
4. **날짜는 `TIMESTAMP_NTZ`로 둔다.** SQLite 원본은 `'2017-10-02 10:56:33'` 같은 글자다. `TIMESTAMP`로 두면 접속한 쪽의 시간대에 따라 날짜 경계가 움직인다. dbt, Superset, `t2s`가 서로 다른 시간대로 붙을 수 있으므로 시간대 없는 타입이 안전하다.
5. **첫 이관은 "먼저 같게, 그다음 낫게"다.** SQLite 사본은 우편번호 앞자리 0이 빠져 있다(정수로 저장됨). 이것도 처음에는 그대로 옮긴다. 값이 같다는 것을 확인한 뒤에 고친다.
6. **Bronze 원본은 `text-to-sql-study/data/olist.db`다.** 평가셋 v0.3이 이 파일의 해시(`db_sha256`)를 고정해 두었다. Kaggle CSV를 새로 받으면 평가 기준과 다른 데이터가 될 수 있다.

Silver 타입 규칙(SQLite 선언 → Silver)은 다음과 같다.

| SQLite | Silver | 비고 |
|---|---|---|
| `TEXT` (ID, 상태, 도시) | `STRING` | |
| `TEXT` (날짜·시각 8개 컬럼) | `TIMESTAMP_NTZ` | 위 4번 |
| `INTEGER` | `INT` | 우편번호 포함 (위 5번) |
| `REAL` (금액: `price`, `freight_value`, `payment_value`) | `DECIMAL(12,2)` | 평가 허용 오차는 0.0001이다. 차이가 나면 `DOUBLE`로 되돌려 비교한다 → 12장 결정 7 |
| `REAL` (상품 치수·무게·글자 수) | `DOUBLE` | |

### 3.4 흐름 두 개

**데이터 흐름** (DataMates가 하던 일 그대로)

1. 수집: 파일·API → Parquet으로 볼륨에 올림 → `olist_bronze` 테이블.
2. 모델: 화면에서 SQL 저장 → dbt 파일 + `dbt parse` → 카탈로그·계보 갱신.
3. 실행: 파이프라인 저장 → Airflow DAG → `dbt build --select` → SQL 창고에서 실행.
4. 품질: dbt 테스트 + Elementary → `olist_ops` → 품질 화면.
5. 분석: Gold 마트 → Superset 데이터셋 자동 생성 → 대시보드.

**질문 흐름** (Text-to-SQL이 하던 일 그대로, 창고만 바뀜)

1. 에이전트가 Graph MCP에서 지표를 찾는다 (`graph_search_definitions`, 기본 1건).
2. 조인 경로를 확인한다 (`graph_find_join_path`).
3. `t2s`가 필요한 범위의 정의만 받는다 (`POST /definition`).
4. `t2s`가 SQL을 만들고 검사한다. Databricks 문법으로 출력한다.
5. SQL 창고에서 읽기 전용으로 실행한다.

---

## 4. 컴포넌트별 유지 · 변경 · 제거

### 4.1 DataMates

| 컴포넌트 | 판정 | 할 일 |
|---|---|---|
| 화면 7개, API 경로 약 155개 | **유지** | 화면과 API 계약은 바꾸지 않는다 |
| `manifest.py`, `dbtproj.py`, `graph.py`, `sqlcheck.py`, `sqlgen.py`, `state.py`, `audit.py` | **유지** | dbt 파일과 manifest만 본다. 창고 엔진과 무관하다 |
| `daggen.py`, `ingestdag.py`, `airflow_client.py` | **유지** | 태스크 명령은 `dbt build` 그대로다. 풀 이름 `iceberg_write`만 정리한다 |
| `store.py` (Postgres 메타스토어) | **유지** | |
| `warehouse.py` | **교체** | DuckDB → `databricks-sql-connector`. 함수 이름(`preview/count/query`)은 그대로 둔다. 식별자를 백틱으로, 이름을 3단으로 바꾼다. `data_files/file_sizes`는 `DESCRIBE DETAIL`로 바꾼다 |
| `ingest.py`의 `catalog()`, `load()` | **변경** | 행 → Parquet → 볼륨 올림 → `CREATE OR REPLACE TABLE ... AS SELECT`(교체) 또는 `INSERT INTO ... BY NAME`(덧붙임). 미리보기·스키마 확정·자리표시자·워터마크 로직은 그대로다. `RAW_SCHEMA`를 설정값으로 뺀다 |
| `collineage.py` | **변경 (1줄)** | `SQL_DIALECT = "databricks"` |
| `routers/history.py`, `routers/home.py`, `routers/quality.py`(이력 채우기) | **변경** | DuckDB 전용 문법을 손으로 옮긴다: `TIMESTAMPTZ`, `INTERVAL '30 day'`, `date_diff('millisecond',…)`, `quantile_cont`, `epoch()`. Elementary 경로 `ice.analytics_elementary` → `<카탈로그>.olist_ops` |
| `routers/analytics.py`의 마지막 적재 시각 | **변경** | DuckLake 메타 테이블 조회 → `information_schema.tables.last_altered` |
| `routers/storage.py` | **축소** | MinIO를 세는 코드(boto3)를 뺀다. 테이블별 크기·파일 수만 `DESCRIBE DETAIL`로 보여 준다. "회수 가능 용량" 카드는 없앤다 |
| `analytics/sync.py`, `docker/superset/superset_config.py` | **변경** | Superset DB 연결을 Databricks로. 접속마다 `ATTACH`하던 훅(직접 만든 유일한 배관)을 지운다. 스키마 표기 `ice.analytics` → 카탈로그 + 스키마. Superset 쪽 드라이버는 앱·dbt와 **다른 버전 줄**(SQLAlchemy 1.4용)을 써야 한다. 이미지 안에서 가상환경이 이미 나뉘어 있어 구조는 그대로 간다 |
| `config.py`, `env.sh`, `run.sh` | **변경** | `MINIO_*`, `ICEBERG_REST_URI`, Spark·Java 설정을 지운다. `DATABRICKS_HOST`, `DATABRICKS_HTTP_PATH`, `DATABRICKS_TOKEN`, `DATABRICKS_CATALOG`를 더한다 |
| `docker/datamates/Dockerfile`, `requirements*.txt` | **변경** | `dbt-duckdb`→`dbt-databricks`, `duckdb`→`databricks-sql-connector`, Superset의 `duckdb-engine`→Databricks 드라이버. `dbt-spark`, `pyspark`를 지운다 |
| `docker/compose.yml` | **변경** | `minio`, `minio-init`, `iceberg-rest` 서비스와 `iceberg-catalog` 볼륨을 지운다. Postgres의 `ducklake`, `iceberg` DB를 지운다 |
| `docker/iceberg-rest/`, `scripts/bootstrap_catalog.sh` | **제거** | |
| `semantic.py`, `routers/semantic.py`, `semantic_*` 테이블 | **유지 → 4단계에서 정리** | 6.4절 |
| Airflow | **유지** | 5장 |
| Superset | **유지** | 5장 |
| Elementary | **유지** | Databricks용으로 설치만 바꾼다 |
| `.gitignore` | **변경** | `.env`가 무시 목록에 없다. 토큰을 넣기 전에 반드시 더한다 |

두 엔진을 함께 지원하는 추상화 층은 **만들지 않는다.** 창고를 읽는 통로가 이미 `warehouse.py` 하나라서 그 파일을 바꾸는 것으로 충분하다. DuckLake 버전은 Git 태그로 남긴다.

### 4.2 Text-to-SQL 스택

| 컴포넌트 | 판정 | 할 일 |
|---|---|---|
| `sales.ossie.yaml`, `sales.ontology.yaml`, `sales.mapping.yaml` | **유지 (정본)** | 첫 이관에서는 **한 글자도 고치지 않는다** (6.1절) |
| 승인 상태(`status`), 정의 번호(`revision`), 버전 해시, `ActiveVersion` 전환 | **유지** | |
| `graphdb/plan.py`, `cli.py` | **변경 (작게)** | dbt manifest를 받아 테이블 계보를 더하는 옵션. 테이블에 계층(bronze/silver/gold) 속성 |
| `graphdb/neo4j_writer.py` | **변경 (작게)** | 관계 `BUILT_FROM` 추가. 사라진 컬럼에 `removed_at` 표시 |
| `.github/workflows/graphdb.yml` | **변경** | 사설 러너가 필요 없어진다. Databricks와 AuraDB는 GitHub 러너에서 닿는다 |
| `text2sql-mcp` 도구 7개, `POST /definition` | **유지** | |
| `text2sql-mcp` | **추가 (작게)** | 테이블 계보 도구 1개. `graph_get_column_impact`가 `BUILT_FROM`을 따라가게. DataMates용 읽기 전용 JSON 경로 |
| `t2s/db.py` | **변경 (작게)** | Databricks일 때 `SET STATEMENT_TIMEOUT`. 드라이버 설치 안내 |
| `t2s/engine.py`, `guard.py`, `measures.py`, `definition.py` | **유지** | Databricks 방언 출력 테스트만 더한다 |
| 스킬 8개 | **유지** | SQLite를 전제한 문구만 점검한다 |
| `hooks/db_client.py` | **변경 (1줄)** | DB 클라이언트 목록에 Databricks CLI 추가 |
| 평가셋 v0.3 (49문항, 정답 결과 포함) | **유지** | Databricks용 정답 SQL 사본을 더한다 (7.3절) |
| `scripts/run_baseline.py` 등 (sqlite3 직접 접속) | **유지 (기준선 전용)** | Databricks 평가는 `t2s`를 거치는 `text2sql/evals/run_ask_comparison.py`로 한다 |
| Railway(MCP), AuraDB(Neo4j) | **유지** | |

---

## 5. Databricks 기능으로 바꿀 것, DataMates가 계속 할 것

### 5.1 Databricks 기능으로 바꾸는 편이 나은 것

같은 일을 두 곳에서 하지 않는다는 원칙으로 골랐다.

| 지금 직접 하는 것 | 바꿀 Databricks 기능 | 없어지는 것 |
|---|---|---|
| 저장·테이블 형식·카탈로그 (DuckLake + MinIO + Iceberg REST) | Delta + Unity Catalog 관리 테이블 | 컨테이너 3개, Postgres DB 2개, 카탈로그 초기화 스크립트 |
| 조회·변환 엔진 (앱 안의 DuckDB, dbt-duckdb) | 서버리스 SQL 창고, dbt-databricks | DuckDB 버전을 세 곳에서 맞추던 제약 |
| 컬럼 타입·설명·키 (`catalog.json`, DuckDB `information_schema`) | Unity Catalog. dbt `persist_docs`와 constraints로 채운다 | 설명이 dbt에만 있고 창고에는 없던 상태 |
| 원본 파일 보관 (쓰이지 않는 MinIO `landing` 버킷) | UC 볼륨 | |
| 스냅샷·지난 판본·정리 (DuckLake 스냅샷, MinIO 직접 세기) | Delta `DESCRIBE HISTORY`, 시간 여행, `VACUUM` | `storage.py`의 파일 대조 로직 |
| 마지막 적재 시각 (DuckLake 메타 테이블 조인) | `information_schema.tables.last_altered` | |
| 읽기 전용 강제 (DuckDB `READ_ONLY`, SQLite `query_only`) | **토큰의 SQL 권한을 "Restricted query"로 만든다.** 그 토큰으로 붙은 접속은 읽기 전용이 된다(직접 확인: 만들기·넣기·지우기가 모두 거절됨) | 전용 계정을 따로 만들 필요가 없어졌다 |
| 실행 시간 제한 (`t2s`의 DB별 코드) | `STATEMENT_TIMEOUT` | |
| 실행된 쿼리의 계보 (없음) | UC 계보. **정적 계보의 검증용으로만** 쓴다 | 무료판에서 조회되는지는 미확인 |

### 5.2 DataMates의 차별점으로 남길 것

Databricks에 비슷한 기능이 있어도 남기는 것과 그 이유다.

| 남길 기능 | Databricks의 비슷한 기능 | 남기는 이유 |
|---|---|---|
| **수집 → 모델 → 실행 → 품질 → 분석을 한 화면 흐름으로** | 기능별로 화면이 나뉘어 있다 | 제품의 정체성이다. dbt 파일을 정본으로 두고 그 위에 흐름을 얹는 구조는 어디에도 그대로 없다 |
| **실행 전에 나오는 컬럼 계보** (`collineage.py`) | UC 계보 | UC 계보는 쿼리가 **실행된 뒤에만** 생긴다. DataMates는 SQL을 저장하기 전에 영향 범위를 보여 준다 |
| **파이프라인 자동 구성** (`ref()` 관계로 순서 계산, 적재 소유권, 실패 지점부터 재실행) | Lakeflow Jobs | 5.3절 |
| **품질 규칙 = dbt 테스트** (화면에서 만들면 `schema.yml`에 쓰임, 위반 행 조회) | 제약 조건, 선언형 파이프라인의 expectations, 이상 탐지 | 규칙의 정본이 dbt 파일이라 모델과 함께 버전 관리된다. expectations는 파이프라인 안에서만 된다 |
| **Superset 데이터셋 자동 생성, 원천 → 대시보드 연결** | AI/BI 대시보드 | 5.3절 |
| **HTTP API·파일 수집** (미리보기, 스키마 확정, 날짜 자리표시자, 워터마크) | Lakeflow Connect, Auto Loader | 공공 API 같은 임의의 HTTP 원천은 관리형 커넥터의 대상이 아니다. 적재 방식만 볼륨 + SQL로 바꾼다 |
| **Ossie 정본 + 승인·버전 + Graph MCP + `t2s`** | Metric view, Genie, 관리형 MCP | Metric view에는 승인 상태와 정의 번호 칸이 없다. Unity Ontology MCP에는 조인 경로·영향도 도구가 없다. 필요한 범위만 내려 주는 토큰 절약 구조도 우리 쪽에만 있다 |
| **물리 컬럼 → 지표 영향도** (6.2절에서 새로 생김) | 없음 | "이 컬럼을 고치면 승인 지표 몇 개가 바뀌는가"를 모델 편집 화면에서 답한다. 두 프로젝트를 합쳐야만 나오는 기능이다 |

### 5.3 Airflow와 Superset: 지금은 유지한다

| | 유지할 때 | Databricks 기능으로 바꿀 때 | 판단 |
|---|---|---|---|
| **Airflow → Lakeflow Jobs** | 코드 변경 0. DAG은 `dbt build` 명령만 실행한다. 무거운 계산은 어차피 SQL 창고가 한다 | `daggen.py`, `ingestdag.py`, `airflow_client.py`, `pipelines*.py`(합쳐 약 1,600줄)를 Jobs API로 다시 써야 한다. Asset 이벤트·풀·부분 재실행·실시간 상태를 새로 맞춰야 한다. 무료판은 동시 태스크 5개 제한이 있다 | **유지.** 얻는 것은 컨테이너 하나를 줄이는 것뿐이다 |
| **Superset → AI/BI 대시보드** | DB 연결과 드라이버만 바꾼다. 데이터셋 자동 동기화, 차트 만들기 화면, 프록시 임베드가 그대로 돈다 | `analytics/*`와 분석 라우터(약 1,900줄)를 다시 써야 한다. 임베드는 도메인 승인이나 서비스 주체가 필요하다 | **유지.** |

다시 검토할 조건도 적어 둔다. 로컬 컨테이너를 아예 없애고 싶을 때, 또는 "테이블이 갱신되면 실행" 같은 트리거가 필요할 때다.

### 5.4 지금은 하지 않는 것

만들 수 있지만 지금 필요하다는 근거가 없는 것들이다.

- DuckDB와 Databricks를 함께 지원하는 엔진 추상화
- Lakeflow Jobs·선언형 파이프라인으로의 전환
- 같은 지표를 Metric view에도 정의하는 일 (정본이 둘이 된다)
- DataMates를 Databricks Apps에 올리는 일 (무료판은 24시간 뒤 자동 정지)
- DataMates 화면 안의 자연어 채팅 (7.2절)
- 온톨로지·매핑을 그래프에 넣는 일 (지금도 넣지 않는다. 요구가 생기면 한다)

---

## 6. Semantic Layer와 Graph 통합

### 6.1 Ossie 정의: 첫 이관에서는 고치지 않는다

정의 파일의 `source`는 지금 `orders`처럼 스키마 없는 이름이다. Databricks 접속의 기본 카탈로그·스키마를 `olist_silver`로 맞추면 **정의 파일을 그대로 쓸 수 있다.**

| 도구 | 설정 | 근거 |
|---|---|---|
| `t2s` | `DATABASE_URL=databricks://token:…@…?http_path=…&catalog=<카탈로그>&schema=olist_silver`, `DB_SCHEMA=olist_silver` | `t2s/db.py`의 `Database.from_env` |
| 그래프 적재기 | `--catalog <카탈로그> --schema olist_silver` (또는 `GRAPH_CATALOG`, `GRAPH_SCHEMA`) | `graphdb/cli.py`에 이미 있는 인자 |

이렇게 하는 이유는 검증 때문이다. 정의가 한 글자도 안 바뀌면 버전 해시가 같다. 그러면 "창고만 바꿨을 때 지표 값이 같은가"를 깨끗하게 물을 수 있다.

값이 같다는 것을 확인한 **다음에** 정의 번호 13으로 다음을 고친다.

- "SQLite 사본에서 날짜는 텍스트다" 같은 설명 문구 (Silver에서는 `TIMESTAMP_NTZ`다)
- 필요하면 Gold 마트를 데이터셋으로 추가. 이때는 `t2s`가 스키마 하나(`DB_SCHEMA`)만 보는 제약을 먼저 풀어야 한다. 지금은 하지 않는다.

### 6.2 그래프 확장: 관계 하나, 속성 몇 개

지금 그래프는 `Metric → Field → Column`까지만 간다. Column은 Silver 테이블의 컬럼이다. 여기에 dbt가 아는 계보를 붙여 Bronze와 Gold까지 잇는다.

```text
Metric(revenue) ─DERIVED_FROM→ Field(order_lines.price) ─DERIVED_FROM→ Column(olist_silver.order_items.price)
                                                                              │ BUILT_FROM   ← 새로 추가
                                                                              ▼
                                                              Column(olist_bronze.order_items.price)

Table(olist_gold.fct_order_lines) ─BUILT_FROM→ Table(olist_silver.order_items) ─BUILT_FROM→ Table(olist_bronze.order_items)
```

| 추가하는 것 | 내용 | 어디서 얻나 |
|---|---|---|
| 관계 `BUILT_FROM` (Table → Table) | "이 테이블은 저 테이블로 만든다". 속성 `via`(dbt 모델 ID) | dbt `manifest.json`의 의존 관계 |
| 관계 `BUILT_FROM` (Column → Column) | "이 컬럼은 저 컬럼에서 온다" | DataMates의 `GET /api/v1/lineage`가 이미 주는 `columnEdges` (sqlglot 정적 분석) |
| Table 속성 | `layer`(bronze/silver/gold), `dbt_unique_id`, `comment` | manifest, UC |
| Column 속성 | `comment`, `removed_at` | UC (`get_columns`가 설명을 준다) |

일부러 하지 않는 것도 있다.

- **dbt 모델 노드를 따로 만들지 않는다.** dbt 모델 하나는 UC 테이블 하나다. 같은 것을 두 노드로 두면 맞춰야 할 것이 늘어난다.
- **기존 관계 이름을 바꾸지 않는다.** `text2sql-mcp/docs/semantic-lineage-graph-v2.md`의 개편안(`USES_FIELD`, `READS_FROM` 등)은 이 작업과 묶지 않는다. 이관과 스키마 개편을 한꺼번에 하면 무엇 때문에 값이 달라졌는지 가릴 수 없다.
- **Neo4j에 쓰는 주체를 늘리지 않는다.** 지금처럼 `semantic-graph publish` 하나만 쓴다. DataMates는 그래프에 직접 쓰지 않는다.

물리 테이블 식별 키는 바꿀 필요가 없다. 지금도 `(tenant, source_id, catalog, schema, name)`이라 UC의 3단 이름과 그대로 맞는다. `source_id`만 `databricks`로 준다.

MCP 쪽 변경은 작다.

| 변경 | 내용 |
|---|---|
| `graph_get_column_impact` 확장 | 입력 컬럼에서 `BUILT_FROM`을 거슬러 올라간 컬럼까지 포함해 지표를 찾는다. Bronze 컬럼을 넣어도 영향 지표가 나온다 |
| 도구 1개 추가 `graph_get_table_lineage` | 테이블의 상류·하류를 깊이 제한과 함께 돌려준다 |
| HTTP JSON 경로 추가 | DataMates처럼 LLM이 아닌 클라이언트가 같은 조회를 부르는 경로. `POST /definition`과 같은 방식(같은 토큰, MCP 밖) |

### 6.3 변경을 그래프에 반영하는 체계

"무엇이 바뀌면, 누가, 언제, 무엇을 확인하고 그래프를 고치는가"를 표로 정한다. **이미 있는 장치를 쓴다.** `semantic-graph plan`은 지금도 "정의가 가리키는 컬럼이 실제로 없다"를 `diagnostics`로 알려 주고, `publish`는 `diagnostics`가 있으면 거절한다.

| 바뀐 것 | 시점 | 확인하는 것 | 통과하면 | 실패하면 |
|---|---|---|---|---|
| **Ossie 정의** (semantic-definitions PR) | PR | ① `t2s check --static` ② `t2s check`(Databricks에서 예상값 17개 대조) ③ `semantic-graph plan`의 `diagnostics`가 비었는가 | 병합 후 `publish` → 새 버전 적재 → `ActiveVersion` 전환 | 병합 막음 |
| **dbt 모델** (저장 전) | DataMates 모델 편집 화면에서 저장을 누를 때 | 없어지거나 이름이 바뀐 컬럼을 `graph_get_column_impact`에 물어본다 | 그대로 저장 | "승인 지표 N개가 이 컬럼을 씁니다"를 보여 주고 확인을 받는다 |
| **dbt 모델** (실행 후) | 파이프라인의 완료 태스크(`pipeline_done`) 다음 | `semantic-graph plan` | 물리 구조가 달라졌으면 `publish`로 Table·Column·`BUILT_FROM`을 갱신한다(정의 버전은 그대로) | 그래프는 그대로 둔다. DataMates에 "정의와 테이블이 어긋남" 표시를 띄운다 |
| **창고를 직접 고친 경우** (dbt 밖) | 하루 한 번 | `information_schema.tables.last_altered`가 바뀐 테이블이 있으면 `plan` | 위와 같음 | 위와 같음 |

지켜야 할 규칙은 세 가지다.

1. **어긋난 상태를 게시하지 않는다.** 실패하면 그래프는 마지막으로 맞았던 상태에 머문다. 에이전트가 없는 컬럼으로 SQL을 만드는 것보다 낫다.
2. **정의 버전과 물리 갱신을 구분한다.** 정의가 안 바뀌었으면 버전 해시는 같다. 물리 쪽 갱신은 `CatalogRun`에 기록된다(이미 있는 노드다).
3. **사라진 컬럼은 지우지 않고 표시한다.** 지금 게시기는 없어진 Column 노드를 그대로 둔다. `removed_at`을 찍어 영향도 조회에서 구분되게 한다.

정의 저장소의 CI는 더 단순해진다. 지금은 원본 DB가 로컬 파일이라 사설 러너(`graphdb-local`)가 필요하다. Databricks와 AuraDB는 GitHub 러너에서 닿으므로 일반 러너로 옮길 수 있다.

### 6.4 DataMates 자체 시맨틱과 Ossie의 정리

DataMates에는 방금 병합된 자체 시맨틱 기능이 있다(메타 관리 화면). Ossie와 겹친다.

| DataMates (Postgres) | Ossie에서 같은 것 |
|---|---|
| `semantic_model` (마트 모델 1개) | 데이터셋 (`source` = 마트 테이블) |
| `semantic_field` 종류 `entity`·`dimension` | 필드 (시간 차원은 `datatype`으로 구분) |
| `semantic_field` 종류 `measure` + `semantic_metric` | 지표 (식 `SUM(col)` 등) + 승인 상태 |
| `business_glossary` (용어·동의어·연결 대상) | `ai_context.synonyms`, 온톨로지 개념 + 매핑 |
| 표시 형식·단위 | Ossie에 칸이 없다 → `TEXT2SQL` 확장에 둔다 |

"시맨틱 정의의 정본은 Git"이라는 원칙을 지키려면 길은 하나다. **Ossie가 정본이고, DataMates 화면은 그것을 보여 주고 고치는 창이 된다.** DataMates는 이미 dbt에 대해 똑같이 하고 있다(화면에서 저장하면 dbt 파일을 쓴다).

단계를 나눈다.

| 단계 | DataMates 메타 관리 화면 | Postgres `semantic_*` |
|---|---|---|
| 3단계 (그래프 통합) | 탭 추가: "시맨틱 탐색". Graph에서 읽기만 한다. 모델·데이터셋·지표·승인 상태·버전·계보 | 그대로 둔다 |
| 4단계 (정리) | 지표·용어 편집이 Ossie 파일에 **초안(`draft`)** 으로 쓰인다. `t2s check --static`으로 검사한다. 승인은 Git PR 병합이다 | 기존 내용을 Ossie 초안으로 한 번 내보낸 뒤 읽기 캐시로 낮추거나 없앤다 |

4단계의 방식은 결정이 필요하다 (12장 결정 2). 화면에서 바로 승인까지 하고 싶다면 이 설계와 맞지 않는다.

> 결정(2026-12-18): **합친다.** 메타 관리는 지표만 Ossie 파일에 초안으로 쓴다(데이터셋·필드는 Git 에서 고친다 — Gold 마트를 데이터셋으로 넣으려면 `t2s`의 스키마 하나 제약부터 풀어야 한다). Postgres `semantic_*` 은 두 메타스토어 모두 비어 있어 내보낼 것이 없었고, 코드에서 뺐다. 이미 있는 표는 지우지 않았다. 결과는 [phase4](phase4/README.md).

---

## 7. AI 분석 환경 통합

### 7.1 `t2s`를 Databricks에서 돌리기

`t2s`는 SQLAlchemy로 접속하므로 바꿀 곳이 적다. 코드를 읽어 확인한 목록이다.

| 위치 | 지금 | 할 일 |
|---|---|---|
| 드라이버 | `requirements.lock`에 DB 드라이버가 없다. PostgreSQL도 따로 설치한다 | 같은 방식으로 `databricks-sqlalchemy`를 설치한다. README에 안내를 더한다 |
| `db.py` 방언 이름 | `engine.dialect.name`을 그대로 sqlglot에 넘긴다 | 변경 없음. 방언 이름이 양쪽 모두 `databricks`다 |
| `db.py` `_time_limit` | PostgreSQL·SQLite만 제한한다. 나머지는 제한 없음 | Databricks면 `SET STATEMENT_TIMEOUT = <초>` |
| `db.py` 읽기 전용 | SQLite·PostgreSQL만 접속 옵션으로 강제. 나머지는 `account`(계정 권한)로 표시 | 코드는 그대로 둔다. **`t2s`에는 "Restricted query" 토큰을 준다.** 접속 자체가 읽기 전용이라 SQL 검사를 우회한 쓰기도 Databricks가 거절한다(2.6절) |
| `db.py` 스키마 조회 | `inspect()`의 `get_columns`·`get_pk_constraint`·`get_foreign_keys`·`get_table_comment` | 변경 없음. Databricks 방언이 모두 구현한다 |
| `db.py` `type_family` | 정규식으로 타입을 묶는다 | 변경 없음. `TIMESTAMP_NTZ`는 `DateTime`으로, `DECIMAL`은 `Decimal`로 잡힌다 |
| `db.py` `slow_parts` | SQLite 실행 계획만 본다 | 변경 없음. Databricks에서는 빈 목록을 돌려준다. `EXPLAIN` 연동은 필요해지면 한다 |
| `engine.py` 날짜 차이 | SQLite·PostgreSQL만 따로 처리. 나머지는 `DATEDIFF(DAY, CAST(a AS DATE), CAST(b AS DATE))` | 변경 없음. Databricks에서 달력 일수가 맞게 나오는지 테스트를 더한다 |
| `guard.py`, `measures.py`의 SQLite 전용 분기 | `if dialect == "sqlite"` | 변경 없음 |
| 테스트 | 골든 테스트가 SQLite 기준 | Databricks 방언 출력용 골든을 더한다(DB 접속 없이 문자열 비교) |

토큰 절약 구조는 그대로다. 정의 검색, 조인 경로, 범위 한정 정의(`POST /definition`)는 Neo4j만 읽는다. 창고가 바뀌어도 응답 크기는 같다. 검증 기준에 "도구 응답 크기가 늘지 않았다"를 넣는다(10장 4단계).

### 7.2 DataMates 화면에서의 탐색

| 기능 | 방식 | LLM |
|---|---|---|
| 시맨틱 모델·지표·승인 상태·버전 보기 | Graph MCP 서버의 JSON 경로를 DataMates API가 부른다 | 불필요 |
| 지표 계보 (지표 → 필드 → Silver → Bronze) | `graph_get_metric_lineage` + `BUILT_FROM` | 불필요 |
| 컬럼 영향도 (모델 편집 화면) | `graph_get_column_impact` | 불필요 |
| **지표 값 미리보기** ("월별 매출" 같은 조합) | DataMates가 `t2s compile <지표> --by <차원> --run`을 실행한다. dbt를 부르는 것과 같은 방식(서브프로세스)이다 | 불필요 |
| 자연어 질문 | **화면에 넣지 않는다.** Claude Code·Codex 플러그인에서 그대로 한다 | — |

자연어 채팅을 화면에 넣으려면 모델 호출 키, 에이전트 반복 실행, 대화 저장이 새로 필요하다. 지표 미리보기는 LLM 없이 `t2s`만으로 된다. 탐색 요구의 대부분은 이것으로 채워진다.

### 7.3 평가: 무엇을 기준으로 "같다"고 하나

평가셋 v0.3은 49문항이다(쉬움 7, 보통 17, 어려움 25). 문항마다 **정답 SQL, 정답 결과 행(`expected_rows`), 비교 규칙(`comparison`)** 이 저장돼 있다. 비교 규칙은 숫자 허용 오차 0.0001과 행 순서 조건이다.

검증을 네 겹으로 나눈다. 겹마다 묻는 것이 다르다.

| 겹 | 묻는 것 | 방법 | LLM |
|---|---|---|---|
| ① 데이터 | 옮긴 데이터가 같은가 | 8개 테이블의 행 수, 키의 고유 개수, 숫자 컬럼 합계, 날짜 최소·최대를 SQLite와 대조 | 불필요 |
| ② 지표 | 같은 정의가 같은 값을 내는가 | `t2s check`: 지표 17개의 예상값 대조. 정의 파일은 그대로 | 불필요 |
| ③ 정답 SQL | 새 문법으로 쓴 정답이 저장된 결과와 같은가 | 정답 SQL 49개의 Databricks 사본을 만들고 `expected_rows`와 대조 | 불필요 |
| ④ 질문 응답 | 에이전트의 정답률이 유지되는가 | `run_ask_comparison.py`를 Databricks에 대고 실행. 같은 모델·같은 플러그인 버전의 SQLite 결과와 비교 | 필요 |

③이 필요한 이유가 있다. 정답 SQL은 SQLite 문법이다. 49개 중 8개가 `JULIANDAY`를, 7개가 정수 변환을 쓴다. 자동 변환으로는 안 옮겨진다. 손으로 옮긴 사본이 저장된 결과와 49개 모두 일치하면 **데이터와 엔진이 같다는 증거**가 된다. 이 저장소의 기존 고정 기준("정답 SQL 49/49 재실행 일치")을 새 엔진에 그대로 적용하는 셈이다.

④를 ①~③과 분리해야 한다. 정답률이 떨어졌을 때 원인이 데이터인지, 문법인지, 모델인지 가릴 수 있어야 한다.

평가 실행기에서 바꿀 곳은 하나다. `run_ask_comparison.py`는 `DATABASE_URL`을 SQLite 파일 경로로 직접 만든다(70행). 접속 주소를 인자로 받게 한다. 모델에게 주는 스키마 설명도 Silver 타입으로 바꾼다.

---

## 8. 저장소 통합 방식

### 8.1 합치지 않고 버전으로 묶는다

| 방식 | 장점 | 단점 | 판단 |
|---|---|---|---|
| 모노레포로 합침 | 한 번에 고치고 한 번에 테스트 | 플러그인 마켓 배포, MCP 이미지 게시, 정의 CI가 저장소 단위로 묶여 있다. 전부 다시 짜야 한다. `text-to-sql-study`는 스터디원과 함께 쓰는 비공개 저장소다 | 하지 않음 |
| DataMates에 서브모듈로 넣음 | 소스가 한곳에 보임 | DataMates는 소스가 아니라 **실행 중인 서비스와 명령**을 쓴다. 서브모듈은 포인터 관리만 늘린다 | 하지 않음 |
| **독립 저장소 유지 + 버전 고정** | 지금 배포 방식을 그대로 쓴다. 저장소마다 테스트가 독립이다 | 여러 저장소에 걸친 변경은 순서를 지켜야 한다 | **채택** |

DataMates가 다른 저장소를 쓰는 접점은 셋뿐이다.

| 접점 | 방식 | 고정하는 것 |
|---|---|---|
| Graph 조회 | HTTP (MCP 서버의 JSON 경로, Bearer 토큰) | MCP 서버 이미지 태그 |
| 지표 미리보기 | `t2s` 명령 실행 (dbt처럼 별도 가상환경) | `text2sql-plugin` Git 태그 |
| 어긋남 확인·게시 | `semantic-graph plan`/`publish` 명령 실행 | `semantic-definitions` Git 태그 |

### 8.2 저장소별로 생기는 것

| 저장소 | 추가·변경 |
|---|---|
| `datamates` | 엔진 교체(4.1절). `examples/olist/`에 Olist dbt 프로젝트(Bronze → Silver → Gold)와 Bronze 적재 스크립트. 선택용 `docker/compose.graph.yml`(로컬 Neo4j + MCP 서버) |
| `semantic-definitions` | 적재기 확장(6.2절), CI 변경(6.3절), 설명 문구 갱신(정의 번호 13) |
| `text2sql-mcp` | 계보 도구 1개, 영향도 확장, JSON 경로 |
| `text2sql-plugin` | `db.py` 시간 제한, 설치 안내, Databricks 방언 골든 테스트 |
| `text2sql` (상위) | 평가 실행기의 접속 주소 인자. README의 그림에 DataMates와 Databricks를 더한다 |
| `text-to-sql-study` | `evals/combined/`에 Databricks용 정답 SQL 사본. 원본 49문항은 건드리지 않는다 |

Olist dbt 프로젝트를 `datamates/examples/olist/`에 두는 이유는 이렇다. DataMates는 dbt 프로젝트를 밖에서 연결하는 구조(`DBT_PROJECT_DIR`)다. 저장소를 새로 받은 사람이 바로 돌려 볼 예제가 지금은 없다. 예제 폴더는 그 구조를 깨지 않으면서 재현 가능한 출발점을 준다.

### 8.3 여러 저장소에 걸친 변경의 순서

기존 작업 문서(`text2sql/work-plan-mcp-plugin.md`)의 규칙을 그대로 따른다.

1. `semantic-definitions` (그래프에 새 관계가 생김)
2. `text2sql-mcp` (새 관계를 읽음)
3. `text2sql-plugin`
4. `datamates` (새 도구를 부름)
5. `text2sql` 상위 저장소의 포인터 갱신

MCP 서버는 새 관계가 없는 그래프에서도 동작해야 한다. `BUILT_FROM`이 없으면 지금과 같은 결과를 돌려주면 된다. 이렇게 하면 순서가 어긋나도 깨지지 않는다.

---

## 9. 데이터와 메타데이터를 옮기는 전략

원칙은 하나다. **먼저 같게 옮기고, 같다는 것을 확인한 뒤에 낫게 고친다.** 두 가지를 한꺼번에 하면 값이 달라졌을 때 이유를 알 수 없다.

### 9.1 데이터

| 순서 | 할 일 | 주의 |
|---|---|---|
| 1 | `olist.db`의 해시가 평가셋 `manifest.v0.3.json`의 `db_sha256`과 같은지 확인 | 지금 받은 파일은 일치한다(확인함). 다르면 평가 기준과 다른 데이터다 |
| 2 | 8개 테이블을 테이블별 Parquet으로 내보낸다. 모든 값은 문자열로 | NULL과 빈 문자열을 구분해 보존한다. 실수는 왕복해도 값이 안 바뀌는 표기로 쓴다 |
| 3 | UC 볼륨 `olist_bronze.landing`에 올린다 | |
| 4 | `olist_bronze`에 `CREATE OR REPLACE TABLE ... AS SELECT * FROM read_files(...)` | `_ingested_at`을 붙인다. `schemaEvolutionMode => 'none'`을 줘서 `read_files`가 붙이는 여분 컬럼을 막는다 |
| 5 | dbt로 `olist_silver`를 만든다 (3.3절의 타입 규칙) | 이 시점에는 설명·키 선언을 **넣지 않는다** (아래) |
| 6 | 7.3절의 ①②③으로 대조 | |
| 7 | 통과하면 설명(`persist_docs`), PK·FK 선언, `olist_gold`를 더한다 | |

5번에서 설명과 키를 일부러 미루는 이유가 있다. `t2s schema`는 컬럼 설명과 PK·FK를 에이전트에게 보여 준다. SQLite 원본에는 둘 다 없다(선언된 키 0개, 인덱스 0개). 처음부터 넣으면 에이전트가 보는 정보가 달라져 정답률 비교(④)가 흐려진다. 같은 조건으로 한 번 재고, 넣은 뒤 다시 재면 **설명과 키가 정답률에 주는 효과**도 따로 얻는다.

이번 범위가 아닌 데이터도 적어 둔다. 로컬 DuckLake에는 예전 dbt 프로젝트(식품 가격 통계)의 데이터가 남아 있다. 옮기지 않는다. 도커 볼륨은 지우지 않으므로 예전 구성으로 돌아가면 그대로 보인다 (12장 결정 8).

### 9.2 메타데이터

| 무엇 | 지금 있는 곳 | 옮기는 방법 |
|---|---|---|
| Olist dbt 모델 | 없다 | 새로 쓴다 (`examples/olist/`). 테이블 8개라 양이 적다 |
| 컬럼의 물리 설명 | 없다 (SQLite) | dbt `schema.yml`에 쓰고 `persist_docs`로 UC에 넣는다. **Ossie의 업무 설명을 복사하지 않는다.** 정의 저장소의 기존 결정이다(`docs/decisions.md`) |
| PK·FK | SQLite에 선언 없음. Ossie에 기본키 10개, 조인 9개 | Silver 모델의 dbt constraints로 선언한다. 강제되지 않으므로 `unique`·`relationships` 테스트를 함께 둔다. 카테고리 번역 누락 2건이 있어 그 관계 테스트는 경고 등급으로 둔다 |
| 시맨틱 정의 | Git (정의 번호 12) | 그대로. 접속 설정만 바꾼다 (6.1절) |
| 그래프 | AuraDB. 테넌트 `olist`, 물리 키가 SQLite 기준(`catalog=main`, `schema=main`) | 새 테넌트(예: `olist_dbx`)로 **나란히** 게시한다. 검증 후 MCP 서버의 `GRAPH_TENANT`만 바꾼다. 문제가 있으면 값을 되돌린다 |
| DataMates 메타스토어 | Postgres `datamates` | 표 구조는 그대로. 내용은 모델 이름에 묶여 있어 Olist 프로젝트는 새로 시작한다. `superset_dataset` 매핑은 동기화가 다시 만든다 |
| 실행·품질 이력 (Elementary) | DuckLake `analytics_elementary` | 옮기지 않는다. 새로 쌓는다 |
| Superset 대시보드 | `superset-db` | 옮기지 않는다. DuckDB 데이터셋에 묶여 있다 |
| 평가 기준 | `text-to-sql-study` | 그대로. 사본만 더한다 |

### 9.3 되돌리는 길

| 대상 | 되돌리는 방법 |
|---|---|
| DataMates | DuckLake 버전에 Git 태그를 남긴다. 도커 볼륨(`minio-data`, `postgres-data`)을 지우지 않는다 |
| `t2s` | `DATABASE_URL`을 SQLite 주소로 되돌린다. SQLite 경로의 코드는 지우지 않는다 |
| 그래프 | `GRAPH_TENANT`를 `olist`로 되돌린다 |
| Databricks 테이블 | Delta 시간 여행(기본 7일), `RESTORE` |

---

## 10. 단계별 구현 계획과 검증 기준

기간은 혼자 작업할 때의 **어림**이다. 0단계 결과에 따라 달라진다.

```mermaid
flowchart LR
    P0[0단계<br/>사전 확인 · 기준선 고정] --> P1[1단계<br/>데이터 기반 · 값 대조]
    P1 --> P2[2단계<br/>DataMates 엔진 교체]
    P1 --> P3[3단계<br/>그래프 통합]
    P2 --> P4[4단계<br/>AI 분석 평가 · 탐색 화면]
    P3 --> P4
    P4 -.-> P5[5단계 · 선택<br/>Databricks 기능 추가 검토]
```

2단계와 3단계는 서로 기다리지 않는다. 어느 쪽을 먼저 해도 된다.

### 0단계 — 사전 확인과 기준선 고정 (1~2일)

공식 문서에 답이 없는 것을 손으로 확인한다. **여기서 "아니오"가 나오면 설계 일부가 바뀐다.**
**2026-12-17에 실행했다. 10개 모두 막히지 않았다.** 결과는 2.6절과 [phase0/README.md](phase0/README.md)에 있다. SQLite 기준선 세 가지도 저장했다. 아래 표는 확인 항목의 원래 목록이다.

| # | 확인할 것 | "아니오"일 때 |
|---|---|---|
| 1 | 접속 토큰을 만들 수 있고, 내 컴퓨터에서 SQL 창고에 `SELECT 1`이 되는가 | 무료판으로는 진행할 수 없다. 체험판이나 유료판으로 간다 |
| 2 | 새 카탈로그를 만들 수 있는가 | 기본 카탈로그에 `olist_` 접두사 스키마로 간다 (이미 그렇게 설계했다) |
| 3 | `dbt debug`가 통과하는가 (dbt-core 1.12.0 + dbt-databricks + Elementary 0.25.1). 패키지 버전 조합이 풀리는 것은 확인했다(dbt-databricks 1.13.1) | 버전 조합을 다시 고른다 |
| 4 | `databricks-sqlalchemy`로 컬럼·설명·PK·FK가 읽히는가 | `information_schema`를 직접 읽는 대안으로 간다 |
| 5 | 볼륨에 파일을 올리고 `read_files`로 테이블을 만들 수 있는가. `INSERT INTO ... BY NAME`이 되는가 | 묶음 `INSERT`로 간다(느리다) |
| 6 | `system.access.table_lineage`가 조회되는가 | UC 계보 대조(5단계)를 뺀다. 본 설계에는 영향 없다 |
| 7 | `SELECT`만 가진 전용 계정을 만들 수 있는가 | 위험 5를 받아들이거나 환경을 바꾼다 |
| 8 | Superset 5.0.0과 같은 조건(SQLAlchemy 1.4)에서 Databricks에 붙는가. 두 접속 방식 중 되는 것을 고른다 | Superset 버전을 올린다 |
| 9 | 창고가 깨어 있을 때와 꺼져 있을 때의 응답 시간은 얼마인가 | 화면의 캐시 시간을 조정한다 |
| 10 | dbt 전체 빌드 1회와 49문항 실행 1회가 하루 한도 안에 드는가 | 날짜를 나눠 돌린다 |

기준선도 이때 저장한다.

- `olist.db` 해시 확인.
- SQLite에서 `t2s check` 결과, `semantic-graph plan` 요약(지금 정의 기준 Model 1 · Dataset 10 · Field 63 · Metric 28 · Table 8 · Column 47).
- 같은 모델·같은 플러그인 버전으로 49문항을 SQLite에서 한 번 돌린 결과와 도구 응답 크기.

**끝났다는 기준:** 표의 10개에 예/아니오와 측정값이 적혔다. 12장의 결정 1이 내려졌다.

### 1단계 — 데이터 기반과 값 대조 (2~3일)

**2026-12-17에 실행했다. 아래 검증 기준이 모두 통과했다.** 결과는 [phase1/README.md](phase1/README.md)에 있다. 다른 두 저장소에 넣을 것은 아직 반영하지 않았다. `text2sql-plugin` 변경은 패치 파일로 있다. 정답 SQL 사본은 공개 저장소에 넣지 않고 로컬(`scripts/phase1/gold_sql/`)에만 두었다.

| 할 일 | 저장소 |
|---|---|
| Bronze 적재 스크립트, Silver dbt 모델 8개, PK 테스트 | `datamates/examples/olist` |
| `t2s`의 Databricks 시간 제한, 설치 안내, 방언 골든 테스트 | `text2sql-plugin` |
| 정답 SQL 49개의 Databricks 사본 | `text-to-sql-study` |

**검증 기준**

| 기준 | 통과 조건 |
|---|---|
| ① 행 수 | 8개 테이블이 원본과 같다: 99,441 / 112,650 / 103,886 / 99,224 / 99,441 / 32,951 / 3,095 / 71 |
| ① 내용 | 테이블마다 키의 고유 개수, 컬럼별 NULL 개수, 숫자 컬럼 합계, 날짜 최소·최대가 SQLite와 같다 |
| dbt | `dbt build` 성공. PK의 `unique`·`not_null` 통과 |
| ② 지표 | `t2s check`에서 예상값이 있는 지표 17개가 모두 허용 오차 안이다. 정의 파일은 정의 번호 12 그대로다 |
| ③ 정답 SQL | Databricks 사본 49개의 결과가 `expected_rows`와 49개 모두 일치한다 (각 문항의 `comparison` 규칙 적용) |
| 회귀 | `text2sql-plugin`의 기존 테스트가 모두 통과한다 |

### 2단계 — DataMates 엔진 교체 (4~6일)

**2026-12-17에 실행했다. 아래 기준이 모두 통과했다(파이프라인의 행 수만 빈칸 — Databricks가 CTAS 행 수를 주지 않는다).** 결과는 [phase2/README.md](phase2/README.md)에 있다.

4.1절의 표가 할 일 목록이다. Gold 마트와 예제 파이프라인도 이때 만든다.

**검증 기준**

| 기준 | 통과 조건 |
|---|---|
| 수집 | CSV를 올리면 `olist_bronze`에 같은 행 수로 들어간다. 전체 교체를 두 번 해도 행 수가 같다. 덧붙이면 두 배가 된다. 컬럼이 다르면 지금처럼 거절한다 |
| 모델 | 화면에서 모델을 만들고 고치면 dbt 파일이 바뀌고 카탈로그·계보에 나타난다. 컬럼 계보가 `unknown` 없이 나온다 |
| 파이프라인 | Gold 마트 파이프라인이 Airflow에서 성공한다. 모델별 상태·소요·행 수가 화면에 나온다. 실패 지점부터 재실행이 된다 |
| 품질 | 규칙을 만들면 `schema.yml`에 쓰인다. 실행 결과와 위반 행이 화면에 나온다. 추이 그래프가 쌓인다 |
| 분석 | 데이터셋 동기화가 된다. Gold 마트로 차트를 만들어 저장하고 대시보드로 본다 |
| 홈·이력 | 홈 화면의 수치와 실행 이력이 오류 없이 나온다 (DuckDB 문법을 옮긴 쿼리 전부) |
| 정리 | 컴포즈에 `minio`, `iceberg-rest`가 없다. `datamates/app`에서 DuckDB·DuckLake·MinIO·Iceberg를 부르는 코드가 0건이다 |
| 응답 | 창고가 깨어 있을 때 미리보기가 2초 안에 나온다(제안 기준). 깨어나는 시간을 기록한다 |
| 회귀 | `tests/test_semantic.py` 통과 |
| 보안 | `.env`가 `.gitignore`에 있다. 토큰이 저장소·이미지·DAG 파일에 없다 |

### 3단계 — 그래프 통합 (3~5일)

**2026-12-17에 실행했다. 기준 8개 중 7개를 이 컴퓨터의 시험용 Neo4j에서 확인했다. CI는 워크플로만 쓰고 GitHub 러너에서는 아직 돌리지 않았다.** 물리 계보 게시는 파이프라인 뒤 자동이 아니라 손으로 한다(DataMates는 어긋남 확인·표시만). 같은 날 운영에 반영했다: 두 PR 병합, AuraDB에 `olist_dbx` 게시, GitHub 러너에서 PR 검사·자동 게시 성공, Railway `GRAPH_TENANT` 전환. 결과는 [phase3/README.md](phase3/README.md)에 있다.

| 할 일 | 저장소 |
|---|---|
| UC 기준으로 새 테넌트에 게시 (코드 변경 없이 인자만) | `semantic-definitions` |
| `BUILT_FROM`, 테이블 계층 속성, `removed_at` | `semantic-definitions` |
| 영향도 확장, 테이블 계보 도구, JSON 경로 | `text2sql-mcp` |
| 완료 태스크 뒤의 어긋남 확인, 표시 | `datamates` |
| CI를 일반 러너로, PR 검사 3종 | `semantic-definitions` |

**검증 기준**

| 기준 | 통과 조건 |
|---|---|
| 계획 | `semantic-graph plan`의 `diagnostics`가 0건이다. Dataset 10 · Field 63 · Metric 28이 SQLite 기준선과 같다 |
| 테이블 계보 | `BUILT_FROM`(Table) 개수가 manifest의 테이블 간 의존 개수와 같다 |
| 영향도 | 미리 적어 둔 기대 목록과 일치한다. 예: `olist_bronze.order_items.price` → `revenue`, `item_price_total` |
| 어긋남 시험 | Silver 컬럼 하나의 이름을 바꾼 브랜치에서 `plan`이 잡아내고 `publish`가 거절하며 DataMates에 표시가 뜬다 |
| 하위 호환 | `BUILT_FROM`이 없는 그래프에서 기존 도구 7개의 응답이 바뀌지 않는다. MCP 테스트가 모두 통과한다 |
| 전환 | 테넌트를 바꾼 뒤 `t2s context`의 `version_id`가 Graph의 활성 버전과 같다 |
| 멱등 | 같은 버전을 두 번 게시해도 노드·관계 수가 늘지 않는다 |
| CI | 정의 저장소의 PR 검사와 게시가 GitHub 러너에서 성공한다 |

### 4단계 — AI 분석 평가와 탐색 화면 (4~6일)

> 진행(2026-12-18): DataMates 쪽 세 가지(시맨틱 탐색, 지표 미리보기, 영향도 경고)와 결정 2(합침)를 만들고 확인했다. 위험 12는 안내로 대응하고, 정의 번호 13과 함께 PR 을 올렸다. 평가 ④는 미뤘다 — [phase4](phase4/README.md).

| 할 일 | 저장소 |
|---|---|
| 평가 실행기의 접속 주소 인자, Silver 스키마 설명 | `text2sql` |
| ④ 실행: 설명·키 **없이** 1회, **넣고** 1회 | — |
| 메타 관리 화면의 "시맨틱 탐색" 탭, 지표 미리보기, 모델 편집 화면의 영향도 경고 | `datamates` |
| 자체 시맨틱의 정리 (결정 2에 따라) | `datamates` |
| 정의 번호 13: 설명 문구 갱신 | `semantic-definitions` |

**검증 기준**

| 기준 | 통과 조건 |
|---|---|
| ④ 정답률 | Databricks 결과가 0단계 SQLite 기준선보다 2문항 넘게 떨어지지 않는다(49문항 중, 제안 기준). 떨어진 문항은 원인을 데이터·문법·모델로 분류한다 |
| 토큰 | 문항당 도구 응답 크기의 합이 기준선의 +10% 안이다(제안 기준). `T2S_LOG` 기록으로 잰다 |
| 미리보기 | 화면의 지표 값이 `t2s compile --run`의 값, ②의 예상값과 같다 |
| 영향도 경고 | 승인 지표가 쓰는 컬럼을 없애는 수정을 저장하려 하면 경고가 뜬다 |
| 정본 | 지표 정의가 Ossie 한 곳에만 있다 (결정 2를 "합친다"로 정했을 때) |

### 5단계 — 선택 (필요가 확인되면)

| 후보 | 시작 조건 |
|---|---|
| 승인 지표를 Metric view로 내보내기 (한 방향, Git이 정본) | Databricks의 Ossie 가져오기 기능이 정식 문서로 나올 때. 그 전에는 변환기를 직접 만들지 않는다 |
| Genie를 같은 49문항으로 재서 비교 | 4단계가 끝난 뒤. 우리 스택의 값어치를 숫자로 보여 준다 |
| UC 계보와 정적 계보 대조 | 0단계 6번이 "예"일 때 |
| Lakeflow Jobs, AI/BI 대시보드 재검토 | 5.3절의 조건이 생길 때 |

---

## 11. 위험

| # | 위험 | 영향 | 대응 |
|---|---|---|---|
| 1 | ~~무료판에서 토큰·전용 계정·계보가 안 될 수 있다~~ | — | **풀렸다.** 토큰, 계보·쿼리 이력 테이블, 카탈로그 만들기가 모두 된다(2.6절) |
| 2 | 하루 사용 한도를 넘으면 그날은 멈춘다 | 작업이 끊긴다 | 전체 빌드와 평가를 같은 날 반복하지 않는다. `--select`로 범위를 좁힌다 |
| 3 | 화면 응답이 느려진다. DuckDB는 0.014초였다(`warehouse.py` 주석). 창고는 왕복이 있고 꺼져 있으면 깨어나야 한다 | 미리보기·홈 화면의 체감 | 기존 캐시(건수 60초, 저장소 300초)를 유지한다. 0단계에서 실제 시간을 잰다 |
| 4 | 토큰이 만료된다(새 계정 기본 14일). 앱·Airflow·Superset이 같은 토큰을 쓴다 | 세 곳이 한꺼번에 멈춘다 | 토큰을 `.env` 한 곳에 둔다. `/health`에 Databricks 접속 확인을 더한다 |
| 5 | ~~전용 읽기 계정을 못 만들면 `t2s`가 소유자 권한으로 붙는다~~ | — | **풀렸다.** "Restricted query" 토큰이 읽기 전용이다. `t2s`와 Superset에는 이 토큰을, dbt와 수집에는 쓰기 토큰을 준다 |
| 6 | 문법 차이로 **오류 없이 다른 값**이 나온다 (정수 나눗셈, `LIKE` 대소문자, 큰따옴표) | 조용히 틀린 답 | ③(49/49)과 방언 골든 테스트로 잡는다. 1단계에서 실제로 나온 것은 정수 나눗셈 2문항이었다(`DIV`로 고침) |
| 7 | ~~금액을 `DECIMAL`로 두면 반올림 경계에서 SQLite(`REAL`)와 0.01 차이가 날 수 있다~~ | — | **풀렸다.** 지표 28개와 정답 SQL 49개에서 한 건도 없었다 |
| 8 | Elementary가 실행마다 같은 테이블을 고친다. 동시에 쓰면 충돌한다 | 파이프라인 실패 | 지금처럼 태스크를 한 줄로 세운다(`MAX_ACTIVE_TASKS = 1`) |
| 9 | 테이블 이름을 바꾸면 UC 계보가 끊긴다 | 계보 누락 | UC 계보는 보조로만 쓴다. 주 계보는 dbt와 정적 분석이다 |
| 10 | 무료판은 Databricks가 데이터를 학습에 쓸 수 있다 | 정보 유출 | Olist(공개 데이터)만 올린다. 회사 데이터는 올리지 않는다 |
| 11 | 이관과 개선을 섞으면 값이 달라진 이유를 못 가린다 | 검증 실패 | "먼저 같게, 그다음 낫게"를 지킨다 (그래프 v2 개편, 우편번호 보정, 설명·키 추가는 모두 대조 뒤) |
| 12 | **Databricks가 오류 없이 틀린 결과를 낸다.** "정렬해서 몇 개만 뽑은 CTE"에 "SELECT 안의 하위 쿼리"를 붙이면 CTE의 정렬이 무시된다(DBSQL 2026.48에서 확인, 1단계) | 에이전트가 이 모양으로 쓰면 조용히 틀린 답 | 4단계 전에 정한다. 후보: `t2s` 검사에서 이 모양을 막거나 경고한다 / 플러그인 안내에 "조인으로 쓴다"를 넣는다. Databricks 쪽 수정 여부도 확인한다 |
| 13 | 이미지를 새로 빌드하면 따라오는 패키지 버전이 바뀐다(2단계에서 `marshmallow` 4.x 때문에 Superset이 못 떴다) | 재빌드한 날 분석 화면이 죽는다 | 문제가 된 것은 고정했다. 빌드 끝에 세 가상환경 import 확인이 있다. Superset 쪽은 잠금 파일을 두는 것을 검토한다 |
| 14 | 파이프라인 태스크 하나에 40초 안팎(dbt 기동·접속·Elementary 기록)이 든다 | 모델이 많으면 실행이 길고 하루 한도를 빨리 쓴다 | 모델이 많은 파이프라인은 `single` 모드로 둔다 |

---

## 12. 정해 주셔야 할 것

| # | 정할 것 | 고르면 달라지는 것 | 제안 |
|---|---|---|---|
| 1 | **Databricks 환경** — 무료판 / 체험판 / 유료 | 무료판: 비용 0, 하루 한도가 있다. 체험판: 전체 기능이지만 크레딧에 기한이 있다(문서에는 28일). 유료: 제약 없음, 비용 발생 | **무료판으로 간다.** 0단계에서 막히는 항목이 없었다 |
| 2 | **DataMates 자체 시맨틱** — Ossie로 합침 / 따로 둠 | 합침: 지표 정본이 하나다. 화면에서의 승인은 Git PR로 바뀐다. 따로 둠: 화면은 그대로지만 지표가 두 곳에 정의된다 | 합친다 (4단계) |
| 3 | **DuckDB 경로** — 완전히 뺌 / 함께 지원 | 뺌: 코드가 줄고 이미지가 가벼워진다. 함께 지원: 오프라인에서도 돌지만 모든 SQL을 두 문법으로 유지해야 한다 | 뺀다. 태그로 남긴다 (2단계에서 뺐다. 예전 구성은 `main`의 커밋 `4c2b1f0`이다) |
| 4 | **Olist dbt 프로젝트의 위치** — `datamates/examples/olist` / 새 저장소 | 예제 폴더: 저장소를 받으면 바로 재현된다. 새 저장소: DataMates가 가벼워지지만 저장소가 일곱 개가 된다 | 예제 폴더 (1단계에서 이대로 만들었다) |
| 5 | **Neo4j 위치** — 지금처럼 AuraDB + Railway / 로컬 컨테이너 추가 | AuraDB: 추가 작업 없음, 인터넷 필요. 로컬: 오프라인 재현이 되지만 컴포즈가 늘어난다 | AuraDB 유지. 로컬은 선택용 컴포즈 파일로만 둔다 |
| 6 | **Databricks용 정답 SQL 사본** — 만듦 / 안 만듦 | 만듦: 데이터·엔진이 같다는 증거가 생긴다. 반나절~하루가 든다. 안 만듦: 정답률이 떨어졌을 때 원인을 못 가린다 | 만든다 (1단계에서 만들었다. 49개 일치. 비공개 평가 저장소의 정답이라 datamates에는 넣지 않는다. 평가 저장소에 넣을지는 스터디와 정한다) |
| 7 | **Silver 금액 타입** — `DECIMAL(12,2)` / `DOUBLE` | DECIMAL: 금액에 맞는 타입, 반올림 경계 차이 가능. DOUBLE: SQLite와 가장 가깝지만 금액 타입으로는 약하다 | DECIMAL로 시작한다 (1단계에서 이대로 만들었고 차이가 없었다) |
| 8 | **로컬에 남은 예전 데이터(식품 가격 프로젝트)** — 그대로 둠 / Databricks로 옮김 | 그대로 둠: 이번 범위가 Olist로 좁아진다. 옮김: 수집 커넥터를 다시 돌려야 하고 범위가 커진다 | 그대로 둔다 (2단계: 예전 볼륨과 DB를 지우지 않았다. 새 메타스토어 `datamates_olist`로 시작했다) |
| 9 | **카탈로그 구성** — 기본 `workspace` + `olist_bronze/silver/gold` / 전용 카탈로그 `olist` + `bronze/silver/gold` | 기본 카탈로그: 따로 만들 것이 없다. 전용 카탈로그: 이름이 깔끔하고 통째로 지우기 쉽다. 프로젝트가 늘어도 섞이지 않는다 | 전용 카탈로그 (1단계에서 `olist`로 만들었다) |

---

## 13. 확인하지 못한 것

이 문서의 주장 중 **읽거나 돌려 보지 못한 것**이다. 대부분 0단계에서 풀린다.

- 무료판의 자동 최적화(Predictive optimization), 저장 용량 한도, 하루 사용 한도의 실제 수치.
- ~~방금 만든 테이블의 계보가 실제로 기록되는지.~~ 1단계에서 확인했다. 30분쯤 뒤에 Bronze → Silver 8쌍과 컬럼 47개가 모두 기록돼 있었다.
- 위험 12의 틀린 결과가 Databricks에 알려진 문제인지, 고쳐질 예정인지.
- `t2s run`·`t2s sql`이 Databricks에서 끝까지 도는지. 접속·조회·시간 제한까지는 확인했다. 이 명령은 그래프 서버에서 정의를 읽으므로 3단계 뒤에 본다.
- ~~창고가 꺼져 있다가 깨어나는 데 걸리는 시간.~~ 2단계에서 쟀다. 꺼진 창고에 첫 조회까지 8.5초(접속 3.5초 + 깨우며 조회 5.1초). 쉰 지 10분 뒤 꺼진다.
- Superset 5.0.0 이미지 안에서의 실제 동작. 같은 조건(SQLAlchemy 1.4)의 드라이버로 붙는 것까지만 확인했다. 그 드라이버는 pyarrow 16.1.0을 끌고 와서 Superset 쪽 고정 버전과 맞는지 봐야 한다.
- 서비스 주체를 실제로 만들고 비밀값을 내는 것. 추가 버튼이 있는 것까지만 봤다.
- Metric view가 정식 출시(GA)인지. 미리보기 공지만 찾았다.
- 계보 REST 주소. 지금 문서에서 찾지 못했다.
- Databricks 쪽 큰 데이터에서의 응답 시간. 잰 것은 작은 점검용 표다.
- 평가의 현재 정답률 수치. `text-to-sql-study/reports/`를 다 읽지 못했다. 그래서 4단계 기준을 절대 수치가 아니라 "같은 조건으로 다시 잰 기준선 대비"로 적었다.
- 2.1~2.5절의 나머지 항목은 문서를 읽은 결과다. 직접 돌려 본 것은 2.6절에 적은 것이 전부다.
