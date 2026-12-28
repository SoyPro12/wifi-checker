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

# Het logboek van de wifi-dienst: wanneer viel de verbinding het voorbije uur weg, en vond Windows het netwerk daarna nog?
# Zo ziet de app ook wat er gebeurde voor ze startte. Leest nummers en geen tekst, want die is vertaald.
# 8001: verbonden. 8003: verbinding verbroken. 8002: verbinden mislukt, met in ReasonCode de reden.
$verloop = $null
try {
  $vraag = '*[System[(EventID=8001 or EventID=8002 or EventID=8003) and TimeCreated[timediff(@SystemTime) <= 3600000]]]'
  $zoek = New-Object Diagnostics.Eventing.Reader.EventLogQuery 'Microsoft-Windows-WLAN-AutoConfig/Operational', 'LogName', $vraag
  $lezer = New-Object Diagnostics.Eventing.Reader.EventLogReader $zoek
  $nu = [DateTime]::UtcNow
  $verloop = @()
  while ($null -ne ($e = $lezer.ReadEvent())) {
    $velden = @{}
    foreach ($veld in ([xml]$e.ToXml()).Event.EventData.Data) { $velden[$veld.Name] = $veld.'#text' }
    $verloop += [ordered]@{
      id      = $e.Id
      profiel = "$($velden.ProfileName)"
      geleden = [int]($nu - $e.TimeCreated.ToUniversalTime()).TotalSeconds
      reden   = $(if ($velden.ReasonCode -match '^\d+$') { [long]$velden.ReasonCode } else { $null })
    }
    $e.Dispose()
  }
  $lezer.Dispose()
} catch { $verloop = $null }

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
  verloop          = $verloop
} | ConvertTo-Json -Depth 5 -Compress
