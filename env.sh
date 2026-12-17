#!/usr/bin/env bash
# 사용법:  source ./env.sh
#
# 호스트에서 Data Mates API 와 dbt 를 돌릴 때의 환경변수를 설정한다.
# 웨어하우스는 Databricks 다. 접속 값(DATABRICKS_*)은 저장소 루트의 .env 에 둔다 —
# git 이 무시하는 파일이고, compose 도 같은 파일을 --env-file 로 읽는다.

_ENV_SH_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"

if [ -f "${_ENV_SH_DIR}/.env" ]; then
  set -a
  # shellcheck source=/dev/null
  . "${_ENV_SH_DIR}/.env"
  set +a
fi

# dbt 프로젝트 위치. 지정하지 않으면 저장소 안의 dbt/ 를 사용한다.
export DBT_PROJECT_DIR="${DBT_PROJECT_DIR:-${_ENV_SH_DIR}/dbt}"
export DBT_PROFILES_DIR="${DBT_PROJECT_DIR}/profiles"

# 경로가 비어 있으면 dbt·콘솔이 «dbt_project.yml 없음» 으로 죽는다. 미리 말해 준다.
if [ ! -f "${DBT_PROJECT_DIR}/dbt_project.yml" ]; then
  echo "경고: dbt 프로젝트가 없습니다 — ${DBT_PROJECT_DIR}" >&2
  echo "      DBT_PROJECT_DIR 로 dbt 프로젝트를 가리키세요 (docs/SETUP.md 참고)." >&2
fi

# 빠진 접속 값을 미리 알린다. 비어 있으면 미리보기·수집·dbt 가 모두 실패한다.
# (bash·zsh 어느 쪽에서 source 해도 되도록 eval 로 읽는다)
for _v in DATABRICKS_HOST DATABRICKS_HTTP_PATH DATABRICKS_TOKEN DATABRICKS_CATALOG; do
  eval "_val=\${${_v}:-}"
  [ -z "${_val}" ] && echo "경고: ${_v} 가 비어 있습니다 — .env 를 확인하세요." >&2
done
unset _v _val

export DBT_TARGET="${DBT_TARGET:-local}"

# 메타스토어(Postgres). docker/compose.yml 의 postgres 컨테이너에 붙는다.
export POSTGRES_HOST="${POSTGRES_HOST:-localhost}"
export POSTGRES_PORT="${POSTGRES_PORT:-5432}"
export POSTGRES_USER="${POSTGRES_USER:-datamates}"
export POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-datamates}"

# 가상환경의 dbt 를 우선한다.
export PATH="${_ENV_SH_DIR}/.venv/bin:${PATH}"

echo "dbt env ready  |  target=${DBT_TARGET}  catalog=${DATABRICKS_CATALOG:-?}  project=${DBT_PROJECT_DIR}"
unset _ENV_SH_DIR
