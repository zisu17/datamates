"""앱 데이터 폴더를 채운다. 여러 번 돌려도 된다 — 이미 있는 것은 건드리지 않는다(--replace 는 테이블을 새로 넣는다).

  python desktop/setup_home.py [--dataset <dbt 프로젝트 폴더>] [가져올 폴더]

--dataset 을 주면 그 프로젝트로 데이터셋을 하나 더 만든다(DATA_DIR/datasets/<카탈로그>). 앱을 다시 켜면 환경 설정에서
고를 수 있다. 주지 않으면 기본 데이터셋을 채운다.

가져올 폴더의 모양(전부 있어도 없어도 된다):
  <스키마>/<테이블>.parquet   원천 테이블(desktop/import_databricks.py 가 만든다)
  *.ossie.yaml                지표 정의
  settings.json               {"표 이름": [행, …], "dashboards": [{"title", "charts": [{"name", "spec"}]}]}

앱은 처음 켜질 때 prepare() 만 부른다. 위치는 DATAMATES_HOME 이다.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from datamates.app import config, dbtproj, store, warehouse      # noqa: E402
from datamates.app.analytics import board                        # noqa: E402

IGNORE = shutil.ignore_patterns("target", "logs", "dbt_packages", ".user.yml", "__pycache__", "*.py", "requirements.txt")


def prepare() -> None:
    """데이터셋마다 폴더와 메타스토어를 만든다. 기본 데이터셋의 dbt 프로젝트가 없으면 예제(Olist)를 넣는다."""
    olist = config.PROJECT_DIR / "examples" / "olist"
    if not config.DBT_DIR.exists():
        shutil.copytree(olist, config.DBT_DIR, ignore=IGNORE)
    elif config.DBT_PROJECT_NAME == "olist" and not (config.DBT_DIR / "datamates.yml").exists():
        shutil.copy2(olist / "datamates.yml", config.DBT_DIR)      # 데이터셋을 나누기 전에 만든 폴더
    config.tenants.cache_clear()
    for cat in config.tenants():
        with config.use(cat):
            for d in (config.LAKE_FILES, config.SEMANTIC_DIR, config.RUNS_DIR, config.LOGS_DIR):
                d.mkdir(parents=True, exist_ok=True)
            store.init()


def add_dataset(project: Path) -> str:
    """dbt 프로젝트 폴더로 데이터셋을 하나 더 만들고 카탈로그 이름을 돌려준다. 이미 있으면 그대로 둔다."""
    m = config.read_yaml(project / "datamates.yml")
    cat = str(m.get("catalog") or project.name)
    home = config.DATA_DIR / "datasets" / config.check_name(cat)
    if not (home / "project").exists():
        shutil.copytree(project, home / "project", ignore=IGNORE)
        print("데이터셋", cat)
    return cat


def bring(src: Path, replace: bool = False) -> None:
    cur = warehouse.cursor()
    for f in sorted(src.glob("*/*.parquet")):
        phys = f"{f.parent.name}.{f.stem}"
        if warehouse.columns(phys) and not replace:
            continue
        cur.execute(f"CREATE SCHEMA IF NOT EXISTS {config.LAKE}.{warehouse.quote(f.parent.name)}")
        cur.execute(f"CREATE OR REPLACE TABLE {warehouse.qualified(phys)} AS SELECT * FROM read_parquet('{warehouse._lit(f)}')")
        print(f"테이블 {phys} {warehouse.count(phys):,}행")
    for f in src.glob("*.ossie.yaml"):
        if not (config.SEMANTIC_DIR / f.name).exists():
            shutil.copy2(f, config.SEMANTIC_DIR)
            print("지표 정의", f.name)
    path = src / "settings.json"
    data = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    boards = data.pop("dashboards", [])
    with store.db() as conn:
        for table, rows in data.items():
            for r in rows:
                conn.execute(f"INSERT INTO {table} ({', '.join(r)}) VALUES ({', '.join('?' * len(r))}) ON CONFLICT DO NOTHING",
                             list(r.values()))
            print(f"설정 {table} {len(rows)}건")
    have = {d["title"] for d in board.dashboards()}
    for b in boards:
        if b["title"] not in have:
            did = board.create_dashboard(b["title"])
            for c in b["charts"]:
                board.create_chart(c["name"], c["spec"], did)
            print("대시보드", b["title"])


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("src", nargs="?")
    ap.add_argument("--dataset")
    ap.add_argument("--replace", action="store_true")
    a = ap.parse_args()
    cat = add_dataset(Path(a.dataset).resolve()) if a.dataset else None
    prepare()
    with config.use(cat or next(iter(config.tenants()))):
        if a.src:
            bring(Path(a.src).resolve(), a.replace)
            out = dbtproj.run_dbt(["build"])
            print("\n".join((out.stdout + out.stderr).splitlines()[-2:]))
            sys.exit(out.returncode)
