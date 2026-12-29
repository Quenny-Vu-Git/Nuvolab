import { createSign } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const MONTH_KEY = "2026-12";
const MONTH_LABEL = "Dec 2026";
const SHEET_NAME = "Request Dec.2026";
const COLUMN_RANGES = ["A:A", "F:F", "L:L", "M:M"];
const GOOGLE_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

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

export function recordsFromColumnRanges(valueRanges) {
  if (!Array.isArray(valueRanges) || valueRanges.length !== COLUMN_RANGES.length) {
    throw new Error("Google Sheets returned an unexpected number of column ranges.");
  }

  const columns = valueRanges.map((range) => range.values ?? []);
  const headers = columns.map((rows) => normalizeHeader(rows[0]?.[0]));
  const expectedHeaders = ["task", "status", "pic control", "due date"];
  for (let index = 0; index < expectedHeaders.length; index += 1) {
    if (headers[index] !== expectedHeaders[index]) {
      throw new Error(`Unexpected header in requested column ${COLUMN_RANGES[index]}.`);
    }
  }

  const rowCount = Math.max(...columns.map((rows) => rows.length));
  const records = [];
  for (let rowIndex = 1; rowIndex < rowCount; rowIndex += 1) {
    const sheetRow = rowIndex + 1;
    const valueAt = (columnIndex) => String(columns[columnIndex][rowIndex]?.[0] ?? "").trim();
    const task = valueAt(0);
    const status = valueAt(1);
    if (!task && !status) continue;

    records.push({
      id: `google-sheet-${sheetRow}`,
      task: task || "Untitled row",
      status: status || "Unspecified",
      dueDate: formatDueDate(valueAt(3)),
      pic: valueAt(2),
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

function createSignedAssertion(serviceAccount) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "RS256", typ: "JWT" });
  const claims = encode({
    iss: serviceAccount.client_email,
    scope: GOOGLE_SCOPE,
    aud: TOKEN_URL,
    iat: issuedAt,
    exp: issuedAt + 3600
  });
  const unsignedToken = `${header}.${claims}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsignedToken);
  signer.end();
  return `${unsignedToken}.${signer.sign(serviceAccount.private_key).toString("base64url")}`;
}

async function requestAccessToken(serviceAccount) {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: createSignedAssertion(serviceAccount)
    })
  });
  if (!response.ok) {
    throw new Error(`Google authorization failed (${response.status}); check the service-account key and Sheets API setup.`);
  }

  const token = await response.json();
  if (!token.access_token) throw new Error("Google authorization response did not contain an access token.");
  return token.access_token;
}

async function fetchSheetColumns(sheetId, accessToken) {
  const quotedSheetName = `'${SHEET_NAME.replace(/'/g, "''")}'`;
  const endpoint = new URL(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchGet`
  );
  const params = new URLSearchParams({ valueRenderOption: "FORMATTED_VALUE" });
  for (const range of COLUMN_RANGES) params.append("ranges", `${quotedSheetName}!${range}`);
  endpoint.search = params.toString();

  const response = await fetch(endpoint, {
    headers: { authorization: `Bearer ${accessToken}` }
  });
  if (!response.ok) {
    throw new Error(`Google Sheets read failed (${response.status}); verify the sheet ID and service-account Viewer access.`);
  }

  const result = await response.json();
  return result.valueRanges;
}

async function main() {
  const rawServiceAccount = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  const sheetId = process.env.GOOGLE_SHEET_ID;
  if (!rawServiceAccount || !sheetId) {
    throw new Error("Set GOOGLE_SERVICE_ACCOUNT_JSON and GOOGLE_SHEET_ID in GitHub Actions secrets before running the sync.");
  }

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(rawServiceAccount);
  } catch {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON.");
  }
  if (!serviceAccount.client_email || !serviceAccount.private_key) {
    throw new Error("The service-account JSON must include client_email and private_key.");
  }

  const accessToken = await requestAccessToken(serviceAccount);
  const liveRecords = recordsFromColumnRanges(await fetchSheetColumns(sheetId, accessToken));
  const dataPath = fileURLToPath(new URL("../data/orders.json", import.meta.url));
  const payload = mergeDecemberRecords(JSON.parse(await readFile(dataPath, "utf8")), liveRecords);
  payload.generatedAt = new Date().toISOString();
  const output = `${JSON.stringify(payload, null, 4).replace(/":/g, '":  ')}\n`;
  await writeFile(dataPath, output, "utf8");
  console.log(`Refreshed ${liveRecords.length} December records from the authorized Google Sheet.`);
}

const currentFile = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (currentFile === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
