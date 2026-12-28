import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { maakWachter, NA_SLUITEN, NA_WEGVALLEN, OP_KOMST } from "../src/wachter.ts";

/** Een wachter met een nagebootste klok. `venster` zegt of het venster nog op het scherm staat. */
function opzet(t: TestContext, venster = { staatEr: true, bezig: false }) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let gestopt = 0;
  let gekeken = 0;
  const wachter = maakWachter({
    isBezig: () => venster.bezig,
    vensterStaatEr: async () => (gekeken++, venster.staatEr),
    stop: () => void gestopt++,
  });
  /** Laat de tijd lopen en geeft beloften de kans om af te lopen. */
  const verder = async (ms: number) => {
    t.mock.timers.tick(ms);
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return { ...wachter, venster, verder, gestopt: () => gestopt, gekeken: () => gekeken };
}

test("het venster sluit met een afscheid: de app stopt kort daarna, zonder te kijken", async (t) => {
  const w = opzet(t);
  w.opVensters(1);
  w.opVensters(1, "gesloten");
  w.opVensters(0);
  await w.verder(NA_SLUITEN - 1);
  assert.equal(w.gestopt(), 0);
  await w.verder(1);
  assert.equal(w.gestopt(), 1);
  assert.equal(w.gekeken(), 0);
});

test("het afscheid komt na het wegvallen van de verbinding: ook dan stopt de app kort daarna", async (t) => {
  const w = opzet(t);
  w.opVensters(1);
  w.opVensters(0);
  w.opVensters(0, "gesloten");
  await w.verder(NA_SLUITEN);
  assert.equal(w.gestopt(), 1);
});

test("herladen: het venster neemt afscheid en meldt zich weer, de app blijft", async (t) => {
  const w = opzet(t);
  w.opVensters(1);
  w.opVensters(0, "gesloten");
  w.opVensters(1);
  await w.verder(NA_WEGVALLEN * 3);
  assert.equal(w.gestopt(), 0);
});

test("de verbinding valt weg zonder afscheid en het venster staat er nog: de app blijft draaien", async (t) => {
  const w = opzet(t);
  w.opVensters(1);
  w.opVensters(0);
  await w.verder(NA_SLUITEN * 10);
  assert.equal(w.gestopt(), 0, "niet na vijf seconden, zoals vroeger");
  // Drie keer tien minuten: telkens kijkt de app of het venster er nog staat.
  for (let keer = 1; keer <= 3; keer++) {
    await w.verder(keer === 1 ? NA_WEGVALLEN - NA_SLUITEN * 10 : NA_WEGVALLEN);
    assert.equal(w.gekeken(), keer);
    assert.equal(w.gestopt(), 0);
  }
  // Het venster is intussen weg, bijvoorbeeld omdat Edge gesloten is.
  w.venster.staatEr = false;
  await w.verder(NA_WEGVALLEN);
  assert.equal(w.gestopt(), 1);
});

test("het venster meldt zich opnieuw na het wegvallen: de klok stopt", async (t) => {
  const w = opzet(t, { staatEr: false, bezig: false });
  w.opVensters(1);
  w.opVensters(0);
  await w.verder(NA_WEGVALLEN - 1000);
  w.opVensters(1);
  await w.verder(NA_WEGVALLEN * 2);
  assert.equal(w.gestopt(), 0);
  assert.equal(w.gekeken(), 0);
});

test("na het slapen krijgt het venster eerst de tijd om terug te komen", async (t) => {
  const w = opzet(t, { staatEr: false, bezig: false });
  w.opVensters(1);
  w.opVensters(0);
  // De laptop sliep een uur: de klok loopt af, maar veel later dan gepland.
  t.mock.timers.setTime(Date.now() + 3_600_000);
  await w.verder(NA_WEGVALLEN);
  assert.equal(w.gestopt(), 0, "niet meteen bij het wakker worden");
  w.opVensters(1);
  await w.verder(NA_WEGVALLEN * 2);
  assert.equal(w.gestopt(), 0);
});

test("midden in een herstelstap stopt de app niet", async (t) => {
  const w = opzet(t, { staatEr: false, bezig: true });
  w.opVensters(1);
  w.opVensters(0, "gesloten");
  await w.verder(NA_SLUITEN + 10_000);
  assert.equal(w.gestopt(), 0);
  w.venster.bezig = false;
  await w.verder(2000);
  assert.equal(w.gestopt(), 1);
});

test("begint er een stap terwijl de app naar het venster kijkt, dan stopt ze niet", async (t) => {
  const w = opzet(t, { staatEr: false, bezig: false });
  w.opVensters(1);
  w.opVensters(0);
  // Het kijken zelf duurt even. Intussen start het venster, dat net terug is, een herstelstap.
  t.mock.timers.tick(NA_WEGVALLEN);
  w.venster.bezig = true;
  await w.verder(0);
  assert.equal(w.gekeken(), 1);
  assert.equal(w.gestopt(), 0);
  w.venster.bezig = false;
  await w.verder(2000);
  assert.equal(w.gekeken(), 2, "daarna kijkt ze opnieuw");
  assert.equal(w.gestopt(), 1);
});

test("komt er nooit een venster, dan stopt de app na een minuut", async (t) => {
  const w = opzet(t);
  w.start();
  await w.verder(OP_KOMST);
  assert.equal(w.gestopt(), 1);
});

test("een tweede start meldt een venster aan: dat krijgt een minuut om te komen", async (t) => {
  const w = opzet(t);
  w.opVensters(1);
  w.opVensters(0, "gesloten");
  w.opVensters(0, "onderweg");
  await w.verder(NA_SLUITEN * 2);
  assert.equal(w.gestopt(), 0);
  await w.verder(OP_KOMST);
  assert.equal(w.gestopt(), 1);
});
