import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnose } from "../src/diagnose.ts";
import type { Opdracht } from "../src/herstel.ts";
import { losOp, MAX_STAPPEN, type Omgeving, type Poging } from "../src/oplossen.ts";
import type { HerstelId, Meting } from "../src/types.ts";
import { type MetingNaam, metingen } from "../src/voorbeelden.ts";

/** Speelt een reeks metingen af: de eerste is de beginstand, na elke meting volgt de volgende. De laatste blijft. */
function opzet(reeks: MetingNaam[], extra: Partial<Omgeving> = {}) {
  const rest = reeks.slice(1);
  const gedaan: Opdracht[] = [];
  const pogingen: Poging[] = [];
  const gewacht: number[] = [];
  let gemeten = 0;
  const maak = (naam: MetingNaam): Meting => metingen[naam]();
  const omgeving: Omgeving = {
    meet: async () => (gemeten++, maak(rest.length > 1 ? rest.shift()! : (rest[0] ?? reeks[0]!))),
    doe: async (o) => void gedaan.push(o),
    wacht: async (ms) => void gewacht.push(ms),
    meld: (p) => void pogingen.push(p),
    geprobeerd: new Set<HerstelId>(),
    ...extra,
  };
  const meting = maak(reeks[0]!);
  return { begin: { meting, uitkomst: diagnose(meting) }, omgeving, gedaan, pogingen, gewacht, gemeten: () => gemeten };
}
const kort = (gedaan: { id: HerstelId; effect: string }[]) => gedaan.map((g) => `${g.id}: ${g.effect}`);

test("werkt alles, dan doet de app niets", async () => {
  const { begin, omgeving, gedaan, gemeten } = opzet(["alles-goed"]);
  const na = await losOp(begin, omgeving);
  assert.deepEqual(na.gedaan, []);
  assert.equal(gedaan.length, 0);
  assert.equal(gemeten(), 0);
});

test("een veilige stap loopt vanzelf, en de app meet daarna of hij hielp", async () => {
  const { begin, omgeving, gedaan, pogingen, gemeten } = opzet(["niet-verbonden", "alles-goed"]);
  const na = await losOp(begin, omgeving);
  assert.deepEqual(kort(na.gedaan), ["bekend-netwerk: hielp"]);
  assert.equal(na.gedaan[0]!.gevraagd, false);
  assert.equal(na.uitkomst.oorzaak, "alles-goed");
  assert.equal(gedaan.length, 1);
  assert.equal(gemeten(), 1);
  assert.equal(pogingen.length, 1);
  assert.equal(pogingen[0]!.titel, "Je laptop is met geen enkel netwerk verbonden");
  assert.match(pogingen[0]!.bezig, /maakt verbinding/);
});

test("helpt een stap niet, dan zegt de app dat en gaat ze niet uit zichzelf verder met ingrijpende stappen", async () => {
  const { begin, omgeving, gedaan } = opzet(["router-weg"]);
  const na = await losOp(begin, omgeving);
  assert.deepEqual(kort(na.gedaan), ["opnieuw-verbinden: hielp-niet"]);
  assert.equal(na.uitkomst.oorzaak, "router-weg");
  // Alleen het verbreken en verbinden van de wifi. De adapter herstarten vraagt beheerdersrechten.
  assert.deepEqual(
    gedaan.map((o) => o.args[1]),
    ["disconnect", "connect"],
  );
});

test("na een stap die verbinding maakt, meet de app een tweede keer voor ze zegt dat het niet hielp", async () => {
  const { begin, omgeving, gewacht, gemeten } = opzet(["geen-ip", "geen-ip", "alles-goed"]);
  const na = await losOp(begin, omgeving);
  assert.deepEqual(kort(na.gedaan), ["opnieuw-verbinden: hielp"]);
  assert.equal(gemeten(), 2);
  assert.equal(gewacht.length, 2, "eerst rust na de stap, dan geduld voor de tweede meting");
});

test("de app gaat door met de volgende veilige stap voor de nieuwe oorzaak", async () => {
  // Verbonden, maar nu werkt de DNS-server niet: daar is ook een veilige stap voor.
  const { begin, omgeving } = opzet(["niet-verbonden", "dns-eigen", "alles-goed"]);
  const na = await losOp(begin, omgeving);
  assert.deepEqual(kort(na.gedaan), ["bekend-netwerk: hielp", "dns-legen: hielp"]);
  assert.equal(na.uitkomst.oorzaak, "alles-goed");
});

test("elke stap loopt hoogstens één keer, ook als de oorzaak terugkomt", async () => {
  const { begin, omgeving } = opzet(["geen-ip", "niet-verbonden", "niet-verbonden", "geen-ip"]);
  const na = await losOp(begin, omgeving);
  assert.deepEqual(kort(na.gedaan), ["opnieuw-verbinden: hielp-niet", "bekend-netwerk: hielp"]);
  assert.equal(na.uitkomst.oorzaak, "geen-ip");
  assert.ok(na.gedaan.length <= MAX_STAPPEN);
});

