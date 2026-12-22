# Zet wifi aan. Raakt alleen wifi-radio's die uit staan: bluetooth en mobiel internet blijven zoals ze zijn.
# Schrijft niets. De afsluitcode zegt of het gelukt is: 0 als er daarna een wifi-radio aanstaat.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime]
$asTask = @([WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Resultaat($actie, $type) {
  $taak = $asTask.MakeGenericMethod($type).Invoke($null, @($actie))
  if (-not $taak.Wait(8000)) { throw 'Windows antwoordt niet op tijd.' }
  $taak.Result
}
function Get-Wifi {
  @(Wait-Resultaat ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]]) |
      Where-Object { "$($_.Kind)" -eq 'WiFi' })
}

$toegang = Wait-Resultaat ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus])
if ("$toegang" -ne 'Allowed') { exit 2 }

foreach ($radio in Get-Wifi) {
  # Een radio die door een schakelaar of door beleid geblokkeerd is (Disabled), kan Windows niet per software aanzetten.
  if ("$($radio.State)" -eq 'Off') {
    [void](Wait-Resultaat ($radio.SetStateAsync([Windows.Devices.Radios.RadioState]::On)) ([Windows.Devices.Radios.RadioAccessStatus]))
  }
}

# Het aanzetten zelf loopt door nadat Windows het verzoek aannam. Kijk daarom wat er echt gebeurd is.
foreach ($poging in 1..10) {
  if (Get-Wifi | Where-Object { "$($_.State)" -eq 'On' }) { exit 0 }
  Start-Sleep -Milliseconds 500
}
exit 1
