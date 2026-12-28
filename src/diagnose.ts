// Van meting naar oorzaak en oplossing. Pure functie: leest niets uit en voert niets uit.
import { herkenProvider, type Provider } from "./provider.ts";
import type {
  Bereik,
  HerstelId,
  Meer,
  Meting,
  PingReeks,
  Schakel,
  SchakelId,
  SchakelStatus,
  Uitkomst,
  WifiVerloop,
} from "./types.ts";
import { isNoodadres, kiesVerbinding } from "./verbinding.ts";

const NAMEN: Record<SchakelId, string> = {
  laptop: "Laptop",
  wifi: "Wifi",
  router: "Router",
  internet: "Internet",
  websites: "Websites",
};
const VOLGORDE = Object.keys(NAMEN) as SchakelId[];

/** Onder deze waarde (dBm) valt een wifi-verbinding weg. */
const TE_ZWAK = -80;
const ZWAK = -70;
const UUR = 3600;
/** Verdween het netwerk het voorbije uur zo vaak, dan is dat geen toeval meer. */
const VAAK_WEG = 2;

export const verlies = (p: PingReeks) => (p.verstuurd ? 1 - p.ms.length / p.verstuurd : 0);
export const mediaan = (ms: number[]) => {
  const s = [...ms].sort((a, b) => a - b);
  return s.length ? (s[Math.floor((s.length - 1) / 2)]! + s[Math.ceil((s.length - 1) / 2)]!) / 2 : null;
};
const lijst = (namen: string[]) =>
  namen.length < 2 ? (namen[0] ?? "") : `${namen.slice(0, -1).join(", ")} en ${namen.at(-1)}`;

/** Meer dan één op de tien weg. Komt er niets terug, dan houdt iemand ping tegen en zegt de reeks niets. */
const onstabiel = (p: PingReeks | null) => !!p && p.ms.length > 0 && p.verstuurd - p.ms.length > 1 && verlies(p) > 0.1;

interface Oorzaak {
  oorzaak: string;
  titel: string;
  uitleg: string;
  stappen: string[];
  meer?: Meer[];
  herstel?: HerstelId[];
  /** Er komt niets meer door de verbinding. Dan mag de app ze vanzelf opnieuw opbouwen. */
  zonderVerkeer?: true;
}

const HERSTART_ROUTER =
  "Trek de stekker van je router uit, wacht een halve minuut en steek hem weer in. Geef hem daarna drie minuten.";

/** De pagina van de router zelf. Alleen als de meting er een vond: dan bestaat de knop ook. */
const ROUTERPAGINA: Meer = {
  titel: "Kijk op de router zelf",
  stappen: [
    "Op de pagina van je router staat vaak of de lijn naar je provider verbinding heeft, en sinds wanneer.",
    "Aanmelden doe je met de gegevens op de sticker van de router.",
  ],
  herstel: ["open-router"],
};

/** Verder kunnen terwijl de storing duurt. */
const HOTSPOT: Meer = {
  titel: "Intussen toch online",
  stappen: [
    "Zet op je telefoon de mobiele hotspot aan en kies dat netwerk in de wifi-instellingen van je laptop.",
    "Dat gebruikt de mobiele data van je abonnement. Zet de hotspot weer uit zodra je eigen wifi terug werkt.",
  ],
  herstel: ["open-wifi"],
};

/** Wat de helpdesk wil weten. `vaststelling` is wat de app gemeten heeft, in de woorden van de gebruiker. */
const bellen = (provider: Provider | null, vaststelling: string): Meer => ({
  titel: "Als je je provider belt",
  stappen: [
    ...(provider
      ? [`Je netwerk heet zoals een modem van ${provider.naam}. Hun klantendienst bereik je op ${provider.telefoon}.`]
      : []),
    vaststelling,
    "Zeg welke lampjes op de modem rood zijn, knipperen of uit zijn.",
    "Zeg wat je al geprobeerd hebt, zoals de modem herstarten.",
    "Hou je klantnummer bij de hand.",
  ],
});

/** Het netwerk dat het voorbije uur telkens verdween: het huidige, of anders het bekende netwerk waar dat het vaakst gebeurde. */
function wegval({ windows }: Meting): (WifiVerloop & { laatstVerdwenen: number }) | null {
  const kandidaten = (windows.wifiVerloop ?? []).filter((v) =>
    windows.profiel ? v.profiel === windows.profiel : windows.bekendeNetwerken.includes(v.profiel),
  );
  const [vaakst] = kandidaten.sort((a, b) => b.verdwenen - a.verdwenen);
  return vaakst && vaakst.verdwenen >= VAAK_WEG && vaakst.laatstVerdwenen !== null
    ? { ...vaakst, laatstVerdwenen: vaakst.laatstVerdwenen }
    : null;
}

