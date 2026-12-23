import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, utimesSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HOOKS = join(dirname(fileURLToPath(import.meta.url)), "..", ".claude", "hooks");
// Samengesteld, zodat dit testbestand zelf geen adres bevat dat de hook tegenhoudt.
const ECHT_MAC = ["3c", "84", "6a", "12", "9f", "b1"].join(":");

function map(t) {
  const d = mkdtempSync(join(tmpdir(), "wifi-hooks-"));
  t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 3 }));
  return d;
}
function repo(t) {
  const d = map(t);
  const git = (...a) =>
    execFileSync(
      "git",
      ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "core.autocrlf=false", ...a],
      { cwd: d, stdio: "pipe" },
    );
  git("init", "-q");
  writeFileSync(join(d, ".gitignore"), ".env\nmetingen/ruw/\n");
  git("add", ".");
  git("commit", "-q", "-m", "start");
  return { d, git };
}
function draai(hook, input, env = {}) {
  const r = spawnSync(process.execPath, [join(HOOKS, hook)], {
    input: typeof input === "string" ? input : JSON.stringify(input),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_OBSIDIAN_VAULT: "", ...env },
  });
  return { code: r.status, err: r.stderr, out: r.stdout };
}
const schrijf = (d, pad, content) =>
  draai("bescherm-prive.mjs", { tool_name: "Write", cwd: d, tool_input: { file_path: join(d, pad), content } });
const commando = (d, command, tool_name = "Bash") =>
  draai("bescherm-prive.mjs", { tool_name, cwd: d, tool_input: { command } });

test("privé: .env wordt geblokkeerd, .env.example niet", (t) => {
  const { d } = repo(t);
  assert.equal(schrijf(d, ".env", "A=1").code, 2);
  assert.equal(schrijf(d, "app/.env.local", "A=1").code, 2);
  assert.equal(schrijf(d, ".env.example", "A=").code, 0);
});

test("privé: echt MAC-adres wordt geblokkeerd, in elke schrijfwijze", (t) => {
  const { d } = repo(t);
  const r = schrijf(d, "tests/uitvoer.txt", `AP BSSID : ${ECHT_MAC}`);
  assert.equal(r.code, 2);
  assert.ok(!r.err.includes(ECHT_MAC), "de melding herhaalt het adres niet");
  assert.equal(schrijf(d, "a.txt", ECHT_MAC.replaceAll(":", "-").toUpperCase()).code, 2);
});

test("privé: verzonnen adressen en gewone tekst mogen", (t) => {
  const { d } = repo(t);
  assert.equal(schrijf(d, "a.txt", "00:00:5e:00:53:01 aa:bb:cc:dd:ee:ff 00-00-00-00-00-00 ff:ff:ff:ff:ff:ff").code, 0);
  assert.equal(schrijf(d, "a.md", "om 12:30:45 op 2026-12-22, hash a1b2c3d4e5f6, fe80:12:34:56:78:9a:bc:de").code, 0);
});

test("privé: wifi-sleutel uit netsh wordt geblokkeerd, Nederlands en Engels", (t) => {
  const { d } = repo(t);
  assert.equal(schrijf(d, "a.txt", "    Key Content            : geheim123").code, 2);
  assert.equal(schrijf(d, "a.txt", "    Inhoud van sleutel     : geheim123").code, 2);
  assert.equal(schrijf(d, "a.txt", "    Key Content            : <sleutel>").code, 0);
});

test("privé: ruwe metingen mogen in metingen/ruw en buiten de repo", (t) => {
  const { d } = repo(t);
  assert.equal(schrijf(d, "metingen/ruw/thuis.txt", ECHT_MAC).code, 0);
  const elders = map(t);
  const r = draai("bescherm-prive.mjs", {
    tool_name: "Write",
    cwd: d,
    tool_input: { file_path: join(elders, "x.txt"), content: ECHT_MAC },
  });
  assert.equal(r.code, 0);
});

