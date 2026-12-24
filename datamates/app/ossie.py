"""지표 정의 파일(Ossie yaml) 편집 — 데이터 시맨틱 화면이 지표와 테이블 설명을 «초안» 으로 쓴다.

파일은 둘이다(config.SEMANTIC_DIR).
  <이름>.ossie.yaml            고치는 중인 정의. 화면에서 저장하면 여기에 초안으로 적힌다.
  published/<이름>.ossie.yaml  승인된 정의. 화면이 보여 주는 지표와 어긋남 확인이 이것을 읽는다.
approve() 가 초안을 승인으로 바꾸고 앞의 파일을 뒤로 복사한다. 혼자 쓰는 앱이라 검토자가 따로 없다.

  - 저장할 때마다 `t2s check --static` 으로 검사한다. 문제가 있으면 파일을 저장 전으로 되돌린다.
  - 저장 전에 값만 보려면 preview_metric 을 쓴다. 지표를 끼운 임시 사본으로 계산하고, 정의 파일은 그대로 둔다.
  - 파일 전체를 다시 쓰지 않는다. 고친 지표(나 설명) 한 덩어리와 정의 번호 한 줄만 바꾼다 —
    이 파일은 목록 들여쓰기가 두 가지로 섞여 있어, 통째로 다시 쓰면 수백 줄이 바뀐다.
"""

from __future__ import annotations

import io
import json
import re
import shutil
import subprocess
import tempfile
import textwrap
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from ruamel.yaml import YAML
from ruamel.yaml.comments import CommentedMap, CommentedSeq

from . import config, graphcheck
from .config import T2S_CMD, dbt_env
from .errors import ApiError, not_found

NAME_RE = re.compile(r"^[a-z][a-z0-9_]{1,62}$")
DATATYPES = ("Integer", "Decimal")
_DS = re.compile(r"^  - name: (\S+)\s*$")
_MET = re.compile(r"^      - name: (\S+)\s*$")
_REV = re.compile(r"^(\s+revision: )(\d+)\s*$")
_LOCK = threading.Lock()


def path() -> Path | None:
    return next(iter(sorted(config.SEMANTIC_DIR.glob("*.ossie.yaml"))), None)


def published_path() -> Path | None:
    """승인된 정의. 정의를 처음 넣었으면 그것을 승인된 것으로 본다."""
    p = path()
    if not p:
        return None
    pub = config.SEMANTIC_DIR / "published" / p.name
    if not pub.exists():
        pub.parent.mkdir(exist_ok=True)
        shutil.copy2(p, pub)
    return pub


def _yaml() -> YAML:
    y = YAML()
    y.width = 4096
    y.indent(mapping=2, sequence=4, offset=2)
    return y


def _view(dataset: str, m: dict[str, Any]) -> dict[str, Any]:
    expr = m.get("expression")
    return {"dataset": dataset, "name": m["name"], "ref": f"{dataset}.{m['name']}",
            "description": m.get("description") or "", "datatype": m.get("datatype") or "",
            "expression": expr.get("sql") if isinstance(expr, dict) else expr,
            "status": graphcheck._ext(m).get("status", "draft"),
            "synonyms": list((m.get("ai_context") or {}).get("synonyms") or [])}


# ---------------------------------------------------------------- 읽기

def _metrics(doc: dict) -> dict:
    metrics = {}
    for ds in doc.get("datasets") or []:
        for m in ds.get("metrics") or []:
            view = _view(ds["name"], m)
            metrics[view["ref"]] = view
    return metrics


