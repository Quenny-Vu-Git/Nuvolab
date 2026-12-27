"use strict";

const PAGE_SIZE = 15;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fields = {
  task: 0,
  orderQty: 2,
  orderDate: 3,
  status: 5,
  planQty: 8,
  dueDate: 12,
  finishedQty: 13,
  controller: 10,
  pic: 11,
  batch: 18
};

const fileInput = document.querySelector("#file-input");
const importButton = document.querySelector("#import-button");
const emptyImportButton = document.querySelector("#empty-import-button");
const emptyState = document.querySelector("#empty-state");
const dashboard = document.querySelector("#dashboard");
const notice = document.querySelector("#notice");
const monthFilter = document.querySelector("#month-filter");
const statusFilter = document.querySelector("#status-filter");
const searchFilter = document.querySelector("#search-filter");
const overdueFilter = document.querySelector("#overdue-filter");
const exportButton = document.querySelector("#export-button");
const ordersBody = document.querySelector("#orders-body");
const tableEmpty = document.querySelector("#table-empty");
const previousPage = document.querySelector("#previous-page");
const nextPage = document.querySelector("#next-page");
let records = [];
let page = 0;
let filteredRecords = [];

function displayValue(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toLocaleDateString("en-GB");
  return String(value).trim();
}

function parseDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  if (typeof value === "number" && value > 0 && value < 100000 && window.XLSX?.SSF) {
    const parts = XLSX.SSF.parse_date_code(value);
    if (parts?.y && parts?.m && parts?.d) return new Date(parts.y, parts.m - 1, parts.d);
  }

  const text = displayValue(value).replace(/\s+/g, " ");
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) return validDate(Number(match[1]), Number(match[2]), Number(match[3]));

  match = text.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/);
  if (match) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    let year = Number(match[3]);
    if (year < 100) year += year < 50 ? 2000 : 1900;
    return validDate(year, month, day);
  }
  return null;
}

function validDate(year, month, day) {
  const result = new Date(year, month - 1, day);
  if (result.getFullYear() !== year || result.getMonth() !== month - 1 || result.getDate() !== day) return null;
  return result;
}

function workbookMonth(fileName) {
  const match = fileName.match(/^(0?[1-9]|1[0-2])\.2026/i);
  if (!match) return { key: fileName, label: fileName.replace(/\.xlsx?$/i, ""), order: 999 };
  const month = Number(match[1]);
  return { key: `2026-${String(month).padStart(2, "0")}`, label: `${MONTHS[month - 1]} 2026`, order: month };
}

function rowValue(row, field) {
  return displayValue(row[fields[field]]);
}

function createRecords(rows, file) {
  const month = workbookMonth(file.name);
  return rows.slice(1).filter((row) => row && (rowValue(row, "task") || rowValue(row, "status"))).map((row, index) => ({
    id: `${file.name}-${index}`,
    task: rowValue(row, "task") || "Untitled row",
    orderQty: rowValue(row, "orderQty"),
    finishedQty: rowValue(row, "finishedQty"),
    orderDate: parseDate(row[fields.orderDate]),
    dueDate: parseDate(row[fields.dueDate]),
    status: rowValue(row, "status") || "Unspecified",
    controller: rowValue(row, "controller"),
    pic: rowValue(row, "pic"),
    batch: rowValue(row, "batch"),
    fileName: file.name,
    monthKey: month.key,
    monthLabel: month.label,
    monthOrder: month.order
  }));
}

function isCompleted(record) {
  return record.status.trim().toLowerCase() === "completed";
}

function isOverdue(record) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return !isCompleted(record) && record.dueDate instanceof Date && record.dueDate < today;
}

function formatDate(date) {
  return date instanceof Date ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "2-digit" }).format(date) : "—";
}

function statusClass(status) {
  const normalized = status.trim().toLowerCase();
  if (normalized === "completed") return "is-completed";
  if (normalized.includes("move")) return "is-moved";
  if (normalized.includes("check")) return "is-checking";
  if (normalized.includes("not started")) return "is-not-started";
  return "";
}

function monthOptions() {
  const months = [...new Map(records.map((record) => [record.monthKey, record])).values()]
    .sort((a, b) => a.monthOrder - b.monthOrder || a.monthLabel.localeCompare(b.monthLabel));
  monthFilter.replaceChildren(new Option("All months", "all"));
  for (const month of months) monthFilter.add(new Option(month.monthLabel, month.monthKey));

  const statuses = [...new Set(records.map((record) => record.status))].sort((a, b) => a.localeCompare(b));
  statusFilter.replaceChildren(new Option("All statuses", "all"));
  for (const status of statuses) statusFilter.add(new Option(status, status));
}

