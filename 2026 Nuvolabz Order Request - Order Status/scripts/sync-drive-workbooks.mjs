import { createSign } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DRIVE_FOLDER_ID = "1kmmasSiWXlUwSp4TV_e6t-6Lfl8RTYk6";
const DRIVE_API_URL = "https://www.googleapis.com/drive/v3/files";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const MONTH_WORKBOOK_NAME = /^(0?[1-9]|1[0-2])\.2026/i;

export function selectMonthWorkbooks(files) {
  return files.filter((file) =>
    file &&
    typeof file.id === "string" &&
    typeof file.name === "string" &&
    file.name.toLowerCase().endsWith(".xlsx") &&
    MONTH_WORKBOOK_NAME.test(file.name)
  );
}

function createSignedAssertion(serviceAccount) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "RS256", typ: "JWT" });
  const claims = encode({
    iss: serviceAccount.client_email,
    scope: DRIVE_SCOPE,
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

async function responseJson(response, description) {
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`${description} returned invalid JSON.`);
  }
  if (!response.ok) {
    const detail = payload.error?.message;
    throw new Error(`${description} failed (${response.status})${detail ? `: ${detail}` : "."}`);
  }
  return payload;
}

async function getAccessToken(serviceAccount) {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: createSignedAssertion(serviceAccount)
    })
  });
  const payload = await responseJson(response, "Google authorization");
  if (typeof payload.access_token !== "string" || payload.access_token === "") {
    throw new Error("Google authorization response did not contain an access token.");
  }
  return payload.access_token;
}

async function listFolderFiles(accessToken) {
  const files = [];
  let pageToken;
  do {
    const endpoint = new URL(DRIVE_API_URL);
    endpoint.searchParams.set("q", `'${DRIVE_FOLDER_ID}' in parents and trashed = false`);
    endpoint.searchParams.set("pageSize", "1000");
    endpoint.searchParams.set("fields", "nextPageToken,files(id,name,mimeType)");
    endpoint.searchParams.set("supportsAllDrives", "true");
    endpoint.searchParams.set("includeItemsFromAllDrives", "true");
    if (pageToken) endpoint.searchParams.set("pageToken", pageToken);

    const response = await fetch(endpoint, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store"
    });
    const payload = await responseJson(response, "Google Drive folder listing");
    files.push(...(payload.files ?? []));
    pageToken = payload.nextPageToken;
  } while (pageToken);
  return files;
}

async function downloadFile(accessToken, file, downloadDirectory) {
  if (path.basename(file.name) !== file.name || /[\\/]/.test(file.name)) {
    throw new Error(`Drive workbook has an invalid filename: ${file.name}`);
  }
  const endpoint = new URL(`${DRIVE_API_URL}/${encodeURIComponent(file.id)}`);
  endpoint.searchParams.set("alt", "media");
  endpoint.searchParams.set("supportsAllDrives", "true");
  const response = await fetch(endpoint, {
    headers: { authorization: `Bearer ${accessToken}` },
    cache: "no-store"
  });
  if (!response.ok) {
    throw new Error(`Downloading Drive workbook "${file.name}" failed (${response.status}).`);
  }
  await writeFile(path.join(downloadDirectory, file.name), Buffer.from(await response.arrayBuffer()));
}

function runWorkbookBuilder(downloadDirectory) {
  const scriptPath = fileURLToPath(new URL("./build-dashboard-data.ps1", import.meta.url));
  return new Promise((resolve, reject) => {
    const process = spawn("pwsh", [
      "-NoLogo",
      "-NoProfile",
      "-File",
      scriptPath,
      "-WorkbookFolder",
      downloadDirectory
    ], { stdio: "inherit" });
    process.once("error", (error) => reject(new Error(`Could not start PowerShell workbook parser: ${error.message}`)));
    process.once("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`PowerShell workbook parser exited with code ${code}.`));
    });
  });
}

async function main() {
  const rawServiceAccount = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!rawServiceAccount) {
    console.log("Skipping private Drive workbook refresh: GOOGLE_SERVICE_ACCOUNT_JSON is not configured.");
    return;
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

  const accessToken = await getAccessToken(serviceAccount);
  const files = selectMonthWorkbooks(await listFolderFiles(accessToken));
  if (files.length === 0) {
    throw new Error("No 2026 .xlsx workbooks were found in the configured Drive folder.");
  }
  const names = new Set();
  for (const file of files) {
    if (names.has(file.name)) throw new Error(`Drive folder contains duplicate workbook name "${file.name}".`);
    names.add(file.name);
  }

  const downloadDirectory = await mkdtemp(path.join(tmpdir(), "nuvolab-drive-"));
  try {
    await mkdir(downloadDirectory, { recursive: true });
    for (const file of files) await downloadFile(accessToken, file, downloadDirectory);
    await runWorkbookBuilder(downloadDirectory);
    console.log(`Refreshed historical months from ${files.length} Drive workbooks.`);
  } finally {
    await rm(downloadDirectory, { recursive: true, force: true });
  }
}

const currentFile = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (currentFile === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
