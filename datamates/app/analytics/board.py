"""차트와 대시보드 보관. 차트는 스펙(query.py)만 갖고 값은 갖지 않는다."""

from __future__ import annotations

import json
import time
from typing import Any

from .. import store

_TABLE = {"dashboard": "ana_dashboard", "chart": "ana_chart"}


def _model_ids(row) -> list[str]:
    spec = json.loads(row["spec"])
    return (spec.get("modelIds") if spec.get("semantic") else None) or [row["model_id"]]


def dashboards() -> list[dict[str, Any]]:
    with store.db() as conn:
        rows = conn.execute("SELECT * FROM ana_dashboard ORDER BY updated_at DESC").fetchall()
        used: dict[int, list[str]] = {}
        for r in conn.execute("SELECT i.dashboard_id d, c.model_id, c.spec FROM ana_item i "
                              "JOIN ana_chart c ON c.id = i.chart_id ORDER BY i.pos"):
            used.setdefault(r["d"], []).extend(_model_ids(r))
    return [{**r, "modelIds": used.get(r["id"], [])} for r in rows]


def dashboard(dash_id: int) -> dict[str, Any] | None:
    with store.db() as conn:
        return conn.execute("SELECT * FROM ana_dashboard WHERE id = ?", (dash_id,)).fetchone()


def charts() -> list[dict[str, Any]]:
    with store.db() as conn:
        return [{**r, "modelIds": _model_ids(r)} for r in conn.execute("SELECT * FROM ana_chart ORDER BY updated_at DESC")]


def items(dash_id: int) -> list[dict[str, Any]]:
    with store.db() as conn:
        rows = conn.execute("SELECT c.*, i.wide FROM ana_item i JOIN ana_chart c ON c.id = i.chart_id "
                            "WHERE i.dashboard_id = ? ORDER BY i.pos", (dash_id,)).fetchall()
    return [{**r, "spec": json.loads(r["spec"])} for r in rows]


def create_dashboard(title: str) -> int:
    now = time.time()
    with store.db() as conn:
        return conn.execute("INSERT INTO ana_dashboard (title, created_at, updated_at) VALUES (?, ?, ?)",
                            (title, now, now)).lastrowid


def create_chart(name: str, spec: dict[str, Any], dash_id: int | None) -> int:
    now = time.time()
    with store.db() as conn:
        cid = conn.execute("INSERT INTO ana_chart (name, model_id, spec, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                           (name, spec["modelId"], json.dumps(spec, ensure_ascii=False), now, now)).lastrowid
        if dash_id:
            conn.execute("INSERT INTO ana_item (dashboard_id, chart_id, pos) "
                         "SELECT ?, ?, coalesce(max(pos), 0) + 1 FROM ana_item WHERE dashboard_id = ?", (dash_id, cid, dash_id))
            conn.execute("UPDATE ana_dashboard SET updated_at = ? WHERE id = ?", (now, dash_id))
    return cid


def arrange(dash_id: int, title: str | None, layout: list[dict[str, Any]] | None) -> None:
    with store.db() as conn:
        conn.execute("UPDATE ana_dashboard SET title = coalesce(?, title), updated_at = ? WHERE id = ?",
                     (title, time.time(), dash_id))
        if layout is not None:
            keep = {r["chart_id"] for r in conn.execute("SELECT chart_id FROM ana_item WHERE dashboard_id = ?", (dash_id,))}
            conn.execute("DELETE FROM ana_item WHERE dashboard_id = ?", (dash_id,))
            conn.executemany("INSERT INTO ana_item (dashboard_id, chart_id, pos, wide) VALUES (?, ?, ?, ?)",
                             [(dash_id, int(x["id"]), i, int(bool(x.get("wide")))) for i, x in enumerate(layout) if int(x["id"]) in keep])


def set_favorite(kind: str, obj_id: int, on: bool) -> None:
    with store.db() as conn:
        conn.execute(f"UPDATE {_TABLE[kind]} SET favorite = ? WHERE id = ?", (int(on), obj_id))


def delete(kind: str, obj_id: int) -> None:
    """대시보드를 지우면 그 대시보드에만 있던 차트도 지운다 — 앱에는 차트만 따로 보는 화면이 없다."""
    with store.db() as conn:
        conn.execute(f"DELETE FROM {_TABLE[kind]} WHERE id = ?", (obj_id,))
        if kind == "dashboard":
            conn.execute("DELETE FROM ana_chart WHERE id NOT IN (SELECT chart_id FROM ana_item)")
