import test from "node:test";
import assert from "node:assert/strict";
import {
  mergeDecemberRecords,
  recordsFromColumnRanges,
  recordsFromCsv
} from "./sync-google-sheet.mjs";

function makeRanges(rows) {
  const headers = [
    "Task",
    "Order QTY",
    "Status",
    "PIC\nControl",
    "Due date",
    "Finished Qty",
    "Received \nQty\n ( Kl team Update ) "
  ];
  return headers.map((header, columnIndex) => ({
    values: [[header], ...rows.map((row) => [row[columnIndex] ?? ""])]
  }));
}

test("maps selected columns, normalizes due dates, and compares quantities", () => {
  const records = recordsFromColumnRanges(makeRanges([
    ["Cleaner", "2,000", "Completed", "Aslam", "24/12", "1,800", "1800"],
    ["Toner", "1,500 set", "In progress", "Quy", "15/12/26", "750", "500PC\n250"],
    ["Partial", "20", "In progress", "Minh", "20/12", "", "10"]
  ]));

  assert.deepEqual(records, [
    {
      id: "google-sheet-2",
      task: "Cleaner",
      orderQty: "2,000",
      finishedQty: "1,800",
      receivedQty: "1800",
      awaitingReceivedQty: false,
      orderQtyValue: 2000,
      finishedQtyValue: 1800,
      receivedQtyValue: 1800,
      quantityComparable: true,
      quantityMismatch: true,
      status: "Completed",
      carriedForward: false,
      dueDate: "2026-12-24",
      pic: "Aslam",
      monthKey: "2026-12",
      monthLabel: "Dec 2026",
      monthOrder: 12
    },
    {
      id: "google-sheet-3",
      task: "Toner",
      orderQty: "1,500 set",
      finishedQty: "750",
      receivedQty: "500PC\n250",
      awaitingReceivedQty: false,
      orderQtyValue: 1500,
      finishedQtyValue: 750,
      receivedQtyValue: 750,
      quantityComparable: true,
      quantityMismatch: true,
      status: "In progress",
      carriedForward: false,
      dueDate: "2026-12-15",
      pic: "Quy",
      monthKey: "2026-12",
      monthLabel: "Dec 2026",
      monthOrder: 12
    },
    {
      id: "google-sheet-4",
      task: "Partial",
      orderQty: "20",
      finishedQty: "",
      receivedQty: "10",
      awaitingReceivedQty: false,
      orderQtyValue: 20,
      finishedQtyValue: null,
      receivedQtyValue: 10,
      quantityComparable: false,
      quantityMismatch: false,
      status: "In progress",
      carriedForward: false,
      dueDate: "2026-12-20",
      pic: "Minh",
      monthKey: "2026-12",
      monthLabel: "Dec 2026",
      monthOrder: 12
    }
  ]);
});

test("parses CSV fields with commas, quotes, and embedded newlines", () => {
  const csv = [
    '"Task","Order QTY ","Status","PIC\nControl","Due date","Finished Qty","Received \nQty\n ( Kl team Update ) "',
    '"Cleaner, premium","2,000","Completed","Aslam","24/12","1,800","1,800"',
    '"Hydra ""special""\nMilk","2,000","Completed","Aslam","30/12","1,605",""'
  ].join("\r\n");
  const records = recordsFromCsv(csv);

  assert.equal(records[0].task, "Cleaner, premium");
  assert.equal(records[1].task, 'Hydra "special"\nMilk');
  assert.equal(records[1].awaitingReceivedQty, true);
});

test("rejects CSV rows with an unexpected number of columns", () => {
  assert.throws(
    () => recordsFromCsv('"Task","Status"\r\n"Cleaner","Completed"'),
    /unexpected number of columns/
  );
});

test("flags completed orders with a finished quantity but no received quantity", () => {
  const records = recordsFromColumnRanges(makeRanges([
    ["Hydra Cleansing Milk", "2,000", "Completed", "Aslam", "30/12", "1,605", ""],
    ["Received order", "2,000", "Completed", "Aslam", "30/12", "1,605", "1,605"],
    ["Unfinished order", "2,000", "In progress", "Aslam", "30/12", "1,605", ""]
  ]));

  assert.deepEqual(records.map((record) => record.awaitingReceivedQty), [true, false, false]);
});

test("marks moved-forward rows without creating a duplicate record", () => {
  const records = recordsFromColumnRanges(makeRanges([
    ["Carry over", "20", "Move it to next month", "Quy", "20/12", "", ""]
  ]));

  assert.equal(records.length, 1);
  assert.equal(records[0].carriedForward, true);
  assert.equal(records[0].status, "Move it to next month");
});

test("rejects unexpected sheet headers instead of replacing existing data", () => {
  const ranges = makeRanges([["Cleaner", "20", "Completed", "Aslam", "24/12", "20", "20"]]);
  ranges[1].values[0] = ["Quantity"];
  assert.throws(() => recordsFromColumnRanges(ranges), /Unexpected header/);
});

test("rejects an empty sheet instead of wiping December records", () => {
  assert.throws(
    () => recordsFromColumnRanges(makeRanges([])),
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
  const rows = Array.from({ length: 41 }, (_, index) => [
    `Order ${index + 1}`,
    "200",
    "In progress",
    "PIC",
    "24/12",
    "200",
    "200"
  ]);
  const records = recordsFromColumnRanges(makeRanges(rows));

  assert.equal(records.length, 41);
  assert.equal(records.some((record) => record.id === "google-sheet-42"), true);
  assert.equal(records.some((record) => record.id === "google-sheet-41"), true);
});
