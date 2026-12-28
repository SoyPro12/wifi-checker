import assert from "node:assert/strict";
import dgram from "node:dgram";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { type Doelen, dnsVia, leeft, leesProxy, meetBereik, tast } from "../src/meting/bereik.ts";
import { blokVan, isGeweigerd, kanaalVanFrequentie, leesInterface } from "../src/meting/netsh.ts";
import { meetSnelheid } from "../src/meting/snelheid.ts";
import { leesScan, leesStand, leesVerloop, type RuweStand } from "../src/meting/verzamel.ts";

// Opbouw zoals Windows 11 hem geeft; namen en adressen zijn verzonnen.
const ENGELS = `
There is 1 interface on the system:

    Name                   : Wi-Fi
    Description            : Voorbeeld Wi-Fi 6E 160MHz Wireless LAN Card
    GUID                   : 00000000-0000-0000-0000-000000000000
    Physical address       : 00:00:5e:00:53:01
    Interface type         : Primary
    State                  : connected
    SSID                   : Voorbeeldnetwerk
    AP BSSID               : 00:00:5e:00:53:02
    Band                   : 5 GHz
    Channel                : 100
    Connected Akm-cipher   : [ akm = 00-0f-ac:02, cipher =  00-0f-ac:04 ]
    Network type           : Infrastructure
    Radio type             : 802.11ac
    Authentication         : WPA2-Personal
    Cipher                 : CCMP
    Connection mode        : Auto Connect
    Receive rate (Mbps)    : 866.7
    Transmit rate (Mbps)   : 780
    Signal                 : 94%
    Rssi                   : -40
    Profile                : Voorbeeldnetwerk
`;
const FRANS = `
    Nom                    : Wi-Fi
    État                   : connecté
    SSID                   : Voorbeeldnetwerk
    Bande                  : 2,4 GHz
    Canal                  : 11
    Type de radio          : 802.11n
    Authentification       : WPA2 - Personnel
    Réception (Mbits/s)    : 72,2
    Transmission (Mbits/s) : 65
    Signal                 : 58 %
`;
// Oudere Windows-versie: geen band en geen rssi.
const NEDERLANDS = `
    Naam                   : Wi-Fi
    Status                 : verbonden
    SSID                   : Voorbeeldnetwerk
    Type radio             : 802.11ac
    Verificatie            : WPA2-Personal
    Kanaal                 : 36
    Ontvangstsnelheid (Mbps) : 433.3
    Verzendsnelheid (Mbps) : 390
    Signaal                : 81%
`;

test("netsh in het Engels", () => {
  assert.deepEqual(leesInterface(ENGELS, "Voorbeeldnetwerk"), {
    ssid: "Voorbeeldnetwerk",
    signaalProcent: 94,
    rssi: -40,
    band: "5 GHz",
    kanaal: 100,
    standaard: "802.11ac",
    beveiliging: "WPA2",
    ontvangstMbps: 866.7,
    zendMbps: 780,
  });
});

test("netsh in het Frans, met komma's en een spatie voor het procentteken", () => {
  const w = leesInterface(FRANS, null)!;
  assert.equal(w.signaalProcent, 58);
  assert.equal(w.band, "2,4 GHz");
  assert.equal(w.kanaal, 11);
  assert.equal(w.ontvangstMbps, 72.2);
  assert.equal(w.rssi, -71, "geschat uit het percentage");
});

test("netsh in het Nederlands zonder bandregel: de band volgt uit het kanaal", () => {
  const w = leesInterface(NEDERLANDS, null)!;
  assert.equal(w.band, "5 GHz");
  assert.equal(w.zendMbps, 390);
});

test("netsh met twee verbonden adapters: alleen het blok van de gevraagde adapter", () => {
  const twee = ENGELS + ENGELS.replace(": Wi-Fi\n", ": Wi-Fi 2\n").replace("94%", "31%").replace("-40", "-84");
  assert.equal(leesInterface(blokVan(twee, "Wi-Fi 2"), null)!.rssi, -84);
  assert.equal(leesInterface(blokVan(twee, "Wi-Fi"), null)!.rssi, -40);
  assert.equal(blokVan(FRANS, "Onbekend"), FRANS);
});

test("netsh zonder verbinding geeft null", () => {
  assert.equal(leesInterface("    Name  : Wi-Fi\n    State : disconnected\n", null), null);
  assert.equal(leesInterface("", null), null);
});

test("geweigerde locatietoegang wordt herkend", () => {
  const tekst =
    "Network shell commands need location permission to access WLAN information.\n\nms-settings:privacy-location\n\nFunction WlanQueryInterface returns error 5:";
  assert.ok(isGeweigerd(tekst));
  assert.ok(!isGeweigerd(ENGELS));
});

