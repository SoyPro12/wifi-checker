// Beslist wanneer de app mag stoppen. Ze hoort te draaien zolang haar venster openstaat, en te stoppen als het dicht is.
// Los van start.ts, zodat de tests de klok en het venster kunnen nabootsen.
import type { OpVensters } from "./server.ts";

export interface WachterOpties {
  /** Loopt er een meting of herstelstap? Midden daarin stoppen kan de wifi verbroken achterlaten. */
  isBezig(): boolean;
  /** Staat het venster nog op het scherm? */
  vensterStaatEr(): Promise<boolean>;
  stop(): void;
}

/** Zolang krijgt het eerste venster, of een venster dat onderweg is, om zich te melden. */
export const OP_KOMST = 60_000;
/** Het venster is bewust gesloten. Even wachten, want bij het vernieuwen van de pagina valt de verbinding ook kort weg. */
export const NA_SLUITEN = 5000;
/**
 * De verbinding met het venster viel weg zonder afscheid. Edge doet dat als de laptop gaat slapen, en dan staat het
 * venster er bij het wakker worden nog. De app kijkt daarom om de tien minuten of het venster er nog is, en stopt
 * pas als het weg is.
 */
export const NA_WEGVALLEN = 10 * 60_000;
/** Zo kort na een afscheid hoort een verbinding die sluit bij dat afscheid. */
const AFSCHEID_GELDT = 3000;
/** Loopt de klok zoveel verder dan gepland, dan sliep de laptop. */
const GESLAPEN = 30_000;

export function maakWachter({ isBezig, vensterStaatEr, stop }: WachterOpties) {
  let klok: NodeJS.Timeout | undefined;
  let afscheid = -Infinity;

  /** `kijkEerst`: stop alleen als het venster ook echt van het scherm is. */
  const stopOver = (ms: number, kijkEerst = false) => {
    clearTimeout(klok);
    const gepland = Date.now() + ms;
    const deze = (klok = setTimeout(async () => {
      if (isBezig()) return stopOver(2000, kijkEerst);
      // Na het slapen krijgt het venster eerst de tijd om zich opnieuw te melden.
      if (Date.now() - gepland > GESLAPEN) return stopOver(OP_KOMST, kijkEerst);
      // Lukt het kijken niet, dan telt dat als weg, zodat de app niet eeuwig blijft draaien.
      const erNog = kijkEerst && (await vensterStaatEr().catch(() => false));
      // Tijdens het kijken kan het venster zich weer gemeld hebben. Dan is deze klok al vervangen of gestopt.
      if (klok !== deze) return;
      // Kijken duurt even. Is er intussen een meting of stap begonnen, dan wacht de app daar eerst op.
      if (isBezig()) return stopOver(2000, kijkEerst);
      if (erNog) stopOver(NA_WEGVALLEN, true);
      else stop();
    }, ms));
  };

  const opVensters: OpVensters = (vensters, wat) => {
    if (wat === "gesloten") afscheid = Date.now();
    if (vensters) {
      clearTimeout(klok);
      klok = undefined;
    } else if (wat === "onderweg") stopOver(OP_KOMST);
    else if (Date.now() - afscheid < AFSCHEID_GELDT) stopOver(NA_SLUITEN);
    else stopOver(NA_WEGVALLEN, true);
  };
  return { opVensters, /** De app is gestart en wacht op haar eerste venster. */ start: () => stopOver(OP_KOMST) };
}
