// Meet download en upload tegen de testservers van Cloudflare. Stopt op tijd of op hoeveelheid data, wat het eerst komt.
import https from "node:https";
import http from "node:http";
import { randomBytes } from "node:crypto";

export interface SnelheidOpties {
  basis: string;
  duurMs: number;
  /** De verbinding heeft even nodig om op gang te komen; dat stuk telt niet mee. */
  aanloopMs: number;
  maxBytes: number;
  stromen: number;
}

export const STANDAARD: SnelheidOpties = {
  basis: "https://speed.cloudflare.com",
  duurMs: 5000,
  aanloopMs: 1000,
  maxBytes: 250e6,
  stromen: 4,
};

const PER_VERZOEK = 25_000_000;
const BLOK = randomBytes(64 * 1024);

/** Geeft Mbps, of null als de testserver niet meewerkt. */
export async function meetSnelheid(
  richting: "download" | "upload",
  opVoortgang: (mbps: number) => void = () => {},
  opties: SnelheidOpties = STANDAARD,
): Promise<number | null> {
  const { basis, duurMs, aanloopMs, maxBytes, stromen } = opties;
  const web = basis.startsWith("https") ? https : http;
  const stop = new AbortController();
  const start = performance.now();
  let totaal = 0;
  let naAanloop = 0;
  let laatste = start;
  let gemeld = start;

  /** Tussendoor telt de tijd tot het laatste blok. Aan het eind telt de hele tijd, ook als de lijn stilviel. */
  const mbps = (tot = laatste) => {
    const vanaf = start + aanloopMs;
    // Zat het maximum er al op tijdens de aanloop, reken dan over het geheel.
    return naAanloop > 0 && tot - vanaf > 500
      ? (naAanloop * 8) / (tot - vanaf) / 1000
      : (totaal * 8) / Math.max(1, tot - start) / 1000;
  };
  const tel = (bytes: number) => {
    if (stop.signal.aborted) return;
    laatste = performance.now();
    totaal += bytes;
    if (laatste - start > aanloopMs) naAanloop += bytes;
    if (laatste - gemeld > 250) {
      gemeld = laatste;
      opVoortgang(mbps());
    }
    if (totaal >= maxBytes) stop.abort();
  };

  const download = () =>
    new Promise<boolean>((klaar) => {
      const v = web.get(`${basis}/__down?bytes=${PER_VERZOEK}`, { agent: false, signal: stop.signal }, (antwoord) => {
        antwoord.on("data", (stuk: Buffer) => antwoord.statusCode === 200 && tel(stuk.length));
        antwoord.on("error", () => klaar(false));
        antwoord.on("close", () => klaar(antwoord.statusCode === 200 && antwoord.complete));
      });
      v.on("error", () => klaar(false));
    });
  const upload = () =>
    new Promise<boolean>((klaar) => {
      const v = web.request(
        `${basis}/__up?bytes=${PER_VERZOEK}`,
        {
          method: "POST",
          agent: false,
          signal: stop.signal,
          headers: { "Content-Type": "application/octet-stream", "Content-Length": PER_VERZOEK },
        },
        (antwoord) => {
          antwoord.resume();
          antwoord.on("error", () => klaar(false));
          antwoord.on("close", () => klaar(antwoord.statusCode === 200));
        },
      );
      v.on("error", () => klaar(false));
      let over = PER_VERZOEK;
      const volgende = () => {
        if (stop.signal.aborted || v.destroyed) return;
        if (over <= 0) return void v.end();
        const blok = over < BLOK.length ? BLOK.subarray(0, over) : BLOK;
        over -= blok.length;
        // De teller loopt pas als het blok aan het netwerk is doorgegeven.
        v.write(blok, (fout) => {
          if (fout) return;
          tel(blok.length);
          volgende();
        });
      };
      volgende();
    });

  let einde: number | undefined;
  stop.signal.addEventListener("abort", () => (einde = performance.now()));
  const klok = setTimeout(() => stop.abort(), duurMs);
  const stroom = async () => {
    while (!stop.signal.aborted && (await (richting === "download" ? download() : upload())));
  };
  await Promise.all(Array.from({ length: stromen }, stroom));
  clearTimeout(klok);
  // Brak de server het af voor er genoeg binnen was, dan zegt het getal niets.
  return stop.signal.aborted && totaal > 0 ? mbps(einde) : null;
}
