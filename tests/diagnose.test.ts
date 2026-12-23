import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnose } from "../src/diagnose.ts";
import type { Interface } from "../src/types.ts";
import { gezond, metingen, ping } from "../src/voorbeelden.ts";
import { kiesVerbinding } from "../src/verbinding.ts";

const STUKKE_SCHAKEL: Record<string, string> = {
  "geen-adapter": "laptop",
  "adapter-uit": "laptop",
  "dienst-gestopt": "laptop",
  "wifi-uit": "laptop",
  "niet-verbonden": "wifi",
  "geen-bekend-netwerk": "wifi",
  "geen-ip": "router",
  "geen-router": "router",
  "zwak-signaal": "wifi",
  "router-weg": "router",
  aanmeldpagina: "internet",
  vpn: "internet",
  "internet-weg": "internet",
  "dns-eigen": "websites",
  "dns-overal": "websites",
  proxy: "websites",
  klok: "websites",
  "https-geblokkeerd": "websites",
  "web-geblokkeerd": "websites",
  "mobiel-weg": "internet",
};

for (const [naam, maak] of Object.entries(metingen)) {
  test(`oorzaak: ${naam}`, () => {
    const u = diagnose(maak());
    assert.equal(u.oorzaak, naam);
    assert.deepEqual(
      u.schakels.map((s) => s.id),
      ["laptop", "wifi", "router", "internet", "websites"],
    );
    const stuk = STUKKE_SCHAKEL[naam];
    if (stuk) {
      assert.equal(u.status, "stuk");
      const plek = u.schakels.findIndex((s) => s.status === "stuk");
      assert.equal(u.schakels[plek]?.id, stuk);
      assert.ok(
        u.schakels.slice(plek + 1).every((s) => s.status === "niet-getest"),
        "na de breuk is niets getest",
      );
      assert.ok(u.schakels.slice(0, plek).every((s) => s.status !== "stuk" && s.status !== "niet-getest"));
    } else {
      assert.ok(u.schakels.every((s) => s.status === "goed" || s.status === "let-op"));
    }
    if (naam !== "alles-goed") assert.ok(u.stappen.length > 0, "er is altijd iets wat je kunt doen");
    assert.ok(u.titel && u.uitleg);
  });
}

test("een router die niet op ping antwoordt is geen storing als internet werkt", () => {
  const m = gezond();
  m.routerPing = ping(5);
  const u = diagnose(m);
  assert.equal(u.oorzaak, "alles-goed");
  assert.equal(u.schakels[2]?.status, "goed");
});

test("internet dat geen ping doorlaat is niet onstabiel", () => {
  const m = gezond();
  m.internetPing = ping(5);
  assert.equal(diagnose(m).oorzaak, "alles-goed");
});

test("één gemist pakketje is nog geen onstabiele verbinding", () => {
  const m = gezond();
  m.routerPing = ping(10, 3, 3, 3, 3, 3, 3, 3, 3, 3);
  assert.equal(diagnose(m).oorzaak, "alles-goed");
});

test("op de kabel telt uitgeschakelde wifi niet als storing", () => {
  const m = gezond();
  m.windows.interfaces = [
    { naam: "Ethernet", soort: "kabel", actief: true, ipv4: ["192.0.2.24"], gateway: "192.0.2.1", dns: ["192.0.2.1"] },
  ];
  m.windows.routeVia = "Ethernet";
  m.windows.radio = "uit";
  m.wifi = null;
  const u = diagnose(m);
  assert.equal(u.oorzaak, "alles-goed");
  assert.match(u.schakels[1]!.detail, /kabel/);
});

test("virtuele adapters zonder router zijn geen kabelverbinding", () => {
  const m = metingen["wifi-uit"]();
  m.windows.interfaces.push({
    naam: "VMware",
    soort: "kabel",
    virtueel: true,
    actief: true,
    ipv4: ["192.0.2.200"],
    gateway: null,
    dns: [],
  });
  assert.equal(diagnose(m).oorzaak, "wifi-uit");
});

test("een vpn die werkt blijft een opmerking", () => {
  const m = gezond();
  m.windows.interfaces.push({
    naam: "VPN",
    soort: "anders",
    actief: true,
    ipv4: ["198.51.100.7"],
    gateway: null,
    dns: [],
  });
  m.windows.routeVia = "VPN";
  const u = diagnose(m);
  assert.equal(u.oorzaak, "alles-goed");
  assert.ok(u.opmerkingen.some((o) => /vpn/i.test(o.tekst)));
});

