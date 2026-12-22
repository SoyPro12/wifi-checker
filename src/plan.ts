// Van uitkomst naar plan: wat mag de app vanzelf doen, wat vraagt ze eerst, en wat doet de gebruiker zelf?
// Pure functies: ze lezen niets uit en voeren niets uit. De grens staat in docs/specs/app.md onder "Zelf oplossen".
import { HERSTEL } from "./herstel.ts";
import type { HerstelId, Meting, Uitkomst } from "./types.ts";

/** "zelf": de app opent hoogstens een venster van Windows, en alleen na een klik. */
export type Wijze = "vanzelf" | "vragen" | "zelf";

export interface Vraag {
  id: HerstelId;
  vraag: string;
  /** Wat de gebruiker moet weten voor hij ja zegt. */
  gevolgen: string[];
  /** Eén antwoord bij een gewone vraag, meerdere bij een keuze tussen netwerken. "Nee" voegt het scherm toe. */
  antwoorden: { tekst: string; keuze?: number }[];
}

export interface Plan {
  /** Veilig: de app voert ze in deze volgorde uit en meet telkens opnieuw. */
  vanzelf: HerstelId[];
  /** Ingrijpend: de app stelt ze voor en wacht op een ja. */
  vragen: Vraag[];
  /** Vensters van Windows waarin de gebruiker het zelf regelt. */
  zelf: HerstelId[];
  /** Al geprobeerd bij deze oorzaak. Nog eens proberen kan met een knop. */
  opnieuw: HerstelId[];
}

const JA = { tekst: "Ja, doe maar" };
const VERBREEKT = "Je wifi valt een paar seconden weg. Een download of videogesprek hapert dan even.";
const BEHEERDER = "Windows vraagt daarna in een eigen venster om beheerdersrechten.";
const OPEN =
  "Dit netwerk heeft geen wachtwoord. Wat je daar onversleuteld verstuurt, kunnen anderen in de buurt meelezen.";
/** Meer knoppen passen niet naast elkaar. De rest kiest de gebruiker in de wifi-instellingen. */
const MEESTE_NETWERKEN = 4;

const isOpen = (m: Meting, naam: string) => !!m.onbeveiligd?.includes(naam);

/**
 * De grens. Vanzelf mag alleen wat geen beheerdersrechten vraagt, geen instelling blijvend verandert, geen verbinding
 * verbreekt die nog verkeer doorlaat, niet met een open netwerk verbindt en geen keuze van de gebruiker nodig heeft.
 */
export function wijze(id: HerstelId, m: Meting, zonderVerkeer: boolean): Wijze {
  const stap = HERSTEL[id];
  if (stap.venster) return "zelf";
  if (stap.beheerder || stap.blijvend) return "vragen";
  if (stap.verbreekt && !zonderVerkeer) return "vragen";
  if (id === "bekend-netwerk") {
    const bekend = m.bekendInBereik ?? [];
    if (bekend.length !== 1 || isOpen(m, bekend[0]!)) return "vragen";
  }
  return "vanzelf";
}

export function vraagVoor(id: HerstelId, m: Meting): Vraag {
  const stap = HERSTEL[id];
  if (id === "bekend-netwerk") {
    const bekend = (m.bekendInBereik ?? []).slice(0, MEESTE_NETWERKEN);
    if (bekend.length > 1) {
      return {
        id,
        vraag: "Met welk netwerk mag de app verbinden?",
        gevolgen: bekend.some((naam) => isOpen(m, naam))
          ? ["Een open netwerk heeft geen wachtwoord. Wat je daar onversleuteld verstuurt, kunnen anderen meelezen."]
          : [],
        antwoorden: bekend.map((naam, keuze) => ({ tekst: isOpen(m, naam) ? `${naam} (open)` : naam, keuze })),
      };
    }
    return {
      id,
      vraag: `Mag de app verbinden met ${bekend[0] ?? "dit netwerk"}?`,
      gevolgen: bekend[0] && isOpen(m, bekend[0]) ? [OPEN] : [],
      antwoorden: [JA],
    };
  }
  const gevolgen = [stap.gevolg, stap.verbreekt ? VERBREEKT : undefined, stap.beheerder ? BEHEERDER : undefined];
  return {
    id,
    vraag: stap.vraag ?? `${stap.knop}?`,
    gevolgen: gevolgen.filter((g) => g !== undefined),
    antwoorden: [JA],
  };
}

/** `geprobeerd`: stappen die bij deze oorzaak al gelopen hebben. De app herhaalt ze niet uit zichzelf. */
export function maakPlan(u: Uitkomst, m: Meting, geprobeerd: ReadonlySet<HerstelId> = new Set()): Plan {
  const plan: Plan = { vanzelf: [], vragen: [], zelf: [], opnieuw: [] };
  for (const id of u.herstel) {
    if (!HERSTEL[id].opdrachten(m)) continue;
    const hoe = wijze(id, m, u.zonderVerkeer);
    if (hoe === "zelf") plan.zelf.push(id);
    else if (geprobeerd.has(id)) plan.opnieuw.push(id);
    else if (hoe === "vanzelf") plan.vanzelf.push(id);
    else plan.vragen.push(vraagVoor(id, m));
  }
  return plan;
}

/** Hoe ver komt het verkeer? De plaats van de breuk, en daarboven "hapert" en "werkt". */
const rang = (u: Uitkomst) =>
  u.status === "goed" ? 6 : u.status === "let-op" ? 5 : u.schakels.findIndex((s) => s.status === "stuk");

/** Een stap hielp als de breuk daarna verder in de keten zit of weg is. */
export const hielp = (voor: Uitkomst, na: Uitkomst) => rang(na) > rang(voor);