def state() -> dict[str, Any]:
    """고치는 중인 정의와 승인본을 직접 비교한다. 물리 계보를 다시 계산할 필요가 없다."""
    p = path()
    pub = published_path()
    if not p or not pub:
        return {"configured": False}
    doc = YAML(typ="safe").load(p.read_text(encoding="utf-8"))
    approved = graphcheck.load(pub)
    local, published = _metrics(doc), _metrics(approved)
    keys = ("expression", "description", "datatype", "status", "synonyms")
    changes = []
    for ref, m in local.items():
        old = published.get(ref)
        if old is None or any(m[k] != old.get(k) for k in keys):
            changes.append({**m, "change": "new" if old is None else "changed"})
    changes += [{**{k: old.get(k) for k in ("dataset", "name", "ref", "description", "status")},
                 "change": "removed"} for ref, old in published.items() if ref not in local]
    described = {d["name"]: d.get("description") or "" for d in approved.get("datasets") or []}
    changes += [{"kind": "dataset", "dataset": ds["name"], "name": ds["name"], "ref": ds["name"],
                 "description": ds.get("description") or "", "change": "changed"}
                for ds in doc.get("datasets") or []
                if ds["name"] in described and (ds.get("description") or "") != described[ds["name"]]]
    return {"configured": True, "file": p.name,
            "revision": graphcheck._ext(doc).get("revision"),
            "publishedRevision": graphcheck._ext(approved).get("revision"), "graph": True,
            "datasets": [ds["name"] for ds in doc.get("datasets") or []],
            "metrics": local, "changes": changes}


# ---------------------------------------------------------------- 쓰기

def _locate(lines: list[str], dataset: str) -> tuple[int, int, int | None, list[tuple[str, int, int]]]:
    """(데이터셋 끝, metrics 를 넣을 곳, «    metrics:» 줄, [(지표, 시작, 끝)])."""
    top = next((i for i, l in enumerate(lines) if l.rstrip() == "datasets:"), None)
    if top is None:
        raise ApiError("INVALID_ARGUMENT", "정의 파일에 datasets 가 없습니다.")
    sec_end = next((i for i in range(top + 1, len(lines))
                    if lines[i] and not lines[i][0].isspace() and not lines[i].startswith("#")), len(lines))
    starts = [i for i in range(top + 1, sec_end) if _DS.match(lines[i])]
    start = next((i for i in starts if _DS.match(lines[i]).group(1) == dataset), None)
    if start is None:
        raise not_found(f"데이터셋 {dataset}")
    end = next((i for i in starts if i > start), sec_end)
    body_end = end
    while body_end > start and not lines[body_end - 1].strip():
        body_end -= 1                                   # 데이터셋 사이 빈 줄은 그대로 둔다
    mline = next((i for i in range(start, body_end) if lines[i].rstrip() == "    metrics:"), None)
    items: list[tuple[str, int, int]] = []
    if mline is not None:
        m_end = next((i for i in range(mline + 1, body_end)
                      if lines[i].strip() and len(lines[i]) - len(lines[i].lstrip()) <= 4), body_end)
        heads = [i for i in range(mline + 1, m_end) if _MET.match(lines[i])]
        for n, h in enumerate(heads):
            items.append((_MET.match(lines[h]).group(1), h, heads[n + 1] if n + 1 < len(heads) else m_end))
    return body_end, (items[-1][2] if items else body_end), mline, items


def _dump_item(item: CommentedMap) -> list[str]:
    buf = io.StringIO()
    _yaml().dump(CommentedSeq([item]), buf)
    return textwrap.indent(buf.getvalue(), "    ").splitlines()


def _ext_data(item: CommentedMap) -> CommentedMap:
    exts = item.setdefault("nonportable_extensions", CommentedSeq())
    entry = next((e for e in exts if e.get("vendor_name") == "TEXT2SQL"), None)
    if entry is None:
        entry = CommentedMap([("vendor_name", "TEXT2SQL"), ("data", CommentedMap())])
        exts.append(entry)
    return entry.setdefault("data", CommentedMap())


def _bump(lines: list[str]) -> None:
    """정의 번호를 게시본보다 하나 크게 한다. 이미 크면 그대로(한 번 고칠 때마다 오르지 않게)."""
    try:
        pub = published_path()
        published = graphcheck._ext(graphcheck.load(pub)).get("revision") if pub else None
    except ApiError:
        published = None
    stop = next((i for i, l in enumerate(lines) if l.rstrip() == "datasets:"), len(lines))
    for i in range(stop):
        hit = _REV.match(lines[i])
        if hit:
            now = int(hit.group(2))
            if published is not None and now <= int(published):
                lines[i] = f"{hit.group(1)}{int(published) + 1}"
            return


