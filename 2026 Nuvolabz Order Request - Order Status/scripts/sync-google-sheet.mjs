import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const MONTH_KEY = "2026-12";
const MONTH_LABEL = "Dec 2026";
const COLUMN_RANGES = ["A:A", "C:C", "F:F", "L:L", "M:M", "N:N", "Q:Q"];
const SPREADSHEET_ID = "1RmfsH8GCl2JVFIAwu3_zq-fmEhJ-lVRMnKphThlo-Fo";
const SHEET_GID = "1261343647";
const EXPECTED_HEADERS = [
  "task",
  "order qty",
  "status",
  "pic control",
  "due date",
  "finished qty",
  "received qty ( kl team update )"
];

function parseCsvRows(text) {
  const source = String(text ?? "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (inQuotes) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += character;
      }
      continue;
    }

    if (character === '"' && cell === "") {
      inQuotes = true;
    } else if (character === ",") {
      row.push(cell);
      cell = "";
    } else if (character === "\n" || character === "\r") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      if (character === "\r" && source[index + 1] === "\n") index += 1;
    } else {
      cell += character;
    }
  }

  if (inQuotes) throw new Error("Google Sheets returned malformed CSV with an unclosed quoted field.");
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function columnRangesFromCsv(csvText) {
  const rows = parseCsvRows(csvText);
  if (rows.length === 0) throw new Error("Google Sheets CSV response is empty.");
  for (let index = 0; index < rows.length; index += 1) {
    if (rows[index].length !== COLUMN_RANGES.length) {
      throw new Error(`Google Sheets CSV row ${index + 1} has an unexpected number of columns.`);
    }
  }
  return COLUMN_RANGES.map((_, columnIndex) => ({
    values: rows.map((row) => [row[columnIndex]])
  }));
}

