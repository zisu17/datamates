# 3단계 결과 — 그래프가 Bronze부터 Gold까지 이어진다

2026-12-17에 실행했다. **지표 → 필드 → Silver 컬럼에서 끊겨 있던 그래프가 dbt 계보(`BUILT_FROM`)로 Bronze와 Gold까지 이어졌다.** 검증 기준 8개 중 7개를 이 컴퓨터에서 확인했다. CI는 워크플로를 썼고 단계는 로컬에서 돌렸지만, GitHub 러너에서는 아직 돌리지 않았다.
설계는 [databricks-lakehouse-design.md](../databricks-lakehouse-design.md) 6.2·6.3절과 10장에, 앞 단계 결과는 [phase2](../phase2/README.md)에 있다.

## 어디서 확인했나

| 무엇 | 어디 |
|---|---|
| 그래프 | **이 컴퓨터에 새로 띄운 시험용 Neo4j**(`dm-phase3-neo4j`, Neo4j 2025 Community). 운영 중인 AuraDB와 Railway의 MCP 서버는 건드리지 않았다 |
| 그래프 게시기, MCP 서버 | 임시 복사본의 새 브랜치에서 고쳤다. 사용자 폴더의 저장소와 GitHub에는 손대지 않았다. 변경분은 [patches/](patches/)에 있다 |
| 정의 | `semantic-definitions` 정의 번호 12, 한 글자도 고치지 않았다 |
| 창고 | Databricks 무료판 `olist` 카탈로그 (Bronze 8 · Silver 8 · Gold 2) |

## 검증 기준과 결과

| 기준 | 통과 조건 | 결과 |
|---|---|---|
| 계획 | 진단 0건. Dataset 10 · Field 63 · Metric 28이 SQLite 기준선과 같다 | **통과.** 정의 버전 지문(`2aae6c0c…`)도 SQLite 때와 같다. 표 18개, 컬럼 119개 |
| 테이블 계보 | `BUILT_FROM`(Table) 개수 = dbt의 테이블 간 의존 개수 | **통과.** 15개 = 15개(Silver 8 + `fct_order_lines` 6 + `mart_sales_monthly` 1). 컬럼 사이 `BUILT_FROM`은 63개 |
| 영향도 | 미리 적어 둔 기대 목록과 일치 | **통과.** `bronze.order_items.price` → `revenue`, `item_price_total`. Silver `price`를 물었을 때와 같은 지표이고, 모두 `through`에 Silver 컬럼이 붙는다. Gold 컬럼은 지표가 없다(지표는 Silver를 본다) |
| 어긋남 시험 | Silver 컬럼 이름을 바꾸면 `plan`이 잡고 `publish`가 거절하고 DataMates에 표시가 뜬다 | **통과.** `price` → `item_price`로 바꿔 빌드: DataMates가 `silver.order_items.price`와 영향 지표 2개를 짚어 홈 맨 위에 경고, `plan` 진단 2건, `publish` 거절(그래프 그대로). 되돌린 뒤 어긋남 0 |
| 하위 호환 | `BUILT_FROM`이 없는 그래프에서 기존 도구 응답이 그대로. MCP 테스트 통과 | **통과.** 예전 코드(main)와 새 코드의 응답이 조회 8개에서 글자까지 같다. MCP 테스트 45개 통과(새로 4개). 검색 도구는 아래 «알아 둘 것» 1 |
| 전환 | `t2s context`의 `version_id`가 그래프의 활성 버전과 같다 | **통과(시험용 그래프에서).** `t2s`를 시험용 MCP 서버와 Databricks에 붙였다. `t2s run`·`t2s compile --run`도 끝까지 돈다(연도별 매출 합 13,494,400.74) |
| 멱등 | 같은 버전을 두 번 게시해도 노드·관계 수가 늘지 않는다 | **통과.** 그래프 노드 239 · 관계 457 그대로. 늘어나는 것은 게시 기록(LoadRun·CatalogRun) 2개뿐이다 |
| CI | PR 검사와 게시가 GitHub 러너에서 성공한다 | **아직.** 워크플로를 썼고, 세 검사 단계를 같은 명령으로 로컬에서 돌려 통과했다. GitHub에 올리지 않아 러너에서는 돌리지 않았다 |

