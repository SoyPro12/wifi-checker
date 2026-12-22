// Zet de app klaar in dist/app en maakt er met --installatie een installatiebestand van.
// Gebruik: node scripts/bouw-installatie.mjs [--installatie]. Spec: docs/specs/installatie.md
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const root = join(import.meta.dirname, "..");
const lees = (pad) => readFileSync(join(root, pad), "utf8");

export const versie = () => JSON.parse(lees("package.json")).version;

/** De Node-versie die meegaat, met de controlesom van de officiële zip. */
export function runtime() {
  const node = lees(".node-version").trim();
  const sha256 = JSON.parse(lees("installatie/runtime.json")).node[node];
  if (!sha256) throw new Error(`Geen controlesom voor Node ${node} in installatie/runtime.json.`);
  return { node, sha256, zip: `node-v${node}-win-x64.zip` };
}

/** Alleen wat in git staat gaat mee, zodat een losse meting of notitie nooit in het installatiebestand belandt. */
export function appBestanden() {
  return execFileSync("git", ["ls-files", "-z", "src", "web"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
}

export function controleer(inhoud, sha256, naam) {
  const gevonden = createHash("sha256").update(inhoud).digest("hex");
  if (gevonden !== sha256) throw new Error(`${naam} heeft een andere controlesom dan verwacht (${gevonden}).`);
}

const klopt = (pad, sha256) => createHash("sha256").update(readFileSync(pad)).digest("hex") === sha256;

async function haalNode({ node, sha256, zip }) {
  const pad = join(root, "dist", "cache", zip);
  // Een half opgehaald bestand van een vorige keer telt niet: dan opnieuw.
  if (existsSync(pad) && klopt(pad, sha256)) return pad;
  const adres = `https://nodejs.org/dist/v${node}/${zip}`;
  console.log(`Node ${node} ophalen van ${adres}`);
  const antwoord = await fetch(adres);
  if (!antwoord.ok) throw new Error(`Ophalen mislukt: ${antwoord.status}`);
  const inhoud = Buffer.from(await antwoord.arrayBuffer());
  controleer(inhoud, sha256, zip);
  mkdirSync(dirname(pad), { recursive: true });
  writeFileSync(`${pad}.deel`, inhoud);
  renameSync(`${pad}.deel`, pad);
  return pad;
}

function vindIscc() {
  const mappen = [
    process.env["ProgramFiles(x86)"],
    process.env.ProgramFiles,
    join(process.env.LOCALAPPDATA ?? "", "Programs"),
  ];
  const pad = mappen.map((map) => join(map ?? "", "Inno Setup 6", "ISCC.exe")).find((p) => existsSync(p));
  if (!pad)
    throw new Error("Inno Setup 6 staat niet op deze pc. GitHub Actions bouwt het installatiebestand bij elke push.");
  return pad;
}

async function bouw(metInstallatie) {
  const app = join(root, "dist", "app");
  rmSync(app, { recursive: true, force: true });

  const bestanden = appBestanden();
  for (const pad of bestanden) cpSync(join(root, pad), join(app, pad));
  // De app heeft uit package.json alleen de versie nodig, en "type" om de imports te laten werken.
  const pakket = { name: "wifi-checker", version: versie(), private: true, type: "module" };
  writeFileSync(join(app, "package.json"), `${JSON.stringify(pakket, null, 2)}\n`);

  const node = runtime();
  const zip = await haalNode(node);
  const map = zip.slice(0, -".zip".length);
  rmSync(map, { recursive: true, force: true });
  // De tar van Windows zelf leest zip-bestanden; die van Git niet.
  const tar = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  const uit = dirname(map).replaceAll("\\", "/");
  const inZip = map.slice(dirname(map).length + 1);
  execFileSync(tar, ["-xf", zip, "-C", uit, `${inZip}/node.exe`, `${inZip}/LICENSE`]);
  mkdirSync(join(app, "runtime"));
  mkdirSync(join(app, "licenties"));
  renameSync(join(map, "node.exe"), join(app, "runtime", "node.exe"));
  renameSync(join(map, "LICENSE"), join(app, "licenties", "Node.js.txt"));
  rmSync(map, { recursive: true });

  // Start de app uit de map, zoals het installatiebestand dat later doet.
  const gemeld = execFileSync(join(app, "runtime", "node.exe"), ["--version"], { encoding: "utf8" }).trim();
  if (gemeld !== `v${node.node}`) throw new Error(`De runtime meldt ${gemeld} in plaats van v${node.node}.`);
  console.log(`dist/app: ${bestanden.length} bestanden van de app en Node ${node.node}.`);
  if (!metInstallatie) return;

  const iss = join(root, "installatie", "wifi-checker.iss");
  execFileSync(vindIscc(), ["/Qp", `/DVersie=${versie()}`, iss], { stdio: "inherit" });
  console.log(`dist/Wifi-checker-Setup-${versie()}.exe is klaar.`);
}

if (import.meta.main) await bouw(process.argv.includes("--installatie"));
