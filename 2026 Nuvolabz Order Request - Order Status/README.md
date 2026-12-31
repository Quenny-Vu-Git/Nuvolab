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
- Historical workbook months are read from `.xlsx` files in the linked Drive folder when service-account access is configured. December 2026 and January 2027 are read directly from their linked Google Sheets.

## Automatic live-sheet refresh

While a dashboard page is open, it reads the linked December 2026 and January 2027 Google Sheets directly through their CSV query endpoints every 5 seconds. Every 5 minutes (UTC), the `Refresh Nuvolab Order Dashboard` workflow refreshes historical months from `.xlsx` files in the Drive folder, then refreshes both Google Sheets and deploys the saved data. Both update paths use only the dashboard fields. Each sheet query selects `Task`, `Order QTY`, `Status`, `PIC Control`, `Due date`, `Finished Qty`, and `Received Qty (KL team Update)`; worksheets are selected by stable tab IDs. Workbook months are detected from a leading `MM.2026` filename. Other unmodified months are preserved.

The dashboard shows the time of its latest successful direct read from Google Sheets. Five-second polling applies only while a dashboard page is open; each open tab makes up to 24 requests per minute for the two live sheets, and browser scheduling or network latency can delay an individual refresh.

The Quantity Mismatches table lists orders where any of those three quantity values differ. Rows are skipped if a quantity is blank or cannot be parsed; multiple numeric entries on separate Received Qty lines are added together for comparison. The table shows the original quantity text and does not convert units.

To enable private historical workbook sync:

1. Create a Google Cloud service account and enable the Google Drive API for its project.
2. Share the Drive folder with the service account's `client_email` as **Viewer**.
3. In the GitHub repository, open **Settings > Secrets and variables > Actions > Secrets** and add `GOOGLE_SERVICE_ACCOUNT_JSON` with the full service-account JSON key. Never paste the key into chat or commit it.

Until that secret is configured, the workflow skips Drive workbook refresh and keeps the existing saved history; December's direct Google Sheet refresh continues to work. Drive workbook data is read-only. The dashboard itself is public and publishes the selected dashboard fields, not the source workbooks.

In **Settings > Pages**, set the build and deployment source to **GitHub Actions**. Run **Actions > Refresh Nuvolab Order Dashboard > Run workflow** once to verify the connection. Later runs happen every 5 minutes; pushes to the dashboard files also refresh and deploy it.

For a local workbook-only rebuild, the legacy `scripts/build-dashboard-data.ps1` script can still regenerate `data/orders.json` from the `.xlsx` files. It does not connect to Google Sheets.

## Publish with GitHub Pages

The automated workflow publishes the root `index.html` and dashboard assets through GitHub Pages.

The `.gitignore` excludes Excel workbooks. The dashboard JSON and rendered dashboard are public; only include fields approved for public viewing.