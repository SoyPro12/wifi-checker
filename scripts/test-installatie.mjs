// Probeert het installatiebestand echt uit: installeren, starten via de snelkoppeling, bijwerken terwijl de app
// draait en alles weer verwijderen. Draait alleen op GitHub Actions, want het installeert en verwijdert echt.
// Op een eigen pc kan het met --op-deze-pc, als Wifi checker er niet op staat.
// Gebruik: node scripts/test-installatie.mjs dist/Wifi-checker-Setup-<versie>.exe
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as wacht } from "node:timers/promises";

const root = join(import.meta.dirname, "..");
assert.ok(
  process.env.GITHUB_ACTIONS === "true" || process.argv.includes("--op-deze-pc"),
  "Deze test installeert en verwijdert Wifi checker echt. Buiten GitHub Actions alleen met --op-deze-pc.",
);
const setup = resolve(process.argv[2] ?? "");
assert.ok(existsSync(setup) && setup.endsWith(".exe"), "Geef het pad van het installatiebestand mee.");
const versie = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const appId = /^AppId=\{(\{[0-9A-F-]+\})/m.exec(readFileSync(join(root, "installatie", "wifi-checker.iss"), "utf8"))[1];

const ps = (script) =>
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" }).trim();
const app = join(process.env.LOCALAPPDATA, "Programs", "Wifi checker");
const node = join(app, "runtime", "node.exe");
const snelkoppelingen = [
  join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", "Wifi checker.lnk"),
  join(ps("[Environment]::GetFolderPath('Desktop')"), "Wifi checker.lnk"),
];
const sleutel = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${appId}_is1`;
const stil = ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"];

const inWindows = () => {
  try {
    return execFileSync("reg.exe", ["query", sleutel, "/v", "DisplayVersion"], { encoding: "utf8", stdio: "pipe" });
  } catch {
    return "";
  }
};
/** Hoe vaak de Node uit de installatiemap draait. */
const draait = () =>
  Number(ps(`@(Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${node}' }).Count`));
const kenmerk = async () => {
  try {
    return await (await fetch("http://127.0.0.1:4785/api/app", { signal: AbortSignal.timeout(1000) })).json();
  } catch {
    return null;
  }
};
async function tot(wat, klopt, seconden = 30) {
  for (let i = 0; i < seconden * 4; i++) {
    if (await klopt()) return;
    await wacht(250);
  }
  assert.fail(`Na ${seconden} seconden nog niet: ${wat}`);
}
const klik = () => spawn("cmd.exe", ["/c", "start", "", snelkoppelingen[0]], { stdio: "ignore" });
const stap = (tekst) => console.log(`- ${tekst}`);

const poortBezet = () =>
  new Promise((klaar) => {
    const s = net.connect(4785, "127.0.0.1");
    s.once("connect", () => (s.destroy(), klaar(true))).once("error", () => klaar(false));
  });

assert.ok(
  !existsSync(app) && !inWindows() && !snelkoppelingen.some((pad) => existsSync(pad)),
  "Wifi checker of een snelkoppeling ernaar staat al op deze pc. Deze test zou die verwijderen.",
);
assert.equal(await poortBezet(), false, "Op poort 4785 draait al iets.");

try {
  await test();
} catch (fout) {
  // Laat geen halve installatie achter: de volgende keer zou de test dan weigeren.
  if (existsSync(join(app, "unins000.exe"))) execFileSync(join(app, "unins000.exe"), stil);
  throw fout;
}

async function test() {
  execFileSync(setup, stil);
  for (const pad of [node, join(app, "src", "start.ts"), join(app, "src", "stop.ps1"), ...snelkoppelingen])
    assert.ok(existsSync(pad), `Na het installeren ontbreekt ${pad}`);
  assert.ok(inWindows().includes(versie), "Windows kent de app niet met deze versie.");
  stap(
    `geïnstalleerd zonder beheerdersrechten, versie ${versie}, met een snelkoppeling in het startmenu en op het bureaublad`,
  );

  klik();
  await tot("de app antwoordt na een klik op de snelkoppeling", async () => (await kenmerk())?.versie === versie);
  assert.match(await (await fetch("http://127.0.0.1:4785/")).text(), /<title>Wifi checker<\/title>/);
  assert.equal(draait(), 1);
  stap("de snelkoppeling start de app, en die toont de pagina");

  klik();
  await wacht(4000);
  assert.equal(draait(), 1, "Een tweede klik hoort geen tweede app te starten.");
  stap("een tweede klik start geen tweede app");

  execFileSync(setup, stil);
  assert.equal(draait(), 0, "Bijwerken hoort de draaiende app te stoppen.");
  assert.ok(existsSync(node));
  stap("opnieuw installeren over een draaiende app lukt en stopt die app");

  klik();
  await tot("de app antwoordt na het bijwerken", async () => (await kenmerk())?.versie === versie);
  execFileSync(join(app, "unins000.exe"), stil);
  await tot("de map van de app is weg", () => !existsSync(app));
  for (const pad of snelkoppelingen) assert.ok(!existsSync(pad), `Na het verwijderen staat er nog ${pad}`);
  assert.equal(inWindows(), "", "Windows kent de app nog.");
  assert.equal(draait(), 0);
  stap("verwijderen terwijl de app draait haalt de map, de snelkoppelingen en de vermelding in Windows weg");
  console.log("Het installatiebestand werkt.");
}