const geleden = (seconden: number) => {
  const minuten = Math.round(seconden / 60);
  return minuten < 1
    ? "minder dan een minuut geleden"
    : minuten === 1
      ? "een minuut geleden"
      : `${minuten} minuten geleden`;
};

/** Een router die telkens wegvalt en terugkomt. `nu` zegt hoe het er op dit moment voor staat. */
function valtWeg(
  weg: WifiVerloop & { laatstVerdwenen: number },
  nu: string,
  provider: Provider | null,
  metRouterpagina: boolean,
): Oorzaak {
  return {
    oorzaak: "router-valt-weg",
    titel: "Je router valt telkens weg",
    uitleg: `Je wifi-netwerk verdween het voorbije uur ${weg.verdwenen} keer, de laatste keer ${geleden(weg.laatstVerdwenen)}. Zo gedraagt een router zich die telkens opnieuw opstart. ${nu}`,
    stappen: [
      "Zit je ver van de router, ga er dan eerst dichtbij zitten en controleer opnieuw. Ook een zwak signaal valt weg en komt terug.",
      "Kijk een paar minuten naar de lampjes. Gaan ze allemaal uit en weer aan, dan start de router opnieuw op.",
      "Trek de stekker er nu niet telkens uit. Laat de router een kwartier met rust: na een stroomonderbreking of een update start hij soms een paar keer opnieuw op.",
      "Steek de voeding rechtstreeks in een stopcontact in de muur, zonder stekkerdoos, en druk het stekkertje aan de router goed aan. Gebruik de adapter die bij de router hoort.",
      "Voelt de router heet aan, zet hem dan vrij en rechtop, dus niet in een kast of boven op een ander toestel.",
      "Controleer of de kabel van de muur naar de modem aan beide kanten goed vastzit.",
      provider
        ? `Blijft hij wegvallen, bel dan ${provider.naam} op ${provider.telefoon}. Zij kunnen de lijn meten en de modem vervangen.`
        : "Blijft hij wegvallen, bel dan je provider. Zij kunnen de lijn meten en de modem vervangen.",
    ],
    meer: [
      ...(metRouterpagina ? [ROUTERPAGINA] : []),
      HOTSPOT,
      bellen(
        provider,
        `Zeg dat het wifi-netwerk van je modem telkens verdwijnt en terugkomt, het voorbije uur ${weg.verdwenen} keer.`,
      ),
    ],
  };
}

