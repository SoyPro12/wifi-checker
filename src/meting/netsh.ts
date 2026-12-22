// Leest `netsh wlan show interfaces`. De labels zijn vertaald, dus dit kijkt waar het kan naar de waarden.
import type { Band, WifiVerbinding } from "../types.ts";

export const isGeweigerd = (tekst: string) => /ms-settings:privacy-location/i.test(tekst);

/** Met twee wifi-adapters staan er twee blokken onder elkaar. Geeft alles terug als het blok niet te vinden is. */
export const blokVan = (tekst: string, naam: string) =>
  tekst.split(/\r?\n[ \t]*\r?\n/).find((blok) => {
    const eerste = /^\s+\S.*?\s*:\s(.*)$/m.exec(blok);
    return eerste?.[1]?.trim() === naam;
  }) ?? tekst;

export function leesInterface(tekst: string, ssid: string | null): WifiVerbinding | null {
  const regels = tekst.split(/\r?\n/).flatMap((regel) => {
    const m = /^\s+(\S.*?)\s*:\s(.*)$/.exec(regel);
    return m ? [{ label: m[1]!, waarde: m[2]!.trim() }] : [];
  });
  const waarde = (test: (r: { label: string; waarde: string }) => boolean) => regels.find(test)?.waarde ?? null;
  const getal = (tekst: string | null) => {
    const n = tekst === null ? NaN : Number.parseFloat(tekst.replace(",", "."));
    return Number.isFinite(n) ? n : null;
  };

  const signaal = waarde((r) => /^\d{1,3}\s?%$/.test(r.waarde));
  if (signaal === null) return null; // zonder signaal is er geen verbinding
  const band = waarde((r) => /^(2[.,]4|5|6)\s?GHz$/.test(r.waarde));
  const snelheden = regels.filter((r) => /\((Mbps|Mbits?\/s)\)/i.test(r.label)).map((r) => getal(r.waarde));
  const kanaal = getal(waarde((r) => /^(channel|canal|kanaal|kanal)\b/i.test(r.label)));
  const procent = getal(signaal)!;
  return {
    ssid,
    signaalProcent: procent,
    // Oudere Windows-versies geven alleen een percentage. Windows rekent -100 tot -50 dBm om naar 0 tot 100%.
    rssi: getal(waarde((r) => /^rssi$/i.test(r.label))) ?? Math.round(procent / 2 - 100),
    band: leesBand(band) ?? bandVanKanaal(kanaal),
    kanaal,
    standaard: waarde((r) => /^802\.11\w+$/.test(r.waarde)),
    beveiliging:
      /\b(WPA3|WPA2|WPA|WEP|OWE)\b/i.exec(waarde((r) => /^(WPA|WEP|OWE)/i.test(r.waarde)) ?? "")?.[1] ?? null,
    ontvangstMbps: snelheden[0] ?? null,
    zendMbps: snelheden[1] ?? null,
  };
}

const leesBand = (tekst: string | null): Band | null =>
  !tekst ? null : tekst.startsWith("2") ? "2,4 GHz" : tekst.startsWith("5") ? "5 GHz" : "6 GHz";
// Kanalen van 6 GHz overlappen met die van 2,4 en 5 GHz, maar oudere Windows-versies zonder bandregel kennen geen 6 GHz.
const bandVanKanaal = (kanaal: number | null): Band | null =>
  kanaal === null ? null : kanaal <= 14 ? "2,4 GHz" : "5 GHz";

export function kanaalVanFrequentie(khz: number): { band: Band; kanaal: number } | null {
  const mhz = Math.round(khz / 1000);
  if (mhz === 2484) return { band: "2,4 GHz", kanaal: 14 };
  if (mhz >= 2412 && mhz <= 2472) return { band: "2,4 GHz", kanaal: (mhz - 2407) / 5 };
  if (mhz >= 5150 && mhz < 5925) return { band: "5 GHz", kanaal: (mhz - 5000) / 5 };
  if (mhz >= 5925 && mhz <= 7125) return { band: "6 GHz", kanaal: (mhz - 5950) / 5 };
  return null;
}
