import assert from "node:assert/strict";
import { test } from "node:test";
import { HERSTEL } from "../src/herstel.ts";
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
  "router-valt-weg": "router",
  "netwerk-valt-weg": "wifi",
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
    // Hier is de laptop met niets verbonden, net als bij "niet-verbonden".
    "netwerk-valt-weg",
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

const telkensWeg = (verdwenen: number, profiel = "Voorbeeldnetwerk") => [
  { profiel, verbroken: verdwenen + 1, verdwenen, laatstVerdwenen: verdwenen ? 240 : null },
];

test("geen internet en een netwerk dat telkens verdween: de router is de oorzaak, niet de lijn erachter", () => {
  const u = diagnose(metingen["router-valt-weg"]());
  assert.equal(u.titel, "Je router valt telkens weg");
  assert.match(u.uitleg, /verdween het voorbije uur 4 keer, de laatste keer 4 minuten geleden/);
  assert.match(u.uitleg, /Nu is hij er weer, maar hij heeft nog geen internet\./);
  assert.equal(u.schakels[2]?.detail, "Viel 4 keer weg");
  assert.deepEqual(u.herstel, [], "hier valt voor de laptop niets te herstellen");
  assert.equal(u.zonderVerkeer, false);
  assert.ok(u.stappen.some((s) => /niet telkens uit/.test(s)));
});

test("één keer wegvallen is nog geen patroon", () => {
  const m = metingen["internet-weg"]();
  m.windows.wifiVerloop = telkensWeg(1);
  assert.equal(diagnose(m).oorzaak, "internet-weg");
  const goed = gezond();
  goed.windows.wifiVerloop = telkensWeg(1);
  assert.equal(diagnose(goed).oorzaak, "alles-goed");
});

test("het logboek was niet te lezen: de app trekt er geen conclusie uit", () => {
  const m = metingen["internet-weg"]();
  m.windows.wifiVerloop = null;
  assert.equal(diagnose(m).oorzaak, "internet-weg");
});

test("een ander netwerk dat wegviel, zegt niets over het netwerk waarmee de laptop verbonden is", () => {
  const m = metingen["internet-weg"]();
  m.windows.wifiVerloop = telkensWeg(5, "Voorbeeld-gast");
  assert.equal(diagnose(m).oorzaak, "internet-weg");
});

test("op de kabel telt het wifi-logboek niet mee", () => {
  const m = metingen["internet-weg"]();
  m.windows.interfaces[0]!.soort = "kabel";
  m.windows.wifiVerloop = telkensWeg(5);
  assert.equal(diagnose(m).oorzaak, "internet-weg");
});

test("een aanmeldpagina of een vpn gaat voor op een router die wegviel", () => {
  for (const naam of ["aanmeldpagina", "vpn"] as const) {
    const m = metingen[naam]();
    m.windows.wifiVerloop = telkensWeg(4);
    assert.equal(diagnose(m).oorzaak, naam);
  }
});

test("de router zwijgt en viel al vaker weg: zelfde uitleg, en opnieuw verbinden kost niets", () => {
  const m = metingen["router-weg"]();
  m.windows.wifiVerloop = telkensWeg(3);
  const u = diagnose(m);
  assert.equal(u.oorzaak, "router-valt-weg");
  assert.equal(u.schakels[2]?.status, "stuk");
  assert.match(u.uitleg, /de router antwoordt niet/);
  assert.deepEqual(u.herstel, ["opnieuw-verbinden"]);
  assert.equal(u.zonderVerkeer, true);
});

test("de router viel al vaker weg, maar geen enkele test naar de router kon lopen: de app verbreekt niets uit zichzelf", () => {
  const m = metingen["router-weg"]();
  m.windows.wifiVerloop = telkensWeg(3);
  m.routerPing = null;
  const u = diagnose(m);
  assert.equal(u.oorzaak, "router-valt-weg");
  assert.equal(u.zonderVerkeer, false);
  m.routerTcp = false;
  assert.equal(diagnose(m).zonderVerkeer, true, "de router zweeg ook op een gewone verbinding");
});

test("niet verbonden en het netwerk is terug in de buurt: de app mag verbinden", () => {
  const m = metingen["netwerk-valt-weg"]();
  assert.match(diagnose(m).uitleg, /Nu is het netwerk weg/);
  assert.deepEqual(diagnose(m).herstel, ["open-wifi"]);
  m.bekendInBereik = ["Voorbeeldnetwerk"];
  const u = diagnose(m);
  assert.equal(u.oorzaak, "netwerk-valt-weg");
  assert.match(u.uitleg, /Nu is het netwerk weer te zien/);
  assert.deepEqual(u.herstel, ["bekend-netwerk", "open-wifi"]);
});

test("alles werkt, maar de router viel telkens weg: een waarschuwing met dezelfde raad", () => {
  const u = diagnose(metingen["router-viel-weg"]());
  assert.equal(u.status, "let-op");
  assert.equal(u.schakels[2]?.status, "let-op");
  assert.match(u.titel, /werkt, maar je router viel telkens weg/);
  assert.match(u.uitleg, /Nu werkt je verbinding/);
});

test("de storing achter de router: meer dan vier stappen, en hulp voor wie de eerste stappen al deed", () => {
  const m = metingen["internet-weg"]();
  const u = diagnose(m);
  assert.equal(u.stappen.length, 5);
  assert.ok(u.stappen.some((s) => /ander toestel/.test(s)));
  assert.deepEqual(
    u.meer!.map((deel) => deel.titel),
    ["Helpt dat niet?", "Intussen toch online", "Als je je provider belt"],
  );
  assert.ok(u.meer!.every((deel) => deel.stappen.length >= 2));
  // De pagina van de router komt er alleen bij als de meting er een vond.
  m.routerWeb = "http";
  const metPagina = diagnose(m).meer!;
  assert.equal(metPagina[1]?.titel, "Kijk op de router zelf");
  assert.deepEqual(metPagina[1]?.herstel, ["open-router"]);
});

test("een netwerknaam van een bekende provider: het nummer van de klantendienst staat erbij", () => {
  const m = metingen["internet-weg"]();
  const algemeen = diagnose(m);
  assert.match(algemeen.stappen.at(-1)!, /of je provider een storing meldt, of bel hen/);
  assert.ok(!algemeen.meer!.at(-1)!.stappen.some((s) => /klantendienst/.test(s)));
  m.windows.ssid = m.windows.profiel = "Proximus-Voorbeeld";
  const u = diagnose(m);
  assert.match(u.stappen.at(-1)!, /of Proximus een storing meldt, of bel 0800 22 800/);
  assert.match(u.meer!.at(-1)!.stappen[0]!, /modem van Proximus\. Hun klantendienst bereik je op 0800 22 800/);
});

test("extra hulp bevat alleen knoppen die een venster openen", () => {
  for (const [naam, maak] of Object.entries(metingen)) {
    const m = maak();
    m.routerWeb = "http";
    for (const deel of diagnose(m).meer ?? [])
      for (const id of deel.herstel ?? []) assert.equal(HERSTEL[id].venster, true, `${naam}: ${id}`);
  }
});
