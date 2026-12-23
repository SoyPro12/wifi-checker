// Zoekt of echte netwerknamen van deze laptop in de repo staan, ook in oudere commits.
// Toont alleen waar het misgaat, nooit de naam zelf. Gebruik: node scripts/zoek-netwerknamen.mjs
// Exitcode 0: niets gevonden, 1: gevonden, 2: er kon niets gecontroleerd worden.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1e9 });

const script = `
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
[void][Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]
$n = [Windows.Networking.Connectivity.NetworkInformation]::GetConnectionProfiles() | Where-Object { $_.IsWlanConnectionProfile } |
  ForEach-Object { $_.ProfileName; $_.WlanConnectionProfileDetails.GetConnectedSsid() } | Where-Object { $_ } | Select-Object -Unique
ConvertTo-Json -Compress @($n)`;
let alle;
try {
  const uitvoer = execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  );
  alle = JSON.parse(uitvoer);
} catch {
  // Geen Windows (een cloud-sessie) of PowerShell gaf geen lijst: dat is iets anders dan een vondst.
  console.error("De netwerknamen van deze computer zijn niet op te vragen, dus er is niets gecontroleerd.");
  process.exit(2);
}
// Heel korte namen komen ook in gewone woorden voor en geven alleen vals alarm.
const namen = alle.filter((n) => n.length >= 5);
const bevat = (tekst) => {
  const t = tekst.toLowerCase();
  return namen.some((n) => t.includes(n.toLowerCase()));
};

const gevonden = git("ls-files", "-z", "--cached", "--others", "--exclude-standard")
  .split("\0")
  .filter((pad) => {
    try {
      return pad && (bevat(pad) || bevat(readFileSync(join(root, pad), "utf8")));
    } catch {
      return false; // verwijderd
    }
  });
for (const blok of git("log", "--all", "-p", "--no-color", "--format=%x00%h %B").split("\0")) {
  if (bevat(blok)) gevonden.push(`commit ${blok.slice(0, blok.indexOf(" "))}`);
}

console.log(
  `${namen.length} netwerknamen nagekeken, ${alle.length - namen.length} overgeslagen omdat ze te kort zijn.`,
);
if (!namen.length) {
  console.error("Windows gaf geen bruikbare netwerknamen, dus er is niets gecontroleerd.");
  process.exit(2);
}
for (const plek of gevonden) console.error(`Netwerknaam gevonden in ${plek}`);
if (!gevonden.length) console.log("Geen enkele naam staat in de bestanden of in de git-geschiedenis.");
process.exit(gevonden.length ? 1 : 0);
