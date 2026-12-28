/** Resultaat van een reeks pings. `ms` bevat alleen de antwoorden. */
export interface PingReeks {
  verstuurd: number;
  ms: number[];
}

export type Band = "2,4 GHz" | "5 GHz" | "6 GHz";

/** De huidige wifi-verbinding. Wat Windows niet prijsgeeft, is null. */
export interface WifiVerbinding {
  ssid: string | null;
  signaalProcent: number | null;
  rssi: number | null;
  band: Band | null;
  kanaal: number | null;
  standaard: string | null;
  beveiliging: string | null;
  ontvangstMbps: number | null;
  zendMbps: number | null;
}

export interface Interface {
  naam: string;
  /** "anders" is in de praktijk een vpn. */
  soort: "wifi" | "kabel" | "mobiel" | "anders";
  actief: boolean;
  ipv4: string[];
  gateway: string | null;
  /** Heeft een IPv6-adres dat op internet werkt. */
  ipv6?: boolean;
  /** Hoort bij een programma zoals VMware of Hyper-V, dus er zit geen echte kabel in. */
  virtueel?: boolean;
  dns: string[];
  /** De DNS-servers zijn op de laptop met de hand ingesteld en komen dus niet van het netwerk. */
  dnsVast?: boolean;
}

/** Hoe vaak één netwerk het voorbije uur wegviel, volgens het logboek van Windows. */
export interface WifiVerloop {
  /** De naam waaronder Windows het netwerk bewaart. */
  profiel: string;
  /** Zo vaak verbrak de verbinding. */
  verbroken: number;
  /** Zo vaak daarvan vond Windows het netwerk daarna niet meteen terug. Dan zweeg de router zelf. */
  verdwenen: number;
  /** Seconden sinds de laatste keer dat het netwerk verdween. null als dat niet gebeurde. */
  laatstVerdwenen: number | null;
}

/** Wat Windows zelf weet, zonder iets over het netwerk te versturen. */
export interface WindowsStand {
  interfaces: Interface[];
  /** Naam van de interface waar het verkeer naar internet langs gaat. */
  routeVia: string | null;
  radio: "aan" | "uit" | "geblokkeerd" | "onbekend";
  wifiDienst: "actief" | "gestopt" | "onbekend";
  /** Naam van een uitgeschakelde wifi-adapter, als die er is. */
  uitgeschakeldeAdapter: string | null;
  proxy: string | null;
  /** Windows haalt de proxy uit een script. Welke dat is, weet de app dan niet. */
  proxyScript?: boolean;
  datalimiet: boolean;
  /** Het netwerk waarmee de laptop verbonden is, en de naam waaronder Windows het bewaart. */
  ssid: string | null;
  profiel: string | null;
  bekendeNetwerken: string[];
  /** Per netwerk hoe vaak het het voorbije uur wegviel. null of afwezig: het logboek was niet te lezen. */
  wifiVerloop?: WifiVerloop[] | null;
}

export interface Netwerk {
  ssid: string;
  rssi: number;
  band: Band;
  kanaal: number;
  standaard: string | null;
  /** Komt van je eigen router, ook als het een andere of verborgen naam heeft, zoals een gastnetwerk. */
  eigen: boolean;
  /** Zonder wachtwoord of versleuteling. */
  open?: boolean;
}

export type Scan = { status: "ok"; netwerken: Netwerk[] } | { status: "geweigerd" | "mislukt" };

export interface Bereik {
  /** Lukt een verbinding met een openbaar IP-adres, dus zonder DNS? */
  ip: boolean;
  /** Reactietijd van dat adres in ms. */
  ipMs: number | null;
  dnsSysteem: boolean;
  dnsSysteemMs: number | null;
  /** Antwoordt een openbare DNS-server wel? */
  dnsOpenbaar: boolean;
  dnsOpenbaarMs: number | null;
  /** Kwam de testpagina van Microsoft ongewijzigd binnen? "anders" is een aanmeldpagina of een filter. */
  http: "goed" | "anders" | "geen";
  https: "goed" | "certificaat" | "geen";
  /** Verschil tussen de klok van de laptop en die van de server, in seconden. */
  klokVerschil: number | null;
  /** null als er geen proxy is ingesteld. */
  proxyBereikbaar: boolean | null;
  /** Haalt de proxy een pagina van internet? null als er geen proxy is ingesteld. */
  viaProxy: boolean | null;
}

