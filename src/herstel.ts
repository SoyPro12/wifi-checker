// De herstelstappen. Een vaste lijst: de pagina stuurt alleen een naam, de rest komt uit de laatste meting.
// Per stap staat erbij wat hij raakt. Daaruit leidt plan.ts af of de app hem vanzelf mag doen of eerst moet vragen.
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { NETSH, POWERSHELL, PS_OPTIES } from "./meting/powershell.ts";
import type { HerstelId, Meting } from "./types.ts";
import { kiesVerbinding } from "./verbinding.ts";

export interface Opdracht {
  programma: string;
  args: string[];
}
export interface HerstelStap {
  knop: string;
  /** Wat het scherm toont terwijl de stap loopt. */
  bezig?: string;
  gedaan: string;
  /** Opent alleen een venster van Windows. De rest doet de gebruiker zelf, dus opnieuw meten heeft nog geen zin. */
  venster?: true;
  /** Windows vraagt eerst toestemming in een eigen venster. */
  beheerder?: true;
  /** De wifi valt enkele seconden weg. */
  verbreekt?: true;
  /** Verandert een instelling die blijft staan tot iemand ze terugzet. */
  blijvend?: true;
  /** De stap die dit ongedaan maakt. */
  terug?: HerstelId;
  /** De vraag die de app stelt als de stap niet vanzelf mag. */
  vraag?: string;
  /** Wat de gebruiker moet weten voor hij ja zegt, bovenop wat uit de kenmerken hierboven volgt. */
  gevolg?: string;
  /** Zolang heeft Windows nodig voor opnieuw meten zin heeft. */
  rustMs?: number;
  /** Verbinding maken duurt soms langer. Meet dan een tweede keer voor de app zegt dat het niet hielp. */
  geduld?: true;
  /** null als de meting niet genoeg gegevens heeft voor deze stap. `keuze` is het volgnummer van een bekend netwerk. */
  opdrachten(m: Meting, keuze?: number): Opdracht[] | null;
}

const EXPLORER = join(process.env.SystemRoot ?? "C:\\Windows", "explorer.exe");
const PROXY_SLEUTEL = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings";
/** Cloudflare en Google: dezelfde servers als waartegen de controle test. */
export const DNS_OPENBAAR = {
  ipv4: ["1.1.1.1", "8.8.8.8"],
  ipv6: ["2606:4700:4700::1111", "2001:4860:4860::8888"],
};

const codeer = (script: string) => Buffer.from(script, "utf16le").toString("base64");
const ps = (script: string): Opdracht => ({
  programma: POWERSHELL,
  args: [
    ...PS_OPTIES,
    "-EncodedCommand",
    codeer(`$ProgressPreference='SilentlyContinue';$ErrorActionPreference='Stop';${script}`),
  ],
});
const tekst = (s: string) => `'${s.replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&")}'`;
/** Voor een parameter die jokertekens aanvaardt: een adapter met een sterretje in de naam mag geen andere adapters raken. */
const letterlijk = (s: string) => `([WildcardPattern]::Escape(${tekst(s)}))`;
/** Draait met beheerdersrechten en wacht tot het klaar is. */
const alsBeheerder = (script: string): Opdracht =>
  ps(
    `$p=Start-Process -FilePath ${tekst(POWERSHELL)} -Verb RunAs -WindowStyle Hidden -Wait -PassThru ` +
      `-ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${codeer(`$ErrorActionPreference='Stop';${script}`)}';exit $p.ExitCode`,
  );
const open = (doel: string) => (): Opdracht[] => [{ programma: EXPLORER, args: [doel] }];

const wifiNaam = (m: Meting) => kiesVerbinding(m.windows).wifi?.naam;
const verbind = (profiel: string, naam: string): Opdracht => ({
  programma: NETSH,
  args: ["wlan", "connect", `name=${profiel}`, `interface=${naam}`],
});
/** De adapter waarop de DNS-servers in te stellen zijn. Met een vpn of mobiel internet beslist iemand anders daarover. */
function dnsAdapter(m: Meting) {
  const { drager, vpn } = kiesVerbinding(m.windows);
  return drager && !vpn && drager.soort !== "mobiel" ? drager : null;
}

