// Voegt de losse metingen samen. Trekt geen conclusies: dat doen diagnose.ts en advies.ts.
import type {
  Interface,
  Meting,
  Netwerk,
  OptimaliseerMeting,
  PingReeks,
  Scan,
  WifiVerloop,
  WindowsStand,
} from "../types.ts";
import { kiesVerbinding } from "../verbinding.ts";
import { dnsTijd, type Doelen, INTERNET, meetBereik, tast } from "./bereik.ts";
import { blokVan, isGeweigerd, kanaalVanFrequentie, leesInterface } from "./netsh.ts";
import { netsh, script } from "./powershell.ts";
import { meetSnelheid } from "./snelheid.ts";

export interface RuweStand {
  interfaces: {
    naam: string;
    omschrijving: string;
    type: string;
    actief: boolean;
    ipv4: string[];
    ipv6: string[];
    gateways: string[];
    dns: string[];
    dnsVast?: boolean;
  }[];
  bron: string[];
  dienst: string;
  radio: string;
  ssid: string | null;
  profiel: string | null;
  bekendeNetwerken: string[];
  datalimiet: boolean;
  uitgeschakeld: string | null;
  proxy: string | null;
  proxyScript?: boolean;
  /** Het logboek van de wifi-dienst over het voorbije uur. null: niet te lezen. */
  verloop?: RuweGebeurtenis[] | null;
}

/** 8001: verbonden. 8003: verbinding verbroken. 8002: verbinden mislukt. */
export interface RuweGebeurtenis {
  id: number;
  profiel: string;
  /** Seconden geleden. */
  geleden: number;
  reden: number | null;
}

/** Mislukt verbinden zo kort na het wegvallen, dan was het netwerk zelf weg. */
const KORT_ERNA = 120;
/** De reden die Windows noteert als de gebruiker of een programma de verbinding zelf verbrak. */
const ZELF_VERBROKEN = 2;

/**
 * Telt per netwerk hoe vaak de verbinding wegviel en hoe vaak Windows het netwerk daarna niet terugvond.
 * Een verbinding die de gebruiker of de app zelf verbrak, telt niet als verdwenen, ook niet als verbinden daarna mislukt.
 */
export function leesVerloop(ruw: RuweGebeurtenis[] | null | undefined): WifiVerloop[] | null {
  if (!ruw) return null;
  const perNetwerk = new Map<string, WifiVerloop & { open: number | null }>();
  for (const g of [...ruw].sort((a, b) => b.geleden - a.geleden)) {
    if (!g.profiel) continue;
    let v = perNetwerk.get(g.profiel);
    if (!v)
      perNetwerk.set(
        g.profiel,
        (v = { profiel: g.profiel, verbroken: 0, verdwenen: 0, laatstVerdwenen: null, open: null }),
      );
    if (g.id === 8003) {
      v.verbroken++;
      v.open = g.reden === ZELF_VERBROKEN ? null : g.geleden;
    } else if (g.id === 8001) {
      v.open = null;
    } else if (g.id === 8002 && v.open !== null && v.open - g.geleden <= KORT_ERNA) {
      v.verdwenen++;
      v.laatstVerdwenen = v.open;
      v.open = null;
    }
  }
  return [...perNetwerk.values()].map(({ open: _, ...v }) => v);
}

const VPN =
  /\b(vpn|tap|tun|tunnel|wintun|wireguard|tailscale|zerotier)\b|tap-windows|openvpn|anyconnect|fortinet|pangp|globalprotect|juniper|sonicwall|check point/i;
const VIRTUEEL = /virtual|vmware|hyper-v|host-only|loopback|npcap/i;
const RADIO: Record<string, WindowsStand["radio"]> = { On: "aan", Off: "uit", Disabled: "geblokkeerd" };

