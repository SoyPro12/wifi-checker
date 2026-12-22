// PostToolUse-hook: maakt een bewerkt bestand op en controleert de types. Spec: docs/specs/hooks.md
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

let input;
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {
  process.exit(0);
}
const root = resolve(import.meta.dirname, "..", "..");
const doel = input.tool_input?.file_path;
if (!doel) process.exit(0);
const rel = relative(root, resolve(input.cwd ?? root, doel));
const modules = join(root, "node_modules");
if (rel.startsWith("..") || isAbsolute(rel) || !existsSync(modules)) process.exit(0);

const draai = (...args) => spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });
const fouten = [];
// Prettier volgt zelf .prettierignore en slaat onbekende bestandstypes over.
const opmaak = draai(join(modules, "prettier", "bin", "prettier.cjs"), "--write", "--ignore-unknown", rel);
if (opmaak.status) fouten.push(`Prettier kan ${rel} niet lezen:\n${opmaak.stderr.trim()}`);
if (/^(src|web|tests)[\\/].*\.(ts|js)$/.test(rel)) {
  const types = draai(join(modules, "typescript", "bin", "tsc"), "--noEmit", "--pretty", "false");
  if (types.status) fouten.push(`De types kloppen niet:\n${(types.stdout + types.stderr).trim()}`);
}
if (fouten.length) {
  console.error(fouten.join("\n\n"));
  process.exit(2); // Claude ziet de fouten; de bewerking zelf blijft staan.
}
