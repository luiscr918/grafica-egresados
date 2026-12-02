param([Parameter(Mandatory = $true)][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $OutputDirectory -PathType Container)) { throw 'El directorio de salida debe existir.' }
$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false
try {
    foreach ($month in @('agosto', 'septiembre', 'noviembre', '17-clases')) {
        $path = Join-Path $OutputDirectory "clases-$month.xlsx"
        $book = $excel.Workbooks.Open($path, 0, $true)
        try {
            $sheet = $book.Worksheets.Item(1)
            $count = if ($month -eq '17-clases') { 17 } else { 3 }
            $totalRow = [int]([Math]::Ceiling($count / 16.0) * 55 - 18)
            $expected = switch ($month) { 'agosto' { 264 } 'septiembre' { 357 } 'noviembre' { 314 } '17-clases' { 1807 } }
            $actual = [Math]::Round([double]$sheet.Cells.Item($totalRow, 6).Value2 * 1440)
            if ($actual -ne $expected) { throw "Total incorrecto en ${month}: $actual" }
            if ($sheet.Hyperlinks.Count -ne $count) { throw "Cantidad de enlaces incorrecta: $month" }
            if ($sheet.Cells.Item($totalRow, 6).Text -notmatch 'h') { throw 'No se muestra el formato de duración.' }
            $sheet.ExportAsFixedFormat(0, (Join-Path $OutputDirectory "clases-$month-desde-excel.pdf"))
            "Excel real: $month | total: $($sheet.Cells.Item($totalRow, 6).Text) | enlaces: $($sheet.Hyperlinks.Count) | área: $($sheet.PageSetup.PrintArea)"
        } finally { $book.Close($false); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($book) }
    }
} finally {
    $excel.Quit()
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($excel)
}
