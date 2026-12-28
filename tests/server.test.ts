import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import type { Opdracht } from "../src/herstel.ts";
import { type Bron, maakServer, type OpVensters, sluitAan, VERSIE } from "../src/server.ts";
import type { Meting } from "../src/types.ts";
import { gezond, type MetingNaam, metingen, traag } from "../src/voorbeelden.ts";

/** Speelt verzonnen metingen na elkaar af. De laatste blijft terugkomen. */
const reeks = (...namen: MetingNaam[]) => {
  let keer = 0;
  return () => metingen[namen[Math.min(keer++, namen.length - 1)]!]();
};
const ontcijfer = (o: Opdracht) => Buffer.from(o.args.at(-1)!, "base64").toString("utf16le");

async function opzet(t: TestContext, meting: () => Meting = metingen["alles-goed"], extra: Partial<Bron> = {}) {
  const gedaan: Opdracht[] = [];
  let snelheden = 0;
  const server = maakServer({
    meet: async (meld) => (meld("windows"), meting()),
    meetSnelheden: async () => (snelheden++, traag()),
    doe: async (o) => void gedaan.push(o),
    wacht: async () => {},
    ...extra,
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => (server.close(), server.closeAllConnections()));
  const { port } = server.address() as AddressInfo;
  const vraag = (pad: string, koppen: http.OutgoingHttpHeaders = {}, tekst?: string) =>
    new Promise<{ code: number; tekst: string; koppen: http.IncomingHttpHeaders }>((klaar, mis) => {
      const method = tekst === undefined ? "GET" : "POST";
      const v = http.request({ port, host: "127.0.0.1", path: pad, method, headers: koppen }, (a) => {
        let uit = "";
        a.on("data", (s) => (uit += s));
        a.on("end", () => klaar({ code: a.statusCode!, tekst: uit, koppen: a.headers }));
      });
      v.on("error", mis);
      v.end(tekst);
    });
  const eigen = { origin: `http://127.0.0.1:${port}` };
  /** Het nummer van het laatste scherm. Een herstelstap stuurt het mee, zoals de pagina doet. */
  let ronde: number | undefined;
  const post = async (pad: string, x: object = {}) => {
    const r = await vraag(pad, eigen, JSON.stringify(pad === "/api/herstel" ? { ronde, ...x } : x));
    const regels = r.tekst
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    for (const regel of regels) ronde = regel.uitkomst?.ronde ?? regel.ronde ?? ronde;
    return { code: r.code, regels };
  };
  return { vraag, post, eigen, gedaan, port, aantalSnelheden: () => snelheden };
}

test("de pagina komt mee met een streng beleid voor bronnen van buitenaf", async (t) => {
  const { vraag } = await opzet(t);
  const r = await vraag("/");
  assert.equal(r.code, 200);
  assert.match(r.koppen["content-security-policy"] as string, /default-src 'none'/);
  for (const pad of ["/app.js", "/el.js", "/grafiek.js", "/stijl.css", "/icoon.svg"])
    assert.equal((await vraag(pad)).code, 200);
});

test("andere bestanden zijn niet op te vragen", async (t) => {
  const { vraag } = await opzet(t);
  for (const pad of ["/../package.json", "/..%2fpackage.json", "/src/server.ts", "/constructor"]) {
    assert.equal((await vraag(pad)).code, 404, pad);
  }
});

test("een vreemde host of afzender komt er niet in", async (t) => {
  const { vraag, gedaan } = await opzet(t);
  assert.equal((await vraag("/", { host: "kwaad.example" })).code, 403);
  assert.equal((await vraag("/api/controle", {}, "{}")).code, 403);
  assert.equal((await vraag("/api/controle", { origin: "https://kwaad.example" }, "{}")).code, 403);
  assert.equal((await vraag("/api/leven", { "sec-fetch-site": "cross-site" })).code, 403);
  assert.equal((await vraag("/api/herstel", { origin: "null" }, '{"id":"dns-legen"}')).code, 403);
  assert.equal(gedaan.length, 0);
});

test("controle: een veilige stap loopt vanzelf, de ingrijpende komt als vraag", async (t) => {
  const { post, gedaan } = await opzet(t, metingen["dns-eigen"]);
  const { regels } = await post("/api/controle");
  assert.deepEqual(regels[0], { stap: "windows" });
  const poging = regels.find((r) => r.poging).poging;
  assert.equal(poging.titel, "Je DNS-server werkt niet");
  assert.match(poging.bezig, /DNS-geheugen/);
  assert.ok(
    regels.indexOf(regels.findLast((r) => r.stap)) > regels.findIndex((r) => r.poging),
    "daarna meet de app opnieuw",
  );

  const u = regels.at(-1).uitkomst;
  assert.equal(u.oorzaak, "dns-eigen");
  assert.deepEqual(
    u.gedaan.map((g: { id: string; effect: string; gevraagd: boolean }) => [g.id, g.effect, g.gevraagd]),
    [["dns-legen", "hielp-niet", false]],
  );
  assert.deepEqual(
    u.vragen.map((v: { id: string }) => v.id),
    ["dns-openbaar"],
  );
  assert.deepEqual(u.knoppen, [
    { id: "dns-legen", knop: "DNS-geheugen legen", venster: false },
    { id: "open-dns", knop: "Netwerkinstellingen", venster: true },
  ]);
  assert.equal(gedaan.length, 1, "alleen het legen van het DNS-geheugen is uitgevoerd");
  assert.match(ontcijfer(gedaan[0]!), /Clear-DnsClientCache/);
});

test("controle: lost de app het zelf op, dan zegt ze wat ze vond en wat ze deed", async (t) => {
  const { post } = await opzet(t, reeks("niet-verbonden", "alles-goed"));
  const u = (await post("/api/controle")).regels.at(-1).uitkomst;
  assert.equal(u.status, "goed");
  assert.equal(u.titel, "Je verbinding werkt weer");
  assert.equal(u.gevonden, "Je laptop is met geen enkel netwerk verbonden");
  assert.deepEqual(
    u.gedaan.map((g: { id: string; effect: string }) => [g.id, g.effect]),
    [["bekend-netwerk", "hielp"]],
  );
  assert.deepEqual(u.vragen, []);
});

test("controle: zonder storing doet de app niets", async (t) => {
  const { post, gedaan } = await opzet(t);
  const { regels } = await post("/api/controle");
  assert.ok(!regels.some((r) => r.poging));
  assert.deepEqual(regels.at(-1).uitkomst.gedaan, []);
  assert.equal(regels.at(-1).uitkomst.titel, "Je verbinding werkt");
  assert.equal(gedaan.length, 0);
});

test("herstel: alleen wat het scherm aanbiedt, en pas na een controle", async (t) => {
  const { post, gedaan } = await opzet(t, metingen["dns-eigen"]);
  assert.equal((await post("/api/herstel", { id: "dns-openbaar" })).code, 409, "er is nog geen scherm");
  assert.equal((await post("/api/herstel", { id: "dns-openbaar", ronde: 0 })).code, 400, "en nog geen meting");
  await post("/api/controle");
  const vanzelf = gedaan.length;
  assert.equal((await post("/api/herstel", { id: "iets-anders" })).code, 400);
  assert.equal((await post("/api/herstel", { id: "__proto__" })).code, 400);
  // Een echte stap, maar niet voor deze storing. De pagina mag hem dus niet starten.
  assert.equal((await post("/api/herstel", { id: "adapter-herstarten" })).code, 400);
  assert.equal((await post("/api/herstel", { id: "proxy-uitzetten" })).code, 400);
  assert.equal(gedaan.length, vanzelf);
});

test("herstel: een ingrijpende stap loopt pas na een ja, en dan meet de app opnieuw", async (t) => {
  const { post, gedaan } = await opzet(t, reeks("dns-eigen", "dns-eigen", "alles-goed"));
  await post("/api/controle");
  assert.ok(!gedaan.some((o) => /Set-DnsClientServerAddress/.test(ontcijfer(o))), "zonder ja geen andere DNS-server");

  const { regels } = await post("/api/herstel", { id: "dns-openbaar" });
  assert.match(regels.find((r) => r.poging).poging.bezig, /Cloudflare en Google/);
  const u = regels.at(-1).uitkomst;
  assert.equal(u.titel, "Je verbinding werkt weer");
  assert.deepEqual(
    u.gedaan.map((g: { id: string; effect: string; gevraagd: boolean }) => [g.id, g.effect, g.gevraagd]),
    [
      ["dns-legen", "hielp-niet", false],
      ["dns-openbaar", "hielp", true],
    ],
  );
  assert.equal(gedaan.length, 2);
});

test("herstel: wat de app blijvend veranderde, is terug te zetten tot de app sluit", async (t) => {
  const { post, gedaan } = await opzet(t, reeks("dns-eigen", "dns-eigen", "alles-goed"));
  await post("/api/controle");
  const na = (await post("/api/herstel", { id: "dns-openbaar" })).regels.at(-1).uitkomst;
  // Terugzetten vraagt ook beheerdersrechten, dus ook dat is een vraag en geen knop.
  assert.deepEqual(na.opmerkingen.at(-1).knoppen, []);
  assert.equal(na.opmerkingen.at(-1).vraag.id, "dns-automatisch");
  assert.ok(na.opmerkingen.at(-1).vraag.gevolgen.some((g: string) => /beheerdersrechten/.test(g)));
  // Ook na een nieuwe controle, waarbij het logboek van de storing weg is.
  const later = (await post("/api/controle")).regels.at(-1).uitkomst;
  assert.deepEqual(later.gedaan, []);
  assert.equal(later.opmerkingen.at(-1).vraag.id, "dns-automatisch");

  const u = (await post("/api/herstel", { id: "dns-automatisch" })).regels.at(-1).uitkomst;
  assert.deepEqual(
    u.gedaan.map((g: { id: string; effect: string }) => [g.id, g.effect]),
    [["dns-automatisch", "gedaan"]],
  );
  assert.deepEqual(u.opmerkingen, [], "daarna valt er niets meer terug te zetten");
  assert.match(ontcijfer(gedaan.at(-1)!), /RunAs/);
});

test("herstel: een venster van Windows openen meet niet opnieuw", async (t) => {
  let metingenGedaan = 0;
  const { post, gedaan } = await opzet(t, () => (metingenGedaan++, metingen.aanmeldpagina()));
  await post("/api/controle");
  assert.equal(gedaan.length, 0, "de app opent de aanmeldpagina niet uit zichzelf");
  const { regels } = await post("/api/herstel", { id: "open-aanmeldpagina" });
  assert.deepEqual(regels, [{ melding: "De aanmeldpagina opent in je browser." }]);
  assert.equal(gedaan.length, 1);
  assert.equal(metingenGedaan, 1);
});

test("herstel: bij meerdere bekende netwerken kiest de gebruiker, met een volgnummer", async (t) => {
  let keer = 0;
  const { post, gedaan } = await opzet(t, () => {
    if (keer++ > 0) return gezond();
    const m = metingen["niet-verbonden"]();
    m.bekendInBereik = ["Voorbeeldnetwerk", "Voorbeeld-gast"];
    return m;
  });
  const u = (await post("/api/controle")).regels.at(-1).uitkomst;
  assert.equal(gedaan.length, 0, "de app kiest niet zelf");
  assert.deepEqual(u.vragen[0].antwoorden, [
    { tekst: "Voorbeeldnetwerk", keuze: 0 },
    { tekst: "Voorbeeld-gast", keuze: 1 },
  ]);
  // Zonder volgnummer zou de app zelf het eerste netwerk kiezen. Dat mag niet.
  for (const keuze of [undefined, 2, -1, 1.5, "1", null]) {
    assert.equal((await post("/api/herstel", { id: "bekend-netwerk", keuze })).code, 400, String(keuze));
  }
  const na = (await post("/api/herstel", { id: "bekend-netwerk", keuze: 1 })).regels.at(-1).uitkomst;
  assert.equal(na.status, "goed");
  assert.deepEqual(gedaan[0]!.args, ["wlan", "connect", "name=Voorbeeld-gast", "interface=Wi-Fi"]);
});

test("opnieuw controleren herhaalt niet wat bij dezelfde storing al niet hielp", async (t) => {
  const { post, gedaan } = await opzet(t, metingen["router-weg"]);
  const eerste = (await post("/api/controle")).regels.at(-1).uitkomst;
  assert.equal(gedaan.length, 2, "wifi verbreken en opnieuw verbinden");
  assert.deepEqual(
    eerste.vragen.map((v: { id: string }) => v.id),
    ["adapter-herstarten"],
  );

  const { regels } = await post("/api/controle");
  const tweede = regels.at(-1).uitkomst;
  assert.equal(gedaan.length, 2, "niet nog eens");
  assert.ok(!regels.some((r) => r.poging));
  assert.equal(tweede.gedaan.length, 1, "het logboek van deze storing blijft staan");
  assert.deepEqual(tweede.knoppen, [{ id: "opnieuw-verbinden", knop: "Opnieuw verbinden", venster: false }]);

  // Met de knop kan het wel nog eens, en dan telt het als gevraagd.
  const derde = (await post("/api/herstel", { id: "opnieuw-verbinden" })).regels.at(-1).uitkomst;
  assert.equal(gedaan.length, 4);
  assert.equal(derde.gedaan.at(-1).gevraagd, true);
});

test("een ingrijpende stap blijft een vraag, ook als hij al eens liep", async (t) => {
  const { post, gedaan } = await opzet(t, metingen["router-weg"]);
  await post("/api/controle");
  const u = (await post("/api/herstel", { id: "adapter-herstarten" })).regels.at(-1).uitkomst;
  assert.equal(gedaan.length, 3);
  assert.deepEqual(
    u.vragen.map((v: { id: string; eerder?: boolean }) => [v.id, v.eerder]),
    [["adapter-herstarten", true]],
  );
  assert.ok(!u.knoppen.some((k: { id: string }) => k.id === "adapter-herstarten"), "geen knop die de vraag overslaat");
});

test("een klik op een verouderd scherm doet niets", async (t) => {
  let keer = 0;
  const { post, gedaan } = await opzet(t, () => {
    const m = metingen["niet-verbonden"]();
    // Het tweede scherm toont de netwerken in een andere volgorde, zoals na een nieuwe scan in een tweede venster.
    m.bekendInBereik = keer++ === 0 ? ["Voorbeeldnetwerk", "Voorbeeld-gast"] : ["Voorbeeld-gast", "Voorbeeldnetwerk"];
    return m;
  });
  const oud = (await post("/api/controle")).regels.at(-1).uitkomst;
  const nieuw = (await post("/api/controle")).regels.at(-1).uitkomst;
  assert.ok(nieuw.ronde > oud.ronde);
  assert.equal((await post("/api/herstel", { id: "bekend-netwerk", keuze: 0, ronde: oud.ronde })).code, 409);
  assert.equal((await post("/api/herstel", { id: "bekend-netwerk", keuze: 0, ronde: undefined })).code, 409);
  assert.equal(gedaan.length, 0);
});

test("voor geen enkele storing voert de controle uit zichzelf iets ingrijpends uit", async (t) => {
  const VEILIG = /^(wlan (dis)?connect|.*Clear-DnsClientCache)$/;
  for (const [naam, maak] of Object.entries(metingen)) {
    const { post, gedaan } = await opzet(t, maak);
    await post("/api/controle");
    await post("/api/controle");
    for (const o of gedaan) {
      const wat = o.programma.endsWith("netsh.exe") ? o.args.slice(0, 2).join(" ") : ontcijfer(o);
      assert.match(wat, VEILIG, `${naam}: ${wat}`);
      assert.doesNotMatch(wat, /RunAs|Set-|Enable-|Restart-|Start-/, naam);
    }
  }
});

test("mislukt de meting na een stap, dan staat de stap toch in het logboek, met de weg terug", async (t) => {
  t.mock.method(console, "error", () => {});
  let keer = 0;
  const { post } = await opzet(t, () => {
    if (keer++ === 1) throw new Error("windows.ps1 liep uit de tijd");
    return metingen.proxy();
  });
  await post("/api/controle");
  const u = (await post("/api/herstel", { id: "proxy-uitzetten" })).regels.at(-1).uitkomst;
  assert.match(u.gedaan.at(-1).tekst, /De proxy staat uit\..* De meting daarna mislukte/);
  assert.equal(u.opmerkingen.at(-1).vraag.id, "proxy-aanzetten");
  assert.equal((await post("/api/herstel", { id: "proxy-aanzetten" })).code, 200);
});

test("een andere storing begint met een schone lei", async (t) => {
  const { post, gedaan } = await opzet(t, reeks("router-weg", "router-weg", "router-weg", "geen-ip"));
  await post("/api/controle");
  assert.equal(gedaan.length, 2);
  // De tweede controle vindt een andere oorzaak. Opnieuw verbinden mag dan weer vanzelf.
  const u = (await post("/api/controle")).regels.at(-1).uitkomst;
  assert.equal(u.oorzaak, "geen-ip");
  assert.equal(gedaan.length, 4);
  assert.equal(u.gedaan.length, 1);
});

test("sneller maken: bij een storing volgt de diagnose in plaats van een snelheidstest", async (t) => {
  const { post, aantalSnelheden } = await opzet(t, metingen["router-weg"]);
  const { regels } = await post("/api/sneller");
  assert.equal(regels.at(-1).uitkomst.oorzaak, "router-weg");
  assert.equal(aantalSnelheden(), 0);
});

test("sneller maken: met een datalimiet pas meten na een ja", async (t) => {
  const { post, aantalSnelheden } = await opzet(t, () => {
    const m = metingen["alles-goed"]();
    m.windows.datalimiet = true;
    return m;
  });
  assert.deepEqual((await post("/api/sneller")).regels.at(-1), { datalimiet: true });
  assert.equal(aantalSnelheden(), 0);
  const { regels } = await post("/api/sneller", { ookMetDatalimiet: true });
  assert.ok(regels.at(-1).advies.tips.length > 0);
  assert.equal(aantalSnelheden(), 1);
});

test("sneller maken: wat de laptop zelf kan doen, komt als vraag bij de tip", async (t) => {
  const { post, gedaan } = await opzet(t);
  const { tips } = (await post("/api/sneller")).regels.at(-1).advies;
  const band = tips.find((tip: { id: string }) => tip.id === "snelle-band");
  assert.equal(band.vraag.id, "opnieuw-verbinden");
  assert.ok(
    band.vraag.gevolgen.some((g: string) => /valt .* weg/.test(g)),
    "de verbinding werkt, dus verbreken is ingrijpend",
  );
  assert.ok(tips.every((tip: { herstel?: unknown }) => tip.herstel === undefined));
  assert.equal(gedaan.length, 0, "bij Sneller maken doet de app niets uit zichzelf");
  assert.equal((await post("/api/herstel", { id: "dns-openbaar" })).code, 400, "niet aangeboden");
});

test("sneller maken: na een ja zegt de app wat er veranderde, zonder nieuwe snelheidstest", async (t) => {
  let keer = 0;
  const { post, gedaan, aantalSnelheden } = await opzet(t, () => {
    const m = traag().meting;
    if (keer++ > 0) m.wifi!.band = "5 GHz";
    return m;
  });
  await post("/api/sneller");
  const { regels } = await post("/api/herstel", { id: "opnieuw-verbinden" });
  assert.deepEqual(regels.at(-1), {
    resultaat: {
      tekst: "Je laptop zit nu op 5 GHz. Meet opnieuw om te zien wat het in snelheid scheelt.",
      hielp: true,
    },
  });
  assert.equal(gedaan.length, 2);
  assert.equal(aantalSnelheden(), 1);
});

test("sneller maken: blijft de laptop op 2,4 GHz, dan zegt de app dat het niet hielp", async (t) => {
  const { post } = await opzet(t, () => traag().meting);
  await post("/api/sneller");
  const { resultaat } = (await post("/api/herstel", { id: "opnieuw-verbinden" })).regels.at(-1);
  assert.equal(resultaat.hielp, false);
  assert.match(resultaat.tekst, /opnieuw 2,4 GHz/);
});

test("sneller maken: een snellere DNS-server na een ja, met de tijd ervoor en erna en een weg terug", async (t) => {
  const trageDns = () => {
    const o = traag();
    Object.assign(o.meting.bereik!, { dnsSysteemMs: 90, dnsOpenbaarMs: 14 });
    return o;
  };
  const { post, gedaan } = await opzet(t, () => trageDns().meting, {
    meetSnelheden: async () => trageDns(),
    meetDns: async () => 15,
  });
  const { tips } = (await post("/api/sneller")).regels.at(-1).advies;
  assert.equal(tips.find((tip: { id: string }) => tip.id === "dns").vraag.id, "dns-openbaar");
  assert.equal(gedaan.length, 0);

  const { resultaat } = (await post("/api/herstel", { id: "dns-openbaar" })).regels.at(-1);
  assert.equal(resultaat.hielp, true);
  assert.match(resultaat.tekst, /nu 15 ms\. Daarvoor was dat 90 ms/);
  assert.equal(resultaat.terug.id, "dns-automatisch");
  assert.match(resultaat.terug.vraag, /terugzetten op automatisch\?$/);

  const terug = (await post("/api/herstel", { id: "dns-automatisch" })).regels.at(-1).resultaat;
  assert.deepEqual(terug, { tekst: "Je laptop krijgt de DNS-servers weer van het netwerk.", hielp: null });
  assert.equal(gedaan.length, 2);
});

test("sneller maken: laat een stap de verbinding stuk achter, dan volgt de controle", async (t) => {
  let keer = 0;
  const { post } = await opzet(t, () => (keer++ === 0 ? traag().meting : metingen["router-weg"]()));
  await post("/api/sneller");
  const u = (await post("/api/herstel", { id: "opnieuw-verbinden" })).regels.at(-1).uitkomst;
  assert.equal(u.oorzaak, "router-weg");
  assert.equal(u.gedaan[0].id, "opnieuw-verbinden");
  assert.deepEqual(
    u.vragen.map((v: { id: string }) => v.id),
    ["adapter-herstarten"],
  );
});

test("een mislukte meting geeft een melding, en daarna kan het opnieuw", async (t) => {
  t.mock.method(console, "error", () => {});
  let keer = 0;
  const { post } = await opzet(t, () => {
    if (keer++ === 0) throw new Error("stuk");
    return metingen["alles-goed"]();
  });
  assert.match((await post("/api/controle")).regels.at(-1).fout, /mislukt/);
  assert.equal((await post("/api/controle")).regels.at(-1).uitkomst.oorzaak, "alles-goed");
});

test("twee metingen tegelijk kan niet", async (t) => {
  let klaar = () => {};
  const wacht = new Promise<void>((r) => (klaar = r));
  const { post } = await opzet(t, undefined, { meet: async () => (await wacht, metingen["alles-goed"]()) });
  const eerste = post("/api/controle");
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await post("/api/controle")).code, 409);
  klaar();
  assert.equal((await eerste).code, 200);
});

