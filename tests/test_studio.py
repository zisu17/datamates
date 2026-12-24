"""데스크톱 미리보기에서 표본을 읽은 뒤 전체 스캔을 생략할 수 있는지 확인한다."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from datamates.app import warehouse
from datamates.app.routers import catalog


class PreviewTest(unittest.TestCase):
    def test_source_skips_count(self):
        entry = {"phys": "raw.orders", "cols": []}
        with patch.object(catalog.manifest, "get", return_value=entry), \
                patch.object(warehouse, "preview", return_value={"columns": ["id"], "rows": [[1]]}), \
                patch.object(warehouse, "count", return_value=500) as count:
            sample = catalog.catalog_preview("orders", 20, include_total=False)
            self.assertIsNone(sample["totalRows"])
            count.assert_not_called()
            self.assertEqual(catalog.catalog_preview("orders", 20)["totalRows"], 500)
            count.assert_called_once_with("raw.orders")

    def test_types_survive_empty_preview(self):
        with duckdb.connect() as db, patch.object(warehouse, "cursor", side_effect=db.cursor):
            sql = "select 1::integer as id, 'x'::varchar as name where false"
            self.assertEqual(warehouse._fetch(sql, with_types=True), {
                "columns": ["id", "name"], "types": ["INTEGER", "VARCHAR"], "rows": [],
            })
            self.assertNotIn("types", warehouse._fetch(sql))


if __name__ == "__main__":
    unittest.main()
