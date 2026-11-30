# SQL bridge for Al-Ameen via the SQL client built into Windows (System.Data.SqlClient).
# Supports Named Pipes like Al-Ameen itself, so no SQL Server settings need to change.
# Same bridge as the dashboard project, which worked on the real server.
# Protocol: one JSON request per line on stdin -> one JSON reply per line on stdout.
$ErrorActionPreference = 'Stop'
$inv = [Globalization.CultureInfo]::InvariantCulture
$utf8 = New-Object System.Text.UTF8Encoding $false
$stdin = New-Object System.IO.StreamReader ([Console]::OpenStandardInput()), $utf8
$stdout = [Console]::OpenStandardOutput()
$ctrl = [char[]](0..31)

function Write-Line([string]$text) {
  $bytes = $utf8.GetBytes($text + "`n")
  $stdout.Write($bytes, 0, $bytes.Length)
  $stdout.Flush()
}

function J($v) {
  if ($null -eq $v -or $v -is [DBNull]) { return 'null' }
  $s = ([string]$v).Replace('\', '\\').Replace('"', '\"')
  $s = [regex]::Replace($s, '[\x00-\x1f]', { param($m) '\u' + ([int][char]$m.Value).ToString('x4') })
  return '"' + $s + '"'
}

function Read-Rows($reader) {
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.Append('[')
  $n = $reader.FieldCount
  $names = New-Object string[] $n
  $kind = New-Object int[] $n      # 0 text | 1 number | 2 date | 3 bool | 4 binary
  for ($i = 0; $i -lt $n; $i++) {
    $names[$i] = (J $reader.GetName($i)) + ':'
    $t = $reader.GetFieldType($i)
    if ($t -eq [datetime]) { $kind[$i] = 2 }
    elseif ($t -eq [bool]) { $kind[$i] = 3 }
    elseif ($t -eq [byte[]]) { $kind[$i] = 4 }
    elseif ($t -eq [int32] -or $t -eq [int64] -or $t -eq [int16] -or $t -eq [byte] -or $t -eq [decimal] -or $t -eq [double] -or $t -eq [single]) { $kind[$i] = 1 }
    else { $kind[$i] = 0 }
  }
  $first = $true
  while ($reader.Read()) {
    if (-not $first) { [void]$sb.Append(',') }
    $first = $false
    [void]$sb.Append('{')
    for ($i = 0; $i -lt $n; $i++) {
      if ($i -gt 0) { [void]$sb.Append(',') }
      [void]$sb.Append($names[$i])
      if ($reader.IsDBNull($i)) { [void]$sb.Append('null'); continue }
      $k = $kind[$i]
      if ($k -eq 0) {
        $s = ([string]$reader.GetValue($i)).Replace('\', '\\').Replace('"', '\"')
        if ($s.IndexOfAny($ctrl) -ge 0) { $s = [regex]::Replace($s, '[\x00-\x1f]', { param($m) '\u' + ([int][char]$m.Value).ToString('x4') }) }
        [void]$sb.Append('"').Append($s).Append('"')
      }
      elseif ($k -eq 1) { [void]$sb.Append(([double]$reader.GetValue($i)).ToString('R', $inv)) }
      elseif ($k -eq 2) { [void]$sb.Append('"').Append($reader.GetDateTime($i).ToString('yyyy-MM-ddTHH:mm:ss', $inv)).Append('"') }
      elseif ($k -eq 3) { if ($reader.GetBoolean($i)) { [void]$sb.Append('true') } else { [void]$sb.Append('false') } }
      else { [void]$sb.Append('null') }
    }
    [void]$sb.Append('}')
  }
  $reader.Close()
  [void]$sb.Append(']')
  return $sb.ToString()
}

$conn = New-Object System.Data.SqlClient.SqlConnection $env:AMEEN_CONN

while ($true) {
  $line = $stdin.ReadLine()
  if ($null -eq $line) { break }
  if ($line.Trim() -eq '') { continue }
  $id = 0
  try {
    $req = $line | ConvertFrom-Json
    $id = [int]$req.id
    if ($conn.State -ne [System.Data.ConnectionState]::Open) {
      if ($conn.State -ne [System.Data.ConnectionState]::Closed) { $conn.Close() }
      $conn.Open()
    }
    $cmd = $conn.CreateCommand()
    $cmd.CommandText = $req.sql
    $cmd.CommandTimeout = [int]$req.timeout
    foreach ($p in @($req.params)) {
      if ($null -eq $p) { continue }
      $prm = $cmd.Parameters.Add('@' + $p.name, [System.Data.SqlDbType]::NVarChar, 4000)
      $prm.Value = [string]$p.value
    }
    $rows = Read-Rows ($cmd.ExecuteReader())
    Write-Line ('{"id":' + $id + ',"rows":' + $rows + '}')
  } catch {
    $msg = $_.Exception.Message
    if ($_.Exception.InnerException) { $msg = $_.Exception.InnerException.Message }
    try { $conn.Close() } catch {}
    Write-Line ('{"id":' + $id + ',"error":' + (J $msg) + '}')
  }
}