test("ongeldige invoer wordt geweigerd", async (t) => {
  const { vraag, eigen } = await opzet(t);
  assert.equal((await vraag("/api/controle", eigen, "geen json")).code, 400);
  assert.equal((await vraag("/api/controle", eigen, `"${"x".repeat(5000)}"`)).code, 400);
});

test("de app zegt wie ze is, zodat een tweede start haar herkent", async (t) => {
  const { vraag, port } = await opzet(t);
  const r = await vraag("/api/app");
  const kenmerk = JSON.parse(r.tekst);
  assert.deepEqual(Object.keys(kenmerk), ["app", "versie", "voorbeeld", "gebruiker"]);
  assert.deepEqual([kenmerk.app, kenmerk.versie, kenmerk.voorbeeld], ["wifi-checker", VERSIE, null]);
  assert.match(VERSIE, /^\d+\.\d+\.\d+$/);
  assert.match(kenmerk.gebruiker, /^[0-9a-f]{16}$/, "een afdruk, niet de naam van de gebruiker");
  assert.equal(await sluitAan(port), true);
  assert.equal(await sluitAan(port, "router-weg"), false, "de demo is een andere app");
  assert.equal((await vraag("/api/app", { "sec-fetch-site": "cross-site" })).code, 403);
});

test("een tweede start meldt haar venster aan, zodat de app niet intussen stopt", async (t) => {
  const meldingen: Parameters<OpVensters>[] = [];
  const server = maakServer(
    { meet: async () => metingen["alles-goed"](), meetSnelheden: async () => traag() },
    (...m) => meldingen.push(m),
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => (server.close(), server.closeAllConnections()));
  const { port } = server.address() as AddressInfo;
  await fetch(`http://127.0.0.1:${port}/api/app`);
  assert.deepEqual(meldingen, [], "alleen vragen wie de app is, verandert niets");
  assert.equal(await sluitAan(port), true);
  assert.deepEqual(meldingen, [[0, "onderweg"]]);
});

