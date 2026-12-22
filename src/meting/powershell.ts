import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

const voerUit = promisify(execFile);
const SYSTEM32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
export const POWERSHELL = join(SYSTEM32, "WindowsPowerShell", "v1.0", "powershell.exe");
export const NETSH = join(SYSTEM32, "netsh.exe");
export const PS_OPTIES = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass"];

/** Draait een script uit deze map en leest de JSON die het schrijft. */
export async function script<T>(naam: string, args: string[] = [], wachtMs = 15_000): Promise<T> {
  const { stdout } = await voerUit(POWERSHELL, [...PS_OPTIES, "-File", join(import.meta.dirname, naam), ...args], {
    timeout: wachtMs,
    windowsHide: true,
    encoding: "utf8",
    maxBuffer: 1e7,
  });
  return JSON.parse(stdout) as T;
}

/** De uitvoer van netsh, ook als het commando mislukt: bij geweigerde toegang staat de reden erin. */
export async function netsh(...args: string[]): Promise<string> {
  try {
    return (await voerUit(NETSH, args, { timeout: 10_000, windowsHide: true, encoding: "utf8" })).stdout;
  } catch (fout) {
    return (fout as { stdout?: string }).stdout ?? "";
  }
}