test("geweigerde locatietoegang blokkeert de diagnose niet", () => {
  const m = gezond();
  m.wifi = null;
  m.locatieGeweigerd = true;
  const u = diagnose(m);
  assert.equal(u.oorzaak, "alles-goed");
  assert.ok(u.opmerkingen.some((o) => o.herstel === "open-locatie"));
});

test("werkt gewoon verkeer door de proxy, dan is de proxy geen oorzaak", () => {
  const m = gezond();
  m.windows.proxy = "proxy.example:8080";
  m.bereik!.proxyBereikbaar = true;
  assert.equal(diagnose(m).oorzaak, "alles-goed");
});

test("kan de app de netwerken niet scannen, dan beweert ze niet dat er geen bekend netwerk is", () => {
  const m = metingen["geen-bekend-netwerk"]();
  m.bekendInBereik = null;
  const u = diagnose(m);
  assert.equal(u.oorzaak, "niet-verbonden");
  assert.ok(!u.herstel.includes("bekend-netwerk"));
});

const kabel = (rest: Partial<Interface> = {}): Interface => ({
  naam: "Ethernet",
  soort: "kabel",
  actief: true,
  ipv4: ["192.0.2.24"],
  gateway: "192.0.2.1",
  dns: ["192.0.2.1"],
  ...rest,
});

test("twee wifi-adapters: de adapter die het verkeer draagt telt", () => {
  const m = gezond();
  const stick = { ...m.windows.interfaces[0]!, naam: "Wi-Fi 2" };
  Object.assign(m.windows.interfaces[0]!, { actief: false, ipv4: [], gateway: null });
  m.windows.interfaces.push(stick);
  m.windows.routeVia = "Wi-Fi 2";
  assert.equal(diagnose(m).oorzaak, "alles-goed");
});

test("werkend mobiel internet is geen storing, ook niet met wifi uit, en geen vpn", () => {
  for (const radio of ["uit", "aan"] as const) {
    const m = gezond();
    Object.assign(m.windows.interfaces[0]!, { actief: false, ipv4: [], gateway: null });
    m.windows.interfaces.push(kabel({ naam: "Mobiel", soort: "mobiel", gateway: null }));
    Object.assign(m.windows, { routeVia: "Mobiel", radio });
    m.wifi = null;
    m.routerPing = null;
    const u = diagnose(m);
    assert.equal(u.oorzaak, "alles-goed");
    assert.match(u.schakels[1]!.detail, /mobiel/);
    assert.deepEqual(u.opmerkingen, []);
  }
});

test("een kabel zonder adres krijgt een kabeldiagnose, met of zonder wifi-adapter", () => {
  for (const interfaces of [[], metingen["wifi-uit"]().windows.interfaces]) {
    const m = metingen["wifi-uit"]();
    m.windows.interfaces = [...interfaces, kabel({ ipv4: ["169.254.10.20"], gateway: null })];
    const u = diagnose(m);
    assert.equal(u.oorzaak, "geen-ip");
    assert.match(u.stappen[0]!, /kabel/);
  }
});

test("een virtuele adapter met een noodadres is geen kabel", () => {
  const m = metingen["wifi-uit"]();
  m.windows.interfaces.push(kabel({ ipv4: ["169.254.10.20"], gateway: null, virtueel: true }));
  assert.equal(diagnose(m).oorzaak, "wifi-uit");
});

test("een netwerk met verplichte proxy is geen storing", () => {
  const m = metingen["internet-weg"]();
  m.windows.proxy = "proxy.example:8080";
  Object.assign(m.bereik!, { proxyBereikbaar: true, viaProxy: true });
  const u = diagnose(m);
  assert.equal(u.oorzaak, "alles-goed");
  assert.match(u.schakels[4]!.detail, /proxy/);
  // Een proxy op de laptop zelf antwoordt ook als internet weg is.
  m.bereik!.viaProxy = false;
  assert.equal(diagnose(m).oorzaak, "internet-weg");
});

test("met een automatisch proxyscript meldt de app dat ze niet alles kan nagaan", () => {
  const m = metingen["internet-weg"]();
  m.windows.proxyScript = true;
  assert.ok(diagnose(m).opmerkingen.some((o) => /proxyscript/.test(o.tekst)));
});

