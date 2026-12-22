import assert from "node:assert/strict";
import { test } from "node:test";
import { advies, drukte, watVeranderde } from "../src/advies.ts";
import { ping, snel, traag } from "../src/voorbeelden.ts";

const ids = (a: ReturnType<typeof advies>) => a.tips.map((t) => t.id);

test("een snelle verbinding krijgt geen tips", () => {
  const a = advies(snel());
  assert.deepEqual(a.tips, []);
  assert.match(a.rem.titel, /wifi is de rem/);
});

test("een trage verbinding: band, signaal, kanaal en volle lijn, grote winst eerst", () => {
  const a = advies(traag());
  assert.deepEqual(ids(a).sort(), ["kanaal", "signaal", "snelle-band", "volle-lijn"]);
  const winst = a.tips.map((t) => t.winst);
  assert.deepEqual(winst, [...winst].sort());
  assert.ok(winst.indexOf("klein") > winst.lastIndexOf("groot"));
  assert.ok(a.tips.every((t) => t.stappen.length > 0));
});

test("kanaaladvies kiest het rustigste kanaal en noemt het aantal buren", () => {
  const tip = advies(traag()).tips.find((t) => t.id === "kanaal")!;
  assert.match(tip.titel, /kanaal 11/);
  assert.match(tip.waarom, /2 andere netwerken/);
});

test("is elk kanaal even druk, dan komt er geen kanaaladvies", () => {
  const o = traag();
  assert.ok(o.scan.status === "ok");
  o.scan.netwerken = [1, 6, 11].map((kanaal) => ({
    ssid: `Buur ${kanaal}`,
    rssi: -50,
    band: "2,4 GHz",
    kanaal,
    standaard: null,
    eigen: false,
  }));
  assert.ok(!ids(advies(o)).includes("kanaal"));
});

test("netwerken van je eigen router tellen niet als drukte, ook niet onder een andere naam", () => {
  const o = snel();
  assert.ok(o.scan.status === "ok");
  o.snelheid.downloadMbps = null;
  o.scan.netwerken.push({ ssid: "", rssi: -47, band: "5 GHz", kanaal: 44, standaard: null, eigen: true });
  assert.equal(drukte(o.scan.netwerken, "5 GHz", 44), 0);
  assert.ok(!ids(advies(o)).includes("kanaal"));
});

test("is de internetlijn de rem, dan belooft betere wifi geen grote winst", () => {
  const o = traag();
  o.snelheid.downloadMbps = 8;
  const band = advies(o).tips.find((t) => t.id === "snelle-band");
  assert.equal(band?.winst, "klein");
});

test("zonder scan geen uitspraak over banden of kanalen", () => {
  const o = traag();
  o.scan = { status: "geweigerd" };
  assert.deepEqual(ids(advies(o)).sort(), ["signaal", "volle-lijn"]);
});

test("geen 5 GHz met dezelfde naam: zoek het netwerk van de router", () => {
  const o = traag();
  assert.ok(o.scan.status === "ok");
  o.scan.netwerken = o.scan.netwerken.filter((n) => n.band === "2,4 GHz");
  assert.ok(ids(advies(o)).includes("geen-snelle-band"));
});

test("wifi met ruimte over: de lijn is de rem", () => {
  const o = snel();
  o.snelheid.downloadMbps = 95;
  assert.match(advies(o).rem.titel, /ruimte over/);
});

test("mislukte snelheidstest geeft nog altijd de andere tips", () => {
  const o = traag();
  o.snelheid = { downloadMbps: null, uploadMbps: null, belastDownload: null, belastUpload: null };
  const a = advies(o);
  assert.match(a.rem.titel, /lukte niet/);
  assert.ok(ids(a).includes("snelle-band"));
});

test("verlies naar de router, trage DNS en vpn", () => {
  const o = snel();
  o.meting.routerPing = ping(10, 5, 5, 6, 7, 5, 6);
  Object.assign(o.meting.bereik!, { dnsSysteemMs: 140, dnsOpenbaarMs: 15 });
  o.meting.windows.interfaces.push({ naam: "VPN", soort: "anders", actief: true, ipv4: [], gateway: null, dns: [] });
  o.meting.windows.routeVia = "VPN";
  assert.deepEqual(ids(advies(o)).sort(), ["dns", "router-traag", "vpn"]);
});

test("op de kabel geen wifi-advies, ook al is wifi verbonden", () => {
  const o = traag();
  o.snelheid = { downloadMbps: 900, uploadMbps: 900, belastDownload: null, belastUpload: null };
  o.meting.windows.interfaces.push({
    naam: "Ethernet",
    soort: "kabel",
    actief: true,
    ipv4: ["192.0.2.24"],
    gateway: "192.0.2.1",
    dns: [],
  });
  o.meting.windows.routeVia = "Ethernet";
  const a = advies(o);
  assert.deepEqual(a.tips, []);
  assert.match(a.rem.titel, /900 Mbps/);
});

test("trage DNS: de app kan een andere server instellen, behalve met een vpn of met de hand gekozen servers", () => {
  const traagDns = () => {
    const o = snel();
    Object.assign(o.meting.bereik!, { dnsSysteemMs: 140, dnsOpenbaarMs: 15 });
    return o;
  };
  const tip = (o: ReturnType<typeof snel>) => advies(o).tips.find((t) => t.id === "dns")!;
  assert.equal(tip(traagDns()).herstel, "dns-openbaar");

  const vast = traagDns();
  vast.meting.windows.interfaces[0]!.dnsVast = true;
  assert.equal(tip(vast).herstel, "open-dns");

  const vpn = traagDns();
  vpn.meting.windows.interfaces.push({ naam: "VPN", soort: "anders", actief: true, ipv4: [], gateway: null, dns: [] });
  vpn.meting.windows.routeVia = "VPN";
  assert.equal(tip(vpn).herstel, "open-dns");
});

test("wat een verbetering opleverde: de band en de DNS-tijd, en anders geen oordeel", () => {
  const voor = traag().meting;
  const na = traag().meting;
  assert.equal(watVeranderde("opnieuw-verbinden", voor, na, "x").hielp, false);
  na.wifi!.band = "6 GHz";
  assert.deepEqual(watVeranderde("opnieuw-verbinden", voor, na, "x"), {
    tekst: "Je laptop zit nu op 6 GHz. Meet opnieuw om te zien wat het in snelheid scheelt.",
    hielp: true,
  });
  na.wifi = null;
  assert.deepEqual(watVeranderde("opnieuw-verbinden", voor, na, "x"), { tekst: "x", hielp: null }, "geen wifi-details");

  voor.bereik!.dnsSysteemMs = 100;
  na.bereik!.dnsSysteemMs = 95;
  assert.equal(watVeranderde("dns-openbaar", voor, na, "x").hielp, false);
  assert.match(watVeranderde("dns-openbaar", voor, na, "x").tekst, /geen winst/);
  na.bereik!.dnsSysteemMs = 20;
  assert.equal(watVeranderde("dns-openbaar", voor, na, "x").hielp, true);
  assert.deepEqual(watVeranderde("dns-automatisch", voor, na, "x"), { tekst: "x", hielp: null });
});
