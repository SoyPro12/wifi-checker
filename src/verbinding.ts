// Welke adapter draagt het verkeer? Eén keuze, die de metingen, de diagnose, het advies en het herstel delen.
import type { Interface, WindowsStand } from "./types.ts";

export interface Verbinding {
  /** De echte verbinding: wifi, kabel of mobiel. Bij een vpn is dat de verbinding eronder. */
  drager: Interface | undefined;
  /** De wifi-adapter waar de uitleg en de herstelstappen over gaan. */
  wifi: Interface | undefined;
  vpn: Interface | undefined;
}

export const isNoodadres = (ip: string) => ip.startsWith("169.254.");

export function kiesVerbinding({ interfaces, routeVia }: WindowsStand): Verbinding {
  // Windows laat een verbroken wifi nog een tijd haar adres en route houden. Zo'n adapter draagt niets meer.
  const via = interfaces.find((i) => i.naam === routeVia && i.actief);
  const vpn = via?.soort === "anders" ? via : undefined;
  const actief = interfaces.filter((i) => i.actief);
  const wifis = interfaces.filter((i) => i.soort === "wifi");
  const wifi =
    (via?.soort === "wifi" ? via : undefined) ??
    wifis.find((i) => i.actief && i.gateway) ??
    wifis.find((i) => i.actief) ??
    wifis[0];
  const drager =
    (vpn ? undefined : via) ??
    actief.find((i) => i.soort === "kabel" && i.gateway) ??
    (wifi?.actief ? wifi : undefined) ??
    actief.find((i) => i.soort === "mobiel") ??
    // Een kabel die erin zit maar niets krijgt. Virtuele adapters staan altijd zo en tellen niet mee.
    actief.find((i) => i.soort === "kabel" && !i.virtueel);
  return { drager, wifi, vpn };
}