export function diagnose(m: Meting): Uitkomst {
  const { windows, wifi, bereik } = m;
  const schakels = new Map<SchakelId, Schakel>();
  const zet = (id: SchakelId, status: SchakelStatus, detail: string) =>
    schakels.set(id, { id, naam: NAMEN[id], status, detail });

  const opmerkingen: Uitkomst["opmerkingen"] = [];
  if (m.locatieGeweigerd) {
    opmerkingen.push({
      tekst:
        "Windows geeft geen wifi-details vrij, omdat apps je locatie niet mogen gebruiken. De controle werkt ook zo, maar zonder signaalsterkte en kanaal.",
      herstel: "open-locatie",
    });
  }

  if (windows.proxyScript) {
    opmerkingen.push({
      tekst:
        "Windows gebruikt een proxyscript, en dat kan deze app niet nagaan. Openen websites gewoon in je browser, dan werkt je verbinding.",
      herstel: "open-proxy",
    });
  }

  const { drager, wifi: wifiInterface, vpn } = kiesVerbinding(windows);
  const werktInternet =
    !!bereik && (bereik.ip || bereik.http === "goed" || bereik.https === "goed" || bereik.viaProxy === true);
  // Zonder drager gaat het over wifi, tenzij internet langs een onbekende weg gewoon werkt.
  const soort = drager?.soort ?? (werktInternet ? "anders" : "wifi");
  const opWifi = soort === "wifi";
  const opKabel = soort === "kabel";
  const opMobiel = soort === "mobiel";
  const dnsVast = !!drager?.dnsVast && !opMobiel && drager.dns.length > 0;
  const weg = opWifi ? wegval(m) : null;
  const provider = herkenProvider(windows.ssid ?? windows.profiel ?? weg?.profiel ?? m.bekendInBereik?.[0]);

  const klaar = (status: Uitkomst["status"], o: Oorzaak): Uitkomst => {
    // Vaste DNS-servers zijn een instelling die blijft. Wie ze kwijt wil, moet dat hier kunnen.
    if (dnsVast && !vpn && !o.herstel?.includes("dns-automatisch")) {
      opmerkingen.push({
        tekst: `De DNS-servers van je laptop zijn met de hand ingesteld (${lijst(drager.dns.slice(0, 2))}) en komen dus niet van het netwerk.`,
        herstel: "dns-automatisch",
      });
    }
    return {
      status,
      oorzaak: o.oorzaak,
      titel: o.titel,
      uitleg: o.uitleg,
      stappen: o.stappen,
      meer: o.meer ?? [],
      herstel: o.herstel ?? [],
      zonderVerkeer: !!o.zonderVerkeer,
      schakels: VOLGORDE.map(
        (id) => schakels.get(id) ?? { id, naam: NAMEN[id], status: "niet-getest", detail: "Niet getest" },
      ),
      opmerkingen,
    };
  };
  const stuk = (id: SchakelId, detail: string, o: Oorzaak) => {
    zet(id, "stuk", detail);
    return klaar("stuk", o);
  };

  // Laptop
  if (opWifi && !wifiInterface?.actief) {
    if (windows.uitgeschakeldeAdapter) {
      return stuk("laptop", "Wifi-adapter uitgeschakeld", {
        oorzaak: "adapter-uit",
        titel: "Je wifi-adapter staat uit",
        uitleg:
          "Windows heeft het onderdeel dat wifi ontvangt uitgeschakeld. Zolang dat zo is, ziet je laptop geen enkel netwerk.",
        stappen: ["Lukt inschakelen niet, herstart dan je laptop."],
        herstel: ["adapter-inschakelen"],
        zonderVerkeer: true,
      });
    }
    if (windows.wifiDienst === "gestopt") {
      return stuk("laptop", "Wifi-dienst gestopt", {
        oorzaak: "dienst-gestopt",
        titel: "De wifi-dienst van Windows draait niet",
        uitleg: "Windows gebruikt een achtergronddienst (WLAN AutoConfig) om wifi te regelen. Die is gestopt.",
        stappen: ["Stopt de dienst daarna opnieuw, herstart dan je laptop."],
        herstel: ["dienst-starten"],
        zonderVerkeer: true,
      });
    }
    if (windows.radio === "uit" || windows.radio === "geblokkeerd") {
      return stuk("laptop", "Wifi staat uit", {
        oorzaak: "wifi-uit",
        titel: "Wifi staat uit op je laptop",
        uitleg: "Je hebt wifi uitgezet, of de vliegtuigstand staat aan.",
        stappen: [
          "Zet de vliegtuigstand uit en zet wifi aan in de instellingen.",
          "Lukt dat niet, kijk dan of je toetsenbord een toets met een antenne of vliegtuigje heeft en druk erop.",
        ],
        // Een wifi die met een schakelaar of door beleid geblokkeerd is, kan alleen de gebruiker zelf weer aanzetten.
        herstel: [
          ...(windows.radio === "uit" ? (["wifi-aanzetten"] as const) : []),
          "open-vliegtuigstand",
          "open-wifi",
        ],
        zonderVerkeer: true,
      });
    }
    if (!wifiInterface) {
      return stuk("laptop", "Geen wifi-adapter gevonden", {
        oorzaak: "geen-adapter",
        titel: "Windows vindt geen wifi-adapter",
        uitleg:
          "Het onderdeel dat wifi ontvangt, is onzichtbaar voor Windows. Meestal ligt dat aan het stuurprogramma.",
        stappen: [
          "Zet je laptop helemaal uit, wacht een halve minuut en start opnieuw.",
          "Gebruik je een wifi-stick, steek die dan in een andere usb-poort.",
          "Helpt dat niet, installeer dan het wifi-stuurprogramma van de fabrikant. Download het op een ander toestel of via een netwerkkabel.",
        ],
        zonderVerkeer: true,
      });
    }
  }
  zet("laptop", "goed", opWifi ? "Wifi-adapter werkt" : opMobiel ? "Mobiele verbinding werkt" : "Netwerkkaart werkt");

  // Wifi
  if (!opWifi) {
    const waarop = opKabel ? ", je zit op de kabel" : opMobiel ? ", je zit op mobiel internet" : "";
    zet("wifi", "goed", `Niet nodig${waarop}`);
  } else if (!wifiInterface?.actief) {
    const bekend = m.bekendInBereik;
    if (weg) {
      // Het netwerk is nu weg of net terug. Verbinden mag de app proberen zodra het weer te zien is.
      const terug = !!bekend?.includes(weg.profiel);
      return stuk("wifi", "Netwerk valt telkens weg", {
        ...valtWeg(
          weg,
          terug
            ? "Nu is het netwerk weer te zien, maar je laptop is nog niet verbonden."
            : "Nu is het netwerk weg, dus je laptop kan niet verbinden.",
          provider,
          false,
        ),
        oorzaak: "netwerk-valt-weg",
        herstel: bekend?.length ? ["bekend-netwerk", "open-wifi"] : ["open-wifi"],
        zonderVerkeer: true,
      });
    }
    if (bekend && bekend.length === 0) {
      return stuk("wifi", "Geen bekend netwerk in de buurt", {
        oorzaak: "geen-bekend-netwerk",
        titel: "Er is geen bekend netwerk in de buurt",
        uitleg: "Je wifi werkt, maar geen van de netwerken die je laptop kent, is hier te ontvangen.",
        stappen: [
          "Ben je thuis, kijk dan of je router aanstaat en of het wifi-lampje brandt.",
          "Ga dichter bij de router zitten en controleer opnieuw.",
          "Ben je ergens anders, kies dan een netwerk in de wifi-instellingen.",
        ],
        herstel: ["open-wifi"],
        zonderVerkeer: true,
      });
    }
    return stuk("wifi", "Niet verbonden", {
      oorzaak: "niet-verbonden",
      titel: "Je laptop is met geen enkel netwerk verbonden",
      uitleg: bekend
        ? `Je wifi staat aan en ${lijst(bekend.slice(0, 3))} is in de buurt, maar er is geen verbinding.`
        : "Je wifi staat aan, maar er is geen verbinding.",
      stappen: [
        ...(bekend ? [] : ["Kies je netwerk in de wifi-instellingen."]),
        "Vraagt Windows om een wachtwoord, kijk dan op de sticker van je router. Misschien is het gewijzigd.",
        "Lukt het nog niet, kies dan in de instellingen voor 'Netwerk vergeten' en meld je opnieuw aan.",
      ],
      herstel: bekend ? ["bekend-netwerk", "open-wifi"] : ["open-wifi"],
      zonderVerkeer: true,
    });
  } else {
    const zwak = wifi?.rssi != null && wifi.rssi < ZWAK;
    const waarde = wifi?.signaalProcent != null ? `Signaal ${wifi.signaalProcent}%` : "Verbonden";
    zet("wifi", zwak ? "let-op" : "goed", zwak ? `${waarde}, zwak` : waarde);
  }

  // Router
  // Een pagina die terugkomt, bewijst dat het adres en de router werken. Een mobiel netwerk heeft geen router in huis.
  const toetsRouter = !werktInternet && bereik?.http !== "anders" && !opMobiel;
  const liefstWifi = opKabel && wifiInterface && !wifiInterface.actief;
  const naarWifi = liefstWifi ? ["Wil je liever wifi gebruiken, zet wifi dan aan en trek de kabel uit."] : [];
  if (toetsRouter && !drager?.ipv6 && (drager?.ipv4 ?? []).every(isNoodadres)) {
    return stuk("router", "Geen adres gekregen", {
      oorzaak: "geen-ip",
      titel: "Je router geeft je laptop geen adres",
      uitleg:
        "Je bent verbonden, maar elk toestel heeft een eigen IP-adres van de router nodig. Dat adres komt niet, dus er kan geen verkeer door.",
      stappen: [
        ...(opKabel ? ["Trek de netwerkkabel uit en steek hem weer in."] : []),
        HERSTART_ROUTER,
        ...(opKabel
          ? ["Probeer een andere kabel of een andere poort op de router.", ...naarWifi]
          : ["Werkt het op andere toestellen wel, dan ligt het aan je laptop. Herstart die dan."]),
      ],
      herstel: opKabel ? (liefstWifi ? ["open-wifi"] : []) : ["opnieuw-verbinden", "adapter-herstarten"],
      zonderVerkeer: true,
    });
  }
  if (toetsRouter && !drager?.gateway) {
    return stuk("router", "Geen router bekend", {
      oorzaak: "geen-router",
      titel: "Je laptop weet niet waar de router is",
      uitleg: "Je laptop heeft een adres, maar geen gateway: het adres van de router waar al het verkeer langs moet.",
      stappen: [
        ...(opKabel ? ["Trek de netwerkkabel uit en steek hem weer in."] : []),
        "Heb je ooit zelf een vast IP-adres ingesteld, zet dat dan terug op Automatisch (DHCP).",
        HERSTART_ROUTER,
        ...naarWifi,
      ],
      herstel: opKabel ? (liefstWifi ? ["open-wifi"] : []) : ["opnieuw-verbinden", "open-wifi"],
    });
  }
  const routerAntwoordt = !!m.routerPing?.ms.length || m.routerTcp === true;
  // Kon geen van beide tests lopen, dan weet de app niet of de router zwijgt. Dan verbreekt ze ook niets uit zichzelf.
  const routerGetest = (m.routerPing?.verstuurd ?? 0) > 0 || m.routerTcp === false;
  // Een aanmeldpagina of werkende DNS bewijst ook dat er verkeer door de router gaat.
  const verkeerDoorRouter = werktInternet || !!bereik?.dnsOpenbaar || bereik?.http === "anders";
  if (!routerAntwoordt && !verkeerDoorRouter && !vpn && !opMobiel) {
    if (opWifi && wifi?.rssi != null && wifi.rssi <= TE_ZWAK) {
      return stuk("wifi", `Signaal ${wifi.signaalProcent ?? "?"}%, te zwak`, {
        oorzaak: "zwak-signaal",
        titel: "Je bent te ver van de router",
        uitleg: `Je laptop ontvangt de router nog net (${wifi.rssi} dBm), maar te zwak om gegevens uit te wisselen.`,
        stappen: [
          "Ga dichter bij de router zitten en controleer opnieuw.",
          "Zet de router open en hoog, dus niet in een kast of achter de tv.",
          "Heb je op die plek vaker last, dan helpt een extra toegangspunt of mesh-systeem.",
        ],
        zonderVerkeer: true,
      });
    }
    if (weg) {
      return stuk("router", `Antwoordt niet, viel al ${weg.verdwenen} keer weg`, {
        ...valtWeg(weg, "Nu is je laptop verbonden, maar de router antwoordt niet.", provider, false),
        herstel: opKabel ? [] : ["opnieuw-verbinden"],
        ...(routerGetest ? { zonderVerkeer: true as const } : {}),
      });
    }
    return stuk("router", "Antwoordt niet", {
      oorzaak: "router-weg",
      titel: "De router antwoordt niet",
      uitleg: `Je laptop is ${opKabel ? "aangesloten" : "met de wifi verbonden"}, maar krijgt geen antwoord van de router zelf. Die is waarschijnlijk vastgelopen.`,
      stappen: [
        HERSTART_ROUTER,
        "Werkt het op andere toestellen wel, dan zit het probleem in je laptop. Herstart die dan.",
      ],
      herstel: opKabel ? [] : ["opnieuw-verbinden", "adapter-herstarten"],
      ...(routerGetest ? { zonderVerkeer: true as const } : {}),
    });
  }
  // Geen internet en een netwerk dat telkens verdwijnt: dan is de router zelf de oorzaak, niet de lijn erachter.
  const zoektInternet = !werktInternet && !vpn && !(bereik?.http === "anders" && bereik.https !== "goed");
  if (weg && zoektInternet) {
    return stuk(
      "router",
      `Viel ${weg.verdwenen} keer weg`,
      valtWeg(weg, "Nu is hij er weer, maar hij heeft nog geen internet.", provider, !!m.routerWeb),
    );
  }
  const routerMs = mediaan(m.routerPing?.ms ?? []);
  zet(
    "router",
    "goed",
    opMobiel
      ? "Niet nodig bij mobiel internet"
      : routerMs === null
        ? "Laat verkeer door"
        : `Antwoordt in ${Math.max(1, Math.round(routerMs))} ms`,
  );

  // Internet
  // Openen beveiligde sites gewoon, dan past alleen een filter de testpagina aan.
  if (bereik?.http === "anders" && bereik.https !== "goed") {
    return stuk("internet", "Wacht op aanmelding", {
      oorzaak: "aanmeldpagina",
      titel: "Je moet je nog aanmelden op dit netwerk",
      uitleg:
        "Het netwerk stuurt je naar een eigen pagina, zoals in een hotel, trein of café. Pas na het aanmelden krijg je internet.",
      stappen: [
        "Open de aanmeldpagina en volg de stappen daar.",
        "Verschijnt er niets, zet dan je vpn even uit en probeer opnieuw.",
      ],
      herstel: ["open-aanmeldpagina"],
    });
  }
  if (!werktInternet) {
    if (vpn) {
      return stuk("internet", "Loopt vast in de vpn", {
        oorzaak: "vpn",
        titel: "Je vpn houdt het verkeer tegen",
        uitleg: `Al je internetverkeer gaat via ${vpn.naam}, en daar komt niets terug.`,
        stappen: [
          "Verbreek de vpn en controleer opnieuw.",
          "Werkt internet dan wel, kies een andere vpn-server of herstart de vpn-app.",
        ],
        herstel: ["open-vpn"],
      });
    }
    if (opMobiel) {
      return stuk("internet", "Geen verbinding", {
        oorzaak: "mobiel-weg",
        titel: "Je mobiele verbinding heeft geen internet",
        uitleg: "Je laptop is met het mobiele netwerk verbonden, maar er komt niets terug.",
        stappen: [
          "Zet de vliegtuigstand even aan en weer uit.",
          "Kijk bij je provider of je bundel op is.",
          "Is er wifi in de buurt, gebruik die dan zolang.",
        ],
        herstel: ["open-vliegtuigstand", "open-wifi"],
      });
    }
    return stuk("internet", "Geen verbinding", {
      oorzaak: "internet-weg",
      titel: "De storing zit achter je router",
      uitleg:
        "Je laptop en je router werken en praten met elkaar. Alleen de verbinding van je router naar internet is weg.",
      stappen: [
        "Kijk naar de lampjes op je modem of router. Is het lampje bij internet rood, uit of blijft het knipperen, dan komt het signaal van je provider niet binnen.",
        "Controleer of de kabel van de muur naar de modem aan beide kanten goed vastzit.",
        "Trek de stekker van je modem uit, en van je eigen router als je die hebt. Wacht een halve minuut en steek eerst de modem weer in. Steek de router pas in als de lampjes van de modem rustig branden, en geef het geheel drie minuten.",
        "Probeer een ander toestel op dezelfde wifi, zoals je telefoon met de mobiele data uit. Heeft dat ook geen internet, dan ligt het zeker niet aan je laptop.",
        provider
          ? `Blijft het weg, kijk dan met de mobiele data van je telefoon of ${provider.naam} een storing meldt, of bel ${provider.telefoon}.`
          : "Blijft het weg, kijk dan met de mobiele data van je telefoon of je provider een storing meldt, of bel hen.",
      ],
      meer: [
        {
          titel: "Helpt dat niet?",
          stappen: [
            "Geef de modem na een stroomonderbreking of een herstart gerust tien minuten. Sommige lijnen hebben zo lang nodig om zich opnieuw aan te melden.",
            "Zit er een verdeelstekker, filter of verlengkabel tussen de muur en de modem, sluit de modem dan rechtstreeks op de muur aan.",
            "Heb je een eigen router achter de modem van je provider, sluit je laptop dan met een netwerkkabel rechtstreeks op de modem aan. Werkt internet zo wel, dan zit de fout in je eigen router.",
            "Vraag de buren of hun internet ook weg is, en kijk of er in de straat gewerkt wordt. Dan ligt het aan het net en kun je alleen wachten.",
            "Ben je pas verhuisd of van abonnement veranderd, of staat er een factuur open, dan kan je provider de lijn hebben afgesloten.",
            "Druk niet op het resetknopje van de modem zolang je provider dat niet vraagt. Dan ben je alle instellingen kwijt.",
          ],
        },
        ...(m.routerWeb ? [ROUTERPAGINA] : []),
        HOTSPOT,
        bellen(
          provider,
          "Zeg dat je laptop verbinding heeft met de router en dat de router antwoordt, maar dat er geen internet doorkomt.",
        ),
      ],
    });
  }
  const internetMs = mediaan(m.internetPing?.ms ?? []) ?? bereik.ipMs;
  if (bereik.http === "anders") {
    opmerkingen.push({
      tekst:
        "Dit netwerk past sommige pagina's aan, bijvoorbeeld met een filter. Vraagt het je om aan te melden, open dan de aanmeldpagina.",
      herstel: "open-aanmeldpagina",
    });
  }
  zet("internet", "goed", internetMs === null ? "Bereikbaar" : `Antwoordt in ${Math.round(internetMs)} ms`);

  // Websites. Browsers sturen alles via de proxy, dus als die werkt zijn de eigen DNS en https van de laptop niet nodig.
  const klokFout = bereik.klokVerschil !== null && Math.abs(bereik.klokVerschil) > UUR;
  // Een andere DNS-server instellen kan alleen op een eigen wifi- of kabelverbinding.
  const dnsStap: HerstelId | null = !drager || vpn || opMobiel ? null : dnsVast ? "dns-automatisch" : "dns-openbaar";
  const breuk = bereik.viaProxy ? null : websitesStuk(bereik, klokFout, windows.proxy, dnsStap);
  if (breuk) return stuk("websites", breuk.detail, breuk);
  const dnsMs = bereik.dnsSysteemMs;
  const gevonden = dnsMs === null ? "Bereikbaar" : `Gevonden in ${Math.max(1, Math.round(dnsMs))} ms`;
  zet("websites", "goed", bereik.viaProxy ? "Bereikbaar via je proxy" : gevonden);

  if (vpn) opmerkingen.push({ tekst: `Je verkeer gaat via een vpn (${vpn.naam}).` });
  if (klokFout)
    opmerkingen.push({ tekst: `De klok van je laptop loopt ${duur(bereik.klokVerschil!)}.`, herstel: "open-klok" });

  if (weg) {
    zet("router", "let-op", `Viel ${weg.verdwenen} keer weg`);
    return klaar("let-op", {
      ...valtWeg(weg, "Nu werkt je verbinding, maar ze kan zo weer wegvallen.", provider, !!m.routerWeb),
      oorzaak: "router-viel-weg",
      titel: "Je verbinding werkt, maar je router viel telkens weg",
    });
  }
  if (onstabiel(m.routerPing)) {
    const kwijt = Math.round(verlies(m.routerPing!) * 100);
    zet(opWifi ? "wifi" : "router", "let-op", `${kwijt}% raakt kwijt`);
    return klaar("let-op", {
      oorzaak: "wifi-onstabiel",
      titel: opWifi ? "Je wifi werkt, maar hapert" : "Je kabelverbinding hapert",
      uitleg: `Tussen je laptop en de router raakt ${kwijt}% van de testpakketjes kwijt. Daardoor bevriezen videogesprekken en laden pagina's soms traag.`,
      stappen: opKabel
        ? ["Druk de kabel aan beide kanten goed aan.", "Probeer een andere kabel of een andere poort op de router."]
        : [
            "Ga dichter bij de router zitten en controleer opnieuw.",
            "Zet de router weg van een microgolfoven, babyfoon of metalen kast.",
            "Kijk bij 'Sneller maken' of een ander kanaal of een andere band beter is.",
          ],
      herstel: opKabel ? [] : ["opnieuw-verbinden"],
    });
  }
  if (onstabiel(m.internetPing)) {
    const kwijt = Math.round(verlies(m.internetPing!) * 100);
    zet("internet", "let-op", `${kwijt}% raakt kwijt`);
    return klaar("let-op", {
      oorzaak: "internet-onstabiel",
      titel: "Je internetlijn hapert",
      uitleg: `Tot aan je router gaat alles goed. Daarachter raakt ${kwijt}% van de testpakketjes kwijt.`,
      stappen: [
        "Kijk of iemand in huis een grote download of back-up heeft lopen.",
        HERSTART_ROUTER,
        "Meet later nog eens. Blijft het zo, meld het dan aan je provider.",
      ],
    });
  }
  return klaar("goed", {
    oorzaak: "alles-goed",
    titel: "Je verbinding werkt",
    uitleg: "Elke schakel van je laptop tot aan de websites geeft antwoord.",
    stappen: [],
  });
}