test("frequentie naar band en kanaal", () => {
  assert.deepEqual(kanaalVanFrequentie(2437000), { band: "2,4 GHz", kanaal: 6 });
  assert.deepEqual(kanaalVanFrequentie(2484000), { band: "2,4 GHz", kanaal: 14 });
  assert.deepEqual(kanaalVanFrequentie(5500000), { band: "5 GHz", kanaal: 100 });
  assert.deepEqual(kanaalVanFrequentie(5955000), { band: "6 GHz", kanaal: 1 });
  assert.equal(kanaalVanFrequentie(900000), null);
});

const ruw = (): RuweStand => ({
  interfaces: [
    {
      naam: "VMnet1",
      omschrijving: "VMware Virtual Ethernet Adapter",
      type: "Ethernet",
      actief: true,
      ipv4: ["192.0.2.200"],
      ipv6: [],
      gateways: [],
      dns: ["fec0:0:0:ffff::1"],
    },
    {
      naam: "Wi-Fi",
      omschrijving: "Voorbeeld Wireless LAN Card",
      type: "Wireless80211",
      actief: true,
      ipv4: ["192.0.2.23"],
      ipv6: [],
      gateways: ["fe80::1%5", "192.0.2.1"],
      dns: ["192.0.2.1", "192.0.2.1"],
    },
    {
      naam: "Werk",
      omschrijving: "TAP-Windows Adapter V9",
      type: "Ethernet",
      actief: true,
      ipv4: ["198.51.100.7"],
      ipv6: [],
      gateways: ["0.0.0.0"],
      dns: [],
    },
  ],
  bron: ["192.0.2.23"],
  dienst: "Running",
  radio: "On",
  ssid: "Voorbeeldnetwerk",
  profiel: "Voorbeeldnetwerk",
  bekendeNetwerken: ["Voorbeeldnetwerk"],
  datalimiet: false,
  uitgeschakeld: null,
  proxy: "",
});

test("Windows-stand: route, router en DNS van de wifi, vpn-adapters apart", () => {
  const s = leesStand(ruw());
  assert.equal(s.routeVia, "Wi-Fi");
  assert.deepEqual(
    s.interfaces.map((i) => i.soort),
    ["kabel", "wifi", "anders"],
  );
  assert.equal(s.interfaces[1]!.gateway, "192.0.2.1");
  assert.deepEqual(s.interfaces[1]!.dns, ["192.0.2.1"]);
  assert.deepEqual(s.interfaces[0]!.dns, []);
  assert.equal(s.interfaces[2]!.gateway, null);
  assert.equal(s.proxy, null);
});

test("Windows-stand: vpn zonder bekende naam, mobiel internet, virtuele adapters en IPv6", () => {
  const r = ruw();
  r.interfaces[2]!.omschrijving = "Onbekend merk Ethernet Adapter";
  r.bron = ["198.51.100.7"];
  r.interfaces.push({ ...r.interfaces[1]!, naam: "Mobiel", type: "Wwanpp", ipv6: ["2001:db8::5"] });
  const s = leesStand(r);
  assert.deepEqual(
    s.interfaces.map((i) => i.soort),
    ["kabel", "wifi", "anders", "mobiel"],
  );
  assert.deepEqual(
    s.interfaces.map((i) => !!i.virtueel),
    [true, false, false, false],
  );
  assert.deepEqual(
    s.interfaces.map((i) => !!i.ipv6),
    [false, false, false, true],
  );
});

test("scan: sterkste eerst, eigen router herkend, geen hardware-adressen in de uitkomst", () => {
  const s = leesScan(
    {
      toegang: true,
      netwerken: [
        { ssid: "Buren A", bssid: "aa:bb:cc:dd:ee:ff", rssi: -80, khz: 2412000, phy: "HT" },
        { ssid: "", bssid: "00:00:5e:00:53:09", rssi: -41, khz: 5500000, phy: "Vht" },
        { ssid: "Voorbeeldnetwerk", bssid: "00:00:5e:00:53:01", rssi: -40, khz: 5500000, phy: "Vht" },
      ],
    },
    "Voorbeeldnetwerk",
  );
  assert.ok(s.status === "ok");
  assert.deepEqual(
    s.netwerken.map((n) => n.eigen),
    [true, true, false],
  );
  assert.equal(s.netwerken[0]!.standaard, "802.11ac");
  assert.doesNotMatch(JSON.stringify(s), /5e:00|bb:cc/);
  assert.equal(leesScan({ toegang: false, netwerken: [] }, null).status, "geweigerd");
});

