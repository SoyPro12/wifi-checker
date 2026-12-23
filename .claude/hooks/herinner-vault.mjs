// Stop-hook: herinnert aan de vault als de laatste commit nieuwer is dan de projectnotities.
// Spec: docs/specs/hooks.md
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const PROJECTMAP = "Wifi checker";
const SPELING_MS = 15 * 60 * 1000;

let input;
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {
  process.exit(0);
}
if (input.stop_hook_active) process.exit(0);

const git = (...args) =>
  execFileSync("git", args, {
    cwd: input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd(),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();

let commit;
try {
  commit = Number(git("log", "-1", "--format=%ct")) * 1000;
} catch {
  process.exit(0); // geen repo of nog geen commits
}

const vault = process.env.CLAUDE_OBSIDIAN_VAULT || join(homedir(), "Obsidian Vault", "Obsidian Vault");
const notities = join(vault, PROJECTMAP);
let vraag = null;
if (existsSync(notities)) {
  const laatst = Math.max(
    0,
    ...readdirSync(notities)
      .filter((f) => f.endsWith(".md"))
      .map((f) => statSync(join(notities, f)).mtimeMs),
  );
  if (commit > laatst + SPELING_MS) {
    vraag = `Er is gecommit na de laatste wijziging in de vault. Draai de skill /vault-bijwerken voor de notities in "${notities}": een ingang in Logboek.md, Beslissingen.md als er iets beslist is, de status en open punten in de hub, en Architectuur.md bij een structurele wijziging.`;
  }
} else {
  const inCommit = git("log", "-1", "--name-only", "--format=", "--", "vault-updates");
  const nieuw = git("status", "--porcelain", "--", "vault-updates");
  if (!inCommit && !nieuw) {
    vraag =
      "Er is gecommit en de vault is hier niet bereikbaar. Draai de skill /vault-bijwerken: schrijf de update als vault-updates/JJJJ-MM-DD-<onderwerp>.md en commit hem mee.";
  }
}
if (vraag) {
  console.log(
    JSON.stringify({
      decision: "block",
      reason: `${vraag} Is de taak nog niet af, stop dan gewoon; de herinnering komt later terug.`,
    }),
  );
}
