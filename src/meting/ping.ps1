# Pingt meerdere adressen tegelijk. Schrijft per adres de antwoordtijden in ms als JSON.
param([Parameter(Mandatory)][string]$Doelen, [int]$Aantal = 10, [int]$TussenMs = 200, [int]$WachtMs = 1000)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$lijst = $Doelen.Split(',')
$lopend = foreach ($ronde in 1..$Aantal) {
  foreach ($doel in $lijst) { [pscustomobject]@{ doel = $doel; taak = (New-Object Net.NetworkInformation.Ping).SendPingAsync($doel, $WachtMs) } }
  if ($ronde -lt $Aantal) { Start-Sleep -Milliseconds $TussenMs }
}
$uit = [ordered]@{}
foreach ($doel in $lijst) { $uit[$doel] = @() }
foreach ($p in $lopend) {
  try { if ("$($p.taak.Result.Status)" -eq 'Success') { $uit[$p.doel] += [int]$p.taak.Result.RoundtripTime } } catch { }
}
$uit | ConvertTo-Json -Compress
