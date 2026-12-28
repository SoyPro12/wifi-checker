# Staat het venster van Wifi checker nog op het scherm? Schrijft ja of nee.
# De app vraagt dit als ze een tijd niets meer van het venster hoort. Edge sluit de verbinding met de app als de
# laptop slaapt, terwijl het venster gewoon blijft staan. Dan mag de app niet stoppen.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$alle = [Windows.Automation.AutomationElement]::RootElement.FindAll(
  [Windows.Automation.TreeScope]::Children, [Windows.Automation.Condition]::TrueCondition)
foreach ($venster in $alle) {
  # Alleen een venster van Edge met precies deze titel. Een ander programma kan dezelfde woorden in zijn titel hebben.
  if ($venster.Current.Name -ne 'Wifi checker') { continue }
  $proces = Get-Process -Id $venster.Current.ProcessId -ErrorAction SilentlyContinue
  if ($proces -and $proces.ProcessName -eq 'msedge') { 'ja'; exit 0 }
}
'nee'