test("een venster dat sluit neemt afscheid, ook midden in een meting", async (t) => {
  const meldingen: Parameters<OpVensters>[] = [];
  let klaar = () => {};
  const wacht = new Promise<void>((r) => (klaar = r));
  const server = maakServer(
    { meet: async () => (await wacht, metingen["alles-goed"]()), meetSnelheden: async () => traag() },
    (...m) => meldingen.push(m),
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => (server.close(), server.closeAllConnections()));
  const adres = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (pad: string, origin = adres) => fetch(adres + pad, { method: "POST", body: "", headers: { origin } });
  const meting = post("/api/controle");
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await post("/api/dicht")).status, 204);
  assert.deepEqual(meldingen, [[0, "gesloten"]]);
  assert.equal((await post("/api/dicht", "https://kwaad.example")).status, 403);
  assert.equal(meldingen.length, 1, "een andere website kan de app niet laten stoppen");
  klaar();
  await (await meting).text();
});

test("wat de app antwoordde blijft op te halen, voor een venster dat de verbinding even kwijt was", async (t) => {
  let klaar = () => {};
  const wacht = new Promise<void>((r) => (klaar = r));
  const { vraag, post } = await opzet(t, undefined, {
    meet: async (meld) => (meld("windows"), await wacht, metingen["internet-weg"]()),
  });
  const stand = async (verzoek: string) => JSON.parse((await vraag(`/api/stand?verzoek=${verzoek}`)).tekst);
  const onbekend = { bekend: false, bezig: false, regels: [] };
  assert.deepEqual(await stand("eerste"), onbekend, "dit verzoek kwam nooit aan");

  const meting = post("/api/controle", { verzoek: "eerste" });
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(await stand("eerste"), { bekend: true, bezig: true, regels: [{ stap: "windows" }] });
  klaar();
  const { regels } = await meting;
  const na = await stand("eerste");
  assert.equal(na.bezig, false);
  assert.deepEqual(na.regels, regels, "dezelfde regels als het venster rechtstreeks kreeg");
  assert.equal(na.regels.at(-1).uitkomst.oorzaak, "internet-weg");

  // Ook een weigering blijft op te halen, en het antwoord van een ander venster komt er niet tussen.
  assert.equal((await post("/api/herstel", { id: "dns-legen", verzoek: "tweede" })).code, 400);
  assert.deepEqual(await stand("tweede"), { bekend: true, bezig: false, regels: [{ fout: "Onbekende stap." }] });
  assert.deepEqual((await stand("eerste")).regels, regels);
  assert.deepEqual(await stand("derde"), onbekend);
  assert.equal((await vraag("/api/stand?verzoek=eerste", { "sec-fetch-site": "cross-site" })).code, 403);
  assert.equal((await vraag("/api/stand")).code, 404);
  assert.equal(
    (await post("/api/controle", { verzoek: 12 })).code,
    200,
    "zonder geldig nummer loopt het verzoek gewoon",
  );
});