function normalizeHeader(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

function formatDueDate(value, monthKey = MONTH_KEY) {
  const text = String(value ?? "").trim();
  if (!text) return "";

  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let year;
  let month;
  let day;
  if (match) {
    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);
  } else {
    match = text.match(/^(\d{1,2})[/.\-](\d{1,2})(?:[/.\-](\d{2,4}))?$/);
    if (!match) return text;
    day = Number(match[1]);
    month = Number(match[2]);
    year = match[3] ? Number(match[3]) : Number(monthKey.slice(0, 4));
    if (year < 100) year += year < 50 ? 2000 : 1900;
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return text;
  }

  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseQuantity(value, sumLines = false) {
  const text = String(value ?? "").trim();
  if (!text) return null;

  const lines = sumLines ? text.split(/\r?\n/) : [text.split(/\r?\n/)[0]];
  const amounts = lines
    .map((line) => line.match(/(\d[\d,]*(?:\.\d+)?)/)?.[1])
    .filter(Boolean)
    .map((amount) => Number(amount.replace(/,/g, "")));
  if (amounts.length === 0 || amounts.some((amount) => !Number.isFinite(amount))) return null;
  return amounts.reduce((total, amount) => total + amount, 0);
}

function compareQuantities(orderQty, finishedQty, receivedQty) {
  const orderQtyValue = parseQuantity(orderQty);
  const finishedQtyValue = parseQuantity(finishedQty);
  const receivedQtyValue = parseQuantity(receivedQty, true);
  const values = [orderQtyValue, finishedQtyValue, receivedQtyValue];
  const quantityComparable = values.every((value) => Number.isFinite(value));

  return {
    orderQtyValue,
    finishedQtyValue,
    receivedQtyValue,
    quantityComparable,
    quantityMismatch: quantityComparable && (
      Math.abs(orderQtyValue - finishedQtyValue) > 1e-9 ||
      Math.abs(finishedQtyValue - receivedQtyValue) > 1e-9
    )
  };
}

function isMovedForwardStatus(status) {
  return String(status ?? "").trim().toLowerCase() === "move it to next month";
}

export function recordsFromColumnRanges(valueRanges) {
  if (!Array.isArray(valueRanges) || valueRanges.length !== COLUMN_RANGES.length) {
    throw new Error("Google Sheets returned an unexpected number of column ranges.");
  }

  const columns = valueRanges.map((range) => range.values ?? []);
  const headers = columns.map((rows) => normalizeHeader(rows[0]?.[0]));
  for (let index = 0; index < EXPECTED_HEADERS.length; index += 1) {
    if (headers[index] !== EXPECTED_HEADERS[index]) {
      throw new Error(`Unexpected header in requested column ${COLUMN_RANGES[index]}.`);
    }
  }

  const rowCount = Math.max(...columns.map((rows) => rows.length));
  const records = [];
  for (let rowIndex = 1; rowIndex < rowCount; rowIndex += 1) {
    const sheetRow = rowIndex + 1;
    const valueAt = (columnIndex) => String(columns[columnIndex][rowIndex]?.[0] ?? "").trim();
    const task = valueAt(0);
    const orderQty = valueAt(1);
    const status = valueAt(2);
    const pic = valueAt(3);
    const dueDate = valueAt(4);
    const finishedQty = valueAt(5);
    const receivedQty = valueAt(6);
    if (!task && !status) continue;
    const carriedForward = isMovedForwardStatus(status);
    const awaitingReceivedQty = status.toLowerCase() === "completed" &&
      finishedQty !== "" && receivedQty === "";

    records.push({
      id: `google-sheet-${sheetRow}`,
      task: task || "Untitled row",
      orderQty,
      finishedQty,
      receivedQty,
      awaitingReceivedQty,
      ...compareQuantities(orderQty, finishedQty, receivedQty),
      status: status || "Unspecified",
      carriedForward,
      dueDate: formatDueDate(dueDate),
      pic,
      monthKey: MONTH_KEY,
      monthLabel: MONTH_LABEL,
      monthOrder: 12
    });
  }

  if (records.length === 0) {
    throw new Error("The December sheet contains no order rows; existing dashboard data was not changed.");
  }
  return records;
}

export function recordsFromCsv(csvText) {
  return recordsFromColumnRanges(columnRangesFromCsv(csvText));
}

export function mergeDecemberRecords(payload, liveRecords) {
  if (!Array.isArray(payload?.records)) throw new Error("Existing dashboard data has no records array.");
  if (!Array.isArray(liveRecords) || liveRecords.length === 0) {
    throw new Error("No live December records were supplied; existing dashboard data was not changed.");
  }

  return {
    ...payload,
    records: payload.records
      .filter((record) => record.monthKey !== MONTH_KEY)
      .concat(liveRecords)
  };
}

async function fetchSheetCsv() {
  const endpoint = new URL(`https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq`);
  endpoint.searchParams.set("tqx", "out:csv");
  endpoint.searchParams.set("gid", SHEET_GID);
  endpoint.searchParams.set("tq", "select A, C, F, L, M, N, Q");
  endpoint.searchParams.set("refresh", String(Date.now()));

  const response = await fetch(endpoint, { headers: { accept: "text/csv" } });
  if (!response.ok) {
    throw new Error(`Google Sheets CSV request failed (${response.status}).`);
  }
  return response.text();
}

async function main() {
  const liveRecords = recordsFromCsv(await fetchSheetCsv());
  const dataPath = fileURLToPath(new URL("../data/orders.json", import.meta.url));
  const payload = mergeDecemberRecords(JSON.parse(await readFile(dataPath, "utf8")), liveRecords);
  payload.generatedAt = new Date().toISOString();
  const output = `${JSON.stringify(payload, null, 4).replace(/":/g, '":  ')}\n`;
  await writeFile(dataPath, output, "utf8");
  console.log(`Refreshed ${liveRecords.length} December records from the Google Sheets CSV endpoint.`);
}

const currentFile = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (currentFile === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
