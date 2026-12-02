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
# Важно: обычный `python` может указывать на свежий интерпретатор без
# зависимостей проекта. Выбираем первый Python, в котором есть discord.py.
$pythonExe = $null
$pythonArgs = @()
$venvPython = Join-Path $root '.venv\Scripts\python.exe'

$pythonCandidates = New-Object System.Collections.Generic.List[object]
function Add-PythonCandidate([string]$exe, [string[]]$prefix = @(), [string]$label = '') {
  if (-not $exe -or -not (Test-Path $exe)) { return }
  $full = [System.IO.Path]::GetFullPath($exe)
  foreach ($c in $pythonCandidates) {
    if ($c.Full -eq $full -and (($c.Prefix -join ' ') -eq ($prefix -join ' '))) { return }
  }
  $pythonCandidates.Add([pscustomobject]@{ Exe = $full; Prefix = $prefix; Full = $full; Label = $label })
}

Add-PythonCandidate $venvPython @() '.venv'
foreach ($p in @(
  (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python314\python.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python313\python.exe'),
  'C:\Python314\python.exe',
  'C:\Python313\python.exe'
)) {
  Add-PythonCandidate $p @() 'known path'
}
Get-Command python -All -ErrorAction SilentlyContinue | ForEach-Object {
  Add-PythonCandidate $_.Source @() 'PATH'
}
$pyLauncher = Get-Command py -ErrorAction SilentlyContinue
if ($pyLauncher) {
  Add-PythonCandidate $pyLauncher.Source @('-3') 'py launcher'
}

$chosen = $null
foreach ($candidate in $pythonCandidates) {
  try {
    $testArgs = @($candidate.Prefix) + @('-c', 'import discord')
    & $candidate.Exe @testArgs 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) {
      $chosen = $candidate
      break
    }
  } catch { }
}

if ($chosen) {
  $pythonExe = $chosen.Exe
  $pythonArgs = @($chosen.Prefix) + @('main.py')
  Write-Host ("Python: $pythonExe ($($chosen.Label))")
} else {
  $message = 'ERROR: Python with discord.py not found. Install dependencies: pip install -r requirements.txt'
  Write-Host $message
  Add-Content -Path (Join-Path $logs 'startup.log') -Value ("[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message)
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
