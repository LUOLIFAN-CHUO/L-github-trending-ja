# デスクトップに「GitHub 今日热榜」のショートカットを作る（06 §2）。WSL から次で実行する:
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w scripts/install-windows-shortcut.ps1)"
# 起動の bat と図標を %LOCALAPPDATA%\github-trending-viewer に写し、それを指すショートカットを置く。
# デスクトップに前の「GitHub 今日热榜.bat」があれば消す（ショートカットと同じ役目のため）。
$ErrorActionPreference = 'Stop'
$name = 'GitHub 今日热榜'
$dir = Join-Path $env:LOCALAPPDATA 'github-trending-viewer'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
Copy-Item -Force (Join-Path $PSScriptRoot 'github-trending.bat') (Join-Path $dir 'github-trending.bat')
Copy-Item -Force (Join-Path $PSScriptRoot 'github-trending.ico') (Join-Path $dir 'github-trending.ico')

$desktop = [Environment]::GetFolderPath('Desktop')
$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $desktop "$name.lnk"))
$link.TargetPath = Join-Path $dir 'github-trending.bat'
$link.WorkingDirectory = $dir
$link.IconLocation = (Join-Path $dir 'github-trending.ico') + ',0'
$link.Description = 'GitHub 今日热榜を起動する'
$link.Save()

$old = Join-Path $desktop "$name.bat"
if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old }
"ok: $desktop\$name.lnk"
