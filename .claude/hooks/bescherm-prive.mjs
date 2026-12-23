// PreToolUse-hook: houdt .env-bestanden, ruwe wifi-metingen en echte netwerknamen uit de repo.
// Spec en beperkingen: docs/specs/hooks.md
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";

const RUW = "metingen/ruw/";
const NAMENSCRIPT = "scripts/zoek-netwerknamen.mjs";
const MAX_BYTES = 5_000_000;
const MAC =
  /(?<![0-9a-z])(?<!\b[0-9a-f]{1,4}[:-])[0-9a-f]{2}([:-])(?:[0-9a-f]{2}\1){4}[0-9a-f]{2}(?![0-9a-z]|[:-][0-9a-f])/gi;
const VERZONNEN = /^(?:00005e0053..|aabbccddeeff|0{12}|f{12})$/;
const SLEUTEL = /^[ \t]*(?:Key Content|Inhoud van (?:de )?sleutel|Sleutelinhoud)[ \t]*:[ \t]*(?!<)\S/im;

const isEnv = (pad) => {
  const naam = basename(pad).toLowerCase();
  return /^\.env(\..+)?$/.test(naam) && !/\.(example|sample|template)$/.test(naam);
};
function ruweMeting(tekst) {
  if (SLEUTEL.test(tekst)) return "een wifi-sleutel";
  for (const [adres] of tekst.matchAll(MAC)) {
    if (!VERZONNEN.test(adres.replace(/[:-]/g, "").toLowerCase())) return "een echt hardware-adres (MAC of BSSID)";
  }
  return null;
}
const git = (map, ...args) =>
  execFileSync("git", args, { cwd: map, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1e8 });
function hoofdmap(map) {
  try {
    return git(map, "rev-parse", "--show-toplevel").trim();
  } catch {
    return null;
  }
}
// realpath, zodat korte Windows-namen en symlinks dezelfde map opleveren. Het bestand zelf hoeft nog niet te bestaan.
function echt(pad) {
  try {
    return realpathSync.native(pad);
  } catch {
    const ouder = dirname(pad);
    return ouder === pad ? pad : resolve(echt(ouder), basename(pad));
  }
}
function inRepo(root, pad) {
  const rel = relative(echt(root), echt(pad)).replaceAll("\\", "/");
  return rel.startsWith("../") || rel === ".." || isAbsolute(rel) ? null : rel;
}
function blokkeer(regels) {
  console.error(
    `Tegengehouden, want dit hoort niet in de repo:\n${regels.map((r) => `- ${r}`).join("\n")}\n` +
      `Bewaar ruwe metingen in ${RUW} (git negeert die map) en gebruik in tests en documentatie verzonnen waarden, ` +
      "zoals het adres 00:00:5E:00:53:01. Voor .env: pas .env.example aan, of vraag Jonas om .env zelf te wijzigen.",
  );
  process.exit(2);
}

function controleerBewerking(tool, map) {
  const doel = tool.file_path ?? tool.notebook_path;
  if (!doel) return;
  if (isEnv(doel)) blokkeer([`${basename(doel)}: een .env-bestand kan geheimen bevatten`]);
  const root = hoofdmap(map);
  const rel = root && inRepo(root, resolve(map, doel));
  if (!rel || rel.startsWith(RUW)) return;
  const nieuw = [tool.content, tool.new_string, tool.new_source, ...(tool.edits ?? []).map((e) => e.new_string)];
  const reden = ruweMeting(nieuw.filter((s) => typeof s === "string").join("\n"));
  if (reden) blokkeer([`${rel}: bevat ${reden}`]);
}

function controleerCommit(map) {
  const root = hoofdmap(map);
  if (!root) return;
  const lijst = (...args) =>
    git(root, ...args)
      .split("\0")
      .filter(Boolean);
  // Een commando kan zelf nog "git add" doen, dus ook wat nog niet klaarstaat telt mee.
  const klaar = lijst("diff", "--cached", "--name-only", "--diff-filter=d", "-z");
  const werkmap = [...lijst("ls-files", "-m", "-z"), ...lijst("ls-files", "-o", "--exclude-standard", "-z")];
  const fout = new Set();
  const bekijk = (pad, lees) => {
    if (isEnv(pad)) return fout.add(`${pad}: een .env-bestand kan geheimen bevatten`);
    let tekst;
    try {
      tekst = lees();
    } catch {
      return; // verwijderd of onleesbaar
    }
    const reden = tekst && ruweMeting(tekst);
    if (reden) fout.add(`${pad}: bevat ${reden}`);
  };
  // Wat klaarstaat en sindsdien wijzigde, verschilt van het bestand op schijf: lees dan ook de versie uit git.
  for (const pad of klaar) if (werkmap.includes(pad)) bekijk(pad, () => git(root, "show", `:${pad}`));
  for (const pad of new Set([...klaar, ...werkmap])) {
    const vol = resolve(root, pad);
    bekijk(pad, () => (statSync(vol).size > MAX_BYTES ? "" : readFileSync(vol, "utf8")));
  }
  if (fout.size) blokkeer([...fout]);
}

// Het script kent de netwerken van deze laptop en toont alleen de plek, nooit de naam. 0: niets gevonden, 1: gevonden.
function controleerPush(map) {
  const root = hoofdmap(map);
  if (!root || !existsSync(resolve(root, NAMENSCRIPT))) return;
  const r = spawnSync(process.execPath, [NAMENSCRIPT], { cwd: root, encoding: "utf8", timeout: 45_000 });
  const melding = `${r.stderr ?? ""}`.trim();
  if (r.status === 0) return;
  if (r.status === 1) {
    console.error(
      `De push is tegengehouden, want er staat een echte netwerknaam in de repo:\n${melding}\n` +
        "Vervang de naam door iets als Voorbeeldnetwerk. Staat hij in een commit, haal hem dan ook uit de geschiedenis " +
        "voor je pusht, en vraag Jonas eerst als die commit al op GitHub staat.",
    );
    process.exit(2);
  }
  // Geen wifi-profielen, geen Windows of een fout: tegenhouden helpt dan niet, maar Claude moet het weten.
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        additionalContext:
          `De netwerknamen zijn voor deze push niet gecontroleerd (${NAMENSCRIPT} gaf: ${melding || "geen uitleg"}). ` +
          "Meld dat aan Jonas als er nieuwe tests, voorbeelden of documentatie in de push zitten.",
      },
    }),
  );
}

let input;
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {
  process.exit(0);
}
const tool = input.tool_input ?? {};
const map = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
if (typeof tool.command === "string") {
  if (/\bgit\b[^\n;|&]*\bcommit\b/.test(tool.command)) controleerCommit(map);
  if (/\bgit\b[^\n;|&]*\bpush\b/.test(tool.command)) controleerPush(map);
} else {
  controleerBewerking(tool, map);
}
