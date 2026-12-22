// De pagina en de API, alleen voor deze laptop.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import http from "node:http";
import { userInfo } from "node:os";
import { join } from "node:path";
import { advies } from "./advies.ts";
import { diagnose } from "./diagnose.ts";
import { HERSTEL, herstel, isHerstelId, type Uitvoerder, uitvoerder } from "./herstel.ts";
import type { Voortgang } from "./meting/verzamel.ts";
import type { HerstelId, Meting, OptimaliseerMeting } from "./types.ts";

export interface Bron {
  meet(opVoortgang: Voortgang): Promise<Meting>;
  meetSnelheden(meting: Meting, opVoortgang: Voortgang): Promise<OptimaliseerMeting>;
  doe?: Uitvoerder;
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

const knoppen = (ids: HerstelId[]) =>
  ids.map((id) => ({ id, knop: HERSTEL[id].knop, beheerder: !!HERSTEL[id].beheerder }));

/** De uitkomst zoals het scherm hem nodig heeft: met de tekst van de knoppen erbij. */
function alsScherm(meting: Meting) {
  const u = diagnose(meting);
  return {
    ...u,
    herstel: knoppen(u.herstel),
    opmerkingen: u.opmerkingen.map((o) => ({ tekst: o.tekst, herstel: knoppen(o.herstel ? [o.herstel] : []) })),
  };
}

/** `onderweg`: een tweede start heeft gemeld dat er een venster bijkomt. */
type OpVensters = (aantal: number, onderweg?: boolean) => void;

export function maakServer(bron: Bron, opAantalVensters: OpVensters = () => {}) {
  let laatste: Meting | null = null;
  let bezig = false;
  let vensters = 0;

  const server = http.createServer(async (verzoek, antwoord) => {
    for (const [kop, waarde] of Object.entries(KOPPEN)) antwoord.setHeader(kop, waarde);
    const weiger = (code: number, fout: string) => {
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
      if (pad === "/api/app" || pad === "/api/app?venster") {
        // Een venster dat eraan komt, mag de app niet zien stoppen terwijl Edge nog opstart.
        if (pad.endsWith("?venster")) opAantalVensters(vensters, true);
        antwoord.setHeader("Content-Type", "application/json");
        return void antwoord.end(JSON.stringify(kenmerk(bron.voorbeeld)));
      }
      const bestand = Object.hasOwn(BESTANDEN, pad) ? BESTANDEN[pad] : undefined;
      if (!bestand) return weiger(404, "Niet gevonden.");
      return void antwoord.writeHead(200, { "Content-Type": bestand[1] }).end(await readFile(join(WEB, bestand[0])));
    }

    if (verzoek.method !== "POST") return weiger(405, "Niet toegestaan.");
    if (verzoek.headers.origin !== `http://${host}`) return weiger(403, "Onbekende afzender.");
    let invoer: Record<string, unknown>;
    try {
      invoer = await leesJson(verzoek);
    } catch {
      return weiger(400, "Ongeldig verzoek.");
    }
    if (bezig) return weiger(409, "Er loopt al een meting.");
    bezig = true;
    try {
      if (pad === "/api/herstel") {
        if (!isHerstelId(invoer.id) || !laatste) return weiger(400, "Onbekende stap.");
        const uitkomst = await herstel(invoer.id, laatste, bron.doe ?? uitvoerder);
        const opnieuwMeten = uitkomst.gelukt && !!HERSTEL[invoer.id].opnieuwMeten;
        antwoord.setHeader("Content-Type", "application/json");
        return void antwoord.end(JSON.stringify({ ...uitkomst, opnieuwMeten }));
      }
      if (pad !== "/api/controle" && pad !== "/api/sneller") return weiger(404, "Niet gevonden.");

      // Eén JSON-object per regel, zodat het scherm de voortgang kan tonen.
      antwoord.writeHead(200, { "Content-Type": "application/x-ndjson" });
      const stuur = (x: unknown) => void antwoord.write(`${JSON.stringify(x)}\n`);
      const voortgang: Voortgang = (stap, mbps) => stuur({ stap, mbps });
      try {
        const meting = (laatste = await bron.meet(voortgang));
        const uitkomst = alsScherm(meting);
        if (pad === "/api/controle" || uitkomst.status === "stuk") {
          stuur({ uitkomst });
        } else if (meting.windows.datalimiet && invoer.ookMetDatalimiet !== true) {
          stuur({ datalimiet: true });
        } else {
          const o = await bron.meetSnelheden(meting, voortgang);
          const a = advies(o);
          stuur({
            advies: { ...a, tips: a.tips.map((t) => ({ ...t, herstel: knoppen(t.herstel ? [t.herstel] : []) })) },
            snelheid: o.snelheid,
            rust: o.meting.internetPing,
            wifi: o.meting.wifi,
            scan: o.scan,
          });
        }
      } catch (fout) {
        console.error(fout);
        stuur({ fout: "De meting is mislukt. Probeer het nog eens, of herstart de app." });
      }
      antwoord.end();
    } finally {
      bezig = false;
    }
  });
  return server;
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
