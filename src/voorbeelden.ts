// Verzonnen metingen, voor de tests en voor `npm run demo`. Alle namen en adressen zijn bedacht.
import type { Interface, Meting, Netwerk, OptimaliseerMeting, PingReeks } from "./types.ts";

export const ping = (verstuurd: number, ...ms: number[]): PingReeks => ({ verstuurd, ms });
const reeks = (n: number, ms: number): PingReeks => ping(n, ...Array.from({ length: n }, (_, i) => ms + (i % 3)));

const wifiInterface: Interface = {
  naam: "Wi-Fi",
  soort: "wifi",
  actief: true,
  ipv4: ["192.0.2.23"],
  gateway: "192.0.2.1",
  dns: ["192.0.2.1"],
};

/** Een gezonde verbinding. De andere voorbeelden wijken hiervan af. */
export function gezond(): Meting {
  return {
    windows: {
      interfaces: [{ ...wifiInterface }],
      routeVia: "Wi-Fi",
      radio: "aan",
      wifiDienst: "actief",
      uitgeschakeldeAdapter: null,
      proxy: null,
      datalimiet: false,
      ssid: "Voorbeeldnetwerk",
      profiel: "Voorbeeldnetwerk",
      bekendeNetwerken: ["Voorbeeldnetwerk", "Voorbeeld-gast"],
    },
    wifi: {
      ssid: "Voorbeeldnetwerk",
      signaalProcent: 90,
      rssi: -48,
      band: "5 GHz",
      kanaal: 44,
      standaard: "802.11ax",
      beveiliging: "WPA2",
      ontvangstMbps: 866.7,
      zendMbps: 866.7,
    },
    locatieGeweigerd: false,
    bekendInBereik: null,
    routerPing: reeks(5, 3),
    internetPing: reeks(5, 14),
    bereik: {
      ip: true,
      ipMs: 15,
      dnsSysteem: true,
      dnsSysteemMs: 12,
      dnsOpenbaar: true,
      dnsOpenbaarMs: 16,
      http: "goed",
      https: "goed",
      klokVerschil: 1,
      proxyBereikbaar: null,
      viaProxy: null,
    },
  };
}

type Aanpassing = (m: Meting) => void;
const maak = (pasAan: Aanpassing) => () => {
  const m = gezond();
  pasAan(m);
  return m;
};

const zonderInternet: Aanpassing = (m) => {
  m.internetPing = ping(5);
  Object.assign(m.bereik!, {
    ip: false,
    ipMs: null,
    dnsSysteem: false,
    dnsSysteemMs: null,
    dnsOpenbaar: false,
    dnsOpenbaarMs: null,
    http: "geen",
    https: "geen",
    klokVerschil: null,
  });
};

const zonderVerbinding: Aanpassing = (m) => {
  zonderInternet(m);
  Object.assign(m.windows.interfaces[0]!, { actief: false, ipv4: [], gateway: null, dns: [] });
  Object.assign(m.windows, { routeVia: null, ssid: null, profiel: null });
  m.wifi = null;
  m.routerPing = null;
  m.internetPing = null;
};

/** Het logboek van een router die om de paar minuten opnieuw opstart: vier keer weg, de laatste keer vier minuten geleden. */
const telkensWeg = () => [{ profiel: "Voorbeeldnetwerk", verbroken: 5, verdwenen: 4, laatstVerdwenen: 240 }];

