var ORDER_SPREADSHEET_ID = "1RmfsH8GCl2JVFIAwu3_zq-fmEhJ-lVRMnKphThlo-Fo";
var ORDER_SHEET_ID = 1261343647;
var ORDER_COLUMN_NUMBERS = [1, 3, 6, 12, 13, 14, 17];

function doGet() {
  var spreadsheet = SpreadsheetApp.openById(ORDER_SPREADSHEET_ID);
  var sheet = spreadsheet.getSheets().filter(function (candidate) {
    return candidate.getSheetId() === ORDER_SHEET_ID;
  })[0];
  if (!sheet) {
    throw new Error("The configured order-status tab was not found.");
  }

  var lastRow = sheet.getLastRow();
  if (lastRow < 1) {
    throw new Error("The configured order-status tab is empty.");
  }

  var valueRanges = ORDER_COLUMN_NUMBERS.map(function (columnNumber) {
    return {
      values: sheet.getRange(1, columnNumber, lastRow, 1).getDisplayValues()
    };
  });
  return ContentService.createTextOutput(JSON.stringify({ valueRanges: valueRanges }))
    .setMimeType(ContentService.MimeType.JSON);
}
