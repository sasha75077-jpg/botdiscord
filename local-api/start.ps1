$root = Split-Path -Parent $PSScriptRoot
$logs = Join-Path $PSScriptRoot 'logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null

$apiRunning = Get-NetTCPConnection -LocalPort 8788 -State Listen -ErrorAction SilentlyContinue
if (-not $apiRunning) {
  Start-Process -FilePath 'node' `
    -ArgumentList '"local-api\server.mjs"' `
    -WorkingDirectory $root `
    -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logs 'api-out.log') `
    -RedirectStandardError (Join-Path $logs 'api-err.log')
  Write-Host 'Local API started (port 8788).'
} else {
  Write-Host 'Local API already running.'
}

$botRunning = Get-CimInstance Win32_Process -Filter "name='python.exe'" |
  Where-Object { $_.CommandLine -like '*main.py*' }
if (-not $botRunning) {
  $env:PYTHONIOENCODING = 'utf-8'
  $env:PYTHONUTF8 = '1'
  Start-Process -FilePath 'C:\Python314\python.exe' `
    -ArgumentList 'main.py' `
    -WorkingDirectory $root `
    -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logs 'bot-out.log') `
    -RedirectStandardError (Join-Path $logs 'bot-err.log')
  Write-Host 'Bot started.'
} else {
  Write-Host 'Bot already running.'
}

Start-Sleep -Seconds 2
try {
  $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8788/health' -TimeoutSec 5
  Write-Host ('API health: ' + $health.status)
} catch {
  Write-Host 'WARNING: local API is not answering, see local-api/logs/api-err.log'
}
