# 4단계 결과 — 시맨틱 정의를 한 곳(Git)으로

2026-12-18에 실행했다. **DataMates 메타 관리가 Git의 시맨틱 정의를 보고 고치는 창이 됐다.** 게시된 정의를 둘러보고 지표 값을 계산해 본다. 지표는 정의 파일에 초안으로 쓰고, 승인은 Git PR 병합으로 한다. DataMates가 따로 갖고 있던 지표 저장소는 없앴다. 모델 SQL을 저장하기 전에는 정의가 쓰는 컬럼이 없어지는지 알려 준다.
설계는 [databricks-lakehouse-design.md](../databricks-lakehouse-design.md) 6.4절과 10장 4단계에, 앞 단계 결과는 [phase3](../phase3/README.md)에 있다.

## 정한 것 (2026-12-18)

| 항목 | 정한 것 | 한 일 |
|---|---|---|
| 결정 2 — DataMates 자체 시맨틱 | Git 정의로 합친다 | 메타 관리가 정의 파일에 지표 초안을 쓴다. 예전 저장소(Postgres `semantic_*`)는 코드에서 뺐다 |
| 위험 12 — Databricks가 조용히 틀리는 SQL 모양 | 안내만 넣는다 | [text2sql-plugin#3](https://github.com/zisu17/text2sql-plugin/pull/3) |
| 정의 번호 13 — 설명 문구 | PR까지 | [semantic-definitions#3](https://github.com/zisu17/semantic-definitions/pull/3) |
| ④ AI 분석 평가 | 나중에 | 하지 않았다 |

## 어디서 확인했나

| 무엇 | 어디 |
|---|---|
| 그래프 | **운영 AuraDB의 `olist_dbx`를 읽기만 했다.** 이 컴퓨터에 Graph MCP 서버 0.5.0을 따로 띄워 붙였다(토큰도 이 컴퓨터용으로 새로 만듦). Railway의 운영 서버와 그 토큰은 쓰지 않았다 |
| 정의 파일 | `semantic-definitions` main을 **시험용 사본**(임시 폴더)으로 받아 썼다. 사용자 폴더의 저장소는 건드리지 않았다. 시험 뒤 되돌렸다 |
| 창고 | Databricks 무료판 `olist` (읽기 전용 토큰으로 계산) |
| 앱 | 호스트 실행(8000)과 새로 빌드한 이미지 `zisu17/datamates:2.0.0` 컨테이너(8001) 둘 다 |

## 검증 기준과 결과

| 기준 | 통과 조건 | 결과 |
|---|---|---|
| 미리보기 | 화면의 지표 값이 `t2s compile --run`의 값, ②의 예상값과 같다 | **통과.** `revenue`를 연도별로 묶은 합이 13,494,400.74. 3단계 `t2s compile --run`, 2단계 Superset 값과 같다. 컨테이너에서도 같은 값 |
| 영향도 경고 | 승인 지표가 쓰는 컬럼을 없애는 수정을 저장하려 하면 경고가 뜬다 | **통과.** `order_items`의 `price`를 `item_price`로 바꿔 저장 → «`price` 컬럼이 없어집니다. 쓰는 지표 2개: item_price_total (승인), revenue (승인)». 취소하면 파일도 그대로 |
| 정본 | 지표 정의가 Ossie 한 곳에만 있다 | **통과.** DataMates에서 지표를 저장하는 곳은 정의 파일뿐이다. 예전 표는 두 메타스토어 모두 0행이라 옮길 것이 없었다 |
| ④ 정답률·토큰 | — | **미룸** |

그 밖에 확인한 것

- 시맨틱 탐색: 데이터셋 10, 지표 28(승인 27), 조인 9. 그래프의 수와 같다. 지표마다 읽는 Silver 컬럼과 그 원천 Bronze 컬럼을 잇는다(DataMates 자체 컬럼 계보로).
- 초안 쓰기(화면에서): 새 지표 `order_items.avg_item_price` 저장 → «게시 전 변경 1», 로컬 정의 번호 13. 초안으로 값 계산 120.65(= 상품 가격 합 ÷ 상품 줄 수). 초안 지우기 → 변경 0.
- 바뀌는 줄: 승인 지표를 같은 값으로 다시 저장하면 **정의 번호 한 줄과 그 지표의 status 한 줄만** 바뀐다. 파일 전체를 다시 쓰지 않는다.
- 막는 것: 없는 컬럼을 쓰는 식(`SUM(no_such_col)`) → «없는 필드: order_lines.no_such_col»로 거절하고 파일을 되돌림. 승인된 지표 지우기 → 거절(Git에서 지운다).
- 영향도 판정 세 경우: 이름 바꿈 → 지표 2개, 컬럼 뺌(`freight_value`) → 지표 2개, `select *` → «알 수 없음»으로 경고 없이 저장(추측하지 않는다).
- 자가 점검 `python -m datamates.app.graphcheck`, `python -m datamates.app.ossie` 통과. 어긋남 확인은 47개 컬럼, 어긋남 0. 컨테이너 로그에 토큰 없음.
- 위험 12를 오늘 다시 확인했다(DBSQL 2026.48). 상관 하위 쿼리 모양은 MG·BA·CE·MT·PI, `JOIN` 모양은 SP·RJ·MG·RS·PR(맞음).
- 정의 번호 13: PR 검사와 같은 세 단계(정적 검사, 예상 값, 그래프 계획)를 로컬에서 Databricks에 붙여 통과. 단위 테스트 33개 통과.

## 바꾼 것

| 파일 | 내용 |
|---|---|
| `datamates/app/graphcheck.py` | 그래프 읽기. `explore()`(정의와 Bronze까지의 상류), `preview()`(`t2s compile --run`, 정의 파일을 주면 초안으로), `impact()`(저장 전 없어지는 컬럼). Graph MCP 서버의 `POST /definition`, `POST /read/definition-columns`만 쓴다. **그래프에 쓰지 않는다** |
| `datamates/app/ossie.py` (새로) | 정의 파일에 지표 초안 쓰기·지우기, 게시본과의 차이. 고친 지표 덩어리만 바꾸고, 저장마다 `t2s check --static`과 그 지표 한 번 계산을 거친다. 실패하면 되돌린다 |
| `datamates/app/collineage.py` | `output_columns()` — 저장 전 SQL이 내놓을 컬럼 이름 |
| `datamates/app/routers/semantic.py` | `GET /semantic/graph`, `POST /semantic/graph/preview`, `POST /semantic/graph/impact`, `GET /semantic/local`, `PUT·DELETE /semantic/local/metrics/{데이터셋}/{지표}`. 예전 `/semantic/{summary,models,metrics,glossary,resolve}`는 뺐다 |
| `datamates/app/semantic.py`, `tests/test_semantic.py` | 지웠다(예전 자체 시맨틱) |
| `datamates/app/store.py` | 예전 `semantic_*`·`business_glossary`·`glossary_link` 표를 더 만들지 않고, 그 읽기·쓰기 함수를 뺐다. **이미 있는 표는 지우지 않는다** |
| `routers/{mart,models,bootstrap}.py` | 예전 시맨틱 모델이 있으면 마트 해제·모델 삭제를 막던 검사와 `semanticDefined`를 뺐다 |
| `ui/js/b58.js` | 메타 관리를 다시 썼다. 탭 없이 «게시된 정의 + 게시 전 변경» 한 화면. 새 지표 초안, 초안으로 고치기, 초안 지우기, 값 미리보기 |
| `ui/js/api.js` | SQL 저장 전 영향도 확인. 모델 화면의 «시멘틱 정의됨» 표시를 뺐다 |
| `ui/app.css` | 메타 관리에서 안 쓰게 된 스타일을 뺐다 |
| `docker/datamates/Dockerfile` | `/opt/t2s-venv`에 t2s(커밋 고정)와 databricks-sqlalchemy 2.x. `DATAMATES_T2S_BIN` 기본값 |
| `docker/compose.yml`, `.env.example`, `docs/SETUP.md` | `DATAMATES_SEMANTIC_DIR`(semantic-definitions 사본 폴더, 컨테이너에는 `/opt/semantic`으로 건다)와 `DATAMATES_SEMANTIC_DEFINITION`(그 안의 정의 파일) |

## 알아 둘 것

1. **화면에서 고치는 것은 지표뿐이다.** 데이터셋·필드·조인은 Git에서 고친다. 예전 화면처럼 Gold 마트에 시맨틱 모델을 두려면 `t2s`가 스키마 하나(`DB_SCHEMA`)만 보는 제약부터 풀어야 한다.
2. **초안을 저장하는 데 20초쯤 걸린다.** 정적 검사와 한 번 계산을 거치기 때문이다. 창고가 꺼져 있으면 더 걸린다.
3. **정의 번호는 게시본보다 하나 크게 한 번만 올린다.** 초안을 모두 지워도 그 한 줄은 남는다. git으로 되돌린다.
4. **화면은 PR을 만들지 않는다.** 정의 파일에 쓰기만 한다. 커밋·PR은 사람이 semantic-definitions에서 한다. GitHub 토큰을 DataMates에 두지 않으려고 이렇게 했다.
5. **동의어는 게시본과 견주지 않는다.** 그래프의 `/definition` 응답에 동의어가 없어서다. 화면의 동의어는 정의 파일에서 읽는다.
6. **지표 값은 정의가 읽는 스키마가 하나일 때만 계산한다.** 지금은 `silver` 하나다.
7. `COUNT(*)` 지표 3개는 «읽는 컬럼»이 비어 있다. 컬럼을 읽지 않으니 맞다. 영향도 경고에도 걸리지 않는다.
8. 그래프 응답은 60초, 어긋남 결과는 5분 동안 캐시한다. «다시 읽기»를 누르면 바로 다시 읽는다.
9. 예전 API 경로를 부르면 404가 아니라 분석 엔진 연결 오류가 난다. 앱이 모르는 경로를 Superset으로 넘기는 기존 동작 때문이다(이번에 바꾸지 않았다).
10. 이미지 태그는 2.0.0 그대로다. 아직 Docker Hub에 올리지 않은 태그라 같은 태그로 다시 빌드했다.

## 남은 것

| 항목 | 상태 |
|---|---|
| [semantic-definitions#3](https://github.com/zisu17/semantic-definitions/pull/3) 병합 | 사용자. 병합하면 운영 그래프에 정의 번호 13이 게시된다 |
| [text2sql-plugin#3](https://github.com/zisu17/text2sql-plugin/pull/3) 병합 | 사용자 |
| ④ AI 분석 평가 | 미룸. 돌릴 때 비용(모델 호출)과 모델을 정한다. SQLite 기준선도 아직 안 쟀다 |
| 예전 `semantic_*` 표 지우기 | 선택. 비어 있으면 손으로 지워도 된다 |

## 다시 돌리려면

호스트에서 확인할 때 쓴 스크립트는 git에 넣지 않았다(`scripts/phase4/`, 토큰 경로가 들어 있다).

1. `scripts/phase4/run_mcp.sh` — 운영 AuraDB를 읽는 Graph MCP 서버를 8099에 띄운다. `scripts/phase3/aura.env`가 필요하다.
2. `scripts/phase4/run_api.sh` — 2단계 환경에 그래프 서버, t2s, 정의 파일 사본을 붙여 API를 8000에 띄운다. 정의 파일 경로는 `scripts/phase4/env.sh`에서 바꾼다.
3. 브라우저에서 메타 관리.
