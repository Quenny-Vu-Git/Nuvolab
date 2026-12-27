# Nuvolab Order Desk

A static, GitHub Pages-ready dashboard for the monthly Nuvolab order-status workbooks.

## Use

Open the published GitHub Pages site. It loads the dashboard data automatically from `data/orders.json` and defaults to the latest workbook month. No file selection is needed.

The public JSON contains only the product/task, PIC, status, due date, and month fields used by this dashboard. It does not include full workbook contents, shipment notes, or batch numbers. Anyone who can access the public site can read these included fields.

## Reading the numbers

- Counts are workbook rows, not unique orders. An order carried forward between months can appear more than once.
- `Overdue` means a non-completed order has a due date before the visitor's local date. Rows with an unreadable or missing due date remain in `In progress`.
- The workbook month is read from the leading `MM.2026` in each filename.

## Refresh the data

Replace or add the source `.xlsx` files in this folder, then run `scripts/build-dashboard-data.ps1` in PowerShell. Review `data/orders.json`, commit the updated JSON, and push it to GitHub. The dashboard will use the new data after GitHub Pages deploys the commit. The source workbooks remain excluded from Git.

## Publish with GitHub Pages

Create a GitHub repository for this folder, commit the dashboard files, and push the default branch. In the repository, open **Settings > Pages**, choose **Deploy from a branch**, select the default branch and `/ (root)`, and save. GitHub Pages will publish `index.html`.

The `.gitignore` excludes Excel workbooks. Review changes to `data/orders.json` before pushing because that file is public with the Pages site.