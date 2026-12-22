# Zet een snelkoppeling naar Wifi checker op het bureaublad. conhost --headless houdt het zwarte venster weg.
param([string]$Map = [Environment]::GetFolderPath('Desktop'))
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot
$node = (Get-Command node.exe).Source
$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $Map 'Wifi checker.lnk'))
$link.TargetPath = Join-Path $env:SystemRoot 'System32\conhost.exe'
$link.Arguments = "--headless `"$node`" `"$(Join-Path $project 'src\start.ts')`""
$link.WorkingDirectory = $project
$link.IconLocation = Join-Path $project 'web\icoon.ico'
$link.Description = 'Zoekt uit waarom je wifi niet werkt'
$link.Save()
"Snelkoppeling gemaakt in $Map"