function getVisibleRecords() {
  const month = monthFilter.value;
  const status = statusFilter.value;
  const query = searchFilter.value.trim().toLocaleLowerCase();
  return records.filter((record) => {
    if (month !== "all" && record.monthKey !== month) return false;
    if (status !== "all" && record.status !== status) return false;
    if (overdueFilter.checked && !isOverdue(record)) return false;
    if (query && ![record.task, record.status, record.batch, record.controller, record.pic, record.fileName].join(" ").toLocaleLowerCase().includes(query)) return false;
    return true;
  }).sort((a, b) => {
    const dateA = a.dueDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const dateB = b.dueDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
    return dateA - dateB || a.task.localeCompare(b.task);
  });
}

function renderMetrics(visible) {
  const completed = visible.filter(isCompleted).length;
  const overdue = visible.filter(isOverdue).length;
  const open = visible.length - completed;
  const rate = visible.length ? Math.round((completed / visible.length) * 100) : 0;
  document.querySelector("#metric-total").textContent = visible.length.toLocaleString();
  document.querySelector("#metric-open").textContent = open.toLocaleString();
  document.querySelector("#metric-completed").textContent = completed.toLocaleString();
  document.querySelector("#metric-overdue").textContent = overdue.toLocaleString();
  document.querySelector("#completion-rate").textContent = `${rate}%`;
}

function renderMonthChart(visible) {
  const chart = document.querySelector("#month-chart");
  const months = [...new Map(visible.map((record) => [record.monthKey, record])).values()]
    .sort((a, b) => a.monthOrder - b.monthOrder || a.monthLabel.localeCompare(b.monthLabel));
  const counts = months.map((month) => visible.filter((record) => record.monthKey === month.monthKey).length);
  const max = Math.max(1, ...counts);
  const latestMonthOrder = Math.max(0, ...months.map((month) => month.monthOrder).filter((order) => order < 999));
  chart.replaceChildren();
  if (!months.length) {
    chart.innerHTML = '<span class="chart-empty">No rows to chart</span>';
    return;
  }
  months.forEach((month, index) => {
    const wrap = document.createElement("div");
    wrap.className = "month-bar-wrap";
    const value = document.createElement("span");
    value.className = "month-value";
    value.textContent = counts[index].toLocaleString();
    const bar = document.createElement("span");
    bar.className = `month-bar${month.monthOrder === latestMonthOrder && latestMonthOrder > 0 ? " current" : ""}`;
    bar.style.height = `${Math.max(3, (counts[index] / max) * 100)}%`;
    const label = document.createElement("span");
    label.className = "month-label";
    label.textContent = month.monthLabel.replace(" 2026", "");
    wrap.append(value, bar, label);
    chart.append(wrap);
  });
}

function renderStatusChart(visible) {
  const chart = document.querySelector("#status-chart");
  const counts = new Map();
  for (const record of visible) counts.set(record.status, (counts.get(record.status) || 0) + 1);
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const max = Math.max(1, ...sorted.map((entry) => entry[1]));
  document.querySelector("#status-total").textContent = `${visible.length.toLocaleString()} ROWS`;
  chart.replaceChildren();
  if (!sorted.length) {
    chart.innerHTML = '<span class="chart-empty">No status data</span>';
    return;
  }
  for (const [status, count] of sorted) {
    const row = document.createElement("div");
    row.className = "status-row";
    const name = document.createElement("span");
    name.className = "status-name";
    name.textContent = status;
    const track = document.createElement("span");
    track.className = "status-track";
    const fill = document.createElement("span");
    fill.className = `status-fill ${statusClass(status)}`;
    fill.style.width = `${(count / max) * 100}%`;
    track.append(fill);
    const value = document.createElement("span");
    value.className = "status-count";
    value.textContent = count.toLocaleString();
    row.append(name, track, value);
    chart.append(row);
  }
}

function addCell(row, value, className = "") {
  const cell = document.createElement("td");
  if (className) cell.className = className;
  cell.textContent = value || "—";
  row.append(cell);
  return cell;
}

function renderTable(visible) {
  filteredRecords = visible;
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  page = Math.min(page, pageCount - 1);
  const start = page * PAGE_SIZE;
  const pageRows = visible.slice(start, start + PAGE_SIZE);
  ordersBody.replaceChildren();
  tableEmpty.hidden = visible.length > 0;

  for (const record of pageRows) {
    const row = document.createElement("tr");
    addCell(row, record.task, "task-cell");
    addCell(row, record.monthLabel, "source-cell");
    const statusCell = addCell(row, record.status);
    const tag = document.createElement("span");
    tag.className = `status-tag ${statusClass(record.status)}`;
    tag.textContent = record.status;
    statusCell.replaceChildren(tag);
    addCell(row, formatDate(record.orderDate), "date-cell");
    const dueCell = addCell(row, formatDate(record.dueDate), `date-cell${isOverdue(record) ? " late-date" : ""}`);
    if (isOverdue(record)) dueCell.title = "Past due and not marked completed";
    addCell(row, [record.orderQty, record.finishedQty].filter(Boolean).join(" / "), "quantity-cell");
    addCell(row, record.controller);
    addCell(row, record.pic);
    ordersBody.append(row);
  }

  document.querySelector("#result-count").textContent = `${visible.length.toLocaleString()} ${visible.length === 1 ? "row" : "rows"}`;
  document.querySelector("#page-summary").textContent = visible.length ? `Showing ${start + 1}-${Math.min(start + PAGE_SIZE, visible.length)} of ${visible.length.toLocaleString()} rows` : "Showing 0 rows";
  document.querySelector("#page-number").textContent = `${page + 1} / ${pageCount}`;
  previousPage.disabled = page === 0;
  nextPage.disabled = page >= pageCount - 1;
}

