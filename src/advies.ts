// Van meting naar advies. Pure functie, met de meetwaarde in elke uitleg.
import { mediaan, verlies } from "./diagnose.ts";
import { kiesVerbinding } from "./verbinding.ts";
import type { Advies, Band, HerstelId, Meting, Netwerk, OptimaliseerMeting, Tip, WifiVerbinding } from "./types.ts";

/** Van de verbindingssnelheid die Windows meldt, blijft in de praktijk ongeveer zoveel over. */
const BRUIKBAAR = 0.6;
const HOORBAAR = -95;

const BLOKKEN_5 = [
  [36, 40, 44, 48],
  [52, 56, 60, 64],
  [100, 104, 108, 112],
  [116, 120, 124, 128],
  [132, 136, 140, 144],
  [149, 153, 157, 161],
];
const blok5 = (kanaal: number) => BLOKKEN_5.find((b) => kanaal >= b[0]! && kanaal <= b.at(-1)!);

/** Hoeveel twee kanalen elkaar raken: 1 is hetzelfde kanaal, 0 is los van elkaar. Op 2,4 GHz neemt dat af met de afstand. */
const overlap = (band: Band, a: number, b: number) =>
  band === "2,4 GHz"
    ? Math.max(0, 1 - Math.abs(a - b) / 5)
    : Number(a === b || (band === "5 GHz" && !!blok5(a) && blok5(a) === blok5(b)));

/** Hoeveel last je op dit kanaal hebt van andere netwerken. Sterke buren tellen zwaarder. */
export const drukte = (netwerken: Netwerk[], band: Band, kanaal: number) =>
  netwerken
    .filter((n) => n.band === band && !n.eigen)
    .reduce((som, n) => som + overlap(band, n.kanaal, kanaal) * Math.max(0, n.rssi - HOORBAAR), 0);

