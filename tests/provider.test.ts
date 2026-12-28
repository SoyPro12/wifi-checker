import assert from "node:assert/strict";
import { test } from "node:test";
import { herkenProvider } from "../src/provider.ts";

test("een netwerknaam die met de merknaam begint, wijst de provider aan", () => {
  assert.deepEqual(herkenProvider("Proximus-Voorbeeld"), { naam: "Proximus", telefoon: "0800 22 800" });
  assert.equal(herkenProvider("telenet-voorbeeld")?.naam, "Telenet");
  assert.equal(herkenProvider(" Orange-Voorbeeld")?.naam, "Orange");
  assert.equal(herkenProvider("Scarlet Voorbeeld")?.naam, "Scarlet");
  assert.equal(herkenProvider("VOO-Voorbeeld")?.naam, "VOO");
});

test("een eigen naam of een naam waar het merk toevallig in zit, herkent de app niet", () => {
  for (const naam of ["Voorbeeldnetwerk", "Thuis bij Proximus", "Voorbeeld", "voorraadkast", "", null, undefined])
    assert.equal(herkenProvider(naam), null, String(naam));
});

test("elk nummer is een Belgisch telefoonnummer in leesbare groepjes", () => {
  for (const naam of ["Proximus", "Telenet", "Orange", "Scarlet", "VOO"].map((merk) => `${merk}-Voorbeeld`))
    assert.match(herkenProvider(naam)!.telefoon, /^0\d{1,3}( \d{2,3}){2,3}$/);
});
