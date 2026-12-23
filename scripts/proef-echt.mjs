// Echte proef van de herstelstappen op deze laptop. De wifi valt meermaals weg en Windows vraagt om beheerdersrechten.
// Het script maakt zelf de storingen (wifi verbreken, wifi uit, een dode proxy, de wifi-dienst stoppen, de adapter
// uitschakelen), laat de app ze vinden en oplossen, en zet na elk onderdeel alles terug. Het loopt door zonder
// internet. Start het in een gewone terminal, niet in de shell van Claude: die ziet een eigen kopie van het register.
//
//   node scripts/proef-echt.mjs --ja-de-wifi-mag-wegvallen
//
// Zonder die optie meet het alleen en toont het wat het zou doen. Het schrijft geen netwerknamen of adressen:
// alleen oorzaken, stappen en tijden, ook in het logbestand in metingen/ruw/.
import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wacht } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";

const { values: opties } = parseArgs({
  options: {
    "ja-de-wifi-mag-wegvallen": { type: "boolean", default: false },
    // De map van de app die getest wordt. Standaard de geïnstalleerde app, anders deze repo.
    app: { type: "string" },
    "zonder-beheerder": { type: "boolean", default: false },
    // Namen van onderdelen, gescheiden door komma's. Zonder deze optie lopen ze allemaal.
    alleen: { type: "string" },
  },
});
const echt = opties["ja-de-wifi-mag-wegvallen"];
const repo = join(import.meta.dirname, "..");
const geinstalleerd = join(process.env.LOCALAPPDATA ?? "", "Programs", "Wifi checker");
const app = opties.app ?? (existsSync(join(geinstalleerd, "src", "start.ts")) ? geinstalleerd : repo);
const laad = (pad) => import(pathToFileURL(join(app, pad)).href);
const { meet } = await laad("src/meting/verzamel.ts");
const { diagnose } = await laad("src/diagnose.ts");
const { maakPlan } = await laad("src/plan.ts");
const { losOp } = await laad("src/oplossen.ts");
const { herstel, uitvoerder } = await laad("src/herstel.ts");
const { kiesVerbinding } = await laad("src/verbinding.ts");
const { POWERSHELL, NETSH, PS_OPTIES } = await laad("src/meting/powershell.ts");
const { VERSIE } = await laad("src/server.ts");

const voerUit = promisify(execFile);
const map = join(repo, "metingen", "ruw");
mkdirSync(map, { recursive: true });
const logboek = join(map, `proef-${new Date().toISOString().replace(/[:.]/g, "-")}.txt`);
const begin = Date.now();
function meld(tekst) {
  const regel = `[${String(Math.round((Date.now() - begin) / 1000)).padStart(4)} s] ${tekst}`;
  console.log(regel);
  appendFileSync(logboek, `${regel}\n`);
}

const b64 = (script) => Buffer.from(script, "utf16le").toString("base64");
const tekst = (s) => `'${s.replace(/'/g, "''")}'`;
const ps = (script, limiet = 60_000) =>
  voerUit(POWERSHELL, [...PS_OPTIES, "-EncodedCommand", b64(`$ErrorActionPreference='Stop';${script}`)], {
    timeout: limiet,
    windowsHide: true,
  });
/** Start een script met beheerdersrechten en wacht niet tot het klaar is. Gooit als iemand het venster wegklikt. */
const alsBeheerder = (script) =>
  ps(
    `Start-Process -FilePath ${tekst(POWERSHELL)} -Verb RunAs -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${b64(script)}'`,
    130_000,
  );
/** Een foutmelding zonder de opdrachtregel, want daar staan namen in. */
const kortom = (fout) => String(fout?.code ?? fout?.message ?? fout).slice(0, 60);