test("proxy-instelling lezen", () => {
  assert.deepEqual(leesProxy("proxy.example:8080"), { adres: "proxy.example", poort: 8080 });
  assert.deepEqual(leesProxy("http=a.example:80;https=b.example:443"), { adres: "b.example", poort: 443 });
  assert.deepEqual(leesProxy("http://c.example"), { adres: "c.example", poort: 80 });
});

const luister = async (t: TestContext, server: net.Server) => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.close();
    (server as http.Server).closeAllConnections?.();
  });
  return (server.address() as AddressInfo).port;
};
/** Een poort waar niets luistert. */
const dichtePoort = async () => {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
};
/** Een DNS-server die op elke vraag 192.0.2.80 antwoordt. */
async function dnsServer(t: TestContext) {
  const s = dgram.createSocket("udp4");
  s.on("message", (vraag, van) => {
    const antwoord = Buffer.concat([
      vraag.subarray(0, 2),
      Buffer.from([0x81, 0x80, 0, 1, 0, 1, 0, 0, 0, 0]),
      vraag.subarray(12, vraag.indexOf(0, 12) + 5),
      Buffer.from([0xc0, 0x0c, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 192, 0, 2, 80]),
    ]);
    s.send(antwoord, van.port, van.address);
  });
  await new Promise<void>((r) => s.bind(0, "127.0.0.1", r));
  t.after(() => s.close());
  return `127.0.0.1:${s.address().port}`;
}

async function doelen(t: TestContext, antwoord: http.RequestListener): Promise<Doelen> {
  const web = await luister(t, http.createServer(antwoord));
  const dicht = await dichtePoort();
  return {
    ip: [{ adres: "127.0.0.1", poort: web }],
    dnsOpenbaar: [await dnsServer(t)],
    dnsNaam: "test.example",
    zeldzameNamen: [],
    http: `http://127.0.0.1:${web}/connecttest.txt`,
    httpTekst: "Microsoft Connect Test",
    https: [`https://127.0.0.1:${dicht}/`],
  };
}

test("bereik: alles antwoordt, en de klok wordt vergeleken", async (t) => {
  const d = await doelen(t, (_, a) => {
    a.setHeader("Date", new Date(Date.now() - 7200_000).toUTCString());
    a.end("Microsoft Connect Test");
  });
  const b = await meetBereik(d.dnsOpenbaar, null, d);
  assert.equal(b.ip, true);
  assert.equal(b.dnsSysteem, true);
  assert.equal(b.http, "goed");
  assert.equal(b.https, "geen");
  assert.ok(Math.abs(b.klokVerschil! - 7200) < 5);
  assert.equal(b.proxyBereikbaar, null);
});

test("bereik: een omleiding is een aanmeldpagina, en een dode proxy wordt gemeld", async (t) => {
  const d = await doelen(t, (_, a) => a.writeHead(302, { Location: "http://hotel.example/login" }).end());
  const b = await meetBereik(d.dnsOpenbaar, `127.0.0.1:${await dichtePoort()}`, d);
  assert.equal(b.http, "anders");
  assert.equal(b.klokVerschil, null);
  assert.equal(b.proxyBereikbaar, false);
});

test("bereik: een werkende proxy telt, en een proxy zonder internet erachter niet", async (t) => {
  const d = await doelen(t, (_, a) => a.end("x"));
  let status = 200;
  let gevraagd = "";
  const proxy = await luister(
    t,
    http.createServer((v, a) => {
      gevraagd = v.url!;
      a.writeHead(status).end();
    }),
  );
  const via = async () => (await meetBereik(d.dnsOpenbaar, `127.0.0.1:${proxy}`, d)).viaProxy;
  assert.equal(await via(), true);
  assert.equal(gevraagd, d.http);
  status = 502;
  assert.equal(await via(), false);
  assert.equal((await meetBereik(d.dnsOpenbaar, null, d)).viaProxy, null);
});

test("bereik: is alles onbereikbaar, dan is de test toch op tijd klaar", async () => {
  // 192.0.2.0/24 is gereserveerd voor documentatie en antwoordt nooit.
  const start = performance.now();
  const b = await meetBereik(["192.0.2.53"], null, {
    ip: [{ adres: "192.0.2.1", poort: 443 }],
    dnsOpenbaar: ["192.0.2.54"],
    dnsNaam: "test.example",
    zeldzameNamen: ["naam-die-niet-bestaat.invalid"],
    http: "http://192.0.2.1/",
    httpTekst: "x",
    https: ["https://192.0.2.1/"],
  });
  assert.deepEqual(
    { ip: b.ip, dns: b.dnsSysteem, openbaar: b.dnsOpenbaar, http: b.http, https: b.https },
    { ip: false, dns: false, openbaar: false, http: "geen", https: "geen" },
  );
  assert.ok(performance.now() - start < 10_000, `duurde ${Math.round(performance.now() - start)} ms`);
});

