import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnose } from "../src/diagnose.ts";
import { HERSTEL, herstel, isHerstelId, type Opdracht } from "../src/herstel.ts";
import { gezond, metingen } from "../src/voorbeelden.ts";

const opnemen = () => {
  const gedaan: Opdracht[] = [];
  return { gedaan, doe: async (o: Opdracht) => void gedaan.push(o) };
};
const ontcijfer = (o: Opdracht) => Buffer.from(o.args.at(-1)!, "base64").toString("utf16le");
/** Het script dat met beheerdersrechten draait, zit gecodeerd in het buitenste script. */
const binnenste = (o: Opdracht) =>
  Buffer.from(/-EncodedCommand','([^']+)'/.exec(ontcijfer(o))![1]!, "base64").toString("utf16le");

test("opnieuw verbinden gebruikt de namen uit de meting, als losse argumenten", async () => {
  const m = gezond();
  m.windows.profiel = 'Rare "naam" & calc';
  const { gedaan, doe } = opnemen();
  assert.equal((await herstel("opnieuw-verbinden", m, doe)).gelukt, true);
  assert.deepEqual(
    gedaan.map((o) => o.args),
    [
      ["wlan", "disconnect", "interface=Wi-Fi"],
      ["wlan", "connect", 'name=Rare "naam" & calc', "interface=Wi-Fi"],
    ],
  );
});

test("zonder profiel wordt de verbinding niet verbroken", async () => {
  const m = gezond();
  m.windows.profiel = null;
  const { gedaan, doe } = opnemen();
  assert.equal((await herstel("opnieuw-verbinden", m, doe)).gelukt, false);
  assert.equal(gedaan.length, 0);
});

test("een adapternaam kan geen eigen opdracht toevoegen", async () => {
  const m = metingen["adapter-uit"]();
  m.windows.uitgeschakeldeAdapter = "Wi-Fi'; Remove-Item x; '";
  const { gedaan, doe } = opnemen();
  await herstel("adapter-inschakelen", m, doe);
  assert.match(
    binnenste(gedaan[0]!),
    /Enable-NetAdapter -Name \(\[WildcardPattern\]::Escape\('Wi-Fi''; Remove-Item x; '''\)\) -Confirm:\$false$/,
  );
});

test("een mislukte stap met beheerdersrechten legt uit wat er nodig is", async () => {
  const r = await herstel("dienst-starten", gezond(), async () => {
    throw new Error("geannuleerd");
  });
  assert.equal(r.gelukt, false);
  assert.match(r.tekst, /klik op Ja/i);
});

test("elke stap die de diagnose aanbiedt, kan met die meting ook echt starten", () => {
  for (const [naam, maak] of Object.entries(metingen)) {
    for (const id of diagnose(maak()).herstel) {
      assert.ok(HERSTEL[id].opdrachten(maak()), `${naam}: ${id} heeft te weinig gegevens`);
    }
  }
});

test("onbekende namen zijn geen herstelstap", () => {
  assert.ok(isHerstelId("dns-legen"));
  for (const x of ["format", "constructor", "__proto__", "", 3, null]) assert.ok(!isHerstelId(x));
});

test("met twee wifi-adapters gaat de stap over de adapter die verbonden is", async () => {
  const m = gezond();
  m.windows.interfaces.unshift({ naam: "Wi-Fi oud", soort: "wifi", actief: false, ipv4: [], gateway: null, dns: [] });
  const { gedaan, doe } = opnemen();
  await herstel("adapter-herstarten", m, doe);
  assert.match(binnenste(gedaan[0]!), /-Name \(\[WildcardPattern\]::Escape\('Wi-Fi'\)\) /);
});

test("een andere DNS-server: op de adapter die het verkeer draagt, met beheerdersrechten", async () => {
  const m = metingen["dns-eigen"]();
  const { gedaan, doe } = opnemen();
  assert.equal((await herstel("dns-openbaar", m, doe)).gelukt, true);
  assert.match(ontcijfer(gedaan[0]!), /-Verb RunAs/);
  assert.equal(
    binnenste(gedaan[0]!),
    "$ErrorActionPreference='Stop';Set-DnsClientServerAddress -InterfaceAlias 'Wi-Fi' -ServerAddresses '1.1.1.1','8.8.8.8';Clear-DnsClientCache",
  );
  // Met werkend IPv6 ook de IPv6-servers, anders blijft Windows de dode server daar proberen.
  m.windows.interfaces[0]!.ipv6 = true;
  await herstel("dns-openbaar", m, doe);
  assert.match(binnenste(gedaan[1]!), /'8\.8\.8\.8','2606:4700:4700::1111','2001:4860:4860::8888';/);
  await herstel("dns-automatisch", m, doe);
  assert.match(binnenste(gedaan[2]!), /-InterfaceAlias 'Wi-Fi' -ResetServerAddresses;/);
});

test("met een vpn of mobiel internet blijft de app van de DNS-servers af", async () => {
  const { gedaan, doe } = opnemen();
  for (const naam of ["vpn", "mobiel-weg"] as const) {
    for (const id of ["dns-openbaar", "dns-automatisch"] as const) {
      assert.equal((await herstel(id, metingen[naam](), doe)).gelukt, false, `${naam}: ${id}`);
    }
  }
  assert.equal(gedaan.length, 0);
});

test("de proxy uitzetten bewaart het adres, zodat aanzetten hem terugbrengt", async () => {
  const { gedaan, doe } = opnemen();
  await herstel("proxy-uitzetten", metingen.proxy(), doe);
  await herstel("proxy-aanzetten", gezond(), doe);
  assert.match(ontcijfer(gedaan[0]!), /Set-ItemProperty -Path 'HKCU:.*Internet Settings' -Name ProxyEnable -Value 0$/);
  assert.match(ontcijfer(gedaan[1]!), /-Name ProxyEnable -Value 1$/);
  assert.ok(
    !gedaan.some((o) => /ProxyServer|RunAs/.test(ontcijfer(o))),
    "het adres zelf blijft staan, zonder beheerdersrechten",
  );
  assert.equal(
    (await herstel("proxy-uitzetten", gezond(), doe)).gelukt,
    false,
    "zonder proxy valt er niets uit te zetten",
  );
});

test("wifi aanzetten kan alleen als wifi uit staat, en start het eigen script", async () => {
  const { gedaan, doe } = opnemen();
  assert.equal((await herstel("wifi-aanzetten", gezond(), doe)).gelukt, false);
  const m = metingen["wifi-uit"]();
  m.windows.radio = "geblokkeerd";
  assert.equal((await herstel("wifi-aanzetten", m, doe)).gelukt, false);
  assert.equal((await herstel("wifi-aanzetten", metingen["wifi-uit"](), doe)).gelukt, true);
  assert.equal(gedaan.length, 1);
  assert.match(gedaan[0]!.args.at(-1)!, /radio\.ps1$/);
});

test("elke stap die iets terugzet, bestaat en is zelf geen venster", () => {
  for (const [id, stap] of Object.entries(HERSTEL)) {
    if (!stap.terug) continue;
    assert.ok(stap.blijvend, `${id}: alleen een blijvende instelling heeft een weg terug nodig`);
    assert.ok(!HERSTEL[stap.terug].venster, id);
  }
});

test("een sterretje in een adapternaam raakt geen andere adapters", async () => {
  const m = gezond();
  m.windows.interfaces[0]!.naam = "Wi-Fi*";
  const { gedaan, doe } = opnemen();
  await herstel("adapter-herstarten", m, doe);
  assert.match(binnenste(gedaan[0]!), /Restart-NetAdapter -Name \(\[WildcardPattern\]::Escape\('Wi-Fi\*'\)\) /);
});

test("faalt de tweede opdracht van een stap, dan meldt de stap dat een deel wel liep", async () => {
  let keer = 0;
  const half = await herstel("opnieuw-verbinden", gezond(), async () => {
    if (++keer === 2) throw new Error("mislukt");
  });
  assert.deepEqual([half.gelukt, half.deels], [false, true]);
  const niets = await herstel("opnieuw-verbinden", gezond(), async () => {
    throw new Error("mislukt");
  });
  assert.deepEqual([niets.gelukt, niets.deels], [false, undefined]);
});

test("openbare DNS: ook over IPv6 als de adapter daar nu een DNS-server heeft", async () => {
  const m = metingen["dns-eigen"]();
  m.windows.interfaces[0]!.dns = ["192.0.2.1", "fe80::1"];
  const { gedaan, doe } = opnemen();
  await herstel("dns-openbaar", m, doe);
  assert.match(binnenste(gedaan[0]!), /2606:4700:4700::1111/);
});

test("de pagina van de router: alleen een adres binnenshuis waar echt een pagina is", async () => {
  const m = metingen["internet-weg"]();
  assert.equal(HERSTEL["open-router"].opdrachten(m), null, "de meting vond geen pagina");
  m.routerWeb = "https";
  assert.equal(HERSTEL["open-router"].opdrachten(m), null, "192.0.2.1 ligt niet binnenshuis");
  for (const adres of ["8.8.8.8", "192.168.50.1; calc", "fe80::1", "172.32.0.1", "http://kwaad.example"]) {
    m.windows.interfaces[0]!.gateway = adres;
    assert.equal(HERSTEL["open-router"].opdrachten(m), null, adres);
  }
  for (const adres of ["192.168.50.1", "10.0.0.138", "172.16.0.1"]) {
    m.windows.interfaces[0]!.gateway = adres;
    const { gedaan, doe } = opnemen();
    assert.equal((await herstel("open-router", m, doe)).gelukt, true);
    assert.deepEqual(gedaan[0]!.args, [`https://${adres}/`]);
    assert.match(gedaan[0]!.programma, /explorer\.exe$/);
  }
  assert.equal(HERSTEL["open-router"].venster, true, "de app opent hem nooit vanzelf");
});