function render() {
  const visible = getVisibleRecords();
  renderMetrics(visible);
  renderMonthChart(visible);
  renderStatusChart(visible);
  renderTable(visible);
  exportButton.disabled = visible.length === 0;
}

function showNotice(message, isError = false) {
  notice.textContent = message;
  notice.classList.toggle("is-error", isError);
  notice.hidden = !message;
}

async function loadFiles(fileList) {
  const files = [...fileList].filter((file) => /\.xlsx?$/i.test(file.name));
  if (!files.length) {
    showNotice("Choose one or more Excel workbooks (.xlsx or .xls).", true);
    return;
  }
  if (!window.XLSX) {
    showNotice("The Excel reader could not load. Check your internet connection and reload the page.", true);
    return;
  }

  const imported = [];
  const errors = [];
  showNotice(`Reading ${files.length} workbook${files.length === 1 ? "" : "s"} in this browser...`);
  for (const file of files) {
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      const firstSheet = workbook.SheetNames[0];
      if (!firstSheet) throw new Error("No worksheet found");
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheet], { header: 1, raw: true, defval: "", blankrows: false });
      imported.push(...createRecords(rows, file));
    } catch (error) {
      errors.push(`${file.name}: ${error.message}`);
    }
  }

  if (imported.length) {
    records = imported;
    page = 0;
    monthFilter.value = "all";
    statusFilter.value = "all";
    searchFilter.value = "";
    overdueFilter.checked = false;
    monthOptions();
    emptyState.hidden = true;
    dashboard.hidden = false;
    document.querySelector("#source-summary").textContent = `${files.length - errors.length} workbook${files.length - errors.length === 1 ? "" : "s"} · ${records.length.toLocaleString()} rows`;
    render();
    showNotice(errors.length ? `Loaded ${records.length.toLocaleString()} rows. ${errors.join("; ")}` : `Loaded ${records.length.toLocaleString()} rows from ${files.length} workbook${files.length === 1 ? "" : "s"}.` , errors.length > 0);
  } else {
    showNotice(errors.length ? errors.join("; ") : "No order rows were found in the selected workbooks.", true);
  }
}

function csvCell(value) {
  const safe = String(value ?? "").replace(/^[\s\u0000-\u001f]*([=+@]|-)/, "'$1");
  return `"${safe.replace(/"/g, '""')}"`;
}

function exportCsv() {
  const columns = ["Task", "Workbook month", "Source file", "Status", "Order date", "Due date", "Requested quantity", "Finished quantity", "Controller area", "PIC", "Batch no"];
  const lines = [columns.map(csvCell).join(",")];
  for (const record of filteredRecords) {
    lines.push([
      record.task,
      record.monthLabel,
      record.fileName,
      record.status,
      formatDate(record.orderDate),
      formatDate(record.dueDate),
      record.orderQty,
      record.finishedQty,
      record.controller,
      record.pic,
      record.batch
    ].map(csvCell).join(","));
  }
  const blob = new Blob(["\ufeff", lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "nuvolab-order-view.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}

importButton.addEventListener("click", () => fileInput.click());
emptyImportButton.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", (event) => loadFiles(event.target.files));
for (const control of [monthFilter, statusFilter, searchFilter, overdueFilter]) {
  control.addEventListener("input", () => { page = 0; render(); });
  control.addEventListener("change", () => { page = 0; render(); });
}
document.querySelector("#clear-filters").addEventListener("click", () => {
  monthFilter.value = "all";
  statusFilter.value = "all";
  searchFilter.value = "";
  overdueFilter.checked = false;
  page = 0;
  render();
});
previousPage.addEventListener("click", () => { page = Math.max(0, page - 1); render(); });
nextPage.addEventListener("click", () => { page += 1; render(); });
exportButton.addEventListener("click", exportCsv);
document.querySelector("#empty-state").addEventListener("dragover", (event) => event.preventDefault());
document.querySelector("#empty-state").addEventListener("drop", (event) => {
  event.preventDefault();
  loadFiles(event.dataTransfer.files);
});