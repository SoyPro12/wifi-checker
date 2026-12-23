// Voert het veilige deel van het plan uit en meet na elke stap opnieuw. Wat ingrijpend is, loopt hier alleen
// als eerste stap, nadat de gebruiker ja zei. Meten en uitvoeren komen van buiten, zodat de tests niets echt doen.
import { diagnose } from "./diagnose.ts";
import { HERSTEL, herstel, type Uitvoerder } from "./herstel.ts";
import { hielp, maakPlan } from "./plan.ts";
import type { HerstelId, Meting, Schakel, Uitkomst } from "./types.ts";

export interface Stand {
  meting: Meting;
  uitkomst: Uitkomst;
}

/** Wat het scherm toont terwijl een stap loopt: wat er gevonden is en wat de app nu doet. */
export interface Poging {
  titel: string;
  status: Uitkomst["status"];
  schakels: Schakel[];
  bezig: string;
}

/** Eén regel in "Dit heeft de app gedaan". */
export interface Gedaan {
  id: HerstelId;
  knop: string;
  tekst: string;
  /** "gedaan": uitgevoerd zonder oordeel, zoals bij terugzetten. */
  effect: "hielp" | "hielp-niet" | "mislukt" | "gedaan";
  /** De gebruiker zei eerst ja. Anders liep de stap vanzelf. */
  gevraagd: boolean;
  /** De stap die dit ongedaan maakt, als deze stap een instelling veranderde. */
  terug?: HerstelId;
}

export interface Omgeving {
  meet(): Promise<Meting>;
  doe: Uitvoerder;
  wacht(ms: number): Promise<void>;
  meld(poging: Poging): void;
  /** Stappen die bij deze oorzaak al gelopen hebben. De lus vult dit aan en herhaalt niets. */
  geprobeerd: Set<HerstelId>;
}

/** Een stap waar de gebruiker ja op zei. `oordeel` is uit bij terugzetten: dat hoeft niets op te lossen. */
export interface Gevraagd {
  id: HerstelId;
  keuze?: number;
  oordeel: boolean;
}

export const MAX_STAPPEN = 4;
/** Zolang wacht de app nog op Windows voor ze een tweede keer meet. */
const GEDULD_MS = 6000;

async function voerUit(stand: Stand, stap: Gevraagd | { id: HerstelId }, o: Omgeving) {
  const { id } = stap;
  const s = HERSTEL[id];
  const gevraagd = "oordeel" in stap;
  const regel = { id, knop: s.knop, gevraagd };
  const { uitkomst: voor } = stand;
  o.meld({ titel: voor.titel, status: voor.status, schakels: voor.schakels, bezig: s.bezig ?? s.knop });
  o.geprobeerd.add(id);

  const meetNa = async (ms: number): Promise<Stand> => {
    await o.wacht(ms);
    const meting = await o.meet();
    return { meting, uitkomst: diagnose(meting) };
  };
  const r = await herstel(id, stand.meting, o.doe, "keuze" in stap ? stap.keuze : undefined);
  const terug = r.gelukt && s.terug ? { terug: s.terug } : {};
  try {
    if (!r.gelukt) {
      // Liep de stap half, dan klopt de oude meting niet meer. Zo ziet de lus dat de wifi nu los is.
      const na = r.deels ? await meetNa(s.rustMs ?? 0) : stand;
      return { stand: na, gedaan: { ...regel, tekst: r.tekst, effect: "mislukt" } satisfies Gedaan };
    }
    let na = await meetNa(s.rustMs ?? 0);
    // Werkt alles al, dan valt er niets meer af te wachten.
    if (s.geduld && na.uitkomst.status !== "goed" && !hielp(voor, na.uitkomst)) na = await meetNa(GEDULD_MS);
    const effect = gevraagd && !stap.oordeel ? "gedaan" : hielp(voor, na.uitkomst) ? "hielp" : "hielp-niet";
    return { stand: na, gedaan: { ...regel, tekst: r.tekst, effect, ...terug } satisfies Gedaan };
  } catch (fout) {
    // De stap is uitgevoerd, alleen de meting erna mislukte. Dat hoort in het logboek, met de weg terug erbij.
    console.error(fout);
    const tekst = `${r.tekst} De meting daarna mislukte. Controleer opnieuw.`;
    return {
      stand,
      gedaan: { ...regel, tekst, effect: r.gelukt ? "gedaan" : "mislukt", ...terug } satisfies Gedaan,
      gestopt: true,
    };
  }
}

/**
 * Lost op wat veilig kan. Met `eerst` begint de lus met een stap waar de gebruiker ja op zei.
 * Daarna volgen alleen nog stappen die vanzelf mogen.
 */
export async function losOp(begin: Stand, o: Omgeving, eerst?: Gevraagd): Promise<Stand & { gedaan: Gedaan[] }> {
  let stand = begin;
  const gedaan: Gedaan[] = [];
  const veilig = (): { id: HerstelId } | undefined => {
    if (stand.uitkomst.status === "goed") return undefined;
    const [id] = maakPlan(stand.uitkomst, stand.meting, o.geprobeerd).vanzelf;
    return id && { id };
  };
  for (let stap = eerst ?? veilig(); stap && gedaan.length < MAX_STAPPEN; stap = veilig()) {
    const r = await voerUit(stand, stap, o);
    stand = r.stand;
    gedaan.push(r.gedaan);
    // Zonder nieuwe meting weet de app niet hoe het er nu voor staat. Dan doet ze niets meer uit zichzelf.
    if ("gestopt" in r) break;
  }
  return { ...stand, gedaan };
}
