import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnose } from "../src/diagnose.ts";
import { HERSTEL } from "../src/herstel.ts";
import { hielp, maakPlan, vraagVoor, wijze } from "../src/plan.ts";
import type { HerstelId } from "../src/types.ts";
import { gezond, metingen } from "../src/voorbeelden.ts";

const planVoor = (naam: keyof typeof metingen, pasAan: (m: ReturnType<typeof gezond>) => void = () => {}) => {
  const m = metingen[naam]();
  pasAan(m);
  return { m, plan: maakPlan(diagnose(m), m) };
};
const ids = (vragen: { id: HerstelId }[]) => vragen.map((v) => v.id);

test("wat beheerdersrechten vraagt of een instelling verandert, gaat nooit vanzelf", () => {
  for (const [naam, maak] of Object.entries(metingen)) {
    for (const id of maakPlan(diagnose(maak()), maak()).vanzelf) {
      const stap = HERSTEL[id];
      assert.ok(!stap.beheerder && !stap.blijvend && !stap.venster, `${naam}: ${id} mag niet vanzelf`);
    }
  }
});

test("elke aangeboden stap komt precies één keer in het plan", () => {
  for (const [naam, maak] of Object.entries(metingen)) {
    const u = diagnose(maak());
    const plan = maakPlan(u, maak());
    const alle = [...plan.vanzelf, ...ids(plan.vragen), ...plan.zelf, ...plan.opnieuw];
    assert.deepEqual([...alle].sort(), [...u.herstel].sort(), naam);
  }
});

test("vensters van Windows opent de app niet vanzelf", () => {
  const { plan } = planVoor("aanmeldpagina");
  assert.deepEqual(plan, { vanzelf: [], vragen: [], zelf: ["open-aanmeldpagina"], opnieuw: [] });
});

test("het DNS-geheugen legen gaat vanzelf, een andere DNS-server instellen vraagt de app", () => {
  const { plan } = planVoor("dns-eigen");
  assert.deepEqual(plan.vanzelf, ["dns-legen"]);
  assert.deepEqual(ids(plan.vragen), ["dns-openbaar"]);
  assert.deepEqual(plan.zelf, ["open-dns"]);
  const vraag = plan.vragen[0]!;
  assert.match(vraag.vraag, /Mag de app/);
  assert.ok(
    vraag.gevolgen.some((g) => /terugzet/.test(g)),
    "zegt dat het blijft tot je het terugzet",
  );
  assert.ok(
    vraag.gevolgen.some((g) => /beheerdersrechten/.test(g)),
    "kondigt het venster van Windows aan",
  );
  assert.deepEqual(vraag.antwoorden, [{ tekst: "Ja, doe maar" }]);
});

test("opnieuw verbinden gaat vanzelf als er niets meer door de verbinding komt", () => {
  for (const naam of ["geen-ip", "router-weg"] as const) {
    const { plan } = planVoor(naam);
    assert.deepEqual(plan.vanzelf, ["opnieuw-verbinden"], naam);
    assert.deepEqual(ids(plan.vragen), ["adapter-herstarten"], naam);
  }
});

test("opnieuw verbinden vraagt de app als de verbinding nog verkeer kan doorlaten", () => {
  for (const naam of ["wifi-onstabiel", "geen-router"] as const) {
    const { plan } = planVoor(naam);
    assert.deepEqual(plan.vanzelf, [], naam);
    assert.equal(plan.vragen[0]?.id, "opnieuw-verbinden", naam);
    assert.ok(
      plan.vragen[0]!.gevolgen.some((g) => /valt .* weg/.test(g)),
      naam,
    );
  }
});

test("één bekend, beveiligd netwerk: de app verbindt vanzelf", () => {
  assert.deepEqual(planVoor("niet-verbonden").plan.vanzelf, ["bekend-netwerk"]);
});

test("een open netwerk: de app vraagt het eerst", () => {
  const { plan } = planVoor("niet-verbonden", (m) => (m.onbeveiligd = ["Voorbeeldnetwerk"]));
  assert.deepEqual(plan.vanzelf, []);
  assert.match(plan.vragen[0]!.vraag, /verbinden met Voorbeeldnetwerk/);
  assert.ok(plan.vragen[0]!.gevolgen.some((g) => /geen wachtwoord/.test(g)));
});

