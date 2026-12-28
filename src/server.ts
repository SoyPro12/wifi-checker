// De pagina en de API, alleen voor deze laptop.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import http from "node:http";
import { userInfo } from "node:os";
import { join } from "node:path";
import { setTimeout as slaap } from "node:timers/promises";
import { advies, watVeranderde } from "./advies.ts";
import { diagnose } from "./diagnose.ts";
import { HERSTEL, herstel, isHerstelId, type Uitvoerder, uitvoerder } from "./herstel.ts";
import type { Voortgang } from "./meting/verzamel.ts";
import { type Gedaan, type Gevraagd, losOp, type Omgeving, type Stand } from "./oplossen.ts";
import { maakPlan, type Vraag, vraagVoor } from "./plan.ts";
import type { HerstelId, Meting, OptimaliseerMeting, Uitkomst } from "./types.ts";

export interface Bron {
  meet(opVoortgang: Voortgang): Promise<Meting>;
  meetSnelheden(meting: Meting, opVoortgang: Voortgang): Promise<OptimaliseerMeting>;
  /** De tijd van de DNS-server, los gemeten. Zonder deze functie telt de tijd uit de gewone meting. */
  meetDns?(meting: Meting): Promise<number | null>;
  doe?: Uitvoerder;
  /** Wachten tot Windows klaar is met een stap. De tests slaan dat over. */
  wacht?(ms: number): Promise<void>;
  /** De naam van de verzonnen meting, als dit de demo is. */
  voorbeeld?: string;
}

const WEB = join(import.meta.dirname, "..", "web");
export const VERSIE: string = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8")).version;
// Een andere Windows-gebruiker op dezelfde pc krijgt een eigen app: herstelstappen horen in de eigen sessie te draaien.
// De naam zelf gaat niet mee, alleen een afdruk ervan.
const GEBRUIKER = createHash("sha256")
  .update(`${process.env.USERDOMAIN ?? ""}\\${userInfo().username}`)
  .digest("hex")
  .slice(0, 16);
const kenmerk = (voorbeeld?: string) => ({
  app: "wifi-checker",
  versie: VERSIE,
  voorbeeld: voorbeeld ?? null,
  gebruiker: GEBRUIKER,
});
const BESTANDEN: Record<string, [string, string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/el.js": ["el.js", "text/javascript; charset=utf-8"],
  "/grafiek.js": ["grafiek.js", "text/javascript; charset=utf-8"],
  "/stijl.css": ["stijl.css", "text/css; charset=utf-8"],
  "/icoon.svg": ["icoon.svg", "image/svg+xml"],
};
const KOPPEN = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

/** `venster`: de knop opent alleen een venster van Windows, dus het scherm hoeft daarna niet opnieuw te meten. */
const knoppen = (ids: Iterable<HerstelId>) =>
  [...ids].map((id) => ({ id, knop: HERSTEL[id].knop, venster: !!HERSTEL[id].venster }));

/**
 * Eén storing, van de eerste vaststelling tot ze weg is of verandert. Zolang de oorzaak dezelfde blijft,
 * herhaalt de app geen stappen uit zichzelf en blijft het logboek staan.
 */
interface Probleem {
  oorzaak: string;
  /** De titel van de eerste vaststelling. */
  gevonden: string;
  geprobeerd: Set<HerstelId>;
  gedaan: Gedaan[];
}
const nieuwProbleem = (u: Uitkomst): Probleem => ({
  oorzaak: u.oorzaak,
  gevonden: u.titel,
  geprobeerd: new Set(),
  gedaan: [],
});

/** Het antwoord op één verzoek. `klaar`: er komt niets meer bij. */
interface Loop {
  regels: unknown[];
  klaar: boolean;
}

/**
 * `onderweg`: een tweede start heeft gemeld dat er een venster bijkomt.
 * `gesloten`: een venster nam afscheid, dus het is bewust gesloten of herladen en niet zomaar weggevallen.
 */
export type OpVensters = (aantal: number, wat?: "onderweg" | "gesloten") => void;