test("hetzelfde verzoek loopt geen tweede keer: één ja is één stap", async (t) => {
  const { post, gedaan } = await opzet(t, metingen["wifi-uit"]);
  await post("/api/controle", { verzoek: "controle-1" });
  assert.equal(gedaan.length, 0);
  // De gebruiker zegt ja op wifi aanzetten. Het venster stuurt dat verzoek door een haperende verbinding twee keer.
  assert.equal((await post("/api/herstel", { id: "wifi-aanzetten", verzoek: "ja-1" })).code, 200);
  assert.equal(gedaan.length, 1);
  const kopie = await post("/api/herstel", { id: "wifi-aanzetten", verzoek: "ja-1" });
  assert.equal(kopie.code, 409);
  assert.match(kopie.regels[0].fout, /al behandeld/);
  assert.equal(gedaan.length, 1, "de stap liep één keer");
  assert.equal(
    (await post("/api/controle", { verzoek: "controle-1" })).code,
    409,
    "ook een controle loopt niet dubbel",
  );
});

test("ook bij Sneller maken loopt een herhaald verzoek geen tweede keer", async (t) => {
  let keer = 0;
  const { post, gedaan } = await opzet(t, () => {
    const m = traag().meting;
    if (keer++ > 0) m.wifi!.band = "5 GHz";
    return m;
  });
  await post("/api/sneller", { verzoek: "sneller-1" });
  assert.equal((await post("/api/herstel", { id: "opnieuw-verbinden", verzoek: "ja-1" })).code, 200);
  assert.equal(gedaan.length, 2, "verbreken en verbinden");
  assert.equal((await post("/api/herstel", { id: "opnieuw-verbinden", verzoek: "ja-1" })).code, 409);
  assert.equal(gedaan.length, 2, "de wifi valt geen tweede keer weg");
});

test("een demo herkent alleen dezelfde demo", async (t) => {
  const { port } = await opzet(t, undefined, { voorbeeld: "router-weg" });
  assert.equal(await sluitAan(port, "router-weg"), true);
  assert.equal(await sluitAan(port), false);
  assert.equal(await sluitAan(port, "traag"), false);
});

test("een ander programma op de poort is niet de app", async (t) => {
  const ander = http.createServer((_, antwoord) => antwoord.end("<title>Wifi checker</title>"));
  await new Promise<void>((r) => ander.listen(0, "127.0.0.1", r));
  const { port } = ander.address() as AddressInfo;
  assert.equal(await sluitAan(port), false);
  await new Promise((r) => ander.close(r));
  assert.equal(await sluitAan(port), false);
});