test("privé: Edit, MultiEdit en NotebookEdit worden ook gelezen", (t) => {
  const { d } = repo(t);
  const doe = (tool_name, extra) =>
    draai("bescherm-prive.mjs", { tool_name, cwd: d, tool_input: { file_path: join(d, "a.txt"), ...extra } }).code;
  assert.equal(doe("Edit", { old_string: "x", new_string: ECHT_MAC }), 2);
  assert.equal(doe("Edit", { old_string: ECHT_MAC, new_string: "x" }), 0);
  assert.equal(doe("MultiEdit", { edits: [{ old_string: "x", new_string: ECHT_MAC }] }), 2);
  assert.equal(
    doe("NotebookEdit", { file_path: undefined, notebook_path: join(d, "a.ipynb"), new_source: ECHT_MAC }),
    2,
  );
});

test("privé: commit met een nieuw bestand vol ruwe gegevens wordt geblokkeerd", (t) => {
  const { d } = repo(t);
  assert.equal(commando(d, "git commit -m x").code, 0);
  writeFileSync(join(d, "meting met spatie.txt"), `BSSID ${ECHT_MAC}`);
  const r = commando(d, "git add -A && git commit -m x");
  assert.equal(r.code, 2);
  assert.match(r.err, /meting met spatie\.txt/);
  assert.equal(commando(d, "git -C . commit -m x", "PowerShell").code, 2);
  assert.equal(commando(d, "git status").code, 0);
});

test("privé: geforceerd toegevoegde .env wordt bij de commit geblokkeerd", (t) => {
  const { d, git } = repo(t);
  writeFileSync(join(d, ".env"), "A=1");
  assert.equal(commando(d, "git commit -m x").code, 0);
  git("add", "-f", ".env");
  assert.equal(commando(d, "git commit -m x").code, 2);
});

test("privé: klaargezette versie telt, ook als het bestand daarna is opgeschoond", (t) => {
  const { d, git } = repo(t);
  writeFileSync(join(d, "a.txt"), ECHT_MAC);
  git("add", "a.txt");
  writeFileSync(join(d, "a.txt"), "schoon");
  assert.equal(commando(d, "git commit -m x").code, 2);
});

test("privé: ook een eerste commit en een verwijderd bestand werken", (t) => {
  const d = map(t);
  execFileSync("git", ["init", "-q"], { cwd: d });
  writeFileSync(join(d, "a.txt"), ECHT_MAC);
  assert.equal(commando(d, "git commit -m x").code, 2);
  const { d: e } = repo(t);
  rmSync(join(e, ".gitignore"));
  assert.equal(commando(e, "git commit -am x").code, 0);
});

// Een nagemaakt scripts/zoek-netwerknamen.mjs dat stopt met de gevraagde code.
function metNamenscript(d, code, melding = "") {
  mkdirSync(join(d, "scripts"), { recursive: true });
  writeFileSync(
    join(d, "scripts", "zoek-netwerknamen.mjs"),
    `console.error(${JSON.stringify(melding)});\nprocess.exit(${code});\n`,
  );
}

test("push: een gevonden netwerknaam houdt de push tegen", (t) => {
  const { d } = repo(t);
  metNamenscript(d, 1, "Netwerknaam gevonden in tests/voorbeeld.txt");
  const r = commando(d, "git push -u origin main");
  assert.equal(r.code, 2);
  assert.match(r.err, /tests\/voorbeeld\.txt/);
  assert.equal(commando(d, "git add -A; git push", "PowerShell").code, 2);
  assert.equal(commando(d, "git status").code, 0, "zonder push draait de controle niet");
});

test("push: zonder vondst, of zonder script, gaat de push door", (t) => {
  const { d } = repo(t);
  assert.equal(commando(d, "git push").code, 0, "een repo zonder het script");
  metNamenscript(d, 0);
  const r = commando(d, "git push");
  assert.equal(r.code, 0);
  assert.equal(r.out, "");
});

test("push: kon de controle niet lopen, dan gaat de push door met een waarschuwing", (t) => {
  const { d } = repo(t);
  metNamenscript(d, 2, "Windows gaf geen bruikbare netwerknamen");
  const r = commando(d, "git push");
  assert.equal(r.code, 0);
  assert.match(JSON.parse(r.out).hookSpecificOutput.additionalContext, /niet gecontroleerd/);
  metNamenscript(d, 7, "onverwachte fout");
  assert.match(JSON.parse(commando(d, "git push").out).hookSpecificOutput.additionalContext, /niet gecontroleerd/);
});

