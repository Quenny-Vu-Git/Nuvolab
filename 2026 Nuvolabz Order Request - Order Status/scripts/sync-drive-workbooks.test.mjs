import test from "node:test";
import assert from "node:assert/strict";
import { selectMonthWorkbooks } from "./sync-drive-workbooks.mjs";

test("selects only named 2026 Excel workbooks from a Drive folder listing", () => {
  const files = [
    { id: "feb", name: "02.2026_Order Status.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
    { id: "dec", name: "12.2026_Order Status.XLSX", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
    { id: "old", name: "12.2025_Order Status.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
    { id: "not-xlsx", name: "03.2026_Order Status.csv", mimeType: "text/csv" },
    { id: "native-sheet", name: "04.2026_Order Status", mimeType: "application/vnd.google-apps.spreadsheet" }
  ];

  assert.deepEqual(selectMonthWorkbooks(files).map((file) => file.id), ["feb", "dec"]);
});