test("DNS: één server die antwoordt is genoeg", async (t) => {
  assert.ok((await dnsVia(["192.0.2.53", await dnsServer(t)], "test.example"))! >= 0);
  assert.equal(await dnsVia([], "test.example"), null);
});

test("snelheid: download en upload tegen een lokale server, binnen de datalimiet", async (t) => {
  let ontvangen = 0;
  const poort = await luister(
    t,
    http.createServer((v, a) => {
      if (v.method === "POST") {
        v.on("data", (s: Buffer) => (ontvangen += s.length));
        v.on("end", () => a.end());
        return;
      }
      const blok = Buffer.alloc(65536);
      const stuur = () => {
        while (!a.destroyed && a.write(blok));
        if (!a.destroyed) a.once("drain", stuur);
      };
      stuur();
    }),
  );
  const opties = { basis: `http://127.0.0.1:${poort}`, duurMs: 800, aanloopMs: 200, maxBytes: 20e6, stromen: 2 };
  assert.ok((await meetSnelheid("download", undefined, opties))! > 10);
  assert.ok((await meetSnelheid("upload", undefined, opties))! > 10);
  assert.ok(ontvangen > 0 && ontvangen < 40e6);
});

test("snelheid: een server die weigert geeft null", async (t) => {
  const poort = await luister(
    t,
    http.createServer((_, a) => a.writeHead(429).end("te veel")),
  );
  const opties = { basis: `http://127.0.0.1:${poort}`, duurMs: 500, aanloopMs: 100, maxBytes: 1e6, stromen: 2 };
  assert.equal(await meetSnelheid("download", undefined, opties), null);
  assert.equal(await meetSnelheid("upload", undefined, opties), null);
});

test("snelheid: valt de verbinding halverwege stil, dan telt die stilte mee", async (t) => {
  const poort = await luister(
    t,
    http.createServer((_, a) => {
      // Ongeveer 700 ms lang data en daarna niets meer.
      const stuur = setInterval(() => a.write(Buffer.alloc(50_000)), 20);
      setTimeout(() => clearInterval(stuur), 700);
      a.on("close", () => clearInterval(stuur));
    }),
  );
  const opties = { basis: `http://127.0.0.1:${poort}`, duurMs: 2000, aanloopMs: 100, maxBytes: 1e9, stromen: 1 };
  const getoond: number[] = [];
  const eind = (await meetSnelheid("download", (n) => getoond.push(n), opties))!;
  assert.ok(eind < getoond.at(-1)! / 2, `${eind} tegenover ${getoond.at(-1)}`);
});

test("scan: een netwerk zonder wachtwoord is gemerkt als open", () => {
  const s = leesScan(
    {
      toegang: true,
      netwerken: [
        { ssid: "Voorbeeld-gast", bssid: "00:00:5e:00:53:02", rssi: -50, khz: 2412000, phy: "HT", open: true },
        { ssid: "Voorbeeldnetwerk", bssid: "00:00:5e:00:53:01", rssi: -60, khz: 2437000, phy: "HT", open: false },
      ],
    },
    null,
  );
  assert.ok(s.status === "ok");
  assert.deepEqual(
    s.netwerken.map((n) => [n.ssid, n.open ?? false]),
    [
      ["Voorbeeld-gast", true],
      ["Voorbeeldnetwerk", false],
    ],
  );
});

test("Windows-stand: met de hand ingestelde DNS-servers komen mee per adapter", () => {
  const r = ruw();
  r.interfaces[0]!.dnsVast = true;
  const s = leesStand(r);
  assert.deepEqual(
    s.interfaces.map((i) => i.dnsVast),
    [true, ...s.interfaces.slice(1).map(() => false)],
  );
});

test("leeft: een verbinding die lukt of geweigerd wordt bewijst dat het toestel er is, stilte niet", async (t) => {
  const poort = await luister(
    t,
    net.createServer((s) => s.destroy()),
  );
  assert.equal(await leeft("127.0.0.1", [poort], 500), true);
  assert.equal(await leeft("127.0.0.1", [await dichtePoort()], 500), true, "geweigerd is ook een antwoord");
  assert.equal(await leeft("127.0.0.1", [await dichtePoort(), poort], 500), true);
  // 192.0.2.1 is een documentatie-adres waar niets op antwoordt.
  assert.equal(await leeft("192.0.2.1", [80], 300), false);
});