test("netwerknamen: zonder PowerShell meldt het script dat er niets gecontroleerd is", () => {
  const script = join(HOOKS, "..", "..", "scripts", "zoek-netwerknamen.mjs");
  const r = spawnSync(process.execPath, [script], { encoding: "utf8", env: { ...process.env, PATH: "", Path: "" } });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /niets gecontroleerd/);
});

test("beide hooks: onleesbare invoer houdt niets tegen", () => {
  assert.equal(draai("bescherm-prive.mjs", "geen json").code, 0);
  assert.equal(draai("herinner-vault.mjs", "geen json").code, 0);
});

function vault(t, minutenVoorNu) {
  const v = map(t);
  const p = join(v, "Wifi checker");
  mkdirSync(p);
  const f = join(p, "Logboek.md");
  writeFileSync(f, "x");
  const tijd = Date.now() / 1000 - minutenVoorNu * 60;
  utimesSync(f, tijd, tijd);
  return v;
}
const stop = (d, v, extra = {}) =>
  draai("herinner-vault.mjs", { hook_event_name: "Stop", cwd: d, ...extra }, { CLAUDE_OBSIDIAN_VAULT: v });

test("vault: herinnert als de commit nieuwer is dan de notities", (t) => {
  const { d } = repo(t);
  const uit = JSON.parse(stop(d, vault(t, 60)).out);
  assert.equal(uit.decision, "block");
  assert.match(uit.reason, /Logboek\.md/);
  assert.match(uit.reason, /\/vault-bijwerken/);
});

test("vault: zwijgt als de notities bij zijn, en de tweede keer in een beurt", (t) => {
  const { d } = repo(t);
  assert.equal(stop(d, vault(t, 0)).out, "");
  assert.equal(stop(d, vault(t, 5)).out, "");
  assert.equal(stop(d, vault(t, 60), { stop_hook_active: true }).out, "");
});

test("vault: zwijgt zonder commits", (t) => {
  const d = map(t);
  execFileSync("git", ["init", "-q"], { cwd: d });
  assert.equal(stop(d, vault(t, 60)).out, "");
});

test("vault: onbereikbare vault vraagt om vault-updates", (t) => {
  const { d, git } = repo(t);
  const weg = join(d, "bestaat-niet");
  const reden = JSON.parse(stop(d, weg).out).reason;
  assert.match(reden, /vault-updates/);
  assert.match(reden, /\/vault-bijwerken/);
  mkdirSync(join(d, "vault-updates"));
  writeFileSync(join(d, "vault-updates", "2026-12-22-test.md"), "x");
  assert.equal(stop(d, weg).out, "");
  git("add", ".");
  git("commit", "-q", "-m", "update");
  assert.equal(stop(d, weg).out, "");
});

test("opmaak: een typefout in src komt terug bij Claude, een schoon bestand niet", (t) => {
  const project = join(HOOKS, "..", "..");
  const pad = join(project, "src", `tijdelijk-${process.pid}.ts`);
  t.after(() => rmSync(pad, { force: true }));
  const bewerk = (inhoud) => {
    writeFileSync(pad, inhoud);
    return draai("opmaak-types.mjs", { tool_name: "Write", cwd: project, tool_input: { file_path: pad } });
  };
  const fout = bewerk("export const x: number = 'tekst'");
  assert.equal(fout.code, 2);
  assert.match(fout.err, /tijdelijk-.*TS2322/s);
  assert.equal(readFileSync(pad, "utf8"), 'export const x: number = "tekst";\n', "het bestand is wel opgemaakt");
  assert.equal(bewerk("export const x = 1\n").code, 0);
});

test("opmaak: bestanden buiten de repo blijven zoals ze zijn", (t) => {
  const pad = join(map(t), "a.ts");
  writeFileSync(pad, "const  x=1");
  assert.equal(draai("opmaak-types.mjs", { tool_name: "Write", tool_input: { file_path: pad } }).code, 0);
  assert.equal(readFileSync(pad, "utf8"), "const  x=1");
});
