; Installatiebestand voor Wifi checker (Inno Setup 6). Spec: docs/specs/installatie.md
; Bouwen: node scripts/bouw-installatie.mjs --installatie. Dat zet eerst de app klaar in dist\app.

#ifndef Versie
  #error Geef de versie mee: ISCC /DVersie=1.2.3
#endif
#define Naam "Wifi checker"
; conhost --headless houdt het zwarte venster van Node weg.
; Dubbele aanhalingstekens, omdat de regel hieronder zelf al tussen aanhalingstekens staat.
#define Start '""{app}\runtime\node.exe"" ""{app}\src\start.ts""'

[Setup]
; Deze code blijft altijd dezelfde: zo herkent Windows een nieuwe versie als dezelfde app.
AppId={{0FF5A4CD-27D0-4A6A-9011-1F8CBC3ECE8A}
AppName={#Naam}
AppVersion={#Versie}
AppVerName={#Naam} {#Versie}
AppPublisher=SoyPro12
AppPublisherURL=https://github.com/SoyPro12/wifi-checker
AppSupportURL=https://github.com/SoyPro12/wifi-checker/issues
VersionInfoVersion={#Versie}
; Alleen voor de gebruiker zelf, dus zonder beheerdersrechten.
PrivilegesRequired=lowest
DefaultDirName={autopf}\{#Naam}
DisableDirPage=yes
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.22000
OutputDir=..\dist
OutputBaseFilename=Wifi-checker-Setup-{#Versie}
SetupIconFile=..\web\icoon.ico
UninstallDisplayIcon={app}\web\icoon.ico
UninstallDisplayName={#Naam}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ShowLanguageDialog=no
; De app sluiten doet StopApp hieronder, niet de vraag van Windows zelf.
CloseApplications=no

[Languages]
Name: "nl"; MessagesFile: "compiler:Languages\Dutch.isl"

[Tasks]
Name: "bureaublad"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[InstallDelete]
; Een bestand dat in een nieuwe versie niet meer bestaat, mag niet blijven staan.
Type: filesandordirs; Name: "{app}\src"
Type: filesandordirs; Name: "{app}\web"

[Files]
Source: "..\dist\app\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autoprograms}\{#Naam}"; Filename: "{sys}\conhost.exe"; Parameters: "--headless {#Start}"; WorkingDir: "{app}"; IconFilename: "{app}\web\icoon.ico"; Comment: "Zoekt uit waarom je wifi niet werkt"
Name: "{autodesktop}\{#Naam}"; Filename: "{sys}\conhost.exe"; Parameters: "--headless {#Start}"; WorkingDir: "{app}"; IconFilename: "{app}\web\icoon.ico"; Comment: "Zoekt uit waarom je wifi niet werkt"; Tasks: bureaublad

[Run]
Filename: "{sys}\conhost.exe"; Parameters: "--headless {#Start}"; WorkingDir: "{app}"; Description: "{cm:LaunchProgram,{#Naam}}"; Flags: nowait postinstall skipifsilent

[Code]
// Stopt de app als ze nog draait, anders kan Windows haar bestanden niet vervangen of verwijderen.
// Alleen de Node uit deze map: een andere Node op de pc blijft draaien.
procedure StopApp;
var
  Pad, Opdracht: String;
  Code: Integer;
begin
  Pad := ExpandConstant('{app}\runtime\node.exe');
  StringChangeEx(Pad, '''', '''''', True);
  Opdracht := '-NoProfile -NonInteractive -Command "Get-Process node -ErrorAction SilentlyContinue | '
    + 'Where-Object { $_.Path -eq ''' + Pad + ''' } | ForEach-Object { $_.Kill(); [void]$_.WaitForExit(5000) }"';
  Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), Opdracht, '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopApp;
  Result := '';
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
    StopApp;
end;
