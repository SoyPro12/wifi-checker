import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import type { Opdracht } from "../src/herstel.ts";
import { type Bron, sluitAan, maakServer, VERSIE } from "../src/server.ts";
import type { Meting } from "../src/types.ts";
import { metingen, traag } from "../src/voorbeelden.ts";

async function opzet(t: TestContext, meting: () => Meting = metingen["alles-goed"], extra: Partial<Bron> = {}) {
  const gedaan: Opdracht[] = [];
  let snelheden = 0;
  const server = maakServer({
    meet: async (meld) => (meld("windows"), meting()),
    meetSnelheden: async () => (snelheden++, traag()),
    doe: async (o) => void gedaan.push(o),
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
  const post = async (pad: string, x: object = {}) => {
    const r = await vraag(pad, eigen, JSON.stringify(x));
    return {
      code: r.code,
      regels: r.tekst
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l)),
    };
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

test("controle: voortgang en daarna de uitkomst met knoppen", async (t) => {
  const { post } = await opzet(t, metingen["dns-eigen"]);
  const { regels } = await post("/api/controle");
  assert.deepEqual(regels[0], { stap: "windows" });
  assert.equal(regels.at(-1).uitkomst.oorzaak, "dns-eigen");
  assert.deepEqual(regels.at(-1).uitkomst.herstel[0], {
    id: "dns-legen",
    knop: "DNS-geheugen legen",
    beheerder: false,
  });
});

test("herstel: alleen bekende stappen, en pas na een controle", async (t) => {
  const { post, gedaan } = await opzet(t, metingen["dns-eigen"]);
  assert.equal((await post("/api/herstel", { id: "dns-legen" })).code, 400);
  await post("/api/controle");
  assert.equal((await post("/api/herstel", { id: "iets-anders" })).code, 400);
  assert.equal((await post("/api/herstel", { id: "__proto__" })).code, 400);
  assert.equal(gedaan.length, 0);
  const r = await post("/api/herstel", { id: "dns-legen" });
  assert.equal(r.regels[0].gelukt, true);
  assert.equal(r.regels[0].opnieuwMeten, true);
  assert.equal(gedaan.length, 1);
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
  const meldingen: [number, boolean?][] = [];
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
  assert.deepEqual(meldingen, [[0, true]]);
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
