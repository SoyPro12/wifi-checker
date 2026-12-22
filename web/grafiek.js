// @ts-check
// De netwerken in de buurt: per kanaal een golf, zo hoog als het signaal sterk is.
import { el } from "./el.js";

/** @typedef {import("../src/types.ts").Netwerk} Netwerk */

const B = 440;
const H = 210;
const RAND = { links: 34, rechts: 8, boven: 22, onder: 26 };
const STIL = -95;
const LUID = -30;
const BANDEN = /** @type {const} */ ([
  { band: "2,4 GHz", van: -1, tot: 15, labels: [1, 6, 11] },
  { band: "5 GHz", van: 32, tot: 169, labels: [36, 52, 100, 116, 132, 149] },
  { band: "6 GHz", van: -3, tot: 237, labels: [1, 49, 97, 145, 193] },
]);

/** @param {string} soort @param {Record<string, string | number>} eigenschappen @param {string} [tekst] */
function svg(soort, eigenschappen, tekst) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", soort);
  for (const [k, v] of Object.entries(eigenschappen)) e.setAttribute(k, `${v}`);
  if (tekst !== undefined) e.textContent = tekst;
  return e;
}
/** @param {Netwerk} n */
const naam = (n) => n.ssid || (n.eigen ? "Verborgen netwerk van je router" : "Verborgen netwerk");

/** @param {Netwerk[]} netwerken @param {(typeof BANDEN)[number]} b */
function grafiek(netwerken, { band, van, tot, labels }) {
  /** @param {number} k */
  const x = (k) => RAND.links + ((k - van) / (tot - van)) * (B - RAND.links - RAND.rechts);
  /** @param {number} dbm */
  const y = (dbm) => {
    const deel = (Math.min(LUID, Math.max(STIL, dbm)) - STIL) / (LUID - STIL);
    return H - RAND.onder - deel * (H - RAND.onder - RAND.boven);
  };
  const vlak = svg("svg", { viewBox: `0 0 ${B} ${H}`, role: "group", "aria-label": `Netwerken op ${band}` });
  for (const dbm of [-90, -70, -50]) {
    vlak.append(
      svg("line", { class: "as", x1: RAND.links, x2: B - RAND.rechts, y1: y(dbm), y2: y(dbm) }),
      svg("text", { x: RAND.links - 6, y: y(dbm) + 4, "text-anchor": "end" }, `${dbm}`),
    );
  }
  for (const k of labels) vlak.append(svg("text", { x: x(k), y: H - 8, "text-anchor": "middle" }, `${k}`));

  const figuur = el("figure", { class: "grafiek" }, el("figcaption", {}, band), vlak);
  const wijzer = el("div", { class: "wijzer", hidden: true });
  figuur.append(wijzer);
  // Zwakke netwerken eerst, zodat de sterke bovenop liggen. Je eigen netwerk komt als laatste.
  const volgorde = [...netwerken].sort((a, b) => Number(a.eigen) - Number(b.eigen) || a.rssi - b.rssi);
  for (const n of volgorde) {
    // Een kanaal is 20 MHz breed: twee kanaalnummers naar elke kant.
    const [l, m, r, top, grond] = [x(n.kanaal - 2), x(n.kanaal), x(n.kanaal + 2), y(n.rssi), H - RAND.onder];
    const s = (r - l) / 4;
    const golf = svg("path", {
      class: n.eigen ? "golf eigen" : "golf",
      d: `M${l} ${grond}C${l + s / 2} ${top} ${l + s} ${top} ${m} ${top}S${r - s / 2} ${top} ${r} ${grond}`,
      tabindex: 0,
      role: "img",
      "aria-label": `${naam(n)}, kanaal ${n.kanaal}, ${n.rssi} dBm`,
    });
    const toon = () => {
      wijzer.replaceChildren(el("strong", {}, naam(n)), el("br"), `Kanaal ${n.kanaal}, ${n.rssi} dBm`);
      wijzer.hidden = false;
      const schaal = vlak.getBoundingClientRect().width / B;
      const helft = wijzer.offsetWidth / 2;
      wijzer.style.left = `${Math.min(figuur.offsetWidth - helft, Math.max(helft, m * schaal))}px`;
      wijzer.style.top = `${vlak.getBoundingClientRect().top - figuur.getBoundingClientRect().top + top * schaal - 8}px`;
    };
    const verberg = () => (wijzer.hidden = true);
    golf.addEventListener("pointerenter", toon);
    golf.addEventListener("focus", toon);
    golf.addEventListener("pointerleave", verberg);
    golf.addEventListener("blur", verberg);
    vlak.append(golf);
  }
  const eigen = volgorde.findLast((n) => n.eigen && n.ssid);
  if (eigen) {
    const m = x(eigen.kanaal);
    const anker = m < B * 0.25 ? "start" : m > B * 0.75 ? "end" : "middle";
    const label = eigen.ssid.length > 24 ? `${eigen.ssid.slice(0, 23)}…` : eigen.ssid;
    vlak.append(svg("text", { class: "naam", x: m, y: y(eigen.rssi) - 7, "text-anchor": anker }, label));
  }
  return figuur;
}

/** @param {Netwerk[]} netwerken */
export function omgeving(netwerken) {
  const rijen = netwerken.map((n) =>
    el(
      "tr",
      {},
      ...[naam(n), n.band, `${n.kanaal}`, `${n.rssi} dBm`, n.standaard ?? "onbekend"].map((t) => el("td", {}, t)),
    ),
  );
  return el(
    "section",
    {},
    el("h2", {}, "Netwerken in de buurt"),
    el(
      "p",
      { class: "uitleg" },
      "Hoe hoger de golf, hoe sterker het signaal in dBm. Netwerken die elkaar overlappen, delen de ruimte en vertragen elkaar.",
    ),
    el(
      "div",
      { class: "grafieken" },
      ...BANDEN.map((b) => ({ b, van: netwerken.filter((n) => n.band === b.band) }))
        .filter(({ van }) => van.length)
        .map(({ b, van }) => grafiek(van, b)),
    ),
    el(
      "p",
      { class: "legenda" },
      el("span", { class: "eigen" }, "Je eigen router"),
      el("span", {}, "Andere netwerken"),
    ),
    el(
      "details",
      {},
      el("summary", {}, "Toon als tabel"),
      el(
        "div",
        { class: "tabel" },
        el(
          "table",
          {},
          el(
            "thead",
            {},
            el("tr", {}, ...["Netwerk", "Band", "Kanaal", "Signaal", "Standaard"].map((t) => el("th", {}, t))),
          ),
          el("tbody", {}, ...rijen),
        ),
      ),
    ),
  );
}
