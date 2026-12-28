// Echte proef van het venster: blijft de app bereikbaar als de wifi wegvalt terwijl het venster openstaat?
// Het script start de app zonder eigen venster, opent de pagina in Edge (onzichtbaar, via Playwright), verbreekt
// twee keer de wifi en kijkt telkens wat het venster doet: meteen opnieuw controleren, en een tijd niets doen en
// dan herladen. De app zelf meet en herstelt echt, dus ze verbindt de wifi ook zelf opnieuw als dat vanzelf mag.
//
//   node scripts/proef-venster.mjs --ja-de-wifi-mag-wegvallen [--app <map>] [--app <map>]
//
// Zonder --app test het de geïnstalleerde app en daarna deze repo. De wifi valt per app twee keer een halve minuut
// weg. Het schrijft geen netwerknamen of adressen: alleen oorzaken, titels en tijden, ook in het logbestand in
// metingen/ruw/. Start het in het Terminal-paneel en wacht op het logbestand, want je eigen verbinding valt ook weg.
import { execFile, spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { setTimeout as wacht } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";
import { chromium } from "playwright";

const { values: opties } = parseArgs({
  options: {
    "ja-de-wifi-mag-wegvallen": { type: "boolean", default: false },
    // Alleen de eerste controle, met de wifi aan. Er wordt niets verbroken.
    "alleen-meten": { type: "boolean", default: false },
    app: { type: "string", multiple: true },
  },
});
const repo = join(import.meta.dirname, "..");
const geinstalleerd = join(process.env.LOCALAPPDATA ?? "", "Programs", "Wifi checker");
const apps = opties.app ?? [...(existsSync(join(geinstalleerd, "src", "start.ts")) ? [geinstalleerd] : []), repo];
const droog = opties["alleen-meten"];
if (!opties["ja-de-wifi-mag-wegvallen"] && !droog) {
  console.log(`Dit verbreekt de wifi. Start opnieuw met --ja-de-wifi-mag-wegvallen. Te testen: ${apps.length} app(s).`);
  process.exit(0);
}

const voerUit = promisify(execFile);
const SYSTEM32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
const NETSH = join(SYSTEM32, "netsh.exe");
const POWERSHELL = join(SYSTEM32, "WindowsPowerShell", "v1.0", "powershell.exe");
const map = join(repo, "metingen", "ruw");
mkdirSync(map, { recursive: true });
const logboek = join(map, `proef-venster-${new Date().toISOString().replace(/[:.]/g, "-")}.txt`);
const begin = Date.now();
function meld(tekst) {
  const regel = `[${((Date.now() - begin) / 1000).toFixed(1).padStart(6)} s] ${tekst}`;
  console.log(regel);
  appendFileSync(logboek, `${regel}\n`);
}
/** Zonder adressen of namen: alleen het pad en de foutcode. */
const pad = (url) => {
  try {
    return new URL(url).pathname;
  } catch {
    return "?";
  }
};

let wifi = null; // { naam, profiel }: blijft in het geheugen en komt nooit in het logboek
let wegSinds = 0;
let wegTotaal = 0;
const netsh = (...args) => voerUit(NETSH, args, { timeout: 20_000, windowsHide: true }).catch(() => {});
async function verbonden() {
  try {
    return await isVerbonden();
  } catch {
    // De foutmelding van PowerShell bevat de opdracht, en daarin staat de naam van de adapter. Die tonen we niet.
    return false;
  }
}
async function isVerbonden() {
  const script = `$i=[Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()|?{$_.Name -eq '${wifi.naam.replace(/'/g, "''")}'};"$($i.OperationalStatus)"`;
  const { stdout } = await voerUit(POWERSHELL, ["-NoProfile", "-NonInteractive", "-Command", script], {
    timeout: 15_000,
    windowsHide: true,
  });
  return stdout.trim() === "Up";
}
async function verbreek() {
  wegSinds = Date.now();
  await netsh("wlan", "disconnect", `interface=${wifi.naam}`);
  meld("WIFI VERBROKEN door de proef");
}
/** Zet de wifi terug als de app dat niet zelf deed, en telt hoelang ze weg was. */
async function zetTerug() {
  if (!(await verbonden())) {
    meld("de wifi is nog weg: de proef verbindt zelf opnieuw");
    await netsh("wlan", "connect", `name=${wifi.profiel}`, `interface=${wifi.naam}`);
    for (let i = 0; i < 30 && !(await verbonden()); i++) await wacht(1000);
  }
  const terug = await verbonden();
  if (wegSinds) wegTotaal += Date.now() - wegSinds;
  wegSinds = 0;
  meld(terug ? "wifi is terug" : "WIFI IS NIET TERUG");
  return terug;
}

async function proef(app) {
  const laad = (bestand) => import(pathToFileURL(join(app, bestand)).href);
  const { maakServer, VERSIE } = await laad("src/server.ts");
  const { meet, meetSnelheden } = await laad("src/meting/verzamel.ts");
  const { diagnose } = await laad("src/diagnose.ts");
  const { kiesVerbinding } = await laad("src/verbinding.ts");
  // De nieuwe app wacht langer als het venster zonder afscheid wegvalt. De oude stopt altijd na vijf seconden.
  const nieuw = readFileSync(join(app, "src", "start.ts"), "utf8").includes("NA_WEGVALLEN");
  meld(`=== Wifi checker ${VERSIE} uit ${app === repo ? "de repo" : "de geïnstalleerde app"} ===`);

  let gestopt = false;
  let klok;
  let afscheid = -Infinity;
  const stopOver = (ms) => {
    clearTimeout(klok);
    klok = setTimeout(() => {
      if (server.isBezig()) return stopOver(2000);
      gestopt = true;
      meld("DE APP STOPT: zo lang zag ze geen venster meer (hetzelfde als start.ts doet)");
      server.close();
      server.closeAllConnections();
    }, ms);
  };
  const server = maakServer(
    {
      meet: async (meldStap) => {
        const start = Date.now();
        const meting = await meet(meldStap);
        const u = diagnose(meting);
        meld(`  de app mat (${((Date.now() - start) / 1000).toFixed(1)} s): ${u.status}/${u.oorzaak}`);
        const { wifi: adapter } = kiesVerbinding(meting.windows);
        if (!wifi && adapter?.actief && meting.windows.profiel)
          wifi = { naam: adapter.naam, profiel: meting.windows.profiel };
        return meting;
      },
      meetSnelheden,
    },
    (vensters, wat) => {
      meld(`  vensters: ${vensters}${wat ? ` (${wat === true ? "onderweg" : wat})` : ""}`);
      if (wat === "gesloten") afscheid = performance.now();
      if (vensters) clearTimeout(klok);
      else if (wat === true || wat === "onderweg") stopOver(60_000);
      else if (!nieuw) stopOver(5000);
      else stopOver(performance.now() - afscheid < 3000 ? 5000 : 600_000);
    },
  );
  await new Promise((klaar) => server.listen(0, "127.0.0.1", klaar));
  const adres = `http://127.0.0.1:${server.address().port}/`;

  const browser = await chromium.launch({ channel: "msedge" });
  const page = await browser.newPage();
  page.on("requestfailed", (v) => meld(`  Edge: verzoek ${pad(v.url())} mislukt: ${v.failure()?.errorText}`));
  page.on("pageerror", (f) => meld(`  pagina: fout ${String(f.message).slice(0, 80)}`));
  /** Wat staat er op het scherm? Bij een foutpagina van Edge de eerste regels daarvan, zonder het adres. */
  const scherm = async () => {
    try {
      if (!page.url().startsWith(adres)) {
        const tekst = await page.evaluate(() => document.body.innerText.slice(0, 160));
        return `FOUTPAGINA VAN EDGE: ${tekst.replace(/\s+/g, " ").replace(/\d+\.\d+\.\d+\.\d+/g, "<adres>")}`;
      }
      // Alleen de titel: in de uitleg kan de naam van een netwerk, vpn of proxy staan.
      return await page.evaluate(() => `"${document.getElementById("titel")?.textContent}"`);
    } catch (fout) {
      return `niet te lezen (${String(fout.message).slice(0, 60)})`;
    }
  };
  /** Klikt op de startknop en wacht tot de controle klaar is, of tot het scherm een fout toont. */
  const controle = async (wat) => {
    meld(`${wat}: klik op de startknop`);
    try {
      await page.locator("#start").click({ timeout: 5000 });
      await page.waitForFunction(() => !document.getElementById("start")?.disabled, null, { timeout: 150_000 });
    } catch (fout) {
      meld(`  klikken of wachten lukte niet (${String(fout.message).split("\n")[0].slice(0, 80)})`);
    }
    const gedaan = await page
      .locator(".gedaan li")
      .count()
      .catch(() => 0);
    meld(`  scherm: ${await scherm()}${gedaan ? ` | de app deed ${gedaan} stap(pen)` : ""}`);
  };

  try {
    await page.goto(adres);
    await controle("1. met wifi");
    if (!wifi) return meld("Geen verbonden wifi gevonden: de proef stopt hier, er is niets verbroken.");
    if (droog) return meld("Alleen meten: de proef stopt hier, er is niets verbroken.");
    startVangnet();

    // 2. De wifi valt weg en de gebruiker klikt meteen op 'Controleer opnieuw'.
    await verbreek();
    await controle("2. meteen na het wegvallen");
    await zetTerug();
    await wacht(4000);

    // 3. De wifi valt weg terwijl het venster niets doet. Daarna herlaadt de gebruiker het venster.
    await verbreek();
    meld("3. het venster doet twaalf seconden niets");
    await wacht(12_000);
    meld(`  de app ${gestopt ? "is gestopt" : "draait nog"}; scherm: ${await scherm()}`);
    meld("  het venster herladen");
    await page
      .reload({ timeout: 15_000 })
      .catch((fout) => meld(`  herladen mislukt: ${String(fout.message).split("\n")[0].slice(0, 80)}`));
    meld(`  scherm: ${await scherm()}`);
    if (!gestopt && page.url().startsWith(adres)) await controle("3. na het herladen, zonder wifi");
    await zetTerug();
    await wacht(3000);
    if (!gestopt && page.url().startsWith(adres)) await controle("4. met de wifi terug");
    meld(`Uitkomst voor ${VERSIE}: de app ${gestopt ? "STOPTE terwijl het venster openstond" : "bleef bereikbaar"}.`);
  } finally {
    await browser.close().catch(() => {});
    // Pas na het sluiten van de browser: dat sluiten start de klok nog een keer.
    await wacht(200);
    clearTimeout(klok);
    server.close();
    server.closeAllConnections();
    if (wifi && !droog) await zetTerug();
  }
}

// Vangnet: wat er ook misgaat, na zeven minuten verbindt Windows de wifi opnieuw. De namen staan alleen in de opdracht.
let vangnet;
function startVangnet() {
  if (vangnet) return;
  const naam = (s) => `'${s.replace(/'/g, "''")}'`;
  const opdracht = `Start-Sleep 420; netsh wlan connect name=${naam(wifi.profiel)} interface=${naam(wifi.naam)}`;
  vangnet = spawn(POWERSHELL, ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", opdracht], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  vangnet.unref();
}
try {
  for (const app of apps) await proef(app);
} catch (fout) {
  meld(
    `DE PROEF LIEP VAST: ${String(fout?.message ?? fout)
      .split("\n")[0]
      .slice(0, 120)}`,
  );
  if (wifi) await zetTerug().catch(() => meld("terugzetten mislukte"));
} finally {
  vangnet?.kill();
  meld(
    `Klaar. De wifi was samen ${Math.round(wegTotaal / 1000)} seconden weg. Logboek: metingen/ruw/${basename(logboek)}`,
  );
}
process.exit(0);