test("een filter dat alleen de testpagina aanpast is geen aanmeldpagina", () => {
  const m = gezond();
  m.bereik!.http = "anders";
  const u = diagnose(m);
  assert.equal(u.oorzaak, "alles-goed");
  assert.ok(u.opmerkingen.some((o) => o.herstel === "open-aanmeldpagina"));
});

test("alleen IPv6 en een aanmeldpagina: niet beweren dat er geen adres is", () => {
  const m = metingen.aanmeldpagina();
  Object.assign(m.windows.interfaces[0]!, { ipv4: [], ipv6: true, gateway: "fe80::1" });
  assert.equal(diagnose(m).oorzaak, "aanmeldpagina");
});

test("er komt niets meer door de verbinding: alleen dan kost opnieuw verbinden niets", () => {
  const zonder = Object.entries(metingen)
    .filter(([, maak]) => diagnose(maak()).zonderVerkeer)
    .map(([naam]) => naam);
  assert.deepEqual(zonder.sort(), [
    "adapter-uit",
    "dienst-gestopt",
    "geen-adapter",
    "geen-bekend-netwerk",
    "geen-ip",
    "niet-verbonden",
    "router-weg",
    "wifi-uit",
    "zwak-signaal",
  ]);
});

test("met de hand ingestelde DNS-servers die niet antwoorden: terug naar automatisch in plaats van een andere server", () => {
  const m = metingen["dns-eigen"]();
  m.windows.interfaces[0]!.dnsVast = true;
  const u = diagnose(m);
  assert.equal(u.oorzaak, "dns-eigen");
  assert.match(u.uitleg, /met de hand is ingesteld/);
  assert.deepEqual(u.herstel, ["dns-legen", "dns-automatisch", "open-dns"]);
  assert.deepEqual(u.opmerkingen, [], "de vraag staat al bij de oorzaak");
});

test("met de hand ingestelde DNS-servers die werken: een opmerking met de weg terug", () => {
  const m = gezond();
  m.windows.interfaces[0]!.dnsVast = true;
  const u = diagnose(m);
  assert.equal(u.oorzaak, "alles-goed");
  assert.deepEqual(
    u.opmerkingen.map((o) => o.herstel),
    ["dns-automatisch"],
  );
  assert.match(u.opmerkingen[0]!.tekst, /192\.0\.2\.1/);
});

test("zonder eigen wifi of kabel biedt de app geen andere DNS-server aan", () => {
  const m = metingen["dns-eigen"]();
  m.windows.interfaces.push({
    naam: "VPN",
    soort: "anders",
    actief: true,
    ipv4: ["198.51.100.7"],
    gateway: null,
    dns: [],
  });
  m.windows.routeVia = "VPN";
  const u = diagnose(m);
  assert.equal(u.oorzaak, "dns-eigen");
  assert.deepEqual(u.herstel, ["dns-legen", "open-dns"]);
  assert.ok(
    u.stappen.some((s) => /1\.1\.1\.1/.test(s)),
    "dan legt de app uit hoe het met de hand kan",
  );
});

test("kon geen enkele test naar de router lopen, dan verbreekt de app de wifi niet uit zichzelf", () => {
  const m = metingen["router-weg"]();
  m.routerPing = null;
  const u = diagnose(m);
  assert.equal(u.oorzaak, "router-weg");
  assert.equal(u.zonderVerkeer, false);
  m.routerTcp = false;
  assert.equal(diagnose(m).zonderVerkeer, true, "de router zweeg ook op een gewone verbinding");
});

test("een router die ping negeert maar wel leeft, is niet de oorzaak", () => {
  const m = metingen["router-weg"]();
  m.routerTcp = true;
  const u = diagnose(m);
  assert.equal(u.oorzaak, "internet-weg");
  assert.equal(u.zonderVerkeer, false);
  assert.equal(u.schakels[2]!.status, "goed");
});

test("een verbroken wifi die haar adres en route nog heeft, draagt geen verkeer", () => {
  // Zo ziet Windows eruit in de eerste seconden na het verbreken, gemeten op een echte laptop.
  const m = metingen["niet-verbonden"]();
  Object.assign(m.windows.interfaces[0]!, { ipv4: ["192.0.2.23"], gateway: "192.0.2.1", dns: ["192.0.2.1"] });
  m.windows.routeVia = "Wi-Fi";
  assert.equal(kiesVerbinding(m.windows).drager, undefined);
  const u = diagnose(m);
  assert.equal(u.oorzaak, "niet-verbonden");
  assert.deepEqual(u.herstel, ["bekend-netwerk", "open-wifi"]);
});
