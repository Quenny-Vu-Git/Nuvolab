import { createSheetCsvUrl, recordsFromCsv } from "./sheet-data.mjs";

"use strict";

const PAGE_SIZE = 5;
const LIVE_REFRESH_INTERVAL = 5 * 1000;
const LIVE_MONTH_KEY = "2026-12";
const UPDATE_ALERTS_STORAGE_KEY = "nuvolab-order-update-alerts";
const recordsPerMonth = new Map();
const monthFilter = document.querySelector("#month-filter");
const dashboard = document.querySelector("#dashboard");
const loadingState = document.querySelector("#loading-state");
const loadingMessage = document.querySelector("#loading-message");
const notice = document.querySelector("#notice");
const updateAlertsButton = document.querySelector("#update-alerts-button");
const updateAlertsStatus = document.querySelector("#update-alerts-status");
const ordersBody = document.querySelector("#orders-body");
const tableEmpty = document.querySelector("#table-empty");
const pagination = document.querySelector("#pagination");
const quantityMismatchBody = document.querySelector("#quantity-mismatch-body");
const quantityMismatchEmpty = document.querySelector("#quantity-mismatch-empty");
let outstandingOrders = [];
let currentPage = 0;
let refreshInProgress = false;
let updateAlertsEnabled = false;
let lastRecordsSnapshot = null;
let savedDashboardPayload = null;

function normalizeTask(value) {
  return String(value ?? "").trim().toLowerCase();
}

function monthAfter(monthKey) {
  const match = String(monthKey).match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = new Date(year, month, 1);
  return {
    key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
    label: new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" })
      .format(date)
  };
}

function enrichMovedForwardRecords(records) {
  for (const record of records) {
    if (!isMovedForward(record)) continue;
    const nextMonth = monthAfter(record.monthKey);
    record.movedToMonth = nextMonth?.label ?? "";

    const completion = records
      .filter((candidate) =>
        normalizeTask(candidate.task) === normalizeTask(record.task) &&
        String(candidate.status).trim().toLowerCase() === "completed" &&
        String(candidate.monthKey) > String(record.monthKey)
      )
      .sort((a, b) => String(a.monthKey).localeCompare(String(b.monthKey)))[0];
    record.completedMonth = completion?.monthLabel ?? "";
  }
}

function movedForwardStatusText(record) {
  const sheetStatus = String(record.status ?? "").trim() || "Move it to next month";
  const movedTo = record.movedToMonth ? `Moved to ${record.movedToMonth}` : "";
  return record.completedMonth
    ? `${sheetStatus} · ${movedTo} · Completed in ${record.completedMonth}`
    : movedTo
      ? `${sheetStatus} · ${movedTo}`
      : sheetStatus;
}

