"""dbt 실행 이력 — dbt 가 남긴 run_results.json 을 메타스토어에 쌓는다.

dbt 는 실행 하나의 결과만 파일에 남기고 다음 실행이 덮어쓴다. 파이프라인·품질 다시 검증·
원천 적재가 모두 끝날 때 record() 를 부르므로, 이력·홈·품질 화면은 창고에 묻지 않는다.
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any

from . import manifest, store


def _at(ts: str | None) -> float | None:
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp() if ts else None


def _span(timing: list[dict[str, Any]], name: str) -> float | None:
    t = next((x for x in timing if x.get("name") == name), {})
    a, b = _at(t.get("started_at")), _at(t.get("completed_at"))
    return None if a is None or b is None else round(b - a, 3)


RULE_STATE = {"pass": "ok", "success": "ok", "warn": "warn", "fail": "err", "error": "err"}


def record(path: Path, orchestrator: str = "") -> bool:
    """run_results.json 하나를 쌓는다. 같은 실행을 두 번 불러도 한 번만 남는다."""
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    meta, args = doc.get("metadata") or {}, doc.get("args") or {}
    inv, done = meta.get("invocation_id"), _at(meta.get("generated_at"))
    if not inv or done is None:
        return False
    nodes = manifest.raw_nodes()
    rows, rules = [], []
    for r in doc.get("results") or []:
        uid = r["unique_id"]
        kind, n, timing = uid.split(".")[0], nodes.get(uid) or {}, r.get("timing") or []
        at = max((x for x in (_at(t.get("completed_at")) for t in timing) if x), default=done)
        test = {}
        if kind in ("test", "unit_test"):
            model = n.get("attached_node") or next(iter((n.get("depends_on") or {}).get("nodes") or []), None)
            test = {"model": model, "table": (nodes.get(model) or {}).get("name"), "col": n.get("column_name"),
                    "type": (n.get("test_metadata") or {}).get("name") or "singular",
                    "sev": ((n.get("config") or {}).get("severity") or "ERROR").upper()}
            if r.get("status") in RULE_STATE:
                rules.append({"ruleUid": uid, "runId": inv, "status": RULE_STATE[r["status"]],
                              "failures": r.get("failures") or 0, "at": at})
        rows.append((inv, uid, n.get("name") or uid.split(".")[2], kind, r.get("status"), at,
                     r.get("execution_time"), _span(timing, "compile"), _span(timing, "execute"),
                     (r.get("adapter_response") or {}).get("rows_affected"), r.get("failures"),
                     (n.get("config") or {}).get("materialized"), r.get("message"), r.get("thread_id"),
                     test.get("model"), test.get("table"), test.get("col"), test.get("type"), test.get("sev")))
    with store.db() as conn:
        cur = conn.execute(
            "INSERT INTO dbt_invocation VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
            (inv, args.get("which") or args.get("invocation_command"), meta.get("dbt_version"), args.get("target") or "local",
             args.get("threads"), int(bool(args.get("full_refresh"))), " ".join(args.get("select") or []),
             json.dumps(args.get("vars") or {}, ensure_ascii=False), orchestrator,
             done - float(doc.get("elapsed_time") or 0), done))
        if not cur.rowcount:
            return False
        conn.executemany(f"INSERT INTO dbt_result VALUES ({', '.join('?' * 19)}) ON CONFLICT DO NOTHING", rows)
    store.rule_results_add(rules)
    return True