test("wat bij deze oorzaak al geprobeerd is, herhaalt de app niet", async () => {
  const { begin, omgeving, gedaan } = opzet(["router-weg"], { geprobeerd: new Set<HerstelId>(["opnieuw-verbinden"]) });
  assert.deepEqual((await losOp(begin, omgeving)).gedaan, []);
  assert.equal(gedaan.length, 0);
});

test("een stap die mislukt: geen nieuwe meting, wel een melding", async () => {
  const { begin, omgeving, gemeten } = opzet(["dns-eigen"], {
    doe: async () => {
      throw new Error("mislukt");
    },
  });
  const na = await losOp(begin, omgeving);
  assert.deepEqual(kort(na.gedaan), ["dns-legen: mislukt"]);
  assert.match(na.gedaan[0]!.tekst, /lukte niet/);
  assert.equal(gemeten(), 0);
});

test("na een ja voert de app de gevraagde stap uit en meet ze opnieuw", async () => {
  const { begin, omgeving, gedaan } = opzet(["dns-eigen", "alles-goed"], {
    geprobeerd: new Set<HerstelId>(["dns-legen"]),
  });
  const na = await losOp(begin, omgeving, { id: "dns-openbaar", oordeel: true });
  assert.deepEqual(kort(na.gedaan), ["dns-openbaar: hielp"]);
  assert.equal(na.gedaan[0]!.gevraagd, true);
  assert.equal(na.gedaan[0]!.terug, "dns-automatisch", "een instelling die blijft, is terug te zetten");
  assert.equal(gedaan.length, 1);
});

test("een keuze van de gebruiker gaat mee naar de stap", async () => {
  const { begin, omgeving, gedaan } = opzet(["niet-verbonden", "alles-goed"]);
  begin.meting.bekendInBereik = ["Voorbeeldnetwerk", "Voorbeeld-gast"];
  begin.uitkomst = diagnose(begin.meting);
  const na = await losOp(begin, omgeving, { id: "bekend-netwerk", keuze: 1, oordeel: true });
  assert.deepEqual(kort(na.gedaan), ["bekend-netwerk: hielp"]);
  assert.deepEqual(gedaan[0]!.args, ["wlan", "connect", "name=Voorbeeld-gast", "interface=Wi-Fi"]);
});

test("terugzetten krijgt geen oordeel: het hoeft niets op te lossen", async () => {
  const { begin, omgeving } = opzet(["alles-goed", "alles-goed"]);
  const na = await losOp(begin, omgeving, { id: "dns-automatisch", oordeel: false });
  assert.deepEqual(kort(na.gedaan), ["dns-automatisch: gedaan"]);
});

test("na een ja gaat de app verder met veilige stappen, maar nooit met een tweede ingrijpende", async () => {
  const { begin, omgeving, gedaan } = opzet(["wifi-uit", "niet-verbonden", "geen-ip", "router-weg"]);
  const na = await losOp(begin, omgeving, { id: "wifi-aanzetten", oordeel: true });
  // Wifi aan, vanzelf verbonden, vanzelf opnieuw verbonden. De adapter herstarten blijft een vraag.
  assert.deepEqual(kort(na.gedaan), [
    "wifi-aanzetten: hielp",
    "bekend-netwerk: hielp",
    "opnieuw-verbinden: hielp-niet",
  ]);
  assert.ok(!gedaan.some((o) => /RunAs/.test(Buffer.from(o.args.at(-1)!, "base64").toString("utf16le"))));
});

test("mislukt de meting na een stap, dan staat de stap in het logboek en doet de app niets meer uit zichzelf", async (t) => {
  t.mock.method(console, "error", () => {});
  const { begin, omgeving, gedaan } = opzet(["niet-verbonden"], {
    meet: async () => {
      throw new Error("meting mislukt");
    },
  });
  const na = await losOp(begin, omgeving);
  assert.deepEqual(kort(na.gedaan), ["bekend-netwerk: gedaan"]);
  assert.match(na.gedaan[0]!.tekst, /De meting daarna mislukte\. Controleer opnieuw\.$/);
  assert.equal(gedaan.length, 1);
  assert.equal(na.uitkomst.oorzaak, "niet-verbonden", "de oude stand blijft staan");
});

test("liep een stap half, dan meet de app opnieuw: de wifi kan nu los zijn", async () => {
  let opdrachten = 0;
  const { begin, omgeving } = opzet(["router-weg", "niet-verbonden", "alles-goed"], {
    // Verbreken lukt, opnieuw verbinden niet.
    doe: async () => {
      if (++opdrachten === 2) throw new Error("connect mislukt");
    },
  });
  const na = await losOp(begin, omgeving);
  // De app ziet dat de laptop nu niet verbonden is en verbindt vanzelf met het bekende netwerk.
  assert.deepEqual(kort(na.gedaan), ["opnieuw-verbinden: mislukt", "bekend-netwerk: hielp"]);
  assert.equal(na.uitkomst.oorzaak, "alles-goed");
});

test("werkt alles na een stap, dan meet de app geen tweede keer", async () => {
  const { begin, omgeving, gemeten } = opzet(["alles-goed", "alles-goed"]);
  await losOp(begin, omgeving, { id: "opnieuw-verbinden", oordeel: false });
  assert.equal(gemeten(), 1);
});
