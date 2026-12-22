# Leest uit wat Windows over het netwerk weet en schrijft dat als JSON. Verstuurt niets.
# Gebruikt API's in plaats van tekstuitvoer, zodat de taal van Windows niet uitmaakt.
# .NET in plaats van Get-NetIPConfiguration: dat duurt seconden op een laptop met veel virtuele adapters.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false

# Met de hand ingestelde DNS-servers staan in het register onder NameServer. Wat het netwerk opgeeft, staat ergens anders.
function Test-DnsVast($id) {
  foreach ($soort in 'Tcpip', 'Tcpip6') {
    $sleutel = "HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Services\$soort\Parameters\Interfaces\$id"
    try { if ([Microsoft.Win32.Registry]::GetValue($sleutel, 'NameServer', '')) { return $true } } catch { }
  }
  $false
}

$interfaces = @([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object {
    $_.Description -notmatch 'Wi-Fi Direct' -and "$($_.NetworkInterfaceType)" -ne 'Loopback'
  } | ForEach-Object {
    $ip = $_.GetIPProperties()
    [ordered]@{
      naam         = $_.Name
      omschrijving = $_.Description
      type         = "$($_.NetworkInterfaceType)"
      actief       = "$($_.OperationalStatus)" -eq 'Up'
      ipv4         = @($ip.UnicastAddresses | Where-Object { "$($_.Address.AddressFamily)" -eq 'InterNetwork' } | ForEach-Object { "$($_.Address)" })
      ipv6         = @($ip.UnicastAddresses | Where-Object { "$($_.Address.AddressFamily)" -eq 'InterNetworkV6' } | ForEach-Object { "$($_.Address)" })
      gateways     = @($ip.GatewayAddresses | ForEach-Object { "$($_.Address)" })
      dns          = @($ip.DnsAddresses | ForEach-Object { "$_" })
      dnsVast      = Test-DnsVast $_.Id
    }
  })

# Een UDP-socket "verbinden" verstuurt niets, maar Windows kiest wel de route. Dat werkt ook met een vpn.
function Get-Bronadres($familie, $adres) {
  $socket = New-Object Net.Sockets.Socket $familie, 'Dgram', 'Udp'
  try { $socket.Connect($adres, 53); "$($socket.LocalEndPoint.Address)" } catch { $null } finally { $socket.Close() }
}
$bron = @((Get-Bronadres 'InterNetwork' '1.1.1.1'), (Get-Bronadres 'InterNetworkV6' '2606:4700:4700::1111')) | Where-Object { $_ }

$dienst = try { "$((Get-Service WlanSvc).Status)" } catch { 'onbekend' }

$radio = 'onbekend'
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  [void][Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime]
  $asTask = @([WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
      $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  $taak = $asTask.MakeGenericMethod([Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]]).Invoke($null, @([Windows.Devices.Radios.Radio]::GetRadiosAsync()))
  if ($taak.Wait(3000)) {
    $wifi = @($taak.Result | Where-Object { "$($_.Kind)" -eq 'WiFi' })
    if ($wifi.Count) {
      # Met twee adapters telt er een die aanstaat.
      $aan = @($wifi | Where-Object { "$($_.State)" -eq 'On' })
      $radio = if ($aan.Count) { 'On' } else { "$($wifi[0].State)" }
    }
  }
} catch { }

$ssid = $null; $profiel = $null; $bekend = @(); $datalimiet = $false
try {
  [void][Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]
  foreach ($p in [Windows.Networking.Connectivity.NetworkInformation]::GetConnectionProfiles()) {
    if (-not $p.IsWlanConnectionProfile) { continue }
    $bekend += $p.ProfileName
    $naam = $p.WlanConnectionProfileDetails.GetConnectedSsid()
    if ($naam) { $ssid = $naam; $profiel = $p.ProfileName }
  }
  $nu = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile()
  if ($nu) { $datalimiet = "$($nu.GetConnectionCost().NetworkCostType)" -in 'Fixed', 'Variable' }
} catch { }

# Een uitgeschakelde adapter staat niet in de .NET-lijst. Deze vraag is traag, dus alleen als er geen wifi te zien is.
$uitgeschakeld = $null
if (-not ($interfaces | Where-Object { $_.type -eq 'Wireless80211' })) {
  $uitgeschakeld = Get-CimInstance Win32_NetworkAdapter -Filter 'ConfigManagerErrorCode=22' |
    Where-Object { $_.Name -match 'wi-?fi|wireless|wlan|802\.11' -and $_.Name -notmatch 'Direct' } |
    Select-Object -First 1 -ExpandProperty NetConnectionID
}

$internet = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'

[ordered]@{
  interfaces       = $interfaces
  bron             = @($bron)
  dienst           = $dienst
  radio            = $radio
  ssid             = $ssid
  profiel          = $profiel
  bekendeNetwerken = $bekend
  datalimiet       = $datalimiet
  uitgeschakeld    = $uitgeschakeld
  proxy            = $(if ($internet.ProxyEnable) { $internet.ProxyServer } else { $null })
  proxyScript      = [bool]$internet.AutoConfigURL
} | ConvertTo-Json -Depth 5 -Compress