export const HERSTEL: Record<HerstelId, HerstelStap> = {
  "opnieuw-verbinden": {
    knop: "Opnieuw verbinden",
    bezig: "De app verbreekt de wifi en maakt opnieuw verbinding.",
    gedaan: "De wifi heeft opnieuw verbinding gemaakt.",
    verbreekt: true,
    vraag: "Mag de app de wifi opnieuw verbinden?",
    rustMs: 6000,
    geduld: true,
    opdrachten: (m) => {
      const naam = wifiNaam(m);
      return m.windows.profiel && naam
        ? [{ programma: NETSH, args: ["wlan", "disconnect", `interface=${naam}`] }, verbind(m.windows.profiel, naam)]
        : null;
    },
  },
  "bekend-netwerk": {
    knop: "Verbinding maken",
    bezig: "De app maakt verbinding met een netwerk dat je laptop kent.",
    gedaan: "Je laptop heeft verbinding gemaakt met een bekend netwerk.",
    rustMs: 6000,
    geduld: true,
    opdrachten: (m, keuze = 0) => {
      const naam = wifiNaam(m);
      const profiel = m.bekendInBereik?.[keuze];
      return profiel && naam ? [verbind(profiel, naam)] : null;
    },
  },
  "dns-legen": {
    knop: "DNS-geheugen legen",
    bezig: "De app leegt het DNS-geheugen van Windows.",
    gedaan: "Het DNS-geheugen is geleegd.",
    opdrachten: () => [ps("Clear-DnsClientCache")],
  },
  "wifi-aanzetten": {
    knop: "Wifi aanzetten",
    bezig: "De app zet wifi aan.",
    gedaan: "Wifi staat weer aan.",
    blijvend: true,
    vraag: "Mag de app wifi aanzetten?",
    gevolg: "Wifi staat nu uit. Zit je in een vliegtuig of heb je wifi bewust uitgezet, kies dan nee.",
    rustMs: 8000,
    geduld: true,
    opdrachten: (m) =>
      m.windows.radio === "uit"
        ? [{ programma: POWERSHELL, args: [...PS_OPTIES, "-File", join(import.meta.dirname, "radio.ps1")] }]
        : null,
  },
  "adapter-inschakelen": {
    knop: "Adapter inschakelen",
    bezig: "De app schakelt de wifi-adapter in.",
    gedaan: "De wifi-adapter is ingeschakeld.",
    beheerder: true,
    vraag: "Mag de app de wifi-adapter inschakelen?",
    rustMs: 8000,
    geduld: true,
    opdrachten: (m) => {
      const naam = m.windows.uitgeschakeldeAdapter;
      return naam ? [alsBeheerder(`Enable-NetAdapter -Name ${letterlijk(naam)} -Confirm:$false`)] : null;
    },
  },
  "adapter-herstarten": {
    knop: "Adapter herstarten",
    bezig: "De app herstart de wifi-adapter.",
    gedaan: "De wifi-adapter is opnieuw gestart.",
    beheerder: true,
    verbreekt: true,
    vraag: "Mag de app de wifi-adapter herstarten?",
    rustMs: 10_000,
    geduld: true,
    opdrachten: (m) => {
      const naam = wifiNaam(m);
      return naam ? [alsBeheerder(`Restart-NetAdapter -Name ${letterlijk(naam)} -Confirm:$false`)] : null;
    },
  },
  "dienst-starten": {
    knop: "Wifi-dienst starten",
    bezig: "De app start de wifi-dienst van Windows.",
    gedaan: "De wifi-dienst is gestart.",
    beheerder: true,
    vraag: "Mag de app de wifi-dienst van Windows starten?",
    rustMs: 6000,
    geduld: true,
    opdrachten: () => [alsBeheerder("Start-Service WlanSvc")],
  },
  "dns-openbaar": {
    knop: "Openbare DNS-servers instellen",
    bezig: "De app stelt de DNS-servers van Cloudflare en Google in.",
    gedaan: "Je laptop gebruikt nu de DNS-servers van Cloudflare en Google.",
    beheerder: true,
    blijvend: true,
    terug: "dns-automatisch",
    vraag: "Mag de app een andere DNS-server instellen?",
    gevolg:
      "Je laptop zoekt websites dan op via Cloudflare (1.1.1.1) en Google (8.8.8.8) in plaats van via je router. Dat blijft zo op elk netwerk, tot je het terugzet. Op een netwerk van werk of school werken interne adressen dan misschien niet.",
    rustMs: 1500,
    opdrachten: (m) => {
      const adapter = dnsAdapter(m);
      if (!adapter) return null;
      // Ook over IPv6, zodra de adapter daar een DNS-server heeft. Anders blijft Windows die dode server eerst proberen.
      const ookIpv6 = adapter.ipv6 || adapter.dns.some((server) => server.includes(":"));
      const servers = [...DNS_OPENBAAR.ipv4, ...(ookIpv6 ? DNS_OPENBAAR.ipv6 : [])].map(tekst).join(",");
      return [
        alsBeheerder(
          `Set-DnsClientServerAddress -InterfaceAlias ${tekst(adapter.naam)} -ServerAddresses ${servers};Clear-DnsClientCache`,
        ),
      ];
    },
  },
  "dns-automatisch": {
    knop: "DNS terug op automatisch",
    bezig: "De app zet de DNS-servers terug op automatisch.",
    gedaan: "Je laptop krijgt de DNS-servers weer van het netwerk.",
    beheerder: true,
    blijvend: true,
    vraag: "Mag de app de DNS-servers terugzetten op automatisch?",
    gevolg:
      "Je laptop gebruikt dan weer de DNS-server die het netwerk opgeeft, meestal je router. De servers die nu met de hand zijn ingesteld, verdwijnen.",
    rustMs: 1500,
    opdrachten: (m) => {
      const adapter = dnsAdapter(m);
      return adapter
        ? [
            alsBeheerder(
              `Set-DnsClientServerAddress -InterfaceAlias ${tekst(adapter.naam)} -ResetServerAddresses;Clear-DnsClientCache`,
            ),
          ]
        : null;
    },
  },
  "proxy-uitzetten": {
    knop: "Proxy uitzetten",
    bezig: "De app zet de proxy uit.",
    gedaan: "De proxy staat uit. Openen websites nog niet, sluit dan je browser en start hem opnieuw.",
    blijvend: true,
    terug: "proxy-aanzetten",
    vraag: "Mag de app de proxy uitzetten?",
    gevolg:
      "Windows stuurt websites dan rechtstreeks naar internet. Het adres van de proxy blijft bewaard. Verplicht je werk of school de proxy, kies dan nee.",
    opdrachten: (m) =>
      m.windows.proxy ? [ps(`Set-ItemProperty -Path ${tekst(PROXY_SLEUTEL)} -Name ProxyEnable -Value 0`)] : null,
  },
  "proxy-aanzetten": {
    knop: "Proxy weer aanzetten",
    bezig: "De app zet de proxy weer aan.",
    gedaan: "De proxy staat weer aan.",
    blijvend: true,
    vraag: "Mag de app de proxy weer aanzetten?",
    opdrachten: () => [ps(`Set-ItemProperty -Path ${tekst(PROXY_SLEUTEL)} -Name ProxyEnable -Value 1`)],
  },
  "open-wifi": {
    knop: "Wifi-instellingen",
    gedaan: "De wifi-instellingen zijn open.",
    venster: true,
    opdrachten: open("ms-settings:network-wifi"),
  },
  "open-vliegtuigstand": {
    knop: "Vliegtuigstand",
    gedaan: "De instellingen voor de vliegtuigstand zijn open.",
    venster: true,
    opdrachten: open("ms-settings:network-airplanemode"),
  },
  "open-locatie": {
    knop: "Locatie-instellingen",
    gedaan: "De locatie-instellingen zijn open. Zet locatie aan, ook voor bureaublad-apps.",
    venster: true,
    opdrachten: open("ms-settings:privacy-location"),
  },
  "open-proxy": {
    knop: "Proxy-instellingen",
    gedaan: "De proxy-instellingen zijn open.",
    venster: true,
    opdrachten: open("ms-settings:network-proxy"),
  },
  "open-vpn": {
    knop: "Vpn-instellingen",
    gedaan: "De vpn-instellingen zijn open.",
    venster: true,
    opdrachten: open("ms-settings:network-vpn"),
  },
  "open-klok": {
    knop: "Datum en tijd",
    gedaan: "De instellingen voor datum en tijd zijn open.",
    venster: true,
    opdrachten: open("ms-settings:dateandtime"),
  },
  "open-dns": {
    knop: "Netwerkinstellingen",
    gedaan: "De netwerkinstellingen zijn open.",
    venster: true,
    opdrachten: open("ms-settings:network-status"),
  },
  "open-aanmeldpagina": {
    knop: "Aanmeldpagina openen",
    gedaan: "De aanmeldpagina opent in je browser.",
    venster: true,
    opdrachten: open("http://www.msftconnecttest.com/redirect"),
  },
  "open-router": {
    knop: "Pagina van je router",
    gedaan:
      "De pagina van je router opent in je browser. Aanmelden doe je met de gegevens op de sticker van de router.",
    venster: true,
    opdrachten: (m) => {
      // Het adres komt uit de meting, en alleen als de router daar echt een pagina toont.
      const { drager } = kiesVerbinding(m.windows);
      const adres = drager?.soort === "mobiel" ? null : drager?.gateway;
      return m.routerWeb && adres && BINNENSHUIS.test(adres) ? open(`${m.routerWeb}://${adres}/`)() : null;
    },
  },
};