def _check(p: Path) -> list[str]:
    """t2s check --static 의 문제 목록. t2s 가 없으면 저장하지 않는다(검사 없이 쓰지 않는다)."""
    try:
        out = subprocess.run([*T2S_CMD, "check", "--static", str(p)],
                             env=dbt_env(), capture_output=True, text=True, encoding="utf-8", timeout=60)
        data = json.loads(out.stdout or "{}")
    except (OSError, ValueError, subprocess.TimeoutExpired) as e:
        return [f"t2s check 를 실행하지 못했습니다: {type(e).__name__}"]
    problems = [p.get("message", str(p)) if isinstance(p, dict) else str(p) for p in data.get("problems") or []]
    return problems or ([] if data.get("ok") else ["t2s check 가 통과하지 않았습니다."])


def _write(p: Path, lines: list[str], before: str, metric: str | None = None) -> None:
    """쓰고 검사한다. metric 을 주면 그 지표를 창고에서 한 번 계산해 본다(정적 검사는 컬럼을 모른다)."""
    p.write_text("\n".join(lines) + "\n", encoding="utf-8")
    problems = _check(p)
    if not problems and metric and graphcheck.configured():
        try:
            graphcheck.preview(metric, None, str(p))
        except ApiError as e:
            problems = [e.message]
    if problems:
        p.write_text(before, encoding="utf-8")
        raise ApiError("INVALID_ARGUMENT", "정의 검사(t2s check --static, 지표 한 번 계산)를 통과하지 못해 저장하지 않았습니다.",
                       {"problems": problems[:10]}, status=422)


def _file() -> Path:
    p = path()
    if not p:
        raise ApiError("UPSTREAM_UNAVAILABLE", "지표 정의 파일이 없습니다.",
                       status=503)
    return p


def _fields(name: str, body: dict[str, Any], need_description: bool = True) -> tuple[str, str, str, list[str]]:
    """화면이 보낸 지표 값 검사 → (식, 설명, 자료형, 동의어)."""
    if not NAME_RE.match(name):
        raise ApiError("INVALID_ARGUMENT", "지표명은 영문 소문자로 시작하고 소문자·숫자·밑줄만 사용할 수 있습니다.")
    expr = (body.get("expression") or "").strip()
    desc = " ".join((body.get("description") or "").split())
    dtype = body.get("datatype") or ""
    syns = [s.strip() for s in body.get("synonyms") or [] if str(s).strip()]
    if not expr or (need_description and not desc):
        raise ApiError("INVALID_ARGUMENT", "계산식과 설명을 입력해 주세요." if need_description else "계산식을 입력해 주세요.")
    if dtype not in DATATYPES:
        raise ApiError("INVALID_ARGUMENT", f"데이터 유형은 {', '.join(DATATYPES)} 중 하나입니다.")
    return expr, desc, dtype, syns


def _put(lines: list[str], dataset: str, name: str, expr: str, desc: str, dtype: str, syns: list[str]) -> None:
    """lines 에서 그 지표 덩어리만 초안으로 바꿔 끼운다(없으면 새로 넣는다). 설명이 비면 있던 설명을 둔다."""
    _end, insert_at, mline, items = _locate(lines, dataset)
    hit = next(((s, e) for n, s, e in items if n == name), None)
    if hit:
        item = _yaml().load(textwrap.dedent("\n".join(lines[hit[0]:hit[1]])))[0]
    else:
        item = CommentedMap([("name", name), ("expression", CommentedMap()), ("description", ""),
                             ("datatype", dtype), ("ai_context", CommentedMap())])
    item["expression"]["sql"] = expr
    if desc:
        item["description"] = desc
    item["datatype"] = dtype
    ctx = item.setdefault("ai_context", CommentedMap())
    seq = CommentedSeq(syns)
    seq.fa.set_flow_style()
    if syns:
        ctx["synonyms"] = seq
    else:
        ctx.pop("synonyms", None)
    _ext_data(item)["status"] = "draft"
    block = _dump_item(item)
    if hit:
        lines[hit[0]:hit[1]] = block
    elif mline is None:
        lines[insert_at:insert_at] = ["    metrics:", *block]
    else:
        lines[insert_at:insert_at] = block


def save_metric(dataset: str, name: str, body: dict[str, Any]) -> dict[str, Any]:
    """지표를 초안으로 만들거나 고친다. 승인된 지표도 고치면 초안이 된다."""
    p = _file()
    expr, desc, dtype, syns = _fields(name, body)
    with _LOCK:
        before = p.read_text(encoding="utf-8")
        lines = before.splitlines()
        _put(lines, dataset, name, expr, desc, dtype, syns)
        _bump(lines)
        _write(p, lines, before, f"{dataset}.{name}")
    return state()