async function stand() {
  const start = Date.now();
  const meting = await meet();
  const s = { meting, uitkomst: diagnose(meting) };
  meld(`  meting (${((Date.now() - start) / 1000).toFixed(1)} s): ${kort(s)}`);
  return s;
}
function kort({ meting, uitkomst: u }) {
  const plan = maakPlan(u, meting);
  const vragen = plan.vragen.map((v) => (v.antwoorden.length > 1 ? `${v.id}[keuze uit ${v.antwoorden.length}]` : v.id));
  const delen = [
    `${u.status}/${u.oorzaak}`,
    `vanzelf: ${plan.vanzelf.join(", ") || "-"}`,
    `vragen: ${vragen.join(", ") || "-"}`,
    `zelf: ${plan.zelf.join(", ") || "-"}`,
  ];
  if (u.opmerkingen.length) delen.push(`opmerkingen: ${u.opmerkingen.map((o) => o.herstel ?? "tekst").join(", ")}`);
  return delen.join(" | ");
}
/** De echte omgeving voor de lus van de app: echt meten, echt uitvoeren, echt wachten. */
const omgeving = () => ({
  meet: async () => (await stand()).meting,
  doe: async (o) => {
    const start = Date.now();
    const wat = o.programma === NETSH ? `netsh ${o.args.slice(0, 2).join(" ")}` : o.programma.split("\\").at(-1);
    try {
      await uitvoerder(o);
      meld(`  opdracht ${wat}: gelukt (${((Date.now() - start) / 1000).toFixed(1)} s)`);
    } catch (fout) {
      meld(`  opdracht ${wat}: MISLUKT na ${((Date.now() - start) / 1000).toFixed(1)} s (${kortom(fout)})`);
      throw fout;
    }
  },
  wacht: (ms) => wacht(ms),
  meld: (p) => meld(`  de app: ${p.bezig}`),
  geprobeerd: new Set(),
});
const effecten = (gedaan) => gedaan.map((g) => `${g.id}=${g.effect}`).join(", ") || "-";

// --- De beginstand ---------------------------------------------------------------------------------------------
meld(
  `Wifi checker ${VERSIE} uit ${app === repo ? "de repo" : "de geïnstalleerde app"}. ${echt ? "ECHTE PROEF" : "Droog: er verandert niets."}`,
);
const basis = await stand();
const { drager, wifi } = kiesVerbinding(basis.meting.windows);
const profiel = basis.meting.windows.profiel;
const adapter = wifi?.naam;
if (basis.uitkomst.status === "stuk" || drager?.soort !== "wifi" || !profiel || !adapter) {
  meld("De laptop zit nu niet op een werkende wifi-verbinding. De proef begint niet.");
  process.exit(1);
}

const uitslagen = [];
let gestopt = false;
/** Wacht op een script met beheerdersrechten dat zijn eigen storing na een tijd zelf terugdraait. */
let vangnetTot = 0;

/** Na elk onderdeel moet de verbinding weer werken. Lukt dat niet, dan stopt de proef. */
async function nazorg() {
  for (let poging = 1; poging <= 4; poging++) {
    let s;
    try {
      s = await stand();
    } catch (fout) {
      meld(`  nazorg: de meting mislukte (${kortom(fout)})`);
    }
    if (s && s.uitkomst.status !== "stuk") return true;
    meld(`  nazorg ${poging}: de verbinding werkt niet. Het script zet zelf wifi aan en verbindt opnieuw.`);
    await voerUit(POWERSHELL, [...PS_OPTIES, "-File", join(app, "src", "radio.ps1")], { timeout: 30_000 }).catch(
      () => {},
    );
    await voerUit(NETSH, ["wlan", "connect", `name=${profiel}`, `interface=${adapter}`], { timeout: 15_000 }).catch(
      () => {},
    );
    const rest = vangnetTot - Date.now();
    await wacht(poging === 3 && rest > 0 ? rest + 15_000 : 10_000);
  }
  meld("  DE VERBINDING IS NIET HERSTELD. De proef stopt hier.");
  gestopt = true;
  return false;
}

async function onderdeel(naam, verwacht, werk) {
  if (gestopt) return;
  if (opties.alleen && !opties.alleen.split(",").includes(naam)) return;
  meld("");
  meld(`== ${naam}: ${verwacht}`);
  if (!echt) return void uitslagen.push([naam, "overgeslagen (droog)"]);
  let uitslag;
  try {
    uitslag = await werk();
  } catch (fout) {
    uitslag = `FOUT: ${kortom(fout)}`;
  }
  const hersteld = await nazorg();
  meld(`  uitslag: ${uitslag}${hersteld ? "" : " | VERBINDING NIET HERSTELD"}`);
  uitslagen.push([naam, `${uitslag}${hersteld ? "" : " | VERBINDING NIET HERSTELD"}`]);
}

