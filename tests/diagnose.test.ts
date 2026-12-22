import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnose } from "../src/diagnose.ts";
import type { Interface } from "../src/types.ts";
import { gezond, metingen, ping } from "../src/voorbeelden.ts";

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