function parseDate(value, monthKey) {
  if (!value) return null;
  const text = String(value).trim();
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) return makeDate(Number(match[1]), Number(match[2]), Number(match[3]));

  match = text.match(/^(\d{1,2})[/\.\-](\d{1,2})$/);
  if (match) {
    const year = Number(String(monthKey).slice(0, 4));
    if (!Number.isInteger(year)) return null;
    return makeDate(year, Number(match[2]), Number(match[1]));
  }

  match = text.match(/^(\d{1,2})[/\.\-](\d{1,2})[/\.\-](\d{2,4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  let year = Number(match[3]);
  if (year < 100) year += year < 50 ? 2000 : 1900;
  return makeDate(year, month, day);
}

function makeDate(year, month, day) {
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  date.setHours(0, 0, 0, 0);
  return date;
}

function isCompleted(record) {
  return String(record.status ?? "").trim().toLowerCase() === "completed";
}

function isWaitingForReceivedQty(record) {
  return record.awaitingReceivedQty === true ||
    (isCompleted(record) &&
      String(record.finishedQty ?? "").trim() !== "" &&
      String(record.receivedQty ?? "").trim() === "");
}

function isMovedForward(record) {
  return record.carriedForward === true ||
    String(record.status ?? "").trim().toLowerCase() === "move it to next month";
}

function isOverdue(record) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return !isCompleted(record) && !isMovedForward(record) &&
    record.dueDate instanceof Date && record.dueDate < today;
}

function orderCategory(record) {
  if (isWaitingForReceivedQty(record)) return "waiting";
  if (isCompleted(record)) return "completed";
  if (isMovedForward(record)) return "moved";
  return isOverdue(record) ? "overdue" : "progress";
}

function monthOptions(preferredMonth) {
  const months = [...recordsPerMonth.values()].sort((a, b) => a.order - b.order);
  monthFilter.replaceChildren();
  for (const month of months) monthFilter.add(new Option(month.label, month.key));
  if (months.length) {
    monthFilter.value = months.some((month) => month.key === preferredMonth)
      ? preferredMonth
      : months[months.length - 1].key;
  }
}

function currentMonthRecords() {
  return recordsPerMonth.get(monthFilter.value)?.records ?? [];
}

function renderMetrics(monthRecords) {
  const completed = monthRecords.filter(isCompleted).length;
  const overdue = monthRecords.filter(isOverdue).length;
  const moved = monthRecords.filter(isMovedForward).length;
  const inProgress = monthRecords.length - completed - overdue - moved;
  const completionRate = monthRecords.length ? ((completed / monthRecords.length) * 100).toFixed(1) : "0.0";

  document.querySelector("#metric-total").textContent = monthRecords.length.toLocaleString();
  document.querySelector("#metric-completed").textContent = completed.toLocaleString();
  document.querySelector("#metric-progress").textContent = inProgress.toLocaleString();
  document.querySelector("#metric-overdue").textContent = overdue.toLocaleString();
  document.querySelector("#completion-rate").textContent = `${completionRate}%`;

  document.querySelector("#completed-count").textContent = completed.toLocaleString();
  document.querySelector("#progress-count").textContent = inProgress.toLocaleString();
  document.querySelector("#moved-count").textContent = moved.toLocaleString();
  document.querySelector("#overdue-count").textContent = overdue.toLocaleString();
  const denominator = monthRecords.length || 1;
  document.querySelector("#completed-bar").style.width = `${(completed / denominator) * 100}%`;
  document.querySelector("#progress-bar").style.width = `${(inProgress / denominator) * 100}%`;
  document.querySelector("#moved-bar").style.width = `${(moved / denominator) * 100}%`;
  document.querySelector("#overdue-bar").style.width = `${(overdue / denominator) * 100}%`;
}

function renderOutstanding(monthRecords) {
  outstandingOrders = monthRecords.filter((record) => !isCompleted(record) || isWaitingForReceivedQty(record)).sort((a, b) => {
    const categoryOrder = { overdue: 0, waiting: 1, moved: 2, progress: 3 };
    const categoryDifference = categoryOrder[orderCategory(a)] - categoryOrder[orderCategory(b)];
    const dueA = a.dueDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const dueB = b.dueDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
    return categoryDifference || dueA - dueB || a.task.localeCompare(b.task);
  });

  const pageCount = Math.max(1, Math.ceil(outstandingOrders.length / PAGE_SIZE));
  currentPage = Math.min(currentPage, pageCount - 1);
  const start = currentPage * PAGE_SIZE;
  const pageOrders = outstandingOrders.slice(start, start + PAGE_SIZE);
  ordersBody.replaceChildren();
  tableEmpty.hidden = outstandingOrders.length > 0;
  pagination.hidden = outstandingOrders.length <= PAGE_SIZE;
  document.querySelector("#outstanding-total").textContent = `${outstandingOrders.length.toLocaleString()} ${outstandingOrders.length === 1 ? "order" : "orders"}`;

  for (const record of pageOrders) {
    const row = document.createElement("tr");
    const product = document.createElement("td");
    product.className = "product-cell";
    product.textContent = record.task || "Untitled order";
    const pic = document.createElement("td");
    pic.textContent = record.pic || "-";
    const status = document.createElement("td");
    const badge = document.createElement("span");
    const category = orderCategory(record);
    badge.className = `status-badge status-${category}`;
    badge.textContent = category === "overdue"
      ? "Overdue"
      : category === "waiting"
        ? "Completed - waiting for Received Qty update"
        : category === "moved"
          ? movedForwardStatusText(record)
          : String(record.status ?? "").trim() || "In progress";
    status.append(badge);
    row.append(product, pic, status);
    ordersBody.append(row);
  }

  document.querySelector("#page-summary").textContent = `Showing ${start + 1}-${Math.min(start + PAGE_SIZE, outstandingOrders.length)} of ${outstandingOrders.length}`;
  document.querySelector("#page-number").textContent = `${currentPage + 1} / ${pageCount}`;
  document.querySelector("#previous-page").disabled = currentPage === 0;
  document.querySelector("#next-page").disabled = currentPage >= pageCount - 1;
}

function displayQuantity(value) {
  return String(value ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean).join(" + ") || "-";
}

function renderQuantityMismatches(monthRecords) {
  const mismatches = monthRecords.filter((record) => record.quantityComparable && record.quantityMismatch);
  const hasQuantityData = monthRecords.some((record) => record.orderQty || record.finishedQty || record.receivedQty);
  quantityMismatchBody.replaceChildren();
  quantityMismatchEmpty.hidden = mismatches.length > 0;
  quantityMismatchEmpty.textContent = hasQuantityData
    ? "No comparable quantity mismatches found. Orders missing any quantity are skipped."
    : "Quantity data is not available for this month.";
  document.querySelector("#quantity-mismatch-total").textContent = `${mismatches.length} ${mismatches.length === 1 ? "order" : "orders"}`;

  for (const record of mismatches) {
    const row = document.createElement("tr");
    const product = document.createElement("td");
    product.className = "product-cell";
    product.textContent = record.task || "Untitled order";
    row.append(product);

    for (const value of [record.orderQty, record.finishedQty, record.receivedQty]) {
      const cell = document.createElement("td");
      cell.textContent = displayQuantity(value);
      if (value) cell.title = String(value).trim();
      row.append(cell);
    }

    quantityMismatchBody.append(row);
  }
}

function render() {
  const monthRecords = currentMonthRecords();
  renderMetrics(monthRecords);
  renderOutstanding(monthRecords);
  renderQuantityMismatches(monthRecords);
}

function snapshotRecords(records) {
  return JSON.stringify([...records].sort((a, b) => String(a.id).localeCompare(String(b.id))));
}

function showOrderUpdateNotification() {
  if (!updateAlertsEnabled || Notification.permission !== "granted") return;
  try {
    const notification = new Notification("Nuvolab order dashboard updated", {
      body: "Order data has changed. Open the dashboard to review the latest updates."
    });
    notification.addEventListener("click", () => {
      window.focus();
      notification.close();
    });
  } catch (error) {
    updateAlertsEnabled = false;
    updateAlertsButton.textContent = "Enable update alerts";
    updateAlertsStatus.textContent = `Could not show the update alert. ${error.message}`;
  }
}

function initializeUpdateAlerts() {
  if (!("Notification" in window)) {
    updateAlertsButton.disabled = true;
    updateAlertsStatus.textContent = "This browser does not support desktop notifications.";
    return;
  }

  try {
    updateAlertsEnabled = Notification.permission === "granted" &&
      localStorage.getItem(UPDATE_ALERTS_STORAGE_KEY) === "enabled";
  } catch (error) {
    updateAlertsStatus.textContent = `Could not load the update alert preference. ${error.message}`;
  }

  if (updateAlertsEnabled) {
    updateAlertsButton.textContent = "Disable update alerts";
    updateAlertsStatus.textContent = "Update alerts are on while this dashboard is open.";
  }
}

async function loadDashboardData() {
  if (refreshInProgress) return;
  refreshInProgress = true;
  try {
    if (!savedDashboardPayload) {
      const response = await fetch(`./data/orders.json?refresh=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`Saved data request failed (${response.status})`);
      savedDashboardPayload = await response.json();
      if (!Array.isArray(savedDashboardPayload.records) || savedDashboardPayload.records.length === 0) {
        throw new Error("No saved order records were found.");
      }
    }

    let payload;
    let sheetError = null;
    try {
      const response = await fetch(createSheetCsvUrl(), {
        headers: { accept: "text/csv" },
        cache: "no-store"
      });
      if (!response.ok) throw new Error(`Google Sheets request failed (${response.status})`);
      const liveRecords = recordsFromCsv(await response.text());
      payload = {
        ...savedDashboardPayload,
        records: savedDashboardPayload.records
          .filter((record) => record.monthKey !== LIVE_MONTH_KEY)
          .concat(liveRecords),
        generatedAt: new Date().toISOString()
      };
    } catch (error) {
      if (lastRecordsSnapshot !== null) throw error;
      payload = savedDashboardPayload;
      sheetError = error;
    }

    const currentSnapshot = snapshotRecords(payload.records);
    const hasOrderUpdates = lastRecordsSnapshot !== null && currentSnapshot !== lastRecordsSnapshot;

    const selectedMonth = monthFilter.value;
    const refreshedMonths = new Map();
    const parsedRecords = [];
    for (const item of payload.records) {
      const record = { ...item, dueDate: parseDate(item.dueDate, item.monthKey) };
      parsedRecords.push(record);
      const month = refreshedMonths.get(item.monthKey) ?? {
        key: item.monthKey,
        label: item.monthLabel,
        order: Number(item.monthOrder),
        records: []
      };
      month.records.push(record);
      refreshedMonths.set(item.monthKey, month);
    }
    enrichMovedForwardRecords(parsedRecords);

    recordsPerMonth.clear();
    for (const [monthKey, month] of refreshedMonths) recordsPerMonth.set(monthKey, month);
    lastRecordsSnapshot = currentSnapshot;
    monthOptions(selectedMonth);
    document.querySelector("#source-summary").textContent = `${payload.sourceFiles} monthly data sources · ${payload.records.length.toLocaleString()} orders`;
    if (payload.generatedAt) {
      const updated = new Date(payload.generatedAt);
      if (!Number.isNaN(updated.getTime())) {
        document.querySelector("#data-updated").textContent = `Data last synced ${new Intl.DateTimeFormat("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit"
        }).format(updated)}`;
      }
    }
    loadingState.hidden = true;
    dashboard.hidden = false;
    if (sheetError) {
      notice.textContent = `Live Google Sheets refresh failed. Showing saved data. ${sheetError.message}`;
      notice.hidden = false;
      notice.classList.add("is-error");
    } else {
      notice.hidden = true;
      notice.classList.remove("is-error");
    }
    render();
    if (hasOrderUpdates) showOrderUpdateNotification();
  } catch (error) {
    if (dashboard.hidden) {
      loadingMessage.textContent = "Dashboard data is not available right now.";
      notice.textContent = `${error.message} Please try again later.`;
    } else {
      notice.textContent = `Could not refresh data. Showing the last synced data. ${error.message}`;
    }
    notice.hidden = false;
    notice.classList.add("is-error");
  } finally {
    refreshInProgress = false;
  }
}

monthFilter.addEventListener("change", () => {
  currentPage = 0;
  render();
});
document.querySelector("#previous-page").addEventListener("click", () => {
  currentPage = Math.max(0, currentPage - 1);
  render();
});
document.querySelector("#next-page").addEventListener("click", () => {
  currentPage += 1;
  render();
});

updateAlertsButton.addEventListener("click", async () => {
  if (!("Notification" in window)) {
    updateAlertsStatus.textContent = "This browser does not support desktop notifications.";
    return;
  }

  if (updateAlertsEnabled) {
    updateAlertsEnabled = false;
    updateAlertsButton.textContent = "Enable update alerts";
    try {
      localStorage.removeItem(UPDATE_ALERTS_STORAGE_KEY);
      updateAlertsStatus.textContent = "Update alerts are off.";
    } catch (error) {
      updateAlertsStatus.textContent = `Update alerts are off for this page. Could not save the preference. ${error.message}`;
    }
    return;
  }

  try {
    const permission = Notification.permission === "granted"
      ? "granted"
      : await Notification.requestPermission();
    if (permission !== "granted") {
      updateAlertsStatus.textContent = permission === "denied"
        ? "Notifications are blocked in your browser settings."
        : "Notification permission was not granted.";
      return;
    }

    updateAlertsEnabled = true;
    updateAlertsButton.textContent = "Disable update alerts";
    try {
      localStorage.setItem(UPDATE_ALERTS_STORAGE_KEY, "enabled");
      updateAlertsStatus.textContent = "Update alerts are on while this dashboard is open.";
    } catch (error) {
      updateAlertsStatus.textContent = `Update alerts are on for this page. Could not save the preference. ${error.message}`;
    }
  } catch (error) {
    updateAlertsStatus.textContent = `Could not enable update alerts. ${error.message}`;
  }
});

initializeUpdateAlerts();
loadDashboardData();
window.setInterval(() => {
  loadDashboardData();
}, LIVE_REFRESH_INTERVAL);