test("meerdere bekende netwerken: de app laat kiezen", () => {
  const { plan } = planVoor("niet-verbonden", (m) => {
    m.bekendInBereik = ["Voorbeeldnetwerk", "Voorbeeld-gast"];
    m.onbeveiligd = ["Voorbeeld-gast"];
  });
  assert.deepEqual(plan.vanzelf, []);
  assert.deepEqual(plan.vragen[0]!.antwoorden, [
    { tekst: "Voorbeeldnetwerk", keuze: 0 },
    { tekst: "Voorbeeld-gast (open)", keuze: 1 },
  ]);
});

test("wifi aanzetten en de proxy uitzetten zijn instellingen, dus een vraag", () => {
  assert.deepEqual(ids(planVoor("wifi-uit").plan.vragen), ["wifi-aanzetten"]);
  assert.deepEqual(planVoor("wifi-uit").plan.vanzelf, []);
  const proxy = planVoor("proxy").plan;
  assert.deepEqual(ids(proxy.vragen), ["proxy-uitzetten"]);
  assert.ok(proxy.vragen[0]!.gevolgen.some((g) => /werk of school/.test(g)));
});

test("een geblokkeerde wifi kan de app niet aanzetten, dus dat biedt ze niet aan", () => {
  const { plan } = planVoor("wifi-uit", (m) => (m.windows.radio = "geblokkeerd"));
  assert.deepEqual(plan.vragen, []);
  assert.deepEqual(plan.zelf, ["open-vliegtuigstand", "open-wifi"]);
});

test("een stap die al geprobeerd is, wordt een knop om het nog eens te proberen", () => {
  const m = metingen["router-weg"]();
  const plan = maakPlan(diagnose(m), m, new Set<HerstelId>(["opnieuw-verbinden", "adapter-herstarten"]));
  assert.deepEqual(plan.vanzelf, []);
  assert.deepEqual(plan.vragen, []);
  assert.deepEqual(plan.opnieuw, ["opnieuw-verbinden", "adapter-herstarten"]);
});

test("zonder gegevens voor een stap staat hij niet in het plan", () => {
  const { plan } = planVoor("geen-ip", (m) => (m.windows.profiel = null));
  assert.deepEqual(plan.vanzelf, []);
  assert.deepEqual(ids(plan.vragen), ["adapter-herstarten"]);
});

test("wijze: dezelfde stap is veilig of ingrijpend naargelang er nog verkeer is", () => {
  const m = gezond();
  assert.equal(wijze("opnieuw-verbinden", m, true), "vanzelf");
  assert.equal(wijze("opnieuw-verbinden", m, false), "vragen");
  assert.equal(wijze("adapter-herstarten", m, true), "vragen", "beheerdersrechten blijven een vraag");
  assert.equal(wijze("open-wifi", m, true), "zelf");
});

test("elke stap die geen venster is, heeft een vraag en een melding voor onderweg", () => {
  for (const [id, stap] of Object.entries(HERSTEL)) {
    if (stap.venster) continue;
    assert.ok(stap.bezig, `${id}: geen tekst voor onderweg`);
    assert.ok(vraagVoor(id as HerstelId, gezond()).vraag.endsWith("?"), id);
  }
});

test("een stap hielp als de breuk verder in de keten zit of weg is", () => {
  const u = (naam: keyof typeof metingen) => diagnose(metingen[naam]());
  assert.ok(hielp(u("niet-verbonden"), u("alles-goed")));
  assert.ok(hielp(u("geen-ip"), u("internet-weg")), "de router werkt nu, de storing zit verder");
  assert.ok(hielp(u("dns-eigen"), u("wifi-onstabiel")), "van stuk naar haperend");
  assert.ok(hielp(u("wifi-onstabiel"), u("alles-goed")));
  assert.ok(!hielp(u("router-weg"), u("router-weg")));
  assert.ok(!hielp(u("router-weg"), u("niet-verbonden")), "nu is het erger");
  assert.ok(!hielp(u("alles-goed"), u("alles-goed")));
});
