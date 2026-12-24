"""데이터 시맨틱의 승인 경계와 집계 검증. 별도 파일과 메모리 창고만 쓴다."""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from datamates.app import config, graphcheck, ossie, warehouse
from datamates.app.analytics import query
from datamates.app.errors import ApiError
from datamates.app.routers import analytics

MODEL = """version: 0.3.0.dev0
name: test
nonportable_extensions:
  - vendor_name: TEXT2SQL
    data:
      revision: 1
datasets:
  - name: sales
    source: sales
    primary_key: [id]
    fields:
      - name: day_of_sale
        expression: {sql: day_of_sale}
        datatype: Date
        description: 판매일
      - name: price
        expression: {sql: price}
        datatype: Integer
      - name: region
        expression: {sql: region}
        datatype: String
    metrics:
      - name: total
        expression: {sql: "SUM(price)"}
        description: 매출. 판매 금액 합계
        datatype: Integer
        nonportable_extensions:
          - vendor_name: TEXT2SQL
            data:
              status: approved
      - name: sales_count
        expression: {sql: "COUNT(*)"}
        datatype: Integer
        nonportable_extensions:
          - vendor_name: TEXT2SQL
            data:
              status: approved
      - name: unapproved
        expression: {sql: "MIN(price)"}
        datatype: Integer
        nonportable_extensions:
          - vendor_name: TEXT2SQL
            data:
              status: draft
"""


class SemanticTest(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(config, "SEMANTIC_DIR", root))
        self.enterContext(patch.object(graphcheck, "_phys", side_effect=lambda x: x))
        self.file = root / "test.ossie.yaml"
        self.file.write_text(MODEL, encoding="utf-8")
        self.db = self.enterContext(duckdb.connect())
        self.db.execute("CREATE TABLE sales (id INT, day_of_sale DATE, price INT, region VARCHAR)")
        self.db.execute("INSERT INTO sales VALUES (1,'2025-01-01',10,'a'), (2,'2025-01-02',20,'a'), (3,'2025-02-01',30,'b')")
        self.enterContext(patch.object(warehouse, "query", self.execute))
        self.spec = {"semantic": True, "metrics": ["sales.total"], "viz": "table"}

    def execute(self, sql):
        data = self.db.execute(sql)
        return {"columns": [c[0] for c in data.description], "rows": data.fetchall()}

    def test_aggregate(self):
        out = query.run({**self.spec, "metrics": ["sales.total", "sales.sales_count"],
                         "dimensions": ["sales.day_of_sale__month", "sales.region"], "viz": "line",
                         "filters": [{"field": "sales.price", "op": ">=", "value": "20"}]})
        self.assertEqual(out["rows"], [["2025-01", "a", 20, 1], ["2025-02", "b", 30, 1]])
        self.assertEqual(out["headers"][:3], ["판매일 (월)", "region", "매출"])
        self.assertEqual(out["models"], ["sales"])
        self.assertTrue(graphcheck._derived("SUM(price) / NULLIF(COUNT(*), 0)"))
        self.assertFalse(graphcheck._derived("SUM(price * quantity)"))
        with patch.object(graphcheck, "MAX_ROWS", 1):
            out = query.run({**self.spec, "dimensions": ["sales.region"]})
            self.assertTrue(out["truncated"])
            self.assertEqual(len(out["rows"]), 1)

    def test_invalid(self):
        for change in ({"metrics": []}, {"metrics": ["sales.unapproved"]}, {"dimensions": ["sales.missing"]},
                       {"metrics": ["sales.total"] * 2}, {"viz": "line"}, {"dimensions": ["sales.price__month"]},
                       {"filters": [{"field": "sales.price", "op": ">", "value": "abc"}]}):
            with self.subTest(change=change), self.assertRaises(ApiError):
                query.run({**self.spec, **change})
        out = query.run({**self.spec, "filters": [{"field": "sales.region", "op": "=", "value": "O'Brien"}]})
        self.assertEqual(out["rows"], [[None]])

    def test_saved_chart_uses_approved_definition(self):
        with patch.object(analytics.board, "create_chart", return_value=1) as create:
            analytics.build_save({"name": "매출", "spec": {**self.spec, "sql": "unused", "modelId": "wrong"}})
        saved = create.call_args.args[1]
        self.assertNotIn("sql", saved)
        self.assertEqual(saved["modelId"], "sales")
        self.file.write_text(MODEL.replace("SUM(price)", "MAX(price)").replace("revision: 1", "revision: 2"), encoding="utf-8")
        self.assertEqual(query.run(saved)["rows"], [[60]])
        with patch.object(ossie, "_check", return_value=[]):
            ossie.approve()
            ossie.approve()
        self.assertEqual(query.run(saved)["rows"], [[30]])
        self.assertEqual(len(ossie.history()), 1)
        entry = ossie.history()[0]
        self.assertEqual((entry["previous"], entry["revision"]), (1, 2))
        self.assertEqual(entry["changes"][0]["before"]["expression"], "SUM(price)")
        self.assertEqual(entry["changes"][0]["after"]["expression"], "MAX(price)")


if __name__ == "__main__":
    unittest.main()
