import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createSheetCsvUrl, LIVE_SHEET_SOURCES, recordsFromCsv } from "../sheet-data.mjs";

export { recordsFromColumnRanges, recordsFromCsv } from "../sheet-data.mjs";

export function mergeLiveSheetRecords(payload, liveRecordsByMonth) {
  if (!Array.isArray(payload?.records)) throw new Error("Existing dashboard data has no records array.");
  if (!Array.isArray(liveRecordsByMonth) || liveRecordsByMonth.length !== LIVE_SHEET_SOURCES.length) {
    throw new Error("Live records were not supplied for every configured Google Sheet; existing dashboard data was not changed.");
  }
  for (const { monthKey } of LIVE_SHEET_SOURCES) {
    const records = liveRecordsByMonth.find((entry) => entry.monthKey === monthKey)?.records;
    if (!Array.isArray(records) || records.length === 0) {
      throw new Error(`No live ${monthKey} records were supplied; existing dashboard data was not changed.`);
    }
  }

  const liveMonthKeys = new Set(LIVE_SHEET_SOURCES.map((source) => source.monthKey));
  const records = payload.records
    .filter((record) => !liveMonthKeys.has(record.monthKey))
    .concat(...liveRecordsByMonth.map((entry) => entry.records));
  return {
    ...payload,
    sourceFiles: new Set(records.map((record) => record.monthKey).filter(Boolean)).size,
    records
  };
}

async function fetchSheetCsv(monthKey) {
  const response = await fetch(createSheetCsvUrl(monthKey), { headers: { accept: "text/csv" } });
  if (!response.ok) {
    throw new Error(`Google Sheets CSV request failed (${response.status}).`);
  }
  return response.text();
}

async function main() {
  const liveRecordsByMonth = [];
  for (const source of LIVE_SHEET_SOURCES) {
    const liveRecords = recordsFromCsv(await fetchSheetCsv(source.monthKey), source.monthKey);
    liveRecordsByMonth.push({ monthKey: source.monthKey, records: liveRecords });
  }
  const dataPath = fileURLToPath(new URL("../data/orders.json", import.meta.url));
  const payload = mergeLiveSheetRecords(JSON.parse(await readFile(dataPath, "utf8")), liveRecordsByMonth);
  payload.generatedAt = new Date().toISOString();
  const output = `${JSON.stringify(payload, null, 4).replace(/":/g, '":  ')}\n`;
  await writeFile(dataPath, output, "utf8");
  const totalRecords = liveRecordsByMonth.reduce((total, entry) => total + entry.records.length, 0);
  console.log(`Refreshed ${totalRecords} records from ${liveRecordsByMonth.length} Google Sheets sources.`);
}

const currentFile = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (currentFile === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
