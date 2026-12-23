"""Superset 설정 — Data Mates 분석 화면.

여기가 담는 것은 임베드 준비 — 게스트 토큰과 프록시 뒤에서 도는 설정 — 하나다.

웨어하우스 연결은 여기 없다. Data Mates 가 기동할 때 Superset API 로 Databricks 연결
(databricks://…)을 만들거나 갱신한다(datamates/app/analytics/sync.py). DuckDB 시절에는
접속마다 카탈로그를 ATTACH 하는 훅을 여기서 직접 만들어야 했지만, Databricks 는
연결 주소 하나로 카탈로그까지 정해지므로 그 배관이 없어졌다.
"""

from __future__ import annotations

import logging
import os
from typing import Any

logger = logging.getLogger(__name__)


def _env(key: str, default: str = "") -> str:
    return os.environ.get(key, default)


# ─────────────────────────────────────────────────────────────
# 기본
# ─────────────────────────────────────────────────────────────

SECRET_KEY = _env("SUPERSET_SECRET_KEY", "datamates-dev-only-change-me")
SQLALCHEMY_DATABASE_URI = _env(
    "SUPERSET_METADB_URI",
    "postgresql+psycopg2://superset:superset@superset-db:5432/superset",
)

# 화면 언어·시간대를 플랫폼과 맞춘다. 차트 축의 날짜가 다르게 보이면
# 사용자는 두 화면 중 어느 쪽이 맞는지 알 수 없다.
BABEL_DEFAULT_LOCALE = "ko"
DEFAULT_FEATURE_FLAGS: dict[str, bool] = {}

_REDIS = _env("SUPERSET_REDIS_HOST", "superset-redis")
CACHE_CONFIG = {
    "CACHE_TYPE": "RedisCache",
    "CACHE_DEFAULT_TIMEOUT": 300,
    "CACHE_KEY_PREFIX": "superset_",
    "CACHE_REDIS_HOST": _REDIS,
    "CACHE_REDIS_PORT": 6379,
    "CACHE_REDIS_DB": 1,
}
DATA_CACHE_CONFIG = {**CACHE_CONFIG, "CACHE_REDIS_DB": 2, "CACHE_DEFAULT_TIMEOUT": 60}
FILTER_STATE_CACHE_CONFIG = {**CACHE_CONFIG, "CACHE_REDIS_DB": 3}
EXPLORE_FORM_DATA_CACHE_CONFIG = {**CACHE_CONFIG, "CACHE_REDIS_DB": 4}

# 차트 데이터 캐시를 60초로 짧게 둔다.
# 파이프라인이 돌면 값이 바뀌는데 기본값(24시간)이면 낡은 숫자가 오래 남는다.


# ─────────────────────────────────────────────────────────────
# 임베드
# ─────────────────────────────────────────────────────────────

FEATURE_FLAGS = {
    # 임베디드 SDK 와 게스트 토큰 엔드포인트를 켠다. 5.x 기본값은 False 다.
    "EMBEDDED_SUPERSET": _env("SUPERSET_EMBEDDED", "1") == "1",
    # 임베드된 화면에 로그아웃 버튼이 보이면 정체가 드러난다.
    "DISABLE_EMBEDDED_SUPERSET_LOGOUT": True,
}

GUEST_ROLE_NAME = "Gamma"

GUEST_TOKEN_JWT_SECRET = _env("SUPERSET_GUEST_TOKEN_SECRET", SECRET_KEY)
GUEST_TOKEN_JWT_EXP_SECONDS = 300      # SDK 가 자동 갱신한다

# FastAPI 리버스 프록시(/superset/*) 뒤에서 돌 때 리다이렉트 주소를 바로 만들게 한다.
ENABLE_PROXY_FIX = True

# Superset이 생성하는 절대 경로를 그대로 프록시한다.

# 같은 오리진으로 프록시하면 기본값(SAMEORIGIN)으로도 iframe 이 뜬다.
# 프록시 경로가 달라질 경우를 대비해 비워 둔다.
HTTP_HEADERS: dict[str, str] = {}
TALISMAN_ENABLED = False
