// Zet de versie uit package.json op deze laptop, met het installatiebestand van de groene run op GitHub.
// Gebruik:
//   node scripts/zet-op-laptop.mjs --haal-op      haalt het installatiebestand van de run van deze commit op
//   node scripts/zet-op-laptop.mjs --installeer   installeert wat is opgehaald, wacht tot dat klaar is en kijkt na
//   node scripts/zet-op-laptop.mjs                kijkt alleen na wat er nu geïnstalleerd is, en verandert niets
// Installeren en nakijken horen in het Terminal-paneel: de shell van de Claude-app ziet een eigen kopie van
// AppData en het register. --installeer weigert als de app draait, tenzij --app-mag-sluiten erbij staat.
// Geef die vlag alleen na Jonas' ja, want ze sluit zijn venster.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wacht } from "node:timers/promises";

const root = join(import.meta.dirname, "..");
const lees = (pad) => readFileSync(pad, "utf8");
const versie = JSON.parse(lees(join(root, "package.json"))).version;
const appId = /^AppId=\{(\{[0-9A-F-]+\})/m.exec(lees(join(root, "installatie", "wifi-checker.iss")))[1];
const map = join(root, "dist", `setup-${versie}`);
const setup = join(map, `Wifi-checker-Setup-${versie}.exe`);
const vlag = (naam) => process.argv.includes(naam);

function stop(tekst) {
  console.error(tekst);
  process.exit(1);
}
if (process.platform !== "win32") stop("Dit script werkt alleen op de Windows-laptop.");

const doe = (programma, args, opties = {}) =>
  execFileSync(programma, args, { cwd: root, encoding: "utf8", stdio: "pipe", ...opties }).trim();
const ps = (script) => doe("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script]);
const app = join(process.env.LOCALAPPDATA, "Programs", "Wifi checker");
const node = join(app, "runtime", "node.exe");
/** Hoe vaak de Node uit de installatiemap draait. */
const draait = () =>
  Number(ps(`@(Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${node}' }).Count`));
const installeertNog = () =>
  Number(ps("@(Get-Process -Name 'Wifi-checker-Setup*' -ErrorAction SilentlyContinue).Count")) > 0;

function haalOp() {
  const commit = doe("git", ["rev-parse", "HEAD"]);
  const runs = JSON.parse(
    doe("gh", [
      "run",
      "list",
      "--workflow",
      "Tests",
      "--commit",
      commit,
      "--limit",
      "1",
      "--json",
      "databaseId,status,conclusion",
    ]),
  );
  const run = runs[0];
  if (!run) stop(`Voor commit ${commit.slice(0, 7)} is er geen run op GitHub. Is de commit gepusht?`);
  if (run.status !== "completed") stop(`De run van commit ${commit.slice(0, 7)} loopt nog (${run.status}).`);
  if (run.conclusion !== "success")
    stop(`De run van commit ${commit.slice(0, 7)} is niet groen (${run.conclusion}). Er is niets opgehaald.`);
  rmSync(map, { recursive: true, force: true });
  doe("gh", ["run", "download", String(run.databaseId), "--name", "Wifi-checker-Setup", "--dir", map]);
  if (!existsSync(setup))
    stop(`In de run zit geen ${setup}. Staat versie ${versie} uit package.json ook in de gepushte commit?`);
  const som = createHash("sha256").update(readFileSync(setup)).digest("hex");
  console.log(`Opgehaald uit run ${run.databaseId} (commit ${commit.slice(0, 7)}): ${setup}`);
  console.log(`${(statSync(setup).size / 1e6).toFixed(1)} MB, SHA-256 ${som}`);
}

async function installeer() {
  if (!existsSync(setup)) stop(`Er is nog geen installatiebestand voor ${versie}. Draai eerst --haal-op.`);
  if (draait() && !vlag("--app-mag-sluiten"))
    stop(
      "Wifi checker draait nu. Installeren sluit het venster van Jonas. Vraag het hem, of wacht tot de app dicht is.",
    );
  console.log(`Installeren van ${versie}...`);
  execFileSync(setup, ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"], { stdio: "ignore" });
  // Het installatieprogramma kan terugkeren terwijl het nog bezig is.
  for (let i = 0; installeertNog(); i++) {
    if (i > 240) stop("Na twee minuten is het installatieprogramma nog bezig. Er is niets nagekeken.");
    await wacht(500);
  }
}

async function kijkNa() {
  const sleutel = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${appId}_is1`;
  let inWindows = "";
  try {
    inWindows = /DisplayVersion\s+REG_SZ\s+(\S+)/.exec(doe("reg.exe", ["query", sleutel, "/v", "DisplayVersion"]))?.[1];
  } catch {
    // de app staat niet in de lijst van Windows
  }
  let inMap = "";
  try {
    inMap = JSON.parse(lees(join(app, "package.json"))).version;
  } catch {
    // geen installatie in deze map
  }
  const bureaublad = ps("[Environment]::GetFolderPath('Desktop')");
  const punten = [
    [`de bestanden in ${app} zijn van versie ${versie}`, inMap === versie, inMap || "niets gevonden"],
    ["de meegeleverde Node staat er", existsSync(node)],
    ["src\\start.ts en src\\stop.ps1 staan er", ["start.ts", "stop.ps1"].every((b) => existsSync(join(app, "src", b)))],
    [`Windows kent de app met versie ${versie}`, inWindows === versie, inWindows || "niet in de lijst"],
    [
      "snelkoppeling in het startmenu",
      existsSync(join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", "Wifi checker.lnk")),
    ],
    ["snelkoppeling op het bureaublad", existsSync(join(bureaublad, "Wifi checker.lnk"))],
  ];
  for (const [wat, goed, gevonden] of punten)
    console.log(`${goed ? "goed" : "FOUT"}  ${wat}${!goed && gevonden ? ` (gevonden: ${gevonden})` : ""}`);

  // Alleen kijken: /api/app start geen meting en houdt de app niet open.
  if (draait()) {
    let meldt = "geen antwoord";
    try {
      meldt = (await (await fetch("http://127.0.0.1:4785/api/app", { signal: AbortSignal.timeout(1500) })).json())
        .versie;
    } catch {
      // de app antwoordt niet
    }
    console.log(`De app draait nu en meldt versie: ${meldt}`);
  } else {
    console.log("De app draait nu niet. Het script start haar niet: dat doet Jonas met het icoon.");
  }
  const fout = punten.filter(([, goed]) => !goed).length;
  console.log(
    fout ? `${fout} van de ${punten.length} punten kloppen niet.` : `Versie ${versie} staat goed op de laptop.`,
  );
  process.exit(fout ? 1 : 0);
}

if (vlag("--haal-op")) haalOp();
else {
  if (vlag("--installeer")) await installeer();
  await kijkNa();
}
