import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createSheetCsvUrl, recordsFromCsv } from "../sheet-data.mjs";

export { recordsFromColumnRanges, recordsFromCsv } from "../sheet-data.mjs";

const MONTH_KEY = "2026-12";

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
  const response = await fetch(createSheetCsvUrl(), { headers: { accept: "text/csv" } });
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
