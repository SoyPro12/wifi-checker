# Zoekt wifi-netwerken in de buurt. Windows vraagt hiervoor locatietoegang.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$methoden = [WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$metResultaat = @($methoden | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
$zonderResultaat = @($methoden | Where-Object { -not $_.IsGenericMethod })[0]
function Wait-Resultaat($actie, $type) {
  $taak = $metResultaat.MakeGenericMethod($type).Invoke($null, @($actie))
  if (-not $taak.Wait(5000)) { throw 'Windows antwoordt niet op tijd.' }
  $taak.Result
}
[void][Windows.Devices.WiFi.WiFiAdapter, Windows.Devices.WiFi, ContentType = WindowsRuntime]
$toegang = Wait-Resultaat ([Windows.Devices.WiFi.WiFiAdapter]::RequestAccessAsync()) ([Windows.Devices.WiFi.WiFiAccessStatus])
if ("$toegang" -ne 'Allowed') { '{"toegang":false,"netwerken":[]}'; exit }

$adapters = Wait-Resultaat ([Windows.Devices.WiFi.WiFiAdapter]::FindAllAdaptersAsync()) ([Collections.Generic.IReadOnlyList[Windows.Devices.WiFi.WiFiAdapter]])
if (-not $adapters.Count) { throw 'Geen wifi-adapter.' }
[void]$zonderResultaat.Invoke($null, @($adapters[0].ScanAsync())).Wait(8000)
[ordered]@{
  toegang   = $true
  netwerken = @($adapters[0].NetworkReport.AvailableNetworks | ForEach-Object {
      [ordered]@{ ssid = $_.Ssid; bssid = $_.Bssid; rssi = [int]$_.NetworkRssiInDecibelMilliwatts; khz = $_.ChannelCenterFrequencyInKilohertz; phy = "$($_.PhyKind)"; open = "$($_.SecuritySettings.NetworkAuthenticationType)" -in 'None', 'Open80211' }
    })
} | ConvertTo-Json -Depth 4 -Compress