/** Laat de app de storing vinden en oplossen. Met `ja` zegt het script ja op die ene vraag, zoals de gebruiker zou doen. */
async function laatOplossen(verwachteOorzaak, ja) {
  const s = await stand();
  if (s.uitkomst.oorzaak !== verwachteOorzaak)
    return `ANDERE DIAGNOSE: ${s.uitkomst.oorzaak} in plaats van ${verwachteOorzaak}`;
  const plan = maakPlan(s.uitkomst, s.meting);
  let eerst;
  if (ja) {
    const vraag = plan.vragen.find((v) => v.id === ja);
    if (!vraag && !plan.vanzelf.includes(ja)) return `DE APP BIEDT ${ja} NIET AAN`;
    if (vraag) {
      // Bij een keuze tussen netwerken kiest het script het netwerk waar de laptop op zat.
      const keuze = vraag.antwoorden.length > 1 ? (s.meting.bekendInBereik ?? []).indexOf(profiel) : undefined;
      if (keuze === -1) return "HET EIGEN NETWERK STAAT NIET BIJ DE KEUZES";
      eerst = { id: ja, oordeel: true, ...(keuze === undefined ? {} : { keuze }) };
      meld(
        `  de app vraagt: ${vraag.id}${keuze === undefined ? "" : ` (keuze uit ${vraag.antwoorden.length})`}. Het script zegt ja.`,
      );
    }
  }
  const na = await losOp(s, omgeving(), eerst);
  return `${na.uitkomst.status === "goed" ? "OPGELOST" : `NIET OPGELOST (${na.uitkomst.oorzaak})`} | ${effecten(na.gedaan)}`;
}

// --- De onderdelen -----------------------------------------------------------------------------------------------
await onderdeel("dns-legen", "het DNS-geheugen legen, zonder storing", async () => {
  const r = await herstel("dns-legen", basis.meting, omgeving().doe);
  return r.gelukt ? "GELUKT" : "MISLUKT";
});

await onderdeel("niet-verbonden", "de wifi verbreken; de app moet vanzelf opnieuw verbinden", async () => {
  await voerUit(NETSH, ["wlan", "disconnect", `interface=${adapter}`], { timeout: 15_000 });
  await wacht(3000);
  const s = await stand();
  const plan = maakPlan(s.uitkomst, s.meting);
  // Met meerdere bekende netwerken in de buurt hoort de app te vragen in plaats van te kiezen.
  const ja = plan.vanzelf.includes("bekend-netwerk") ? undefined : "bekend-netwerk";
  return laatOplossen("niet-verbonden", ja);
});

await onderdeel("opnieuw-verbinden", "een werkende verbinding verbreken en opnieuw opbouwen, na een ja", async () => {
  const s = await stand();
  const band = s.meting.wifi?.band ?? "?";
  const na = await losOp(s, omgeving(), { id: "opnieuw-verbinden", oordeel: false });
  return `${na.uitkomst.status === "stuk" ? `STUK (${na.uitkomst.oorzaak})` : "WERKT WEER"} | ${effecten(na.gedaan)} | band ${band} -> ${na.meting.wifi?.band ?? "?"}`;
});

await onderdeel("wifi-uit", "wifi uitzetten; de app moet het vragen en wifi weer aanzetten", async () => {
  await ps(`
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime]
$asTask = @([WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Wait-Resultaat($actie, $type) { $taak = $asTask.MakeGenericMethod($type).Invoke($null, @($actie)); [void]$taak.Wait(8000); $taak.Result }
[void](Wait-Resultaat ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus]))
foreach ($radio in (Wait-Resultaat ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]]))) {
  if ("$($radio.Kind)" -eq 'WiFi') { [void](Wait-Resultaat ($radio.SetStateAsync([Windows.Devices.Radios.RadioState]::Off)) ([Windows.Devices.Radios.RadioAccessStatus])) }
}`);
  await wacht(3000);
  return laatOplossen("wifi-uit", "wifi-aanzetten");
});

