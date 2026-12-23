"""데이터셋(카탈로그)이 섞이지 않는지 — 네트워크·데이터베이스 없이 본다.

    python tests/test_tenants.py
"""
import os
import re
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
tmp = Path(tempfile.mkdtemp())
for folder, yml in {"a": "name: 가게\ncatalog: shop\nraw_schema: Bronze\nsemantic: d/shop.yaml\n", "apt": "name: 아파트\n"}.items():
    (tmp / folder).mkdir()
    (tmp / folder / "datamates.yml").write_text(yml, encoding="utf-8")
    (tmp / folder / "dbt_project.yml").write_text(f"name: {folder}_dbt\n", encoding="utf-8")
(tmp / "not_a_dataset").mkdir()
os.environ.update(DATAMATES_TENANTS_DIR=str(tmp), DATABRICKS_CATALOG="shop", DATABRICKS_HOST="h", DATABRICKS_HTTP_PATH="p",
                  DATABRICKS_TOKEN="t", DATAMATES_DATABASE_URL="postgresql://u:p@h:5433/anything",
                  DATAMATES_GRAPH_URL="http://graph", DATAMATES_GRAPH_TOKEN="tok")

from datamates.app import config, daggen, dbtproj, graphcheck, ingestdag, manifest, ossie, warehouse  # noqa: E402
from datamates.app.analytics import sync  # noqa: E402

assert list(config.tenants()) == ["shop", "apt"], "폴더 하나가 데이터셋 하나, 기본이 맨 앞"
assert config.CATALOG == "shop" and config.is_default(), "고르지 않으면 기본 데이터셋"


def seen(cat):
    with config.use(cat):
        job = {"id": "j1", "target": "orders", "name": "n"}
        dag = ingestdag.render(job)
        return {"dbt": config.DBT_DIR, "manifest": config.MANIFEST_PATH, "name": config.DBT_PROJECT_NAME, "raw": config.RAW_SCHEMA,
                "db": config.DATABASE_URL, "catalog": warehouse.settings()["DATABRICKS_CATALOG"],
                "env": (config.dbt_env()["DATABRICKS_CATALOG"], config.dbt_env()["DBT_PROJECT_DIR"], config.dbt_env()["DBT_PROFILES_DIR"]),
                "sources": dbtproj._sources_path(), "build": daggen._bash("orders", "local"), "asset": daggen.model_asset_uri("orders"),
                "runs": daggen.run_results_dir("p", "scheduled__2026-01-01"), "header": re.search(r"headers=(\{.*?\})", dag).group(1),
                "superset": sync._database_name(), "semantic": ossie._rel()}


a, b = seen("shop"), seen("apt")
assert (a["raw"], b["raw"]) == ("bronze", "raw") and (a["name"], b["name"]) == ("a_dbt", "apt_dbt")
assert a["db"] == "postgresql://u:p@h:5433/datamates_shop" and b["db"].endswith("/datamates_apt"), (a["db"], b["db"])
assert a["env"][0] == "shop" and b["env"][0] == "apt" and "DATABRICKS_CATALOG=apt " in b["build"] and "/runs/apt/" in b["build"]
assert b["header"] == "{'X-Catalog': 'apt'}", b["header"]
assert (a["semantic"], b["semantic"]) == ("d/shop.yaml", ""), "지표 정의를 적지 않은 데이터셋은 남의 정의를 보지 않는다"
same = [k for k in a if a[k] == b[k]]
assert not same or same == ["runs"], f"두 데이터셋이 같은 값을 쓴다: {same}"

# 캐시·지표 서버
with config.use("shop"):
    manifest._cache["data"] = "shop 것"
    assert graphcheck.configured()
with config.use("apt"):
    assert manifest._cache["data"] is None, "캐시가 섞였다"
    assert not graphcheck.configured(), "기본 데이터셋의 지표 서버를 다른 데이터셋이 쓴다"
    os.environ["DATAMATES_GRAPH_URL_APT"] = "http://apt-graph/mcp"
    assert graphcheck._base() == "http://apt-graph" and graphcheck._token() == "tok"
    manifest.invalidate()
with config.use("shop"):
    assert manifest._cache["data"] == "shop 것", "다른 데이터셋이 캐시를 비웠다"

# 겹쳐 도는 스레드도 부른 쪽의 데이터셋을 본다
def many(cat):
    with config.use(cat):
        return set(warehouse.parallel(lambda _: config.CATALOG, range(40)))
with ThreadPoolExecutor(2) as ex:
    assert list(ex.map(many, ["shop", "apt"])) == [{"shop"}, {"apt"}]

# 연결도 카탈로그마다 하나
warehouse.open_connection = lambda *x, **k: object()
with config.use("shop"):
    c1 = warehouse._conn()
    assert warehouse._conn() is c1
with config.use("apt"):
    assert warehouse._conn() is not c1
    warehouse._drop()
with config.use("shop"):
    assert warehouse._conn() is c1, "다른 데이터셋이 연결을 끊었다"

# 이름이 위험하거나 겹치면 켜지지 않는다
for bad in ('catalog: "x; rm -rf /"', "catalog: ../up", "catalog: Shop", "catalog: shop", "catalog: ok\nraw_schema: a b"):
    (tmp / "bad").mkdir(exist_ok=True)
    (tmp / "bad" / "datamates.yml").write_text(bad, encoding="utf-8")
    config.tenants.cache_clear()
    try:
        config.tenants()
        raise AssertionError(f"받아들였다: {bad}")
    except ValueError:
        pass
(tmp / "bad" / "datamates.yml").unlink()

# 하나만 쓰는 설치는 예전 그대로다
del os.environ["DATAMATES_TENANTS_DIR"]
os.environ["DBT_PROJECT_DIR"] = str(tmp / "a")
config.tenants.cache_clear()
assert config.tenant().single and config.DATABASE_URL.endswith("/anything") and config.CONTAINER_DBT_DIR == "/opt/project/dbt"
assert "export" not in daggen._bash("orders", "local") and daggen.model_asset_uri("orders") == "datamates://model/orders"
assert daggen.run_results_dir("p", "r").parts[-2:] == ("runs", "r") and "X-Catalog" not in ingestdag.render({"id": "j", "target": "t"})

# 데이터셋마다 다른 값을 import 로 굳혀 두면 한 데이터셋에 묶인다
for f in set((ROOT / "datamates" / "app").rglob("*.py")) - {Path(config.__file__)}:
    for m in re.finditer(r"from \.+config import (\([^)]*\)|.*)", f.read_text(encoding="utf-8")):
        stuck = set(re.findall(r"\w+", m.group(1))) & set(config._PER_TENANT)
        assert not stuck, f"{f.name}: {stuck} 는 config.이름 으로 읽어야 한다"
print("tenants OK")