## 바꾼 것

### semantic-definitions (그래프 게시기) — [패치](patches/semantic-definitions-built-from.patch)

| 무엇 | 내용 |
|---|---|
| `--lineage` | dbt 계보 JSON(DataMates `GET /api/v1/lineage` 응답 그대로)을 받아 Bronze·Gold 표까지 Table·Column으로 만들고 `BUILT_FROM`을 더한다. 계보가 가리키는 표·컬럼이 창고에 없으면 진단이 되어 게시를 막는다. 정의 버전은 바뀌지 않는다 |
| `BUILT_FROM` 바꾸기 | `--lineage`로 게시하면 그 원천의 `BUILT_FROM`을 통째로 바꾼다. 정의만 게시하면 그대로 둔다 |
| `removed_at` | 창고에서 사라진 컬럼은 지우지 않고 표시한다. 다시 나타나면 표시를 지운다 |
| `comment` | 표·컬럼 설명을 Unity Catalog에서 읽어 싣는다 |
| 설치 | `pip install .`이 깨끗한 환경에서 실패하던 기존 문제를 고쳤다(최상위 폴더 둘을 패키지로 착각). `[databricks]` 추가 설치를 만들었다 |
| CI | 게시를 일반 러너로 옮겼다. PR 검사 3종(`checks.yml`)을 더했다. 테넌트·원천 이름을 변수로 뺐다 |
| 테스트 | 30개 → 33개 |

### text2sql-mcp (Graph MCP 서버) — [패치](patches/text2sql-mcp-built-from.patch), 0.4.0 → 0.5.0

| 무엇 | 내용 |
|---|---|
| `graph_get_column_impact` | `BUILT_FROM`을 따라간다. 거쳐 간 컬럼을 `through`로 붙인다. 사라진 컬럼이면 `removed_at`을 붙인다. `BUILT_FROM`이 없으면 응답이 예전과 같다 |
| `graph_get_table_lineage` (새 도구) | 표의 상류·하류를 깊이 1~8로 |
| `POST /read/…` (새 경로) | `column-impact`, `table-lineage`, `definition-columns`. MCP와 같은 토큰. LLM이 아닌 클라이언트(DataMates)용 |
| 테스트 | 41개 → 45개 |

### datamates

| 무엇 | 내용 |
|---|---|
| `graphcheck.py`, `GET /api/v1/semantic/drift` | 그래프 서버에서 «활성 정의가 읽는 물리 컬럼»을 받아 Unity Catalog와 견준다. 창고에 없는 컬럼과 그 위의 지표를 돌려준다. 5분 캐시 |
| 홈 화면 | 어긋남이 있으면 맨 위에 경고를 띄운다. 그래프 서버를 연결하지 않았으면 아무것도 하지 않는다 |
| 설정 | `DATAMATES_GRAPH_URL`, `DATAMATES_GRAPH_TOKEN` (`.env.example`, 컴포즈) |

DataMates는 그래프에 쓰지 않는다. 그래프에 쓰는 것은 여전히 게시기 하나다.

## 그래프에 물리 계보를 게시하는 법

dbt 모델이 바뀌어 빌드한 뒤에 한 번 돌린다.

```bash
curl -s http://localhost:8000/api/v1/lineage -o lineage.json
```

```bash
semantic-graph publish definitions/olist/sales.ossie.yaml --tenant olist_dbx --source-id databricks \
  --catalog olist --schema silver --lineage lineage.json
```

게시 전에 `semantic-graph plan`으로 진단이 비었는지 본다. 진단이 있으면 게시가 거절되고 그래프는 마지막으로 맞았던 상태에 머문다. 그동안 DataMates 홈에 경고가 뜬다.

## 알아 둘 것

