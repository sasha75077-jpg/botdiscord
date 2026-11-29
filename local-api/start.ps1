$root = Split-Path -Parent $PSScriptRoot
$logs = Join-Path $PSScriptRoot 'logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Host 'ERROR: Node.js not found. Install Node 22+ and run again.'
  exit 1
}
$nodeExe = $nodeCmd.Source

# Python is resolved dynamically so the whole folder can be copied to another PC.
$pythonExe = $null
$pythonArgs = @()
$venvPython = Join-Path $root '.venv\Scripts\python.exe'
if (Test-Path $venvPython) {
  $pythonExe = $venvPython
  $pythonArgs = @('main.py')
} else {
  $pythonCmd = Get-Command python -ErrorAction SilentlyContinue
  if ($pythonCmd) {
    $pythonExe = $pythonCmd.Source
    $pythonArgs = @('main.py')
  } else {
    $pyLauncher = Get-Command py -ErrorAction SilentlyContinue
    if ($pyLauncher) {
      $pythonExe = $pyLauncher.Source
      $pythonArgs = @('-3', 'main.py')
    }
  }
}
if (-not $pythonExe) {
  Write-Host 'ERROR: Python not found. Install Python 3.11+ or create .venv.'
  exit 1
}

$apiRunning = Get-NetTCPConnection -LocalPort 8788 -State Listen -ErrorAction SilentlyContinue
if (-not $apiRunning) {
  Start-Process -FilePath $nodeExe `
    -ArgumentList '"local-api\server.mjs"' `
    -WorkingDirectory $root `
    -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logs 'api-out.log') `
    -RedirectStandardError (Join-Path $logs 'api-err.log')
  Write-Host 'Local API started (port 8788).'
} else {
  Write-Host 'Local API already running.'
}

$botRunning = Get-CimInstance Win32_Process -Filter "name like 'python%'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*main.py*' }
if (-not $botRunning) {
  $env:PYTHONIOENCODING = 'utf-8'
  $env:PYTHONUTF8 = '1'
  Start-Process -FilePath $pythonExe `
    -ArgumentList $pythonArgs `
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