export function advies(o: OptimaliseerMeting): Advies {
  const { meting, snelheid } = o;
  const { drager, vpn } = kiesVerbinding(meting.windows);
  // Op de kabel verandert betere wifi niets aan de gemeten snelheid.
  const wifi = drager?.soort === "wifi" ? meting.wifi : null;
  const netwerken = o.scan.status === "ok" ? o.scan.netwerken : [];
  const tips: Tip[] = [];
  const { wifiHeeftRuimte, ...oordeel } = rem(o, wifi);
  // Betere wifi levert weinig op zolang de internetlijn de rem is.
  const wifiWinst: Tip["winst"] = wifiHeeftRuimte ? "klein" : "groot";
  const rust = mediaan(meting.internetPing?.ms ?? []) ?? meting.bereik?.ipMs ?? null;

  // Band
  let beterBereikbaar = false;
  if (wifi?.band === "2,4 GHz") {
    const snelleBand = netwerken.filter((n) => n.band !== "2,4 GHz" && !!wifi.ssid && n.ssid === wifi.ssid);
    const beste = snelleBand.sort((a, b) => b.rssi - a.rssi)[0];
    if (beste && beste.rssi >= -75) {
      beterBereikbaar = true;
      tips.push({
        id: "snelle-band",
        winst: wifiWinst,
        titel: `Stap over naar ${beste.band}`,
        waarom: `Je zit op 2,4 GHz. Je router zendt hetzelfde netwerk ook uit op ${beste.band}, en dat komt hier sterk genoeg binnen (${beste.rssi} dBm).`,
        stappen: [
          "Laat de app opnieuw verbinden. Vaak kiest je laptop dan zelf de snelste band.",
          `Blijft hij op 2,4 GHz, open dan Apparaatbeheer, kies je wifi-adapter en zet bij Geavanceerd de voorkeursband op ${beste.band}.`,
        ],
        herstel: "opnieuw-verbinden",
      });
    } else if (o.scan.status === "ok" && !snelleBand.length) {
      tips.push({
        id: "geen-snelle-band",
        winst: wifiWinst,
        titel: "Zoek het 5 GHz-netwerk van je router",
        waarom: "Je zit op 2,4 GHz, en op 5 GHz is hier geen netwerk met dezelfde naam te vinden.",
        stappen: [
          "Kijk of je router een tweede netwerk heeft, vaak met '5G' in de naam, en verbind daarmee.",
          "Zie je dat niet, zet 5 GHz dan aan in de instellingen van je router.",
        ],
      });
    }
  }

  // Signaal
  if (wifi?.rssi != null && wifi.rssi <= -67) {
    tips.push({
      id: "signaal",
      winst: wifi.rssi <= -75 ? wifiWinst : "klein",
      titel: "Zorg voor een sterker signaal",
      waarom: `Je ontvangt de router met ${wifi.rssi} dBm. Vanaf ongeveer -65 dBm haalt wifi een goede snelheid.`,
      stappen: [
        "Zet de router hoog, open en zo centraal mogelijk in huis.",
        "Ga dichterbij zitten en meet opnieuw, dan zie je hoeveel het scheelt.",
        "Moet je op deze plek werken, dan helpt een toegangspunt met een netwerkkabel naar de router het meest.",
      ],
    });
  }

  // Kanaal
  if (wifi?.band && wifi.kanaal !== null && wifi.band !== "6 GHz" && o.scan.status === "ok") {
    const { band, kanaal } = wifi;
    const keuzes = band === "2,4 GHz" ? [1, 6, 11] : BLOKKEN_5.slice(0, 4).map((b) => b[0]!);
    const nu = drukte(netwerken, band, kanaal);
    const beste = keuzes
      .map((k) => ({ kanaal: k, last: drukte(netwerken, band, k) }))
      .sort((a, b) => a.last - b.last)[0]!;
    if (nu >= 30 && beste.last < nu * 0.6) {
      const buren = netwerken.filter((n) => n.band === band && !n.eigen && overlap(band, n.kanaal, kanaal) > 0).length;
      tips.push({
        id: "kanaal",
        winst: beterBereikbaar ? "klein" : wifiWinst,
        titel: `Zet je router op kanaal ${beste.kanaal}`,
        waarom: `Op kanaal ${kanaal} ${buren === 1 ? "zit nog 1 ander netwerk" : `zitten nog ${buren} andere netwerken`} in de weg. Kanaal ${beste.kanaal} is hier rustiger.`,
        stappen: [
          "Open de instellingen van je router, via de app of het adres op de sticker.",
          `Kies bij wifi ${band} kanaal ${beste.kanaal} in plaats van Automatisch.`,
          "Meet daarna opnieuw. Is het niet beter, zet het dan terug op Automatisch.",
        ],
      });
    }
  }

  // Storing tussen laptop en router
  const router = meting.routerPing;
  const routerMs = mediaan(router?.ms ?? []);
  if (router && routerMs !== null && (router.verstuurd - router.ms.length > 1 || routerMs > 20)) {
    const weg = Math.round(verlies(router) * 100);
    tips.push({
      id: "router-traag",
      winst: "groot",
      titel: "Verbeter de verbinding met je router",
      waarom:
        weg > 0
          ? `Tussen je laptop en de router raakt ${weg}% van de testpakketjes kwijt. Normaal is dat 0%.`
          : `Je router antwoordt pas na ${Math.round(routerMs)} ms. Normaal is dat minder dan 10 ms.`,
      stappen: wifi
        ? [
            "Herstart de router.",
            "Zet hem weg van een microgolfoven, babyfoon, usb 3-schijf of metalen kast.",
            "Test één keer met een netwerkkabel. Is het dan weg, dan ligt het aan de wifi.",
          ]
        : ["Herstart de router.", "Probeer een andere kabel of een andere poort op de router."],
    });
  }

  // Vertraging onder belasting
  const belast = [snelheid.belastDownload, snelheid.belastUpload]
    .map((p) => mediaan(p?.ms ?? []))
    .filter((ms) => ms !== null);
  if (rust !== null && belast.length) {
    const hoogste = Math.max(...belast);
    const extra = hoogste - rust;
    if (extra > 60) {
      tips.push({
        id: "volle-lijn",
        winst: extra > 150 ? "groot" : "klein",
        titel: "Voorkom haperen als de lijn vol zit",
        waarom: `In rust antwoordt internet in ${Math.round(rust)} ms, tijdens een download of upload in ${Math.round(hoogste)} ms. Dat merk je in videogesprekken en games zodra iemand iets groots verstuurt of binnenhaalt.`,
        stappen: [
          "Zoek in je router naar QoS of SQM en zet het aan. Vul daar ongeveer 90% van je gemeten snelheid in.",
          "Heeft je router dat niet, plan grote downloads en back-ups dan 's nachts.",
        ],
      });
    }
  }

  // DNS
  const { dnsSysteemMs, dnsOpenbaarMs } = meting.bereik ?? {};
  if (dnsSysteemMs && dnsOpenbaarMs && dnsSysteemMs > 60 && dnsOpenbaarMs < dnsSysteemMs / 2) {
    tips.push({
      id: "dns",
      winst: "klein",
      titel: "Gebruik een snellere DNS-server",
      waarom: `Je DNS-server had ${Math.round(dnsSysteemMs)} ms nodig om een website op te zoeken, een openbare server ${Math.round(dnsOpenbaarMs)} ms. Dat scheelt bij het openen van nieuwe pagina's, niet bij downloads.`,
      stappen: [
        "Open je netwerk in de instellingen en kies bij 'DNS-servertoewijzing' voor Handmatig.",
        "Vul 1.1.1.1 en 8.8.8.8 in.",
      ],
      // Zijn de servers al met de hand ingesteld, dan heeft iemand ze bewust gekozen. Dan wijst de app alleen de weg.
      herstel: drager && !vpn && drager.soort !== "mobiel" && !drager.dnsVast ? "dns-openbaar" : "open-dns",
    });
  }

  // Vpn
  if (vpn) {
    tips.push({
      id: "vpn",
      winst: "klein",
      titel: "Meet ook eens zonder vpn",
      waarom: `Je verkeer gaat via ${vpn.naam}. Een vpn maakt een omweg en kost bijna altijd snelheid.`,
      stappen: ["Verbreek de vpn en meet opnieuw.", "Is het verschil groot, kies dan een vpn-server dichterbij."],
      herstel: "open-vpn",
    });
  }

  return {
    rem: oordeel,
    tips: tips.sort((a, b) => Number(b.winst === "groot") - Number(a.winst === "groot")),
  };
}

