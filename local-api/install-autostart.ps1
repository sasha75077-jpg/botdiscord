$root = Split-Path -Parent $PSScriptRoot
$launcher = Join-Path $PSScriptRoot 'start.ps1'
$startup = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
if (-not (Test-Path $startup)) {
  New-Item -ItemType Directory -Force -Path $startup | Out-Null
}

$shortcut = Join-Path $startup 'MajesticBotFam Panel.lnk'
$psExe = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
if (-not (Test-Path $psExe)) { $psExe = 'powershell.exe' }

$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($shortcut)
$sc.TargetPath = $psExe
$sc.Arguments = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $launcher + '"'
$sc.WorkingDirectory = $root
$sc.WindowStyle = 7
$sc.Description = 'Start MajesticBotFam local API and Discord bot'
$sc.Save()

Write-Host ('Autostart installed: ' + $shortcut)