export function leesStand(ruw: RuweStand): WindowsStand {
  // Alleen een adapter die verbonden is, kan het verkeer dragen. Een wifi die net verbroken is, heeft haar adres nog.
  const route = ruw.interfaces.find(
    (i) => i.actief && ruw.bron.some((adres) => i.ipv4.includes(adres) || i.ipv6.includes(adres)),
  );
  const interfaces = ruw.interfaces.map((i): Interface => {
    const gateways = i.gateways.filter((g) => g !== "0.0.0.0" && g !== "::");
    // Gaat het verkeer langs een "netwerkkaart" zonder router, dan is het een vpn die zich als kabel voordoet.
    const isVpn = VPN.test(i.omschrijving) || (i === route && !gateways.length);
    return {
      naam: i.naam,
      soort:
        i.type === "Wireless80211"
          ? "wifi"
          : /^wwan/i.test(i.type)
            ? "mobiel"
            : /ethernet/i.test(i.type) && !isVpn
              ? "kabel"
              : "anders",
      actief: i.actief,
      ipv4: i.ipv4,
      gateway: gateways.find((g) => !g.includes(":")) ?? gateways[0] ?? null,
      ipv6: i.ipv6.some((adres) => /^[23]/.test(adres)),
      virtueel: VIRTUEEL.test(i.omschrijving),
      // fec0:: zijn oude standaardwaarden van Windows waar nooit een server achter zit.
      dns: [...new Set(i.dns.filter((d) => !d.startsWith("fec0:")))],
      dnsVast: !!i.dnsVast,
    };
  });
  return {
    interfaces,
    routeVia: route?.naam ?? null,
    radio: RADIO[ruw.radio] ?? "onbekend",
    wifiDienst: ruw.dienst === "Running" ? "actief" : ruw.dienst === "Stopped" ? "gestopt" : "onbekend",
    uitgeschakeldeAdapter: ruw.uitgeschakeld,
    proxy: ruw.proxy || null,
    proxyScript: !!ruw.proxyScript,
    datalimiet: ruw.datalimiet,
    ssid: ruw.ssid,
    profiel: ruw.profiel,
    bekendeNetwerken: ruw.bekendeNetwerken,
    wifiVerloop: leesVerloop(ruw.verloop),
  };
}

interface RuweScan {
  toegang: boolean;
  netwerken: { ssid: string; bssid: string; rssi: number; khz: number; phy: string; open?: boolean }[];
}
const STANDAARD: Record<string, string> = {
  HT: "802.11n",
  Vht: "802.11ac",
  HE: "802.11ax",
  Eht: "802.11be",
  Ofdm: "802.11a",
  Erp: "802.11g",
  Hrdsss: "802.11b",
};

/** Eén router zendt vaak meerdere netwerken uit. Hun hardware-adressen verschillen dan alleen vooraan of achteraan. */
const routerDeel = (bssid: string) => bssid.toLowerCase().split(/[:-]/).slice(1, 5).join(":");

/** Het hardware-adres gaat niet mee naar het scherm. */
export function leesScan(ruw: RuweScan, ssid: string | null): Scan {
  if (!ruw.toegang) return { status: "geweigerd" };
  const eigen = new Set(ruw.netwerken.filter((n) => ssid && n.ssid === ssid).map((n) => routerDeel(n.bssid)));
  const netwerken = ruw.netwerken.flatMap((n): Netwerk[] => {
    const plek = kanaalVanFrequentie(n.khz);
    return plek
      ? [
          {
            ssid: n.ssid,
            rssi: n.rssi,
            ...plek,
            standaard: STANDAARD[n.phy] ?? null,
            eigen: eigen.has(routerDeel(n.bssid)),
            ...(n.open ? { open: true } : {}),
          },
        ]
      : [];
  });
  return { status: "ok", netwerken: netwerken.sort((a, b) => b.rssi - a.rssi) };
}

export const scan = async (ssid: string | null): Promise<Scan> =>
  script<RuweScan>("scan.ps1", [], 20_000).then(
    (ruw) => leesScan(ruw, ssid),
    () => ({ status: "mislukt" }),
  );

async function pingen(doelen: string[], aantal: number, tussenMs: number): Promise<Record<string, PingReeks>> {
  const args = ["-Doelen", doelen.join(","), "-Aantal", `${aantal}`, "-TussenMs", `${tussenMs}`];
  const antwoorden = await script<Record<string, number[]>>("ping.ps1", args);
  return Object.fromEntries(doelen.map((d) => [d, { verstuurd: aantal, ms: antwoorden[d] ?? [] }]));
}
/** Een ping die niet kon starten is geen verloren pakketje: dan is er geen meting. */
const pingenOfNiets = (...args: Parameters<typeof pingen>) =>
  pingen(...args).catch(() => ({}) as Record<string, PingReeks>);

const PING_DOEL = "1.1.1.1";

export type Stap = "windows" | "verbinding" | "omgeving" | "download" | "upload";
export type Voortgang = (stap: Stap, mbps?: number) => void;

