# Stopt de app uit deze map, zodat het installatiebestand haar bestanden kan vervangen of verwijderen.
# Een andere Node op de pc blijft draaien. De exitcode is het aantal dat nog draait.
$node = Join-Path (Split-Path $PSScriptRoot) 'runtime\node.exe'
function Zoek { @(Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $node }) }
foreach ($proces in Zoek) {
  try { $proces.Kill(); [void]$proces.WaitForExit(5000) } catch { }
}
exit (Zoek).Count
