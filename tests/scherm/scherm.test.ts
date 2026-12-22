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
  snelheden?: () => OptimaliseerMeting;
  breedte?: number;
  donker?: boolean;
}
async function open(t: TestContext, { meting = gezond, snelheden = traag, breedte = 1080, donker }: Opties = {}) {
  const gedaan: string[] = [];
  const server = maakServer({
    meet: async (meld) => (meld("windows"), meld("verbinding"), meting()),
    meetSnelheden: async (_, meld) => (meld("download", 12), snelheden()),
    doe: async (o) => void gedaan.push(o.programma),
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

  test("storing: de breuk staat op de juiste schakel en de stappen eronder", async (t) => {
    const { page } = await open(t, { meting: metingen["router-weg"] });
    await page.getByRole("button", { name: "Start de controle" }).click();
    await page.getByRole("heading", { name: "De router antwoordt niet" }).waitFor();
    assert.equal(await page.locator('.kabel li[data-status="stuk"] strong').textContent(), "Router");
    assert.equal(await page.locator('.kabel li[data-status="niet-getest"]').count(), 2);
    assert.ok((await page.locator(".stappen li").count()) >= 2);
    await pastInBeeld(page);
    await foto(page, "storing");
  });

  test("herstelknop: voert de stap uit en controleert daarna opnieuw", async (t) => {
    let keer = 0;
    const { page, gedaan } = await open(t, { meting: () => (keer++ === 0 ? metingen["dns-eigen"]() : gezond()) });
    await page.getByRole("button", { name: "Start de controle" }).click();
    await page.getByRole("button", { name: "DNS-geheugen legen" }).click();
    await page.getByText("Het DNS-geheugen is leeg.").waitFor();
    await page.getByRole("heading", { name: "Je verbinding werkt" }).waitFor({ timeout: 15_000 });
    assert.equal(gedaan.length, 1);
    await foto(page, "goed");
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
