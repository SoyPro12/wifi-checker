// Welke provider hoort bij dit netwerk? Zonder internet valt een telefoonnummer niet op te zoeken, dus de app kent
// de nummers van de grote Belgische providers zelf. Nagekeken op 28 december 2026.
export interface Provider {
  naam: string;
  /** De klantendienst voor wie thuis geen internet heeft. */
  telefoon: string;
}

/**
 * Een modem krijgt van de provider een netwerknaam die met de merknaam begint. Wie de naam zelf veranderde,
 * herkent de app niet, en dan blijft het advies algemeen.
 */
const PROVIDERS: (Provider & { begin: RegExp })[] = [
  { begin: /^proximus/i, naam: "Proximus", telefoon: "0800 22 800" },
  { begin: /^telenet/i, naam: "Telenet", telefoon: "015 66 66 66" },
  { begin: /^orange/i, naam: "Orange", telefoon: "02 745 95 00" },
  { begin: /^scarlet/i, naam: "Scarlet", telefoon: "02 275 27 27" },
  { begin: /^voo(?![a-z])/i, naam: "VOO", telefoon: "078 50 50 50" },
];

export function herkenProvider(netwerknaam: string | null | undefined): Provider | null {
  const gevonden = PROVIDERS.find((p) => p.begin.test(netwerknaam?.trim() ?? ""));
  return gevonden ? { naam: gevonden.naam, telefoon: gevonden.telefoon } : null;
}
