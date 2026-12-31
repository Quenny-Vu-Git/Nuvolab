const COLUMN_RANGES = ["A:A", "C:C", "F:F", "L:L", "M:M", "N:N", "Q:Q"];
export const LIVE_SHEET_SOURCES = [
  {
    monthKey: "2026-12",
    monthLabel: "Dec 2026",
    monthOrder: 12,
    recordIdPrefix: "google-sheet",
    spreadsheetId: "1RmfsH8GCl2JVFIAwu3_zq-fmEhJ-lVRMnKphThlo-Fo",
    sheetGid: "1261343647"
  },
  {
    monthKey: "2027-01",
    monthLabel: "Jan 2027",
    monthOrder: 13,
    recordIdPrefix: "google-sheet-2027-01",
    spreadsheetId: "1FTh9KY2dDdCOf-pNwDoge2-_OYnNYCuMmomgSTuK3rw",
    sheetGid: "0"
  }
];
const EXPECTED_HEADERS = [
  "task",
  "order qty",
  "status",
  "pic control",
  "due date",
  "finished qty",
  "received qty ( kl team update )"
];

function sourceForMonth(monthKey) {
  const source = LIVE_SHEET_SOURCES.find((candidate) => candidate.monthKey === monthKey);
  if (!source) throw new Error(`No live Google Sheets source is configured for ${monthKey}.`);
  return source;
}

export function createSheetCsvUrl(monthKey = LIVE_SHEET_SOURCES[0].monthKey, refreshToken = Date.now()) {
  const source = sourceForMonth(monthKey);
  const endpoint = new URL(`https://docs.google.com/spreadsheets/d/${source.spreadsheetId}/gviz/tq`);
  endpoint.searchParams.set("tqx", "out:csv");
  endpoint.searchParams.set("gid", source.sheetGid);
  endpoint.searchParams.set("tq", "select A, C, F, L, M, N, Q");
  endpoint.searchParams.set("refresh", String(refreshToken));
  return endpoint;
}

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

export function recordsFromColumnRanges(valueRanges, monthKey = LIVE_SHEET_SOURCES[0].monthKey) {
  const source = sourceForMonth(monthKey);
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
      id: `${source.recordIdPrefix}-${sheetRow}`,
      task: task || "Untitled row",
      orderQty,
      finishedQty,
      receivedQty,
      awaitingReceivedQty,
      ...compareQuantities(orderQty, finishedQty, receivedQty),
      status: status || "Unspecified",
      carriedForward,
      dueDate: formatDueDate(dueDate, source.monthKey),
      pic,
      monthKey: source.monthKey,
      monthLabel: source.monthLabel,
      monthOrder: source.monthOrder
    });
  }

  if (records.length === 0) {
    throw new Error(`The ${source.monthLabel} sheet contains no order rows; existing dashboard data was not changed.`);
  }
  return records;
}

export function recordsFromCsv(csvText, monthKey = LIVE_SHEET_SOURCES[0].monthKey) {
  return recordsFromColumnRanges(columnRangesFromCsv(csvText), monthKey);
}