1. **검색 도구는 로컬 Neo4j에서 돌지 않는다(이번 변경과 무관).** `graph_search_definitions`가 Neo4j의 최신 문법(`SEARCH … FULLTEXT INDEX`)을 쓴다. 로컬 이미지(5.26, 2025 Community)에는 없고 AuraDB에는 있다. 예전 코드도 같은 이유로 실패한다. 검색 코드는 고치지 않았다.
2. **새 관계가 없는 그래프에서 영향도를 물으면 Neo4j가 «`removed_at` 속성이 없다»는 경고를 로그에 남긴다.** 응답에는 영향이 없다. 한 번이라도 사라진 컬럼이 표시되면 없어진다.
3. **물리 계보 게시는 아직 손으로 한다.** 설계(6.3절)는 파이프라인 완료 뒤 자동으로 `plan`·`publish`를 돌리는 것이었다. Airflow 이미지에 게시기와 Neo4j 비밀번호를 넣어야 해서 이번에는 하지 않았다. 대신 DataMates가 어긋남을 확인해 보여 준다(파이프라인이 끝난 뒤 5분 안에 홈에 반영).

## 확인용으로 만든 것

| 무엇 | 지금 |
|---|---|
| 시험용 Neo4j 컨테이너 `dm-phase3-neo4j` (127.0.0.1:7688) | 떠 있다. 테넌트 `olist`(SQLite 기준, 예전 모양)와 `olist_dbx`(Databricks, 새 관계 포함). 비밀번호는 스크래치 폴더에만 있다 |
| 시험용 MCP 서버 (127.0.0.1:8099) | 떠 있다. DataMates 컨테이너가 이 서버를 본다 |
| Silver `order_items` | 컬럼 이름을 바꿨다가 되돌려 다시 빌드했다. 지금은 원래대로다 |

## 운영 반영 (2026-12-17)

| 단계 | 결과 |
|---|---|
| PR | [semantic-definitions#1](https://github.com/zisu17/semantic-definitions/pull/1), [text2sql-mcp#1](https://github.com/zisu17/text2sql-mcp/pull/1)을 `main`에 합쳤다. 합친 코드는 시험한 패치와 같다 |
| MCP 0.5.0 | 이미지 게시 워크플로 성공. Railway 서비스 `text2sql-graph-mcp`가 새 이미지(`sha256:7c4cb64…`)로 떠 있다 |
| AuraDB | `olist_dbx`를 계보까지 게시했다(관계 457, `BUILT_FROM` 78). 예전 `olist`는 게시 전후가 같다(노드 158, 관계 307). 새 MCP 코드로 검색·영향도·테이블 계보 조회가 된다 |
| GitHub Secrets·Variables | Secrets 4개(사용자가 넣음), Variables 7개(`GRAPH_TENANT=olist_dbx`, `GRAPH_SOURCE_ID=databricks`, `GRAPH_CATALOG=olist`, `GRAPH_SCHEMA=silver`, `T2S_REF=main`, `NEO4J_DATABASE`, `GRAPHDB_DEPLOY_ENABLED=true`) |
| CI | PR 검사 세 단계와 자동 게시가 GitHub 러너에서 성공했다. 게시 뒤에도 `BUILT_FROM`이 그대로이고 노드 수가 늘지 않았다 |
| 전환 | Railway의 `GRAPH_TENANT`를 `olist` → `olist_dbx`로 바꿨다. 새 배포 성공(17:41) |

하다가 고친 것: 운영 AuraDB는 데이터베이스 이름이 `neo4j`가 아니라 인스턴스 ID다. 게시 워크플로가 `NEO4J_DATABASE`를 넘기도록 고쳤다([semantic-definitions#2](https://github.com/zisu17/semantic-definitions/pull/2)).

되돌리는 법: Railway의 `GRAPH_TENANT`를 `olist`로 돌린다. 예전 그래프는 그대로 남아 있다.

## 아직 남은 것

| 남은 것 | 왜 |
|---|---|
| 운영 MCP 서버에 도구를 직접 불러 보는 확인 | 운영 토큰(`MCP_API_TOKEN`)이 이 컴퓨터에 없다. `/healthz`만 봤다. t2s 플러그인으로 질문 하나를 던져 보면 된다 |
| CI용 Databricks 토큰 바꾸기 | 지금 토큰은 2026-12-31에 만료된다. 만료가 긴 읽기 전용 토큰을 만든 뒤 `scripts/phase3/set_secrets.sh`를 다시 돌린다 |
| 물리 계보 자동 게시 | dbt 모델이 바뀌면 `--lineage` 게시를 손으로 돌린다(위 «그래프에 물리 계보를 게시하는 법») |
