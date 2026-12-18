# Data Mates 설치

Data Mates는 Docker Compose로 애플리케이션, Airflow, Superset을 실행합니다. 데이터는 Databricks(Delta 테이블 · Unity Catalog)에 있고, 로컬에는 메타스토어용 PostgreSQL과 Superset용 Redis만 둡니다.

## 준비 사항

- Docker와 Docker Compose
- Git
- Databricks 작업공간과 SQL 창고 (무료판으로 확인했습니다)
- 연결할 dbt 프로젝트 (없으면 [Olist 예제](../examples/olist/README.md))
- 호스트에서 개발 서버를 실행할 경우 Python 3.11

현재 배포 이미지는 `linux/arm64`를 지원합니다.

## Databricks 접속 값

저장소 루트의 `.env`에 접속 값을 둡니다. `.env`는 git이 무시합니다. 값은 채팅이나 이슈에 붙이지 않습니다.

```bash
cp .env.example .env
```

| 값 | 어디서 | 쓰는 곳 |
| --- | --- | --- |
| `DATABRICKS_HOST`, `DATABRICKS_HTTP_PATH` | SQL 창고 화면의 연결 정보 | 전부 |
| `DATABRICKS_TOKEN` | 설정 → Developer → Access tokens. SQL 권한 «Full access» | dbt, 데이터 수집 |
| `DATABRICKS_TOKEN_READONLY` | 같은 곳. SQL 권한 «Restricted query» | 미리보기·이력, Superset |
| `DATABRICKS_CATALOG` | 미리 만든 카탈로그 이름 | 전부 |

«Restricted query» 토큰으로 붙으면 접속 자체가 읽기 전용입니다. 조회 경로로 쓰기가 새어 나가도 Databricks가 거절합니다. 토큰은 기본 14일 뒤 만료됩니다. 새 토큰을 `.env`에 넣고 컨테이너를 다시 띄우면 Superset 연결도 새 토큰으로 바뀝니다.

## dbt 프로젝트 연결

dbt 프로젝트 경로를 환경변수로 지정합니다. 지정하지 않으면 저장소의 `dbt/` 디렉터리를 사용합니다.

```bash
export DBT_PROJECT_DIR=/absolute/path/to/your-dbt-project
```

지정한 디렉터리에는 `dbt_project.yml`과 `profiles/profiles.yml`이 있어야 합니다. 프로필은 `type: databricks`이고, 대상 이름은 `local`, 접속 값은 `env_var`로 읽어야 합니다. 예시는 `examples/olist/profiles/profiles.yml`입니다.

## dbt 초기화

처음 연결한 dbt 프로젝트는 패키지와 기본 테이블을 준비합니다. 컨테이너의 Airflow는 프로젝트를 읽기 전용으로 걸기 때문에 `dbt deps`는 호스트에서 돌립니다.

```bash
source ./env.sh
dbt deps
dbt run --select elementary
dbt build
dbt docs generate
```

`dbt docs generate`는 Unity Catalog에서 실제 컬럼 목록을 읽어 `target/catalog.json`에 둡니다. 컬럼을 yml에 적지 않은 원천(source)이 있으면, 이 파일이 있어야 컬럼 계보가 원천까지 이어집니다.

## 전체 스택 실행

저장소 루트에서 실행합니다.

```bash
docker compose --env-file .env -f docker/compose.yml -f docker/compose.superset.yml up -d
```

주요 서비스 주소는 다음과 같습니다.

| 서비스 | 주소 |
| --- | --- |
| Data Mates | http://localhost:8000 |
| API 문서 | http://localhost:8000/docs |
| Airflow | http://localhost:8080 |

상태와 로그는 다음 명령으로 확인합니다.

```bash
docker compose --env-file .env -f docker/compose.yml -f docker/compose.superset.yml ps
```

```bash
docker compose --env-file .env -f docker/compose.yml -f docker/compose.superset.yml logs -f
```

Airflow는 첫 실행 때 메타데이터 데이터베이스를 초기화하므로 준비에 시간이 걸릴 수 있습니다. Data Mates는 기동할 때 Superset에 Databricks 연결(`Data Mates 웨어하우스 (Databricks)`)을 만들거나 갱신합니다.