function rem(
  { snelheid }: OptimaliseerMeting,
  wifi: WifiVerbinding | null,
): Advies["rem"] & { wifiHeeftRuimte?: true } {
  const down = snelheid.downloadMbps;
  if (down === null) {
    return {
      titel: "De snelheidstest lukte niet",
      uitleg:
        "De testserver werkte niet mee. Het advies hieronder komt uit de andere metingen. Probeer het later nog eens.",
    };
  }
  const gemeten = Math.round(down);
  const link = wifi?.ontvangstMbps;
  if (!link) {
    return {
      titel: `Je haalt ${gemeten} Mbps`,
      uitleg:
        "Vergelijk dat met de snelheid in je internetabonnement. Is het veel minder, meet dan ook eens op een ander toestel.",
    };
  }
  const haalbaar = Math.round(link * BRUIKBAAR);
  if (down >= haalbaar * 0.75) {
    return {
      titel: "Je wifi is de rem",
      uitleg: `Je wifi-verbinding haalt in de praktijk ongeveer ${haalbaar} Mbps en je downloadt met ${gemeten} Mbps. Een snellere internetlijn helpt pas als de wifi beter wordt.`,
    };
  }
  return {
    wifiHeeftRuimte: true,
    titel: "Je wifi heeft nog ruimte over",
    uitleg: `Je wifi-verbinding kan ongeveer ${haalbaar} Mbps aan en je downloadt met ${gemeten} Mbps. De rem zit dus waarschijnlijk bij je internetlijn of abonnement.`,
  };
}

/**
 * Wat een verbetering opleverde, uit een korte meting voor en na. Zonder snelheidstest, want die kost veel data.
 * `hielp` is null als de metingen daar niets over zeggen.
 */
export function watVeranderde(
  id: HerstelId,
  voor: Meting,
  na: Meting,
  gedaan: string,
): { tekst: string; hielp: boolean | null } {
  if (id === "opnieuw-verbinden") {
    const band = na.wifi?.band;
    if (!band || voor.wifi?.band !== "2,4 GHz") return { tekst: gedaan, hielp: null };
    return band === "2,4 GHz"
      ? {
          tekst:
            "Je laptop koos opnieuw 2,4 GHz. Stel de voorkeursband in via Apparaatbeheer, zoals in de tweede stap staat.",
          hielp: false,
        }
      : { tekst: `Je laptop zit nu op ${band}. Meet opnieuw om te zien wat het in snelheid scheelt.`, hielp: true };
  }
  if (id === "dns-openbaar") {
    const toen = voor.bereik?.dnsSysteemMs;
    const nu = na.bereik?.dnsSysteemMs;
    if (!toen || !nu) return { tekst: gedaan, hielp: null };
    const vergelijking = `Een website opzoeken duurt nu ${Math.round(nu)} ms. Daarvoor was dat ${Math.round(toen)} ms.`;
    return nu < toen * 0.8
      ? { tekst: vergelijking, hielp: true }
      : { tekst: `${vergelijking} Dat is geen winst, dus zet het gerust terug.`, hielp: false };
  }
  return { tekst: gedaan, hielp: null };
}
