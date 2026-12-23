"""데이터셋이 섞이지 않는지 — 사용자 자료를 건드리지 않고 임시 폴더에서 본다.

    .build/python/bin/python3.12 tests/test_tenants.py
"""
import os
import re
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
tmp = Path(tempfile.mkdtemp()).resolve()


def project(home, name, yml=""):
    (home / "project").mkdir(parents=True)
    (home / "project" / "dbt_project.yml").write_text(f"name: {name}\n", encoding="utf-8")
    if yml:
        (home / "project" / "datamates.yml").write_text(yml, encoding="utf-8")


project(tmp, "Shop", "name: 가게\ncatalog: shop\nraw_schema: Bronze\n")
project(tmp / "datasets" / "apt", "apt_dbt", "name: 아파트\nraw_schema: raw\n")
(tmp / "datasets" / "not_a_dataset").mkdir()
os.environ["DATAMATES_HOME"] = str(tmp)
os.environ.pop("DBT_PROJECT_DIR", None)

from datamates.app import config, daggen, dbtproj, manifest, ossie, runner, store, warehouse  # noqa: E402

assert list(config.tenants()) == ["shop", "apt"], "폴더 하나가 데이터셋 하나, 기본이 맨 앞"
assert config.CATALOG == "shop" and config.DB_PATH == tmp / "datamates.db", "고르지 않으면 원래 자리의 기본 데이터셋"


def seen(cat):
    with config.use(cat):
        env = config.dbt_env()
        return {**{k: getattr(config, k) for k in config._PER_TENANT}, "sources": dbtproj._sources_path(), "runs": daggen.run_results_dir("p", "r"),
                "env": tuple(env[k] for k in ("DBT_PROFILES_DIR", "DATAMATES_LAKE_CATALOG", "DATAMATES_LAKE_FILES", "DATAMATES_RAW_SCHEMA"))}


a, b = seen("shop"), seen("apt")
same = [k for k in a if a[k] == b[k]]
assert not same, f"두 데이터셋이 같은 값을 쓴다: {same}"
assert all(str(v).startswith(str(tmp / "datasets" / "apt")) for v in b.values() if isinstance(v, Path)), b

# 캐시 · 지표 정의
for cat, text in (("shop", "가게"), ("apt", "아파트")):
    with config.use(cat):
        manifest._cache["data"] = text
        config.SEMANTIC_DIR.mkdir()
        (config.SEMANTIC_DIR / f"{cat}.ossie.yaml").write_text("name: x\n", encoding="utf-8")
for cat, text in (("shop", "가게"), ("apt", "아파트")):
    with config.use(cat):
        assert manifest._cache["data"] == text, "캐시가 섞였다"
        assert ossie.path().name == f"{cat}.ossie.yaml", "남의 지표 정의를 읽는다"
        manifest.invalidate()

# 창고와 메타스토어 — 같은 이름의 테이블과 파이프라인을 두 곳에 두고 서로 보이지 않는지
if config.DUCKDB_EXT_DIR.exists():
    for n, cat in enumerate(("shop", "apt")):
        with config.use(cat):
            warehouse.cursor().execute(f"CREATE SCHEMA lake.silver; CREATE TABLE lake.silver.t AS SELECT {n} AS n")
    for n, cat in enumerate(("shop", "apt")):
        with config.use(cat):
            assert warehouse.query("SELECT n FROM lake.silver.t")["rows"] == [[n]], "창고가 섞였다"
ran = []


def fake_run(run_id, p, only, from_node):
    time.sleep(0.05)
    ran.append((config.CATALOG, p["name"], threading.current_thread().name))
    return True, []


runner._run_pipeline = fake_run
for cat in config.tenants():
    with config.use(cat):
        store.init()
        with store.db() as conn:      # 두 데이터셋의 파이프라인 id 가 같아도 섞이지 않아야 한다
            conn.execute("INSERT INTO pipelines (id, name, freq, trigger_type, targets, created_at, updated_at) "
                         "VALUES ('p1', ?, '1시간마다', 'schedule', '[]', 0, 0)", (f"{cat} 파이프라인",))
with config.use("apt"):
    runner.trigger("datamates_p1")
for _ in range(100):
    if ran and not runner.busy():
        break
    time.sleep(0.02)
assert [r[:2] for r in ran] == [("apt", "apt 파이프라인")], ran
with config.use("shop"):
    assert not runner.dag_runs("datamates_p1"), "실행 기록이 섞였다"
g = runner.glance()
assert (g["last"]["catalog"], g["last"]["name"], g["last"]["ok"]) == ("apt", "apt 파이프라인", True) and g["next"]["catalog"] in ("shop", "apt"), g
runner.hold_all(True)
assert runner.glance()["held"] and runner.glance()["next"] is None, "한 데이터셋의 예약만 멈췄다"
runner.hold_all(False)
assert not runner.glance()["held"] and runner.glance()["next"]

# 이름이 위험하거나 겹치면 켜지지 않는다
bad = tmp / "datasets" / "bad"
project(bad, "bad")
for yml in ("catalog: ../up", "catalog: Shop", "catalog: shop", "catalog: ok\nraw_schema: a b"):
    (bad / "project" / "datamates.yml").write_text(yml, encoding="utf-8")
    config.tenants.cache_clear()
    try:
        config.tenants()
        raise AssertionError(f"받아들였다: {yml}")
    except ValueError:
        pass

# 데이터셋마다 다른 값을 import 로 굳혀 두면 한 데이터셋에 묶인다
for f in {*(ROOT / "datamates" / "app").rglob("*.py"), *(ROOT / "desktop").glob("*.py")} - {Path(config.__file__)}:
    for m in re.finditer(r"from \S*config import (\([^)]*\)|.*)", f.read_text(encoding="utf-8")):
        stuck = set(re.findall(r"\w+", m.group(1))) & set(config._PER_TENANT)
        assert not stuck, f"{f.name}: {stuck} 는 config.이름 으로 읽어야 한다"
print("tenants OK")