await onderdeel("proxy", "een dode proxy instellen; de app moet vragen om hem uit te zetten", async () => {
  const sleutel = "'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'";
  const { stdout } = await ps(
    `$i = Get-ItemProperty ${sleutel}; @{ aan = [int]$i.ProxyEnable; heeftServer = $null -ne $i.ProxyServer; server = "$($i.ProxyServer)" } | ConvertTo-Json -Compress`,
  );
  const eerder = JSON.parse(stdout);
  if (eerder.aan) return "OVERGESLAGEN: er staat al een proxy aan";
  const zetTerug = () =>
    ps(
      `Set-ItemProperty -Path ${sleutel} -Name ProxyEnable -Value 0;` +
        (eerder.heeftServer
          ? `Set-ItemProperty -Path ${sleutel} -Name ProxyServer -Value ${tekst(eerder.server)}`
          : `Remove-ItemProperty -Path ${sleutel} -Name ProxyServer -ErrorAction SilentlyContinue`),
    );
  try {
    // Poort 9 op de laptop zelf: daar luistert niets.
    await ps(
      `Set-ItemProperty -Path ${sleutel} -Name ProxyServer -Value '127.0.0.1:9';Set-ItemProperty -Path ${sleutel} -Name ProxyEnable -Value 1`,
    );
    const uit = await laatOplossen("proxy", "proxy-uitzetten");
    // En de weg terug: weer aanzetten moet dezelfde storing terugbrengen.
    const s = await stand();
    const r = await herstel("proxy-aanzetten", s.meting, omgeving().doe);
    const terug = (await stand()).uitkomst.oorzaak;
    return `${uit} | daarna proxy-aanzetten: ${r.gelukt ? "gelukt" : "MISLUKT"}, diagnose ${terug}`;
  } finally {
    await zetTerug();
    meld("  de proxy-instelling staat weer zoals voor de proef");
  }
});

if (!opties["zonder-beheerder"]) {
  await onderdeel("dns", "openbare DNS-servers instellen en weer terugzetten (twee keer Ja in Windows)", async () => {
    const s = await stand();
    const heen = await herstel("dns-openbaar", s.meting, omgeving().doe);
    if (!heen.gelukt) return "NIET UITGEVOERD (geen Ja in Windows, of mislukt)";
    await wacht(1500);
    const tussen = await stand();
    const d = kiesVerbinding(tussen.meting.windows).drager;
    const gezien = `vast=${!!d?.dnsVast}, openbaar=${!!d?.dns.includes("1.1.1.1")}, opmerking=${tussen.uitkomst.opmerkingen.some((o) => o.herstel === "dns-automatisch")}, ${tussen.uitkomst.status}`;
    const terug = await herstel("dns-automatisch", tussen.meting, omgeving().doe);
    await wacht(1500);
    const na = kiesVerbinding((await stand()).meting.windows).drager;
    return `ingesteld: ${gezien} | terug: ${terug.gelukt ? "gelukt" : "NIET UITGEVOERD, de DNS-servers staan nog op openbaar"}, vast=${!!na?.dnsVast}`;
  });

  await onderdeel("adapter-herstarten", "de wifi-adapter herstarten (één keer Ja in Windows)", async () => {
    const s = await stand();
    const na = await losOp(s, omgeving(), { id: "adapter-herstarten", oordeel: false });
    return `${na.uitkomst.status === "stuk" ? `STUK (${na.uitkomst.oorzaak})` : "WERKT WEER"} | ${effecten(na.gedaan)}`;
  });

  await onderdeel(
    "dienst-gestopt",
    "de wifi-dienst stoppen; de app moet vragen om hem te starten (twee keer Ja)",
    async () => {
      // Het vangnet: na 150 seconden start dit script de dienst zelf weer, ook als niemand meer op Ja klikt.
      vangnetTot = Date.now() + 150_000;
      await alsBeheerder(
        "Stop-Service WlanSvc -Force; Start-Sleep -Seconds 150; if ((Get-Service WlanSvc).Status -ne 'Running') { Start-Service WlanSvc }",
      );
      await wacht(5000);
      return laatOplossen("dienst-gestopt", "dienst-starten");
    },
  );

  await onderdeel(
    "adapter-uit",
    "de wifi-adapter uitschakelen; de app moet vragen om hem in te schakelen (twee keer Ja)",
    async () => {
      vangnetTot = Date.now() + 150_000;
      await alsBeheerder(
        `Disable-NetAdapter -Name ${tekst(adapter)} -Confirm:$false; Start-Sleep -Seconds 150; Enable-NetAdapter -Name ${tekst(adapter)} -Confirm:$false`,
      );
      await wacht(6000);
      return laatOplossen("adapter-uit", "adapter-inschakelen");
    },
  );
}

meld("");
meld("== Overzicht");
for (const [naam, uitslag] of uitslagen) meld(`${naam.padEnd(20)} ${uitslag}`);
meld(gestopt ? "DE PROEF IS GESTOPT OMDAT DE VERBINDING NIET TERUGKWAM." : "Klaar. De verbinding werkt.");
console.log(`Logbestand: ${logboek}`);
