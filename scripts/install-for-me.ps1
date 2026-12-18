# For the main developer's PC: unzips the latest portable build into
# %USERPROFILE%\DemoTrainer\App and puts a "Demo Trainer" shortcut on the desktop.
# Run with:  npm run install-for-me   (after npm run dist). Run it again after each new build.
$ErrorActionPreference = 'Stop'
$zip = Join-Path $PSScriptRoot '..\release\DemoTrainer-portable.zip'
$appRoot = Join-Path $env:USERPROFILE 'DemoTrainer\App'
$appDir = Join-Path $appRoot 'DemoTrainer'
$exe = Join-Path $appDir 'DemoTrainer.exe'

if (-not (Test-Path -LiteralPath $zip)) {
    Write-Host 'The portable zip was not found. Run "npm run dist" first, then run this again.' -ForegroundColor Red
    exit 1
}
$running = Get-Process -Name DemoTrainer -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }
if ($running) {
    Write-Host 'Demo Trainer is open. Close it, then run this again.' -ForegroundColor Red
    exit 1
}

New-Item -ItemType Directory -Force -Path $appRoot | Out-Null
if (Test-Path -LiteralPath $appDir) { Remove-Item -LiteralPath $appDir -Recurse -Force }
& (Join-Path $env:SystemRoot 'System32\tar.exe') -x -f (Resolve-Path -LiteralPath $zip) -C $appRoot
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $exe)) {
    Write-Host 'The zip could not be unpacked. Run "npm run dist" again, then run this again.' -ForegroundColor Red
    exit 1
}

$desktop = [Environment]::GetFolderPath('Desktop')
$link = Join-Path $desktop 'Demo Trainer.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $appDir
$shortcut.IconLocation = "$exe,0"
$shortcut.Description = 'Demo Trainer: turn screen-recorded demos into training material'
$shortcut.Save()

Write-Host "Demo Trainer is ready in $appDir" -ForegroundColor Green
Write-Host "Desktop shortcut: $link" -ForegroundColor Green