export async function meet(opVoortgang: Voortgang = () => {}, doelen: Doelen = INTERNET): Promise<Meting> {
  opVoortgang("windows");
  const windows = leesStand(await script<RuweStand>("windows.ps1"));
  opVoortgang("verbinding");

  const { drager, wifi, vpn } = kiesVerbinding(windows);
  // Een mobiel netwerk heeft geen router in huis.
  const router = (drager?.soort !== "mobiel" && drager?.gateway) || null;

  if (!drager && !vpn) {
    const kanScannen =
      !!wifi && windows.radio !== "uit" && windows.radio !== "geblokkeerd" && windows.wifiDienst !== "gestopt";
    const buurt = kanScannen ? await scan(null) : null;
    const inBereik = buurt?.status === "ok" ? buurt.netwerken : null;
    const bekendInBereik = inBereik && windows.bekendeNetwerken.filter((naam) => inBereik.some((n) => n.ssid === naam));
    return {
      windows,
      wifi: null,
      locatieGeweigerd: buurt?.status === "geweigerd",
      bekendInBereik,
      // Zendt iemand een bekende naam ook zonder wachtwoord uit, dan telt het netwerk als open.
      onbeveiligd: bekendInBereik?.filter((naam) => inBereik?.some((n) => n.ssid === naam && n.open)) ?? [],
      routerPing: null,
      internetPing: null,
      bereik: null,
    };
  }

  const dns = [...new Set([vpn, drager].flatMap((i) => i?.dns ?? []))];
  const [wlan, pings, bereik, routerTast] = await Promise.all([
    wifi?.actief ? netsh("wlan", "show", "interfaces") : "",
    pingenOfNiets(router ? [router, PING_DOEL] : [PING_DOEL], 10, 200),
    meetBereik(dns, windows.proxy, doelen),
    // Een IPv6-adres dat alleen binnen het eigen netwerk geldt, is zonder de naam van de adapter niet te bereiken.
    router && !router.includes(":") ? tast(router) : null,
  ]);
  return {
    windows,
    wifi: leesInterface(blokVan(wlan, wifi?.naam ?? ""), windows.ssid),
    locatieGeweigerd: isGeweigerd(wlan),
    bekendInBereik: null,
    routerPing: (router && pings[router]) || null,
    routerTcp: routerTast && routerTast.leeft,
    routerWeb: routerTast?.open.includes(80) ? "http" : routerTast?.open.includes(443) ? "https" : null,
    internetPing: pings[PING_DOEL] ?? null,
    bereik,
  };
}

/**
 * Hoelang doet de DNS-server van deze verbinding over een naam? Los gemeten, want tijdens de controle loopt er
 * van alles tegelijk en dan lijkt een server trager dan hij is.
 */
export function meetDns(meting: Meting): Promise<number | null> {
  const { routeVia, interfaces } = meting.windows;
  return dnsTijd([...new Set(interfaces.flatMap((i) => (i.naam === routeVia ? i.dns : [])))], INTERNET.dnsNaam);
}

/** De tweede helft van 'Sneller maken'. Heeft een geslaagde controle nodig. */
export async function meetSnelheden(meting: Meting, opVoortgang: Voortgang = () => {}): Promise<OptimaliseerMeting> {
  // Eerst scannen, want tijdens een scan verlaat de adapter even het kanaal en dat vertraagt de snelheidstest.
  opVoortgang("omgeving");
  const buurt = meting.windows.radio === "aan" ? await scan(meting.windows.ssid) : ({ status: "mislukt" } as const);
  const dnsSysteemMs = await meetDns(meting);
  const dnsOpenbaarMs = await dnsTijd(INTERNET.dnsOpenbaar, INTERNET.dnsNaam);
  const richting = async (r: "download" | "upload") => {
    opVoortgang(r);
    const [mbps, pings] = await Promise.all([
      meetSnelheid(r, (nu) => opVoortgang(r, nu)),
      pingenOfNiets([PING_DOEL], 10, 350),
    ]);
    return { mbps, belast: mbps === null ? null : (pings[PING_DOEL] ?? null) };
  };
  const omlaag = await richting("download");
  const omhoog = await richting("upload");
  return {
    meting: { ...meting, bereik: meting.bereik && { ...meting.bereik, dnsSysteemMs, dnsOpenbaarMs } },
    scan: buurt,
    snelheid: {
      downloadMbps: omlaag.mbps,
      uploadMbps: omhoog.mbps,
      belastDownload: omlaag.belast,
      belastUpload: omhoog.belast,
    },
  };
}
