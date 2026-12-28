// Wat er in het installatiebestand gaat. Het installeren zelf test scripts/test-installatie.mjs op GitHub.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { appBestanden, controleer, runtime, versie } from "../scripts/bouw-installatie.mjs";

const root = join(import.meta.dirname, "..");
const lees = (pad) => readFileSync(join(root, pad), "utf8");

test("alleen de app zelf gaat mee, geen tests, metingen of instellingen", () => {
  const bestanden = appBestanden();
  for (const pad of bestanden) assert.match(pad, /^(src|web)\//);
  for (const nodig of [
    "src/start.ts",
    "src/stop.ps1",
    "src/venster.ps1",
    "src/meting/windows.ps1",
    "web/index.html",
    "web/icoon.ico",
  ])
    assert.ok(bestanden.includes(nodig), `${nodig} ontbreekt`);
});

test("de Node die meegaat heeft een controlesom, en is de Node waarmee de tests draaien", () => {
  const { node, sha256, zip } = runtime();
  assert.match(sha256, /^[0-9a-f]{64}$/);
  assert.equal(zip, `node-v${node}-win-x64.zip`);
  if (process.env.CI) assert.equal(process.version, `v${node}`);
});

test("een bestand met een andere controlesom wordt geweigerd", () => {
  const goed = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"; // sha256 van "abc"
  controleer(Buffer.from("abc"), goed, "abc.zip");
  assert.throws(() => controleer(Buffer.from("abd"), goed, "abc.zip"), /andere controlesom/);
});

test("de snelkoppeling start bestanden die echt meegaan", () => {
  const iss = lees("installatie/wifi-checker.iss");
  const start = /^#define Start '(.+)'$/m.exec(iss)?.[1] ?? "";
  const paden = [...start.matchAll(/\{app\}\\([^"]+)/g)].map((m) => m[1].replaceAll("\\", "/"));
  assert.deepEqual(paden, ["runtime/node.exe", "src/start.ts"]);
  assert.ok(appBestanden().includes("src/start.ts"));
  const stop = /\{app\}\\(src\\stop\.ps1)/.exec(iss)?.[1].replaceAll("\\", "/");
  assert.ok(appBestanden().includes(stop), "het script dat de app stopt, gaat mee");
  assert.doesNotMatch(iss, /[^\x00-\x7f]/, "Inno Setup leest dit bestand het veiligst als gewone ASCII.");
});

test("de versie komt op één plek vandaan", () => {
  assert.match(versie(), /^\d+\.\d+\.\d+$/);
  assert.match(lees("installatie/wifi-checker.iss"), /^AppVersion=\{#Versie\}$/m);
  assert.equal(JSON.parse(lees("package-lock.json")).version, versie());
});