/** Alles wat de controle nodig heeft. */
export interface Meting {
  windows: WindowsStand;
  wifi: WifiVerbinding | null;
  locatieGeweigerd: boolean;
  /** Bekende netwerken die nu in de buurt zijn. Alleen gemeten als er geen verbinding is. */
  bekendInBereik: string[] | null;
  /** De bekende netwerken in de buurt die geen wachtwoord hebben. */
  onbeveiligd?: string[];
  routerPing: PingReeks | null;
  /**
   * Reageert de router op een verbinding, ook al is het met een weigering? Een tweede bewijs naast ping,
   * want sommige routers negeren ping. null of afwezig: niet gemeten.
   */
  routerTcp?: boolean | null;
  /** Heeft de router een eigen pagina, en over http of https? null of afwezig: niet gevonden of niet gemeten. */
  routerWeb?: "http" | "https" | null;
  internetPing: PingReeks | null;
  bereik: Bereik | null;
}

export type HerstelId =
  | "opnieuw-verbinden"
  | "bekend-netwerk"
  | "dns-legen"
  | "wifi-aanzetten"
  | "adapter-inschakelen"
  | "adapter-herstarten"
  | "dienst-starten"
  | "dns-openbaar"
  | "dns-automatisch"
  | "proxy-uitzetten"
  | "proxy-aanzetten"
  | "open-wifi"
  | "open-vliegtuigstand"
  | "open-locatie"
  | "open-proxy"
  | "open-vpn"
  | "open-klok"
  | "open-dns"
  | "open-aanmeldpagina"
  | "open-router";

export type SchakelId = "laptop" | "wifi" | "router" | "internet" | "websites";
export type SchakelStatus = "goed" | "let-op" | "stuk" | "niet-getest";

export interface Schakel {
  id: SchakelId;
  naam: string;
  status: SchakelStatus;
  /** Korte vaststelling met de gemeten waarde. */
  detail: string;
}

/** Een blok extra hulp onder de eerste stappen, met een eigen titel. */
export interface Meer {
  titel: string;
  stappen: string[];
  /** Alleen stappen die een venster openen. Al het andere hoort in het plan, waar de app het eerst vraagt. */
  herstel?: HerstelId[];
}

export interface Uitkomst {
  oorzaak: string;
  status: "goed" | "let-op" | "stuk";
  titel: string;
  uitleg: string;
  stappen: string[];
  /** Wat de gebruiker nog kan doen als de eerste stappen niet helpen. */
  meer?: Meer[];
  herstel: HerstelId[];
  /** Er komt niets meer door de verbinding. Een stap die de wifi even verbreekt, kost dan niets. */
  zonderVerkeer: boolean;
  schakels: Schakel[];
  opmerkingen: { tekst: string; herstel?: HerstelId }[];
}

export interface Snelheid {
  downloadMbps: number | null;
  uploadMbps: number | null;
  /** Reactietijd van internet terwijl de lijn vol zit. */
  belastDownload: PingReeks | null;
  belastUpload: PingReeks | null;
}

export interface OptimaliseerMeting {
  meting: Meting;
  scan: Scan;
  snelheid: Snelheid;
}

export interface Tip {
  id: string;
  winst: "groot" | "klein";
  titel: string;
  waarom: string;
  stappen: string[];
  herstel?: HerstelId;
}

export interface Advies {
  /** Wat houdt de snelheid tegen? */
  rem: { titel: string; uitleg: string };
  tips: Tip[];
}
