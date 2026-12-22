// Schermtests in de Edge die al op Windows staat. Met SCHERMFOTOS=<map> bewaren ze ook foto's.
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, describe, test, type TestContext } from "node:test";
import { type Browser, chromium, type Page } from "playwright";
import { maakServer } from "../../src/server.ts";
import type { Meting, OptimaliseerMeting } from "../../src/types.ts";
import { gezond, metingen, snel, traag } from "../../src/voorbeelden.ts";

let browser: Browser;
before(async () => {
  browser = await chromium.launch({ channel: "msedge" });
});
after(() => browser.close());

interface Opties {
  meting?: () => Meting;
  wacht?: () => Promise<void>;
  snelheden?: () => OptimaliseerMeting;
  breedte?: number;
  donker?: boolean;
}
async function open(
  t: TestContext,
  { meting = gezond, snelheden = traag, breedte = 1080, donker, wacht = async () => {} }: Opties = {},
) {
  const gedaan: string[] = [];
  const server = maakServer({
    meet: async (meld) => (meld("windows"), meld("verbinding"), meting()),
    meetSnelheden: async (_, meld) => (meld("download", 12), snelheden()),
    doe: async (o) => void gedaan.push(o.programma),
    wacht,
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const adres = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const context = await browser.newContext({
    viewport: { width: breedte, height: 860 },
    deviceScaleFactor: 2,
    colorScheme: donker ? "dark" : "light",
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const fouten: string[] = [];
  page.on("pageerror", (f) => fouten.push(f.message));
  page.on("console", (m) => m.type() === "error" && fouten.push(m.text()));
  page.on("request", (r) => {
    if (!r.url().startsWith(adres)) fouten.push(`verzoek naar buiten: ${r.url()}`);
  });
  t.after(async () => {
    await context.close();
    server.close();
    server.closeAllConnections();
    assert.deepEqual(fouten, [], "geen fouten en geen verzoeken buiten deze laptop");
  });
  await page.goto(adres);
  return { page, gedaan };
}
const foto = async (page: Page, naam: string) => {
  if (process.env.SCHERMFOTOS)
    await page.screenshot({ path: join(process.env.SCHERMFOTOS, `${naam}.png`), fullPage: true });
};
const pastInBeeld = async (page: Page) =>
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "niets loopt buiten beeld");

describe("scherm", { concurrency: 4 }, () => {
  test("begin: uitleg, kabel en startknop", async (t) => {
    const { page } = await open(t);
    await page.getByRole("heading", { name: "Werkt je wifi niet?" }).waitFor();
    assert.equal(await page.locator(".kabel li").count(), 5);
    await foto(page, "begin");
  });

  test("storing: de breuk op de juiste schakel, wat de app al probeerde en de vraag voor de volgende stap", async (t) => {
    const { page, gedaan } = await open(t, { meting: metingen["router-weg"] });
    await page.getByRole("button", { name: "Start de controle" }).click();
    await page.getByRole("heading", { name: "De router antwoordt niet" }).waitFor();
    assert.equal(await page.locator('.kabel li[data-status="stuk"] strong').textContent(), "Router");
    assert.equal(await page.locator('.kabel li[data-status="niet-getest"]').count(), 2);
    // Opnieuw verbinden kost hier niets, dus dat deed de app al. De adapter herstarten vraagt ze eerst.
    await page.getByRole("heading", { name: "Dit heeft de app gedaan" }).waitFor();
    assert.match(
      (await page.locator(".gedaan li").textContent())!,
      /opnieuw verbinding gemaakt\. Dat loste het niet op\./,
    );
    assert.equal(gedaan.length, 2);
    await page.getByRole("heading", { name: "Mag de app de wifi-adapter herstarten?" }).waitFor();
    assert.match((await page.locator(".gevolgen").textContent())!, /beheerdersrechten/);
    assert.ok((await page.locator(".stappen li").count()) >= 2);
    await pastInBeeld(page);
    await foto(page, "storing");
  });

  test("een veilige stap loopt vanzelf: het scherm zegt wat de app doet en wat het opleverde", async (t) => {
    let keer = 0;
    let verder = () => {};
    const even = new Promise<void>((r) => (verder = r));
    const { page, gedaan } = await open(t, {
      meting: () => (keer++ === 0 ? metingen["niet-verbonden"]() : gezond()),
      wacht: () => even,
    });
    await page.getByRole("button", { name: "Start de controle" }).click();
    // Terwijl de stap loopt: de storing die gevonden is, en wat de app eraan doet.
    await page.getByRole("heading", { name: "Je laptop is met geen enkel netwerk verbonden" }).waitFor();
    await page.getByText("De app maakt verbinding met een netwerk dat je laptop kent.").waitFor();
    assert.equal(await page.getByRole("button", { name: "Start de controle" }).isDisabled(), true);
    await foto(page, "bezig");
    verder();
    await page.getByRole("heading", { name: "Je verbinding werkt weer" }).waitFor();
    assert.match(
      (await page.locator(".logboek").textContent())!,
      /vond eerst: Je laptop is met geen enkel netwerk verbonden\./,
    );
    assert.match((await page.locator(".gedaan li").textContent())!, /Dat hielp\./);
    assert.equal(await page.locator(".vraag").count(), 0);
    assert.equal(gedaan.length, 1);
    await foto(page, "opgelost");
  });

  test("ja op een vraag: de app voert de stap uit, meet opnieuw en laat hem terugzetten", async (t) => {
    let keer = 0;
    const { page, gedaan } = await open(t, { meting: () => (keer++ < 2 ? metingen["dns-eigen"]() : gezond()) });
    await page.getByRole("button", { name: "Start de controle" }).click();
    await page.getByRole("heading", { name: "Mag de app een andere DNS-server instellen?" }).waitFor();
    assert.equal(gedaan.length, 1, "alleen het DNS-geheugen is al geleegd");
    assert.match((await page.locator(".gevolgen").textContent())!, /tot je het terugzet/);
    await foto(page, "vraag");
    await page.getByRole("button", { name: "Ja, doe maar" }).click();
    await page.getByRole("heading", { name: "Je verbinding werkt weer" }).waitFor();
    assert.equal(gedaan.length, 2);
    assert.equal(await page.locator(".gedaan li").count(), 2);
    await foto(page, "goed");
    // Terugzetten is ook ingrijpend, dus ook dat is een vraag met de gevolgen erbij.
    await page.getByRole("heading", { name: "Mag de app de DNS-servers terugzetten op automatisch?" }).waitFor();
    await page.getByRole("button", { name: "Ja, doe maar" }).click();
    await page.getByText("Je laptop krijgt de DNS-servers weer van het netwerk.").waitFor();
    assert.equal(gedaan.length, 3);
    assert.equal(await page.locator(".vraag").count(), 0, "daarna valt er niets meer terug te zetten");
  });

  test("nee op een vraag: de app doet de stap niet", async (t) => {
    const { page, gedaan } = await open(t, { meting: metingen["wifi-uit"] });
    await page.getByRole("button", { name: "Start de controle" }).click();
    await page.getByRole("heading", { name: "Mag de app wifi aanzetten?" }).waitFor();
    assert.equal(gedaan.length, 0, "wifi aanzetten is een instelling, dus de app begint er niet uit zichzelf aan");
    await page.getByRole("button", { name: "Nee, niet doen" }).click();
    await page.getByText("Goed, de app doet dit niet.").waitFor();
    assert.equal(await page.getByRole("button", { name: "Ja, doe maar" }).count(), 0);
    assert.equal(gedaan.length, 0);
    // Zelf doen kan nog altijd.
    await page.getByRole("button", { name: "Wifi-instellingen" }).click();
    await page.getByText("De wifi-instellingen zijn open.").waitFor();
    assert.equal(gedaan.length, 1);
  });

  test("meerdere bekende netwerken: de app laat kiezen", async (t) => {
    let keer = 0;
    const { page, gedaan } = await open(t, {
      meting: () => {
        if (keer++ > 0) return gezond();
        const m = metingen["niet-verbonden"]();
        m.bekendInBereik = ["Voorbeeldnetwerk", "Voorbeeld-gast"];
        m.onbeveiligd = ["Voorbeeld-gast"];
        return m;
      },
      breedte: 390,
    });
    await page.getByRole("button", { name: "Start de controle" }).click();
    await page.getByRole("heading", { name: "Met welk netwerk mag de app verbinden?" }).waitFor();
    assert.equal(gedaan.length, 0);
    await page.getByRole("button", { name: "Voorbeeld-gast (open)" }).waitFor();
    await pastInBeeld(page);
    await foto(page, "keuze-smal");
    await page.getByRole("button", { name: "Voorbeeldnetwerk", exact: true }).click();
    await page.getByRole("heading", { name: "Je verbinding werkt weer" }).waitFor();
    assert.equal(gedaan.length, 1);
  });

  test("haperende wifi krijgt een waarschuwing", async (t) => {
    const { page } = await open(t, { meting: metingen["wifi-onstabiel"] });
    await page.getByRole("button", { name: "Start de controle" }).click();
    await page.getByRole("heading", { name: "Je wifi werkt, maar hapert" }).waitFor();
    await foto(page, "hapert");
  });

  test("sneller maken: cijfers, tips, grafiek en vorige meting", async (t) => {
    const { page } = await open(t);
    await page.getByRole("button", { name: "Sneller maken" }).click();
    await page.getByRole("button", { name: "Start de meting" }).click();
    await page.getByRole("heading", { name: "Stap over naar 5 GHz" }).waitFor();
    assert.match((await page.locator(".cijfers").textContent())!, /38/);
    assert.equal(await page.locator(".golf").count(), 7);
    await page.locator(".golf.eigen").first().focus();
    await page.locator(".wijzer:visible").getByText("Voorbeeldnetwerk").waitFor();
    await foto(page, "sneller");
    await page.getByText("Toon als tabel").click();
    assert.equal(await page.locator("tbody tr").count(), 7);
    await page.getByRole("button", { name: "Meet opnieuw" }).click();
    await page.getByText("Vorige keer 38").waitFor();
    await pastInBeeld(page);
  });

  test("sneller maken: de app vraagt het eerst, voert het uit en zegt wat er veranderde", async (t) => {
    let keer = 0;
    const { page, gedaan } = await open(t, {
      meting: () => {
        const m = traag().meting;
        if (keer++ > 0) m.wifi!.band = "5 GHz";
        return m;
      },
    });
    await page.getByRole("button", { name: "Sneller maken" }).click();
    await page.getByRole("button", { name: "Start de meting" }).click();
    await page.getByRole("heading", { name: "Mag de app de wifi opnieuw verbinden?" }).waitFor();
    assert.equal(gedaan.length, 0, "bij Sneller maken doet de app niets uit zichzelf");
    await foto(page, "sneller-vraag");
    await page.getByRole("button", { name: "Ja, doe maar" }).click();
    await page.getByText("Je laptop zit nu op 5 GHz.").waitFor();
    assert.match((await page.locator(".verbeter").textContent())!, /^Dat hielp\. /);
    assert.equal(gedaan.length, 2);
    // Het advies en de cijfers blijven staan.
    assert.match((await page.locator(".cijfers").textContent())!, /38/);
    await foto(page, "sneller-gedaan");
  });

  test("sneller maken zonder verbeterpunten, donker", async (t) => {
    const { page } = await open(t, { snelheden: snel, donker: true });
    await page.getByRole("button", { name: "Sneller maken" }).click();
    await page.getByRole("button", { name: "Start de meting" }).click();
    await page.getByRole("heading", { name: "Hier valt weinig te winnen" }).waitFor();
    await foto(page, "sneller-donker");
  });

  test("geweigerde locatietoegang: uitleg en knop", async (t) => {
    const { page } = await open(t, { snelheden: () => ({ ...traag(), scan: { status: "geweigerd" } }) });
    await page.getByRole("button", { name: "Sneller maken" }).click();
    await page.getByRole("button", { name: "Start de meting" }).click();
    await page.getByRole("button", { name: "Locatie-instellingen" }).waitFor();
  });

  test("een netwerknaam met HTML blijft tekst", async (t) => {
    const { page } = await open(t, {
      snelheden: () => {
        const o = traag();
        if (o.scan.status === "ok") o.scan.netwerken[0]!.ssid = "<img src=x onerror=alert(1)>";
        return o;
      },
    });
    await page.getByRole("button", { name: "Sneller maken" }).click();
    await page.getByRole("button", { name: "Start de meting" }).click();
    await page.locator(".golf").first().waitFor();
    assert.equal(await page.locator("main img").count(), 0);
  });

  test("smal venster: de kabel loopt naar beneden", async (t) => {
    const { page } = await open(t, { meting: metingen["dns-eigen"], breedte: 390 });
    await page.getByRole("button", { name: "Start de controle" }).click();
    await page.getByRole("heading", { name: "Je DNS-server werkt niet" }).waitFor();
    await pastInBeeld(page);
    await foto(page, "smal");
  });
});
