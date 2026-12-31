# Nuvolab Order Desk

A static, GitHub Pages-ready dashboard for monthly Nuvolab order-status data.

## Use

Open the published GitHub Pages site. It loads the dashboard data automatically from `data/orders.json` and defaults to the latest month. No file selection is needed.

The public JSON contains only the product/task, order quantity, finished quantity, received quantity, PIC, status, due date, and month fields used by this dashboard. It does not include full workbook contents, shipment notes, or batch numbers. Anyone who can access the public site can read these included fields.

## Order update alerts

Select **Enable update alerts** and allow notifications in the browser. While the dashboard is open, it checks for order data changes every 5 minutes and shows a browser notification when it detects an update. The first load establishes a baseline and does not trigger an alert. Notifications require a browser that supports them and permission to show desktop notifications; the dashboard must remain open.

## Reading the numbers

- Counts are source rows, not unique orders. An order carried forward between months can appear more than once.
- Orders with status `Completed`, a filled `Finished Qty`, and an empty `Received Qty` remain in Outstanding Orders as `Completed - waiting for Received Qty update`. They still count as completed in the monthly metrics.
- Orders with the status `Move it to next month` keep that exact status text in the dashboard and also show the calculated target month and completion month when available. They remain one row in their source month and are not counted as overdue.
- For carried-forward orders, the dashboard calculates the target month as the month immediately after the source month. If the same task appears as `Completed` in a later month, the status also shows the completion month.
- `Overdue` means a non-completed order has a due date before the visitor's local date. Rows with an unreadable or missing due date remain in `In progress`.
- Historical workbook months are read from the leading `MM.2026` in each filename. December 2026 is read from the linked December workbook's selected worksheet.

## Automatic December refresh

The `Refresh Nuvolab Order Dashboard` GitHub Actions workflow reads the linked December 2026 Google Sheet through a read-only Apps Script endpoint every 5 minutes (UTC) and deploys the dashboard. It locates the worksheet by its stable tab ID, so renaming the tab does not break sync. The endpoint returns only the `Task`, `Order QTY`, `Status`, `PIC Control`, `Due date`, `Finished Qty`, and `Received Qty (KL team Update)` columns. The header row is not counted as an order; all data rows are included. Other months remain in the checked-in dashboard data.

An open dashboard also checks for newly deployed data every 5 minutes and shows the last sync time.

The Quantity Mismatches table lists orders where any of those three quantity values differ. Rows are skipped if a quantity is blank or cannot be parsed; multiple numeric entries on separate Received Qty lines are added together for comparison. The table shows the original quantity text and does not convert units.

Set up the filtered endpoint:

1. Keep the spreadsheet's general access **Restricted** and make sure the Apps Script owner has **Viewer** access.
2. Create an Apps Script project and copy [`apps-script/Code.gs`](./apps-script/Code.gs) into it. Run `doGet` once in the Apps Script editor and authorize the requested read access.
3. Deploy the project as a **Web app**, choose **Execute as me**, and allow **Anyone** to access it. The public endpoint returns only the seven dashboard fields; it does not return shipment details, batch numbers, or expiry data.
4. In the GitHub repository, open **Settings > Secrets and variables > Actions > Variables** and add `ORDER_STATUS_API_URL` with the deployed web-app URL ending in `/exec`. This URL is not a credential and does not belong in Secrets.
5. In **Settings > Pages**, set the build and deployment source to **GitHub Actions**. Run **Actions > Refresh Nuvolab Order Dashboard > Run workflow** once to verify the connection. Later runs happen every 5 minutes; pushes to the dashboard files also refresh and deploy it.

The dashboard is public, so the seven selected fields are public when deployed. Do not include information that should remain confidential. If your Google Workspace policy does not allow an Apps Script web app accessible to anyone, use the service-account secret approach instead.

For a local workbook-only rebuild, the legacy `scripts/build-dashboard-data.ps1` script can still regenerate `data/orders.json` from the `.xlsx` files. It does not connect to Google Sheets.

## Publish with GitHub Pages

The automated workflow publishes the root `index.html` and dashboard assets through GitHub Pages.

The `.gitignore` excludes Excel workbooks. The dashboard JSON and rendered dashboard are public; only include fields approved for public viewing.