def save_description(dataset: str, body: dict[str, Any]) -> dict[str, Any]:
    """데이터셋(테이블) 설명만 초안으로 고친다. 데이터셋을 만들거나 필드를 바꾸는 것은 Git 에서 한다."""
    p = _file()
    desc = " ".join((body.get("description") or "").split())
    if not desc:
        raise ApiError("INVALID_ARGUMENT", "설명을 입력해 주세요.")
    with _LOCK:
        before = p.read_text(encoding="utf-8")
        lines = before.splitlines()
        end = _locate(lines, dataset)[0]
        start = next(i for i in range(end - 1, -1, -1) if _DS.match(lines[i]))
        at = next((i for i in range(start + 1, end) if lines[i].startswith("    description:")), None)
        stop = at = start + 1 if at is None else at
        if lines[at].startswith("    description:"):
            stop += 1
            while stop < end and (not lines[stop].strip() or lines[stop].startswith("     ")):
                stop += 1                               # 접힌 글(>-)의 이어지는 줄
        lines[at:stop] = ["    description: >-", f"      {desc}"]
        _bump(lines)
        _write(p, lines, before)
    return state()


def preview_metric(dataset: str, name: str, body: dict[str, Any]) -> dict[str, Any]:
    """저장하지 않고 지표 값을 계산한다. body = save_metric 과 같은 값 + by(묶음 기준, 없어도 된다).

    정의 파일 사본(임시 파일)에 이 지표를 끼워 t2s 로 계산하고 사본은 지운다. 정의 파일은 그대로다.
    정적 검사(`t2s check --static`)는 하지 않는다 — 값을 보는 것이 목적이고, 저장할 때 검사한다."""
    p = _file()
    expr, desc, dtype, syns = _fields(name, body, need_description=False)
    with _LOCK:                                         # 저장하는 중인 파일을 반쯤 읽지 않게
        lines = p.read_text(encoding="utf-8").splitlines()
    _put(lines, dataset, name, expr, desc, dtype, syns)
    with tempfile.TemporaryDirectory(prefix="datamates-preview-") as tmp:
        copy = Path(tmp) / p.name
        copy.write_text("\n".join(lines) + "\n", encoding="utf-8")
        return graphcheck.preview(f"{dataset}.{name}", body.get("by") or None, str(copy))


def _snapshot(doc: dict) -> dict:
    datasets = {ds["name"]: {"description": ds.get("description") or ""} for ds in doc.get("datasets") or []}
    return {**datasets, **_metrics(doc)}


def history() -> list[dict]:
    """현재 카탈로그와 정의 파일에 속한 승인 이력만 읽는다."""
    p = _file()
    with _LOCK:
        folder = p.parent / "history" / p.name
        return [json.loads(f.read_text(encoding="utf-8")) for f in sorted(folder.glob("*.json"), reverse=True)]


def _publish(p: Path, pub: Path) -> None:
    old, new = graphcheck.load(pub), YAML(typ="safe").load(p.read_text(encoding="utf-8"))
    a, b = _snapshot(old), _snapshot(new)
    changes = [{"ref": ref, "before": a.get(ref), "after": b.get(ref)}
               for ref in sorted(a.keys() | b.keys()) if a.get(ref) != b.get(ref)]
    stamp = datetime.now(timezone.utc)
    entry = {"at": stamp.isoformat(), "revision": graphcheck._ext(new).get("revision"),
             "previous": graphcheck._ext(old).get("revision"), "changes": changes}
    folder = p.parent / "history" / p.name
    folder.mkdir(parents=True, exist_ok=True)
    record = folder / stamp.strftime("%Y%m%dT%H%M%S%f.json")
    # 승인본을 읽는 쪽에는 항상 완전한 파일만 보인다.
    with tempfile.TemporaryDirectory(dir=pub.parent) as tmp:
        staged = Path(tmp) / p.name
        shutil.copyfile(p, staged)
        if changes:
            pending = Path(tmp) / "entry.json"
            pending.write_text(json.dumps(entry, ensure_ascii=False), encoding="utf-8")
            pending.replace(record)
        try:
            staged.replace(pub)
        except OSError:
            if changes:
                record.unlink(missing_ok=True)
            raise


def approve() -> dict[str, Any]:
    """초안을 모두 승인한다 — 초안 지표의 상태를 바꾸고, 고치는 중인 파일을 승인된 정의로 삼는다."""
    p = _file()
    pub = published_path()
    with _LOCK:
        before = p.read_text(encoding="utf-8")
        lines = before.splitlines()
        for ds in YAML(typ="safe").load(before).get("datasets") or []:
            for _name, start, end in _locate(lines, ds["name"])[3]:
                for i in range(start, end):
                    lines[i] = re.sub(r"^(\s+status: )draft\s*$", r"\1approved", lines[i])
        if lines != before.splitlines():
            _bump(lines)
            _write(p, lines, before)
        try:
            _publish(p, pub)
        except Exception:
            p.write_text(before, encoding="utf-8")
            raise
    return state()


def delete_metric(dataset: str, name: str) -> dict[str, Any]:
    """초안 지표만 지운다. 승인된 지표는 지우지 않는다."""
    p = path()
    if not p:
        raise ApiError("UPSTREAM_UNAVAILABLE", "지표 정의 파일이 없습니다.", status=503)
    with _LOCK:
        before = p.read_text(encoding="utf-8")
        lines = before.splitlines()
        _end, _ins, mline, items = _locate(lines, dataset)
        hit = next(((s, e) for n, s, e in items if n == name), None)
        if not hit:
            raise not_found(f"지표 {dataset}.{name}")
        item = _yaml().load(textwrap.dedent("\n".join(lines[hit[0]:hit[1]])))[0]
        if graphcheck._ext(item).get("status", "draft") != "draft":
            raise ApiError("CONFLICT", "승인된 지표는 화면에서 삭제할 수 없습니다.", status=409)
        del lines[hit[0]:hit[1]]
        if len(items) == 1 and mline is not None:
            del lines[mline]                            # 빈 «metrics:» 는 null 이 되어 규격 오류다
        _write(p, lines, before)
    return state()