/** Internet werkt. Waarom openen websites dan niet? */
function websitesStuk(
  bereik: Bereik,
  klokFout: boolean,
  proxy: string | null,
  dnsStap: HerstelId | null,
): (Oorzaak & { detail: string }) | null {
  if (!bereik.dnsSysteem) {
    if (bereik.dnsOpenbaar) {
      const vast = dnsStap === "dns-automatisch";
      return {
        detail: "Namen niet gevonden",
        oorzaak: "dns-eigen",
        titel: "Je DNS-server werkt niet",
        uitleg: `Internet werkt, maar je laptop kan de naam van een website niet omzetten in een adres. De DNS-server die daarvoor ${vast ? "met de hand is ingesteld" : "is ingesteld"}, antwoordt niet. Een andere server doet het wel.`,
        stappen: vast
          ? ["Wil je de ingestelde servers houden, kijk dan in de netwerkinstellingen of de adressen kloppen."]
          : [
              "Herstart de router. Die is meestal ook je DNS-server.",
              ...(dnsStap
                ? []
                : [
                    "Blijft het stuk, stel dan zelf een DNS-server in: bij je netwerk onder 'DNS-servertoewijzing', met 1.1.1.1 en 8.8.8.8.",
                  ]),
            ],
        herstel: ["dns-legen", ...(dnsStap ? [dnsStap] : []), "open-dns"],
      };
    }
    return {
      detail: "Namen niet gevonden",
      oorzaak: "dns-overal",
      titel: "Geen enkele DNS-server antwoordt",
      uitleg:
        "Internet werkt, maar je laptop kan namen van websites niet omzetten in adressen. Ook openbare DNS-servers antwoorden niet, dus iets houdt die vragen tegen.",
      stappen: [
        "Zet je vpn, firewall of virusscanner van een ander merk even uit en controleer opnieuw.",
        HERSTART_ROUTER,
        "Zit je op een netwerk van school of werk, vraag dan de beheerder.",
      ],
      herstel: ["dns-legen", "open-vpn"],
    };
  }
  if (bereik.proxyBereikbaar === false) {
    return {
      detail: "Proxy antwoordt niet",
      oorzaak: "proxy",
      titel: "Je proxy werkt niet",
      uitleg: `Windows stuurt websites via een tussenstation (${proxy}), maar dat antwoordt niet. Daardoor openen browsers niets, terwijl internet wel werkt.`,
      stappen: [
        "Verplicht je werk of school de proxy, vraag dan de beheerder of hij draait.",
        "Heb je hem niet zelf ingesteld, scan je laptop dan op ongewenste programma's.",
      ],
      herstel: ["proxy-uitzetten", "open-proxy"],
    };
  }
  if (bereik.https !== "goed" && klokFout) {
    return {
      detail: "Klok staat verkeerd",
      oorzaak: "klok",
      titel: "De klok van je laptop staat verkeerd",
      uitleg: `Je laptop loopt ${duur(bereik.klokVerschil!)}. Beveiligde websites controleren de datum en weigeren daarom de verbinding.`,
      stappen: ["Zet 'Tijd automatisch instellen' aan en kies 'Nu synchroniseren'."],
      herstel: ["open-klok"],
    };
  }
  if (bereik.https !== "goed" && bereik.http === "geen") {
    return {
      detail: "Pagina's laden niet",
      oorzaak: "web-geblokkeerd",
      titel: "Websites worden tegengehouden",
      uitleg: "Je laptop bereikt internet en vindt het adres van websites, maar er komt geen enkele pagina binnen.",
      stappen: [
        "Zet je vpn, firewall of virusscanner van een ander merk even uit en controleer opnieuw.",
        "Kijk of de datum en tijd van je laptop kloppen.",
        "Probeer een ander netwerk, zoals de hotspot van je telefoon. Werkt het daar wel, dan houdt dit netwerk het tegen.",
      ],
      herstel: ["dns-legen", "open-vpn", "open-klok"],
    };
  }
  if (bereik.https !== "goed") {
    return {
      detail: "Beveiligde sites geweigerd",
      oorzaak: "https-geblokkeerd",
      titel: "Beveiligde websites worden tegengehouden",
      uitleg:
        "Gewoon verkeer komt door, maar versleutelde verbindingen (https) niet. Bijna elke website heeft die nodig.",
      stappen: [
        "Zet je vpn, firewall of virusscanner van een ander merk even uit en controleer opnieuw.",
        "Probeer een ander netwerk, zoals de hotspot van je telefoon. Werkt het daar wel, dan houdt dit netwerk het tegen.",
      ],
      herstel: ["open-vpn"],
    };
  }
  return null;
}

/** Positief betekent dat de laptop voorloopt. */
function duur(seconden: number) {
  const uren = Math.abs(seconden) / UUR;
  const tekst =
    uren >= 48 ? `${Math.round(uren / 24)} dagen` : uren >= 1.5 ? `${Math.round(uren)} uur` : "ruim een uur";
  return `${tekst} ${seconden > 0 ? "voor" : "achter"}`;
}