export function maakServer(bron: Bron, opAantalVensters: OpVensters = () => {}) {
  /** De laatste meting. De namen voor een herstelstap komen hieruit, nooit van de pagina. */
  let laatste: Meting | null = null;
  /** De meting waar het advies van 'Sneller maken' op steunt. null zolang het scherm een controle toont. */
  let gemeten: Meting | null = null;
  let probleem: Probleem | null = null;
  /**
   * Alleen deze stappen voert de server uit: wat het scherm nu als vraag of knop toont. Bij elke stap staan de
   * volgnummers waaruit de gebruiker mag kiezen. Zonder keuze is die lijst leeg.
   */
  let aangeboden = new Map<HerstelId, number[]>();
  /** Telt mee met elk nieuw scherm. Een klik op een ouder scherm, bijvoorbeeld in een tweede venster, valt zo af. */
  let ronde = 0;
  /** Een ingrijpende stap komt alleen als vraag op het scherm, een veilige of een venster van Windows als knop. */
  function biedAan(vragen: Vraag[], knopIds: Iterable<HerstelId> = []) {
    ronde++;
    aangeboden = new Map([...knopIds].map((id) => [id, []]));
    for (const v of vragen)
      aangeboden.set(
        v.id,
        v.antwoorden.flatMap((a) => (a.keuze === undefined ? [] : [a.keuze])),
      );
  }
  /** De stap bij een opmerking: een venster als knop, al het andere als vraag met de gevolgen erbij. */
  const bijOpmerking = (tekst: string, id: HerstelId | undefined, meting: Meting) => {
    const kan = id !== undefined && !!HERSTEL[id].opdrachten(meting);
    return {
      tekst,
      knoppen: knoppen(kan && HERSTEL[id].venster ? [id] : []),
      vraag: kan && !HERSTEL[id].venster ? vraagVoor(id, meting) : null,
    };
  };
  /** Instellingen die de app veranderde, met de stap die ze terugzet. Blijft staan tot de app sluit. */
  const terugTeZetten = new Map<HerstelId, string>();
  let bezig = false;
  let vensters = 0;
  /**
   * Wat de server op de laatste verzoeken antwoordde, regel per regel, onder het nummer dat het venster meestuurde.
   * Edge breekt een verzoek af als het netwerk wisselt of de laptop slaapt, ook een naar deze laptop zelf. Het venster
   * haalt dan hier op wat het miste. Een nummer dat de app al kent, voert ze geen tweede keer uit.
   */
  const lopen = new Map<string, Loop>();
  /** Zoveel verzoeken onthoudt de app. Een venster vraagt alleen naar zijn laatste. */
  const MEESTE_LOPEN = 8;
  const doe = bron.doe ?? uitvoerder;

  /** Houdt bij wat de app veranderde en wat ze daarvan weer ongedaan maakte. */
  function onthoud(gedaan: Gedaan[]) {
    for (const g of gedaan) {
      if (g.effect === "mislukt") continue;
      // Is dit zelf de stap die iets terugzet, dan valt er daarna niets meer terug te zetten.
      terugTeZetten.delete(g.id);
      if (g.terug) terugTeZetten.set(g.terug, g.tekst);
    }
  }

  /** De uitkomst zoals het scherm hem nodig heeft: met het plan, het logboek en de tekst van de knoppen. */
  function alsScherm({ meting, uitkomst: u }: Stand, p: Probleem) {
    const plan = maakPlan(u, meting, p.geprobeerd);
    const opmerkingen = u.opmerkingen.map((o) => bijOpmerking(o.tekst, o.herstel, meting));
    for (const [terug, tekst] of terugTeZetten) {
      // Staat dezelfde stap al bij het plan of bij een opmerking, dan hoeft hij er geen tweede keer te staan.
      const staatEr = plan.vragen.some((v) => v.id === terug) || u.opmerkingen.some((o) => o.herstel === terug);
      if (!staatEr) opmerkingen.push(bijOpmerking(tekst, terug, meting));
    }
    const lijst = [...plan.opnieuw, ...plan.zelf];
    // Bij de extra hulp horen alleen knoppen die een venster openen. Al het andere loopt via het plan.
    const meer = (u.meer ?? []).map((deel) => ({
      titel: deel.titel,
      stappen: deel.stappen,
      knoppen: knoppen((deel.herstel ?? []).filter((id) => HERSTEL[id].venster && !!HERSTEL[id].opdrachten(meting))),
    }));
    biedAan(
      [...plan.vragen, ...opmerkingen.flatMap((o) => (o.vraag ? [o.vraag] : []))],
      [...lijst, ...[...opmerkingen, ...meer].flatMap((o) => o.knoppen.map((k) => k.id))],
    );
    const opgelost = u.status === "goed" && p.gedaan.some((g) => g.effect === "hielp");
    return {
      ronde,
      oorzaak: u.oorzaak,
      status: u.status,
      titel: opgelost ? "Je verbinding werkt weer" : u.titel,
      uitleg: opgelost ? "De app vond een storing en heeft ze opgelost." : u.uitleg,
      stappen: u.stappen,
      meer,
      schakels: u.schakels,
      gevonden: p.gedaan.length && p.gevonden !== u.titel ? p.gevonden : null,
      gedaan: p.gedaan,
      vragen: plan.vragen,
      knoppen: knoppen(lijst),
      opmerkingen,
    };
  }

  const server = http.createServer(async (verzoek, antwoord) => {
    for (const [kop, waarde] of Object.entries(KOPPEN)) antwoord.setHeader(kop, waarde);
    /** Dit verzoek kreeg de beurt, dus zijn antwoord blijft op te halen via /api/stand. */
    let loop: Loop | undefined;
    const weiger = (code: number, fout: string) => {
      loop?.regels.push({ fout });
      antwoord.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify({ fout }));
    };

    // Een website kan een verzoek naar 127.0.0.1 sturen of een eigen naam ernaar laten wijzen. Beide vallen hier af.
    const { port } = server.address() as { port: number };
    const host = verzoek.headers.host ?? "";
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return weiger(403, "Onbekende host.");
    const pad = verzoek.url ?? "";
    const herkomst = verzoek.headers["sec-fetch-site"];
    if (pad.startsWith("/api/") && herkomst && herkomst !== "same-origin") return weiger(403, "Onbekende afzender.");

    if (verzoek.method === "GET") {
      if (pad === "/api/leven") {
        // Blijft open zolang het venster open is.
        antwoord.writeHead(200, { "Content-Type": "text/plain" }).flushHeaders();
        opAantalVensters(++vensters);
        antwoord.on("close", () => opAantalVensters(--vensters));
        return;
      }
      if (pad.startsWith("/api/stand?verzoek=")) {
        // Kent de app dit verzoek niet, dan kwam het nooit aan en mag het venster het opnieuw sturen.
        const gevraagd = lopen.get(pad.slice("/api/stand?verzoek=".length));
        antwoord.setHeader("Content-Type", "application/json");
        return void antwoord.end(
          JSON.stringify({ bekend: !!gevraagd, bezig: !!gevraagd && !gevraagd.klaar, regels: gevraagd?.regels ?? [] }),
        );
      }
      if (pad === "/api/app" || pad === "/api/app?venster") {
        // Een venster dat eraan komt, mag de app niet zien stoppen terwijl Edge nog opstart.
        if (pad.endsWith("?venster")) opAantalVensters(vensters, "onderweg");
        antwoord.setHeader("Content-Type", "application/json");
        return void antwoord.end(JSON.stringify(kenmerk(bron.voorbeeld)));
      }
      const bestand = Object.hasOwn(BESTANDEN, pad) ? BESTANDEN[pad] : undefined;
      if (!bestand) return weiger(404, "Niet gevonden.");
      return void antwoord.writeHead(200, { "Content-Type": bestand[1] }).end(await readFile(join(WEB, bestand[0])));
    }

    if (verzoek.method !== "POST") return weiger(405, "Niet toegestaan.");
    if (verzoek.headers.origin !== `http://${host}`) return weiger(403, "Onbekende afzender.");
    if (pad === "/api/dicht") {
      // Het venster sluit of herlaadt. Dat mag ook midden in een meting gemeld worden.
      verzoek.resume();
      opAantalVensters(vensters, "gesloten");
      return void antwoord.writeHead(204).end();
    }
    let invoer: Record<string, unknown>;
    try {
      invoer = await leesJson(verzoek);
    } catch {
      return weiger(400, "Ongeldig verzoek.");
    }
    const verzoekId =
      typeof invoer.verzoek === "string" && /^[\w-]{1,64}$/.test(invoer.verzoek) ? invoer.verzoek : null;
    // Een verzoek dat de app al kreeg, loopt geen tweede keer: één ja is één stap.
    if (verzoekId && lopen.has(verzoekId)) return weiger(409, "Dit verzoek is al behandeld.");
    if (bezig) return weiger(409, "Er loopt al een meting.");
    bezig = true;
    const dezeLoop: Loop = (loop = { regels: [], klaar: false });
    if (verzoekId) {
      lopen.set(verzoekId, dezeLoop);
      for (const oud of [...lopen.keys()].slice(0, -MEESTE_LOPEN)) lopen.delete(oud);
    }
    // Eén JSON-object per regel, zodat het scherm de voortgang kan tonen.
    const stuur = (x: unknown) => {
      dezeLoop.regels.push(x);
      antwoord.write(`${JSON.stringify(x)}\n`);
    };
    try {
      let stap: { id: HerstelId; keuze?: number } | null = null;
      if (pad === "/api/herstel") {
        const { id, keuze } = invoer;
        // Het volgnummer van een netwerk geldt alleen voor het scherm waarop het stond.
        if (invoer.ronde !== ronde) return weiger(409, "Dit scherm is niet meer actueel. Controleer opnieuw.");
        const keuzes = isHerstelId(id) && laatste ? aangeboden.get(id) : undefined;
        // Bij een keuze tussen netwerken hoort precies een van de getoonde volgnummers, anders geen.
        const geldig = keuzes?.length ? keuzes.includes(keuze as number) : keuze === undefined;
        if (!isHerstelId(id) || !laatste || !keuzes || !geldig) return weiger(400, "Onbekende stap.");
        stap = { id, ...(keuze === undefined ? {} : { keuze: keuze as number }) };
        if (HERSTEL[id].venster) {
          const { tekst } = await herstel(id, laatste, doe);
          antwoord.setHeader("Content-Type", "application/x-ndjson");
          stuur({ melding: tekst });
          return void antwoord.end();
        }
      } else if (pad !== "/api/controle" && pad !== "/api/sneller") return weiger(404, "Niet gevonden.");

      antwoord.writeHead(200, { "Content-Type": "application/x-ndjson" });
      const voortgang: Voortgang = (naam, mbps) => stuur({ stap: naam, mbps });
      const omgeving = (p: Probleem): Omgeving => ({
        meet: () => bron.meet(voortgang),
        doe,
        wacht: bron.wacht ?? ((ms) => slaap(ms)),
        meld: (poging) => stuur({ poging }),
        geprobeerd: p.geprobeerd,
      });
      /** Voert uit wat vanzelf mag, of eerst de stap waar de gebruiker ja op zei, en toont dan de uitkomst. */
      const losOpEnToon = async (begin: Stand, p: Probleem, eerst?: Gevraagd) => {
        const na = await losOp(begin, omgeving(p), eerst);
        p.gedaan.push(...na.gedaan);
        p.oorzaak = na.uitkomst.oorzaak;
        onthoud(na.gedaan);
        laatste = na.meting;
        gemeten = null;
        stuur({ uitkomst: alsScherm(na, p) });
      };

      try {
        if (stap && gemeten) {
          // Een verbetering bij 'Sneller maken'. De verbinding werkt, dus de app zegt alleen wat er veranderde.
          const voor = gemeten;
          const p = nieuwProbleem(diagnose(voor));
          const na = await losOp({ meting: voor, uitkomst: diagnose(voor) }, omgeving(p), { ...stap, oordeel: false });
          onthoud(na.gedaan);
          laatste = na.meting;
          const [gedaan] = na.gedaan;
          if (na.uitkomst.status === "stuk") {
            // De stap liet de verbinding stuk achter. Dan volgt de gewone controle, die zelf weer oplost wat kan.
            probleem = p;
            p.gevonden = na.uitkomst.titel;
            p.gedaan.push(...na.gedaan);
            await losOpEnToon(na, p);
          } else if (gedaan && gedaan.effect !== "mislukt") {
            if (na.meting.bereik && stap.id.startsWith("dns-") && bron.meetDns) {
              na.meting.bereik.dnsSysteemMs = await bron.meetDns(na.meting);
            }
            // Wie terugzet, vergelijkt met de stand van net ervoor.
            gemeten = na.meting;
            // Terugzetten is zelf ook ingrijpend, dus ook dat komt als vraag.
            const terug =
              gedaan.terug && HERSTEL[gedaan.terug].opdrachten(na.meting)
                ? vraagVoor(gedaan.terug, na.meting)
                : undefined;
            if (terug) aangeboden.set(terug.id, []);
            stuur({ resultaat: { ...watVeranderde(stap.id, voor, na.meting, gedaan.tekst), terug } });
          } else {
            stuur({ resultaat: { tekst: gedaan?.tekst ?? "Dat lukte niet.", hielp: false } });
          }
        } else if (stap) {
          if (!laatste) throw new Error("geen meting");
          const begin: Stand = { meting: laatste, uitkomst: diagnose(laatste) };
          const p = (probleem ??= nieuwProbleem(begin.uitkomst));
          // Alleen een stap uit het plan moet iets oplossen. Terugzetten of een knop bij een opmerking niet.
          const plan = maakPlan(begin.uitkomst, begin.meting, p.geprobeerd);
          const oordeel = plan.vragen.some((v) => v.id === stap.id) || plan.opnieuw.includes(stap.id);
          await losOpEnToon(begin, p, { ...stap, oordeel });
        } else {
          gemeten = null;
          biedAan([]);
          const meting = (laatste = await bron.meet(voortgang));
          const begin: Stand = { meting, uitkomst: diagnose(meting) };
          // Dezelfde storing als bij de vorige controle? Dan herhaalt de app niet wat toen niet hielp.
          if (begin.uitkomst.status === "goed" || begin.uitkomst.oorzaak !== probleem?.oorzaak) {
            probleem = nieuwProbleem(begin.uitkomst);
          }
          if (pad === "/api/controle" || begin.uitkomst.status === "stuk") {
            await losOpEnToon(begin, probleem);
          } else if (meting.windows.datalimiet && invoer.ookMetDatalimiet !== true) {
            stuur({ datalimiet: true });
          } else {
            const o = await bron.meetSnelheden(meting, voortgang);
            const a = advies(o);
            gemeten = o.meting;
            const tips = a.tips.map(({ herstel: id, ...tip }) => {
              const kan = id !== undefined && !!HERSTEL[id].opdrachten(o.meting);
              return {
                ...tip,
                // Wat de laptop zelf kan doen om sneller te worden, is altijd ingrijpend. De app vraagt het dus.
                vraag: kan && !HERSTEL[id].venster ? vraagVoor(id, o.meting) : null,
                knoppen: knoppen(kan && HERSTEL[id].venster ? [id] : []),
              };
            });
            biedAan(
              tips.flatMap((tip) => (tip.vraag ? [tip.vraag] : [])),
              [
                ...tips.flatMap((tip) => tip.knoppen.map((k) => k.id)),
                ...(o.scan.status === "geweigerd" ? (["open-locatie"] as const) : []),
              ],
            );
            stuur({
              ronde,
              advies: { ...a, tips },
              snelheid: o.snelheid,
              rust: o.meting.internetPing,
              wifi: o.meting.wifi,
              scan: o.scan,
            });
          }
        }
      } catch (fout) {
        console.error(fout);
        // Na een fout toont het scherm geen stappen meer, dus voert de server er ook geen meer uit.
        biedAan([]);
        stuur({ fout: "De meting is mislukt. Probeer het nog eens, of herstart de app." });
      }
      antwoord.end();
    } finally {
      dezeLoop.klaar = true;
      bezig = false;
    }
  });
  /** Loopt er nog een meting of een herstelstap? Dan mag de app niet stoppen, ook niet als het venster dicht is. */
  return Object.assign(server, { isBezig: () => bezig });
}

/**
 * Draait op deze poort al dezelfde app, in dezelfde versie en voor dezelfde gebruiker? Dan volstaat een extra venster.
 * De vraag zelf meldt dat venster aan, zodat de app blijft draaien tot het er is.
 */
export async function sluitAan(poort: number, voorbeeld?: string): Promise<boolean> {
  try {
    const antwoord = await fetch(`http://127.0.0.1:${poort}/api/app?venster`, { signal: AbortSignal.timeout(1500) });
    const gevonden: unknown = await antwoord.json();
    return JSON.stringify(gevonden) === JSON.stringify(kenmerk(voorbeeld));
  } catch {
    return false; // een ander programma, of niets
  }
}

async function leesJson(verzoek: http.IncomingMessage): Promise<Record<string, unknown>> {
  let tekst = "";
  for await (const stuk of verzoek.setEncoding("utf8")) {
    tekst += stuk;
    if (tekst.length > 1000) throw new Error("te lang");
  }
  const x: unknown = JSON.parse(tekst || "{}");
  if (typeof x !== "object" || x === null) throw new Error("geen object");
  return x as Record<string, unknown>;
}