if __name__ == "__main__":
    # 자가 점검 (t2s·창고 없이): 고친 지표 덩어리 밖의 줄은 한 글자도 바뀌지 않는다.
    import tempfile
    from unittest.mock import patch

    src = textwrap.dedent("""\
        name: m
        nonportable_extensions:
          - vendor_name: TEXT2SQL
            data:
              revision: 4
        datasets:
          - name: orders
            source: orders
            fields:
              - name: order_id
                expression: {sql: order_id}
            metrics:
              - name: order_count
                expression:
                  sql: COUNT(*)
                description: >-
                  주문 수
                datatype: Integer
                ai_context:
                  synonyms: [주문 건수]
                nonportable_extensions:
                  - vendor_name: TEXT2SQL
                    data:
                      status: approved
                      expected: {total: 3}

          - name: items
            source: items
            fields:
              - name: price
                expression: {sql: price}
        relationships:
          - name: r
        """)
    with tempfile.TemporaryDirectory() as tmp:
        f = Path(tmp) / "d.ossie.yaml"
        f.write_text(src, encoding="utf-8")
        with patch.object(config, "SEMANTIC_DIR", Path(tmp)):
            published_path()                                                   # 처음 넣은 정의가 승인본이 된다
        with patch.object(config, "SEMANTIC_DIR", Path(tmp)), patch(f"{__name__}._check", return_value=[]), \
                patch(f"{__name__}.state", return_value={}), \
                patch.object(graphcheck, "configured", return_value=True), \
                patch.object(graphcheck, "explore", return_value={"revision": 4}), \
                patch.object(graphcheck, "preview", return_value={}):
            save_metric("items", "price_total", {"expression": "SUM(price)", "description": "가격 합",
                                                 "datatype": "Decimal", "synonyms": ["매출"]})
            save_metric("orders", "order_count", {"expression": "COUNT(DISTINCT order_id)",
                                                  "description": "주문 수", "datatype": "Integer"})
            save_description("orders", {"description": "주문 1건이: 1행 # 이다"})       # 없던 설명
            save_description("items", {"description": "처음\n설명"})
            keep = f.read_text(encoding="utf-8")
            save_description("items", {"description": "고친 설명"})                       # 있던 설명
            assert f.read_text(encoding="utf-8") == keep.replace("처음 설명", "고친 설명")
            for name, text in (("items", "  "), ("nope", "글")):
                try:
                    save_description(name, {"description": text})
                    raise AssertionError("빈 설명이나 없는 데이터셋을 저장했다")
                except ApiError:
                    pass
            got = YAML(typ="safe").load(f.read_text(encoding="utf-8"))
            assert [d["description"] for d in got["datasets"]] == ["주문 1건이: 1행 # 이다", "고친 설명"], got
            assert [d["source"] for d in got["datasets"]] == ["orders", "items"], got
            oc = got["datasets"][0]["metrics"][0]
            assert oc["expression"]["sql"] == "COUNT(DISTINCT order_id)", oc
            assert oc["nonportable_extensions"][0]["data"] == {"status": "draft", "expected": {"total": 3}}, oc
            assert "synonyms" not in oc["ai_context"], oc
            pt = got["datasets"][1]["metrics"][0]
            assert pt["name"] == "price_total" and pt["ai_context"]["synonyms"] == ["매출"], pt
            assert got["nonportable_extensions"][0]["data"]["revision"] == 5    # 한 번만 오른다
            assert got["relationships"] == [{"name": "r"}]
            text = f.read_text(encoding="utf-8")
            assert "      - name: order_id\n        expression: {sql: order_id}\n" in text
            assert "\n\n  - name: items\n" in text, text                     # 데이터셋 사이 빈 줄 유지
            try:
                delete_metric("orders", "nope")
                raise AssertionError("없는 지표를 지웠다")
            except ApiError:
                pass
            delete_metric("items", "price_total")
            assert "price_total" not in f.read_text(encoding="utf-8")
            assert "metrics" not in YAML(typ="safe").load(f.read_text(encoding="utf-8"))["datasets"][1]

            # 저장 전 미리보기: 지표를 끼운 사본으로 계산하고, 정의 파일은 그대로 둔다.
            keep = f.read_text(encoding="utf-8")
            seen: dict[str, Any] = {}

            def fake_preview(metric: str, by: str | None, definition: str) -> dict[str, Any]:
                seen.update(metric=metric, by=by, path=definition,
                            doc=YAML(typ="safe").load(Path(definition).read_text(encoding="utf-8")))
                return {"rows": [[1]]}

            with patch.object(graphcheck, "preview", side_effect=fake_preview):
                got = preview_metric("orders", "order_count", {"expression": "COUNT(order_id)", "datatype": "Integer",
                                                               "by": "orders.order_id"})
                assert got == {"rows": [[1]]}, got
                assert f.read_text(encoding="utf-8") == keep                   # 정의 파일은 그대로
                assert (seen["metric"], seen["by"]) == ("orders.order_count", "orders.order_id"), seen
                oc = seen["doc"]["datasets"][0]["metrics"][0]
                assert oc["expression"]["sql"] == "COUNT(order_id)" and oc["description"] == "주문 수", oc
                assert not Path(seen["path"]).exists()                         # 사본은 지웠다
                preview_metric("items", "price_sum", {"expression": "SUM(price)", "datatype": "Decimal"})
                assert seen["doc"]["datasets"][1]["metrics"][0]["name"] == "price_sum", seen["doc"]
                assert f.read_text(encoding="utf-8") == keep
                try:
                    preview_metric("orders", "order_count", {"expression": " ", "datatype": "Integer"})
                    raise AssertionError("식 없이 계산했다")
                except ApiError:
                    pass
            assert published_path().read_text(encoding="utf-8") != f.read_text(encoding="utf-8")
            approve()                                                          # 초안 → 승인, 승인본에 복사
            got = YAML(typ="safe").load(f.read_text(encoding="utf-8"))
            assert got["datasets"][0]["metrics"][0]["nonportable_extensions"][0]["data"]["status"] == "approved"
            assert published_path().read_text(encoding="utf-8") == f.read_text(encoding="utf-8")
            with patch(f"{__name__}._check", return_value=["문제"]):
                keep = f.read_text(encoding="utf-8")
                try:
                    save_metric("orders", "bad_one", {"expression": "X", "description": "d", "datatype": "Integer"})
                    raise AssertionError("검사 실패인데 저장했다")
                except ApiError:
                    assert f.read_text(encoding="utf-8") == keep               # 되돌렸다
    print("ossie OK")