test("Windows-stand: een verbroken adapter die haar adres nog heeft, is niet de route", () => {
  const r = ruw();
  const route = r.interfaces.find((i) => r.bron.some((adres) => i.ipv4.includes(adres)))!;
  assert.equal(leesStand(r).routeVia, route.naam);
  route.actief = false;
  assert.equal(leesStand(r).routeVia, null);
});

test("tast: zegt ook op welke poorten echt iets luistert, voor de pagina van de router", async (t) => {
  const server = net.createServer((s) => s.destroy());
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const { port: poort } = server.address() as net.AddressInfo;
  const dicht = await dichtePoort();
  assert.deepEqual(await tast("127.0.0.1", [dicht, poort], 500), { leeft: true, open: [poort] });
  assert.deepEqual(await tast("127.0.0.1", [dicht], 500), { leeft: true, open: [] }, "geweigerd is geen pagina");
  assert.deepEqual(await tast("192.0.2.1", [80], 300), { leeft: false, open: [] });
});

/** Het logboek van de wifi-dienst, oudste eerst. `g`: seconden geleden. */
const gebeurtenis = (id: number, g: number, reden: number | null = null, profiel = "Voorbeeldnetwerk") => ({
  id,
  profiel,
  geleden: g,
  reden,
});

test("wifi-logboek: een router die telkens opnieuw opstart", () => {
  // Verbonden, weggevallen, opnieuw zoeken mislukt, drie minuten later terug. En dat drie keer.
  const ruw = [3000, 2640, 2280].flatMap((g) => [
    gebeurtenis(8001, g),
    gebeurtenis(8003, g - 150, 0),
    gebeurtenis(8002, g - 163, 229396),
  ]);
  assert.deepEqual(leesVerloop([...ruw, gebeurtenis(8001, 60)]), [
    { profiel: "Voorbeeldnetwerk", verbroken: 3, verdwenen: 3, laatstVerdwenen: 2130 },
  ]);
  assert.deepEqual(leesVerloop(ruw.reverse())?.[0]?.verdwenen, 3, "de volgorde in het logboek maakt niet uit");
});

test("wifi-logboek: zelf verbreken en meteen weer verbinden telt niet als verdwenen", () => {
  // Zo ziet 'opnieuw verbinden' van de app eruit, of een laptop die van toegangspunt wisselt.
  const v = leesVerloop([
    gebeurtenis(8003, 500, 0),
    gebeurtenis(8001, 496),
    gebeurtenis(8003, 100, 0),
    gebeurtenis(8001, 95),
  ]);
  assert.deepEqual(v, [{ profiel: "Voorbeeldnetwerk", verbroken: 2, verdwenen: 0, laatstVerdwenen: null }]);
});

test("wifi-logboek: verbrak de gebruiker of de app de verbinding zelf, dan telt mislukt verbinden daarna niet als verdwenen", () => {
  // Reden 2 is wat Windows noteert bij zelf verbreken, zoals 'opnieuw verbinden' van de app.
  const v = leesVerloop([
    gebeurtenis(8003, 400, 2),
    gebeurtenis(8002, 395, 229396),
    gebeurtenis(8003, 200, 2),
    gebeurtenis(8002, 190, 229396),
  ]);
  assert.deepEqual(v, [{ profiel: "Voorbeeldnetwerk", verbroken: 2, verdwenen: 0, laatstVerdwenen: null }]);
});

test("wifi-logboek: verbinden dat pas veel later mislukt, of op een ander netwerk, hoort niet bij het wegvallen", () => {
  const v = leesVerloop([
    gebeurtenis(8003, 900, 0),
    gebeurtenis(8002, 600, 229396),
    gebeurtenis(8003, 300, 0),
    gebeurtenis(8002, 290, 229396, "Voorbeeld-gast"),
  ]);
  assert.deepEqual(
    v?.map((n) => [n.profiel, n.verbroken, n.verdwenen]),
    [
      ["Voorbeeldnetwerk", 2, 0],
      ["Voorbeeld-gast", 0, 0],
    ],
  );
});

test("wifi-logboek: niet te lezen is iets anders dan leeg", () => {
  assert.equal(leesVerloop(null), null);
  assert.equal(leesVerloop(undefined), null);
  assert.deepEqual(leesVerloop([]), []);
  assert.equal(leesStand(ruw()).wifiVerloop, null, "een oudere uitlezing zonder logboek");
  assert.deepEqual(leesStand({ ...ruw(), verloop: [] }).wifiVerloop, []);
});