시맨틱 그래프(Graph MCP 서버)를 쓰면 `.env`에 `DATAMATES_GRAPH_URL`과 `DATAMATES_GRAPH_TOKEN`을 넣습니다. 그러면 세 가지가 켜집니다. 비우면 모두 건너뜁니다.

- 홈 화면이 «시맨틱 정의가 읽는 컬럼이 창고에 아직 있는가»를 확인하고, 어긋나면 맨 위에 경고를 띄웁니다.
- 메타 관리가 Git의 시맨틱 정의(그래프에 게시된 버전)를 보여 주고, 지표 값을 `t2s compile --run`으로 계산해 보여 줍니다.
- 모델 SQL을 저장하기 전에, 정의가 쓰는 컬럼이 없어지면 경고합니다.

메타 관리에서 지표를 고치려면 `semantic-definitions` 저장소를 받아 두고 `.env`에 `DATAMATES_SEMANTIC_DIR`(그 폴더)와 `DATAMATES_SEMANTIC_DEFINITION`(그 안의 정의 파일 경로)을 넣습니다. 화면에서 저장한 지표는 그 파일에 **초안**으로 쓰입니다. 저장할 때 `t2s check --static`으로 검사하고 그 지표를 한 번 계산해 봅니다. 통과하지 못하면 파일을 되돌립니다. 승인은 그 저장소에 PR을 올려 병합하는 것이고, 병합하면 CI가 그래프에 게시합니다.

지표 값 계산과 저장 전 검사에는 `t2s`가 필요합니다. 컨테이너에는 이미지 안에 들어 있습니다. 호스트에서 띄울 때는 `DATAMATES_T2S_BIN`에 `t2s` 실행 파일 경로를 줍니다(기본값 `t2s`).

## 호스트에서 애플리케이션 개발

코드 변경을 자동으로 반영하려면 Data Mates 컨테이너만 중지하고 호스트 개발 서버를 실행합니다.

```bash
python3.11 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements.txt -r datamates/requirements.txt
docker compose --env-file .env -f docker/compose.yml -f docker/compose.superset.yml stop datamates
./datamates/run.sh
```

`run.sh`는 `env.sh`를 읽습니다. `env.sh`는 `.env`를 읽고 `DBT_PROJECT_DIR`, 메타스토어 연결 정보와 dbt 실행 환경을 설정합니다.

## 이미지 빌드

Data Mates, Airflow와 Superset은 같은 이미지를 서로 다른 명령으로 실행합니다.

```bash
docker build -f docker/datamates/Dockerfile -t zisu17/datamates:2.0.0 .
```

다중 아키텍처 이미지는 Buildx로 빌드합니다.

```bash
docker buildx create --name datamates --driver docker-container --bootstrap --use
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -t zisu17/datamates:2.0.0 \
  --push \
  -f docker/datamates/Dockerfile .
```

빌드 컨텍스트에는 requirements 파일 두 개만 들어갑니다(`.dockerignore`). `.env`의 토큰은 이미지에도 빌드 데몬에도 가지 않습니다.

## 예전 구성(DuckLake)에서 옮겨 올 때

- 예전 구성의 볼륨(`minio-data`, `iceberg-catalog`)과 PostgreSQL의 `ducklake`, `iceberg` DB는 지우지 않습니다. 예전 버전으로 돌아가면 그대로 보입니다.
- 메타스토어는 모델 이름에 묶여 있습니다. 다른 dbt 프로젝트로 새로 시작할 때는 `DATAMATES_DATABASE_URL`로 새 DB를 쓰는 편이 안전합니다. DB는 한 번 만들어 둡니다.

```bash
docker exec postgres psql -U datamates -d postgres -c "CREATE DATABASE datamates_olist"
```

- 예전 메타스토어가 만든 DAG 파일(`dags/datamates_*.py`)은 새 메타스토어가 다시 쓰지 않습니다. Airflow에 남지 않게 따로 옮겨 둡니다.

## 종료

```bash
docker compose --env-file .env -f docker/compose.yml -f docker/compose.superset.yml down
```

메타스토어와 Airflow 상태는 `postgres-data`, `airflow-home` 볼륨에 유지됩니다. 볼륨까지 삭제하려면 데이터가 더 필요하지 않은지 확인한 뒤 `down -v`를 사용합니다. Databricks의 테이블은 compose와 관계없이 남습니다.