/** Een adres binnen het eigen netwerk. Alleen daar mag de app de browser naartoe sturen. */
const BINNENSHUIS = /^(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}$/;

export const isHerstelId = (id: unknown): id is HerstelId => typeof id === "string" && Object.hasOwn(HERSTEL, id);

export type Uitvoerder = (o: Opdracht) => Promise<void>;
const voerUit = promisify(execFile);
export const uitvoerder: Uitvoerder = async ({ programma, args }) => {
  try {
    // Ruim de tijd: bij een stap met beheerdersrechten moet iemand eerst op Ja klikken.
    await voerUit(programma, args, { timeout: 120_000, windowsHide: true });
  } catch (fout) {
    // explorer.exe geeft ook code 1 als het venster gewoon opengaat.
    if (programma !== EXPLORER) throw fout;
  }
};

export async function herstel(
  id: HerstelId,
  m: Meting,
  doe: Uitvoerder = uitvoerder,
  keuze?: number,
): Promise<{ gelukt: boolean; tekst: string; deels?: true }> {
  const stap = HERSTEL[id];
  const opdrachten = stap.opdrachten(m, keuze);
  if (!opdrachten) return { gelukt: false, tekst: "Daarvoor ontbreken gegevens. Controleer eerst opnieuw." };
  let klaar = 0;
  try {
    for (const o of opdrachten) {
      await doe(o);
      klaar++;
    }
    return { gelukt: true, tekst: stap.gedaan };
  } catch {
    return {
      gelukt: false,
      // Een deel is wel uitgevoerd, zoals de wifi verbreken zonder daarna te verbinden. De stand is dus veranderd.
      ...(klaar ? { deels: true as const } : {}),
      tekst: stap.beheerder
        ? `${stap.knop} lukte niet. Klik op Ja als Windows om toestemming vraagt.`
        : `${stap.knop} lukte niet. Probeer het via de instellingen van Windows.`,
    };
  }
}
