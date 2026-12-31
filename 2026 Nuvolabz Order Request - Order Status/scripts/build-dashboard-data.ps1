param(
  [string]$WorkbookFolder
)

Add-Type -AssemblyName System.IO.Compression.FileSystem

$dataFolder = Join-Path $PSScriptRoot "..\data"
$workbookFolder = if ([string]::IsNullOrWhiteSpace($WorkbookFolder)) {
  Split-Path -Parent $PSScriptRoot
} else {
  $WorkbookFolder
}
$workbooks = Get-ChildItem -LiteralPath $workbookFolder -Filter "*.xlsx" | Sort-Object Name
if ($workbooks.Count -eq 0) {
  throw "No .xlsx workbooks found in $workbookFolder"
}

$records = [System.Collections.Generic.List[object]]::new()
$culture = [Globalization.CultureInfo]::InvariantCulture
$dateStyles = @("d/M/yyyy", "d/M/yy", "d.M.yyyy", "d.M.yy", "d-M-yyyy", "d-M-yy", "yyyy-MM-dd")

function Get-CellValue($Cell, $SharedStrings, $NamespaceManager) {
  if ($Cell.GetAttribute("t") -eq "inlineStr") {
    return (($Cell.SelectNodes(".//x:t", $NamespaceManager) | ForEach-Object { $_.InnerText }) -join "")
  }

  $valueNode = $Cell.SelectSingleNode("./x:v", $NamespaceManager)
  if (-not $valueNode) { return "" }
  $value = $valueNode.InnerText
  if ($Cell.GetAttribute("t") -eq "s") { return $SharedStrings[[int]$value] }
  return $value
}

function Convert-WorkbookDate($Value, $Culture, $DateStyles) {
  if ([string]::IsNullOrWhiteSpace($Value)) { return "" }
  $number = 0.0
  if ([double]::TryParse($Value, [Globalization.NumberStyles]::Float, $Culture, [ref]$number) -and $number -ge 20000 -and $number -lt 100000) {
    return [DateTime]::FromOADate($number).ToString("yyyy-MM-dd", $Culture)
  }
  $date = [DateTime]::MinValue
  if ([DateTime]::TryParseExact($Value.Trim(), $DateStyles, $Culture, [Globalization.DateTimeStyles]::None, [ref]$date)) {
    return $date.ToString("yyyy-MM-dd", $Culture)
  }
  return $Value.Trim()
}

foreach ($workbookFile in $workbooks) {
  $monthMatch = [regex]::Match($workbookFile.Name, "^(0?[1-9]|1[0-2])\.2026", "IgnoreCase")
  if (-not $monthMatch.Success) { continue }
  $monthNumber = [int]$monthMatch.Groups[1].Value
  $monthKey = "2026-{0:D2}" -f $monthNumber
  $monthLabel = ([DateTime]::new(2026, $monthNumber, 1)).ToString("MMM yyyy", $culture)
  $zip = [System.IO.Compression.ZipFile]::OpenRead($workbookFile.FullName)

  try {
    $sharedStrings = [System.Collections.Generic.List[string]]::new()
    $sharedEntry = $zip.GetEntry("xl/sharedStrings.xml")
    if ($sharedEntry) {
      $reader = [IO.StreamReader]::new($sharedEntry.Open())
      try { [xml]$sharedXml = $reader.ReadToEnd() } finally { $reader.Dispose() }
      $sharedNamespace = [Xml.XmlNamespaceManager]::new($sharedXml.NameTable)
      $sharedNamespace.AddNamespace("x", "http://schemas.openxmlformats.org/spreadsheetml/2006/main")
      foreach ($item in $sharedXml.SelectNodes("//x:si", $sharedNamespace)) {
        $sharedStrings.Add((($item.SelectNodes(".//x:t", $sharedNamespace) | ForEach-Object { $_.InnerText }) -join ""))
      }
    }

    $sheetEntry = $zip.GetEntry("xl/worksheets/sheet1.xml")
    if (-not $sheetEntry) { continue }
    $reader = [IO.StreamReader]::new($sheetEntry.Open())
    try { [xml]$sheetXml = $reader.ReadToEnd() } finally { $reader.Dispose() }
    $namespace = [Xml.XmlNamespaceManager]::new($sheetXml.NameTable)
    $namespace.AddNamespace("x", "http://schemas.openxmlformats.org/spreadsheetml/2006/main")
    $rows = @($sheetXml.SelectNodes("//x:sheetData/x:row", $namespace))

    foreach ($row in ($rows | Select-Object -Skip 1)) {
      $values = @{}
      foreach ($cell in $row.SelectNodes("./x:c", $namespace)) {
        $reference = [regex]::Match($cell.GetAttribute("r"), "^[A-Z]+", "IgnoreCase").Value.ToUpperInvariant()
        $column = 0
        foreach ($character in $reference.ToCharArray()) {
          $column = ($column * 26) + ([int]$character - [int][char]"A" + 1)
        }
        $values[$column - 1] = Get-CellValue $cell $sharedStrings $namespace
      }

      $task = [string]$values[0]
      $status = [string]$values[5]
      if ([string]::IsNullOrWhiteSpace($task) -and [string]::IsNullOrWhiteSpace($status)) { continue }

      $records.Add([ordered]@{
        id = "$($workbookFile.Name)-$($row.GetAttribute('r'))"
        task = if ([string]::IsNullOrWhiteSpace($task)) { "Untitled row" } else { $task.Trim() }
        status = if ([string]::IsNullOrWhiteSpace($status)) { "Unspecified" } else { $status.Trim() }
        dueDate = Convert-WorkbookDate ([string]$values[12]) $culture $dateStyles
        pic = ([string]$values[11]).Trim()
        monthKey = $monthKey
        monthLabel = $monthLabel
        monthOrder = $monthNumber
      })
    }
  } finally {
    $zip.Dispose()
  }
}

if (-not (Test-Path -LiteralPath $dataFolder)) {
  New-Item -ItemType Directory -Path $dataFolder | Out-Null
}

$payload = [ordered]@{
  generatedAt = [DateTime]::UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ", $culture)
  sourceFiles = $workbooks.Count
  records = $records
}
$json = ConvertTo-Json -InputObject $payload -Depth 6
[IO.File]::WriteAllText((Join-Path $dataFolder "orders.json"), $json, [Text.UTF8Encoding]::new($false))
Write-Output "Generated dashboard data: $($records.Count) rows from $($workbooks.Count) workbooks."