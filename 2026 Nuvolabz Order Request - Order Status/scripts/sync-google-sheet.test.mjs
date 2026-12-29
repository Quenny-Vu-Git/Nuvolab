import test from "node:test";
import assert from "node:assert/strict";
import { mergeDecemberRecords, recordsFromColumnRanges } from "./sync-google-sheet.mjs";

test("maps the selected columns and normalizes December due dates", () => {
  const records = recordsFromColumnRanges([
    { values: [["Task"], ["Cleaner"], ["Toner"], [""]] },
    { values: [["Status"], ["Completed"], ["In progress"], [""]] },
    { values: [["PIC\nControl"], ["Aslam"], ["Quy"], [""]] },
    { values: [["Due date"], ["24/12"], ["15/12/26"], [""]] }
  ]);

  assert.deepEqual(records, [
    {
      id: "google-sheet-2",
      task: "Cleaner",
      status: "Completed",
      dueDate: "2026-12-24",
      pic: "Aslam",
      monthKey: "2026-12",
      monthLabel: "Dec 2026",
      monthOrder: 12
    },
    {
      id: "google-sheet-3",
      task: "Toner",
      status: "In progress",
      dueDate: "2026-12-15",
      pic: "Quy",
      monthKey: "2026-12",
      monthLabel: "Dec 2026",
      monthOrder: 12
    }
  ]);
});

test("rejects unexpected sheet headers instead of replacing existing data", () => {
  assert.throws(
    () => recordsFromColumnRanges([
      { values: [["Product"], ["Cleaner"]] },
      { values: [["Status"], ["Completed"]] },
      { values: [["PIC Control"], ["Aslam"]] },
      { values: [["Due date"], ["24/12"]] }
    ]),
    /Unexpected header/
  );
});

test("rejects an empty sheet instead of wiping December records", () => {
  assert.throws(
    () => recordsFromColumnRanges([
      { values: [["Task"]] },
      { values: [["Status"]] },
      { values: [["PIC Control"]] },
      { values: [["Due date"]] }
    ]),
    /no order rows/
  );
});

test("replaces only December while preserving historical months", () => {
  const february = { monthKey: "2026-02", task: "Older order" };
  const oldDecember = { monthKey: "2026-12", task: "Stale order" };
  const liveDecember = { monthKey: "2026-12", task: "Current order" };
  const merged = mergeDecemberRecords(
    { sourceFiles: 11, records: [february, oldDecember] },
    [liveDecember]
  );

  assert.deepEqual(merged.records, [february, liveDecember]);
  assert.equal(merged.sourceFiles, 11);
});

test("keeps all 41 data rows from the 42-row sheet, excluding only the header", () => {
  const values = Array.from({ length: 42 }, (_, rowIndex) => [`Order ${rowIndex + 1}`]);
  const status = Array.from({ length: 42 }, (_, rowIndex) => [rowIndex === 0 ? "Status" : "In progress"]);
  const pic = Array.from({ length: 42 }, (_, rowIndex) => [rowIndex === 0 ? "PIC Control" : "PIC"]);
  const dueDate = Array.from({ length: 42 }, (_, rowIndex) => [rowIndex === 0 ? "Due date" : "24/12"]);
  values[0] = ["Task"];

  const records = recordsFromColumnRanges([
    { values },
    { values: status },
    { values: pic },
    { values: dueDate }
  ]);

  assert.equal(records.length, 41);
  assert.equal(records.some((record) => record.id === "google-sheet-42"), true);
  assert.equal(records.some((record) => record.id === "google-sheet-41"), true);
});