/** Per oorzaak een meting die ernaar leidt. De sleutel is de verwachte `oorzaak`. */
export const metingen = {
  "alles-goed": gezond,
  "geen-adapter": maak((m) => {
    zonderVerbinding(m);
    m.windows.interfaces = [];
    m.windows.radio = "onbekend";
  }),
  "adapter-uit": maak((m) => {
    zonderVerbinding(m);
    m.windows.interfaces = [];
    m.windows.radio = "onbekend";
    m.windows.uitgeschakeldeAdapter = "Wi-Fi";
  }),
  "dienst-gestopt": maak((m) => {
    zonderVerbinding(m);
    m.windows.wifiDienst = "gestopt";
  }),
  "wifi-uit": maak((m) => {
    zonderVerbinding(m);
    m.windows.radio = "uit";
  }),
  "niet-verbonden": maak((m) => {
    zonderVerbinding(m);
    m.bekendInBereik = ["Voorbeeldnetwerk"];
  }),
  "geen-bekend-netwerk": maak((m) => {
    zonderVerbinding(m);
    m.bekendInBereik = [];
  }),
  "geen-ip": maak((m) => {
    zonderInternet(m);
    Object.assign(m.windows.interfaces[0]!, { ipv4: ["169.254.10.20"], gateway: null, dns: [] });
    m.windows.routeVia = null;
    m.routerPing = null;
  }),
  "geen-router": maak((m) => {
    zonderInternet(m);
    m.windows.interfaces[0]!.gateway = null;
    m.windows.routeVia = null;
    m.routerPing = null;
  }),
  "zwak-signaal": maak((m) => {
    zonderInternet(m);
    Object.assign(m.wifi!, { rssi: -86, signaalProcent: 14, band: "2,4 GHz", kanaal: 6 });
    m.routerPing = ping(5);
  }),
  "router-weg": maak((m) => {
    zonderInternet(m);
    m.routerPing = ping(5);
  }),
  aanmeldpagina: maak((m) => {
    zonderInternet(m);
    m.bereik!.dnsSysteem = true;
    m.bereik!.http = "anders";
  }),
  vpn: maak((m) => {
    zonderInternet(m);
    m.windows.interfaces.push({
      naam: "Voorbeeld VPN",
      soort: "anders",
      actief: true,
      ipv4: ["198.51.100.7"],
      gateway: null,
      dns: [],
    });
    m.windows.routeVia = "Voorbeeld VPN";
  }),
  "internet-weg": maak(zonderInternet),
  "router-valt-weg": maak((m) => {
    zonderInternet(m);
    m.windows.wifiVerloop = telkensWeg();
  }),
  "netwerk-valt-weg": maak((m) => {
    zonderVerbinding(m);
    m.bekendInBereik = [];
    m.windows.wifiVerloop = telkensWeg();
  }),
  "dns-eigen": maak((m) => {
    Object.assign(m.bereik!, {
      dnsSysteem: false,
      dnsSysteemMs: null,
      http: "geen",
      https: "geen",
      klokVerschil: null,
    });
  }),
  "dns-overal": maak((m) => {
    Object.assign(m.bereik!, {
      dnsSysteem: false,
      dnsSysteemMs: null,
      dnsOpenbaar: false,
      dnsOpenbaarMs: null,
      http: "geen",
      https: "geen",
      klokVerschil: null,
    });
  }),
  proxy: maak((m) => {
    m.windows.proxy = "127.0.0.1:8888";
    m.bereik!.proxyBereikbaar = false;
    m.bereik!.viaProxy = false;
  }),
  klok: maak((m) => {
    m.bereik!.https = "certificaat";
    m.bereik!.klokVerschil = 3 * 86_400;
  }),
  "https-geblokkeerd": maak((m) => {
    m.bereik!.https = "geen";
  }),
  "web-geblokkeerd": maak((m) => {
    Object.assign(m.bereik!, { http: "geen", https: "geen", klokVerschil: null });
  }),
  "mobiel-weg": maak((m) => {
    zonderVerbinding(m);
    m.windows.interfaces.push({
      naam: "Mobiel",
      soort: "mobiel",
      actief: true,
      ipv4: ["192.0.2.90"],
      gateway: null,
      dns: [],
    });
    m.windows.routeVia = "Mobiel";
  }),
  "wifi-onstabiel": maak((m) => {
    m.routerPing = ping(10, 4, 90, 6, 210, 5, 7);
  }),
  "router-viel-weg": maak((m) => {
    m.windows.wifiVerloop = telkensWeg();
  }),
  "internet-onstabiel": maak((m) => {
    m.internetPing = ping(10, 15, 16, 180, 15, 17, 16);
  }),
} satisfies Record<string, () => Meting>;

export type MetingNaam = keyof typeof metingen;

const buur = (ssid: string, rssi: number, band: Netwerk["band"], kanaal: number): Netwerk => ({
  ssid,
  rssi,
  band,
  kanaal,
  standaard: "802.11n",
  eigen: ssid === "Voorbeeldnetwerk",
});

/** Een trage verbinding waar veel aan te verbeteren valt. */
export function traag(): OptimaliseerMeting {
  const meting = gezond();
  Object.assign(meting.wifi!, {
    band: "2,4 GHz",
    kanaal: 6,
    rssi: -71,
    signaalProcent: 58,
    standaard: "802.11n",
    ontvangstMbps: 72.2,
    zendMbps: 65,
  });
  return {
    meting,
    scan: {
      status: "ok",
      netwerken: [
        buur("Voorbeeldnetwerk", -71, "2,4 GHz", 6),
        buur("Voorbeeldnetwerk", -64, "5 GHz", 44),
        buur("Buren A", -58, "2,4 GHz", 6),
        buur("Buren B", -66, "2,4 GHz", 7),
        buur("Buren C", -74, "2,4 GHz", 1),
        buur("Buren D", -88, "2,4 GHz", 11),
        buur("Buren E", -70, "5 GHz", 100),
      ],
    },
    snelheid: {
      downloadMbps: 38.4,
      uploadMbps: 17.9,
      belastDownload: ping(10, 160, 210, 240, 190, 260, 220, 205, 230, 215, 225),
      belastUpload: ping(10, 90, 120, 95, 110, 105, 98, 130, 101, 99, 107),
    },
  };
}

/** Een snelle verbinding zonder verbeterpunten. */
export function snel(): OptimaliseerMeting {
  return {
    meting: gezond(),
    scan: {
      status: "ok",
      netwerken: [buur("Voorbeeldnetwerk", -48, "5 GHz", 44), buur("Buren A", -80, "5 GHz", 100)],
    },
    snelheid: {
      downloadMbps: 480,
      uploadMbps: 95,
      belastDownload: reeks(10, 24),
      belastUpload: reeks(10, 28),
    },
  };
}
