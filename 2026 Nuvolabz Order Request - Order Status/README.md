# Nuvolab Order Desk

A static, GitHub Pages-ready dashboard for monthly Nuvolab order-status data.

## Use

Open the published GitHub Pages site. It loads the dashboard data automatically from `data/orders.json` and defaults to the latest month. No file selection is needed.

The public JSON contains only the product/task, order quantity, finished quantity, received quantity, PIC, status, due date, and month fields used by this dashboard. It does not include full workbook contents, shipment notes, or batch numbers. Anyone who can access the public site can read these included fields.

## Order update alerts

Select **Enable update alerts** and allow notifications in the browser. While the dashboard is open, it checks the Google Sheet every 5 seconds and shows a browser notification when it detects an order change. The first load establishes a baseline and does not trigger an alert. Notifications require a browser that supports them and permission to show desktop notifications; the dashboard must remain open.

## Reading the numbers

- Counts are source rows, not unique orders. An order carried forward between months can appear more than once.
- The `Orders Moved to Next Month` table only lists rows with status `Move it to next month`. Completed orders waiting for a `Received Qty` update still count as completed in the monthly metrics but do not appear in that table.
- Orders with the status `Move it to next month` keep that exact status text in the dashboard and also show the calculated target month and completion month when available. They remain one row in their source month and are not counted as overdue.
- For carried-forward orders, the dashboard calculates the target month as the month immediately after the source month. If the same task appears as `Completed` in a later month, the status also shows the completion month.
- `Overdue` means a non-completed order has a due date before the visitor's local date. Rows with an unreadable or missing due date remain in `In progress`.
- Historical workbook months are read from the leading `MM.2026` in each filename. December 2026 is read from the linked December workbook's selected worksheet.

## Automatic December refresh

While a dashboard page is open, it reads the linked December 2026 Google Sheet directly through its CSV query endpoint every 5 seconds. The `Refresh Nuvolab Order Dashboard` GitHub Actions workflow also fetches the same source every 5 minutes (UTC) as the saved-data fallback. Both locate the worksheet by its stable tab ID, so renaming the tab does not break sync. The query selects only the `Task`, `Order QTY`, `Status`, `PIC Control`, `Due date`, `Finished Qty`, and `Received Qty (KL team Update)` columns. The header row is not counted as an order; all data rows are included. Other months remain in the saved dashboard data.

The dashboard shows the time of its latest successful direct read from Google Sheets. Five-second polling applies only while a dashboard page is open; each open tab makes up to 12 requests per minute, and browser scheduling or network latency can delay an individual refresh.

The Quantity Mismatches table lists orders where any of those three quantity values differ. Rows are skipped if a quantity is blank or cannot be parsed; multiple numeric entries on separate Received Qty lines are added together for comparison. The table shows the original quantity text and does not convert units.

No Apps Script deployment, service-account key, or GitHub Actions variable is required. The source spreadsheet must be readable without signing in for the scheduled workflow to fetch its CSV. The query and dashboard use only the seven selected fields, but a public CSV query does not make other columns in the source spreadsheet private. Do not use this method if the spreadsheet contains information that should remain confidential; use a filtered Apps Script endpoint or a service account instead.

In **Settings > Pages**, set the build and deployment source to **GitHub Actions**. Run **Actions > Refresh Nuvolab Order Dashboard > Run workflow** once to verify the connection. Later runs happen every 5 minutes; pushes to the dashboard files also refresh and deploy it.

For a local workbook-only rebuild, the legacy `scripts/build-dashboard-data.ps1` script can still regenerate `data/orders.json` from the `.xlsx` files. It does not connect to Google Sheets.

## Publish with GitHub Pages

The automated workflow publishes the root `index.html` and dashboard assets through GitHub Pages.

The `.gitignore` excludes Excel workbooks. The dashboard JSON and rendered dashboard are public; only include fields approved for public viewing.