# Nuvolab Order Desk

A static, GitHub Pages-ready dashboard for the monthly Nuvolab order-status workbooks.

## Use

Open `index.html` in a modern browser, choose the monthly `.xlsx` files, and use the month, status, search, and past-due filters to explore the rows. The dashboard reads the first worksheet in each selected workbook and offers a CSV export of the current view.

The workbook contents are parsed in the browser tab. They are not uploaded or saved by this app, and refreshing the page clears the imported data. The Excel reader is loaded from jsDelivr, so an internet connection is needed when opening the dashboard.

## Reading the numbers

- Counts are workbook rows, not unique orders. An order carried forward between months can appear more than once.
- Quantities are shown per row instead of summed because the workbooks contain mixed units.
- Past due means an order is not marked `Completed` and its due date is earlier than the current local date. Dates the browser cannot confidently parse are left blank and are not counted as past due.
- The workbook month is read from the leading `MM.2026` in each filename.

## Publish with GitHub Pages

Create a GitHub repository for this folder, commit the dashboard files, and push the default branch. In the repository, open **Settings > Pages**, choose **Deploy from a branch**, select the default branch and `/ (root)`, and save. GitHub Pages will publish `index.html`.

The `.gitignore` excludes Excel workbooks. Review the files selected for commit before pushing, especially if this repository is combined with other data. Do not commit the source workbooks to a public repository.