// @ts-check
import { el } from "./el.js";
import { omgeving } from "./grafiek.js";

/** @typedef {import("../src/types.ts").PingReeks} PingReeks */
/** @typedef {{ id: string, knop: string, venster: boolean }} Knop */
/** @typedef {{ id: string, naam: string, status: string, detail: string }} Schakel */
/** @typedef {{ id: string, vraag: string, gevolgen: string[], antwoorden: { tekst: string, keuze?: number }[], eerder?: boolean }} Vraag */
/** @typedef {{ id: string, knop: string, tekst: string, effect: "hielp" | "hielp-niet" | "mislukt" | "gedaan" }} Gedaan */
/** @typedef {{ titel: string, status: string, schakels: Schakel[], bezig: string }} Poging */
/** @typedef {{ ronde: number, status: string, titel: string, uitleg: string, stappen: string[], meer: { titel: string, stappen: string[], knoppen: Knop[] }[], schakels: Schakel[], gevonden: string | null, gedaan: Gedaan[], vragen: Vraag[], knoppen: Knop[], opmerkingen: { tekst: string, knoppen: Knop[], vraag: Vraag | null }[] }} Uitkomst */
/** @typedef {{ id: string, winst: "groot" | "klein", titel: string, waarom: string, stappen: string[], vraag: Vraag | null, knoppen: Knop[] }} Tip */
/** @typedef {{ tekst: string, hielp: boolean | null, terug?: Vraag }} Resultaat */
/** @typedef {{ advies: { rem: { titel: string, uitleg: string }, tips: Tip[] }, snelheid: import("../src/types.ts").Snelheid, rust: PingReeks | null, scan: import("../src/types.ts").Scan }} Optimalisatie */

/** @param {string} id */
const vind = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const veld = vind("veld");
const titel = vind("titel");
const uitleg = vind("uitleg");
const beeld = vind("beeld");
const inhoud = vind("inhoud");
const start = /** @type {HTMLButtonElement} */ (vind("start"));
const delen = /** @type {NodeListOf<HTMLButtonElement>} */ (document.querySelectorAll("nav button"));

/** @param {string} status @param {string} kop @param {string} tekst */
function toonKop(status, kop, tekst) {
  veld.dataset.status = status;
  titel.textContent = kop;
  uitleg.textContent = tekst;
}
/** @param {boolean} bezig */
function zetBezig(bezig) {
  for (const knop of document.querySelectorAll("button")) knop.disabled = bezig;
}

const NAMEN = ["Laptop", "Wifi", "Router", "Internet", "Websites"];
const BREUK = "M0 18H12M44 18H36M12 18l5-9M12 18l7 0M12 18l5 9M36 18l-5-8M36 18l-6 1M36 18l-5 8";

/** @param {{ naam: string, status: string, detail: string }[]} schakels @param {boolean} [bezig] */
function kabel(schakels, bezig = false) {
  const lijst = el("ol", { class: bezig ? "kabel bezig" : "kabel" });
  for (const s of schakels) {
    const stekker = el("i", { class: "stekker", "aria-hidden": "true" });
    if (s.status === "stuk") {
      const tekening = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      tekening.setAttribute("viewBox", "0 0 44 36");
      const pad = document.createElementNS("http://www.w3.org/2000/svg", "path");
      pad.setAttribute("d", BREUK);
      pad.setAttribute("stroke", "currentColor");
      pad.setAttribute("stroke-width", "3");
      pad.setAttribute("stroke-linecap", "round");
      tekening.append(pad);
      stekker.append(tekening);
    }
    lijst.append(el("li", { "data-status": s.status }, stekker, el("strong", {}, s.naam), el("span", {}, s.detail)));
  }
  return lijst;
}
/** @param {number} klaar */
const wachtendeKabel = (klaar) =>
  kabel(
    NAMEN.map((naam, i) => ({ naam, status: i < klaar ? "goed" : "wacht", detail: i < klaar ? "" : "Wordt getest" })),
    true,
  );

/** @param {number} ms */
const pauze = (ms) => new Promise((klaar) => setTimeout(klaar, ms));

/** Zolang blijft het venster de app zoeken voor het opgeeft. */
const ZOEK_MS = 15_000;

/**
 * Vraagt de app wat ze op een verzoek antwoordde. Lukt dat niet meteen, dan blijft het venster het even proberen:
 * als het netwerk wisselt of de laptop sliep, breekt Edge ook verzoeken naar deze laptop zelf een ogenblik af.
 * @param {string} verzoek
 * @returns {Promise<{ bekend: boolean, bezig: boolean, regels: any[] }>}
 */
async function zoekApp(verzoek) {
  for (const begin = performance.now(); ; await pauze(500)) {
    try {
      const antwoord = await fetch(`/api/stand?verzoek=${verzoek}`);
      if (antwoord.ok) return await antwoord.json();
    } catch {
      // Nog niet terug.
    }
    if (performance.now() - begin > ZOEK_MS) throw new Error("De app is weg.");
  }
}

/**
 * Stuurt een verzoek en geeft elke regel van het antwoord door. Breekt de verbinding onderweg af, dan haalt het
 * venster bij de app op wat het miste. Kwam het verzoek nooit aan, dan stuurt het venster het opnieuw.
 * @param {string} pad @param {object} gegevens @param {(regel: any) => void} opRegel
 */
async function vraag(pad, gegevens, opRegel) {
  // Aan dit nummer herkent de app het verzoek, zodat ze niets twee keer uitvoert.
  const verzoek = crypto.randomUUID();
  let gelezen = 0;
  /** @param {any} regel */
  const lees = (regel) => {
    gelezen++;
    opRegel(regel);
  };
  for (let poging = 1; ; poging++) {
    try {
      const antwoord = await fetch(pad, { method: "POST", body: JSON.stringify({ ...gegevens, verzoek }) });
      if (!antwoord.ok || !antwoord.body) return opRegel({ fout: (await antwoord.json()).fout });
      let rest = "";
      const lezer = antwoord.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await lezer.read();
        if (done) return;
        const regels = (rest + value).split("\n");
        rest = regels.pop() ?? "";
        for (const regel of regels) lees(JSON.parse(regel));
      }
    } catch (fout) {
      let stand = await zoekApp(verzoek);
      if (!stand.bekend) {
        // De app heeft dit verzoek nooit gekregen.
        if (poging >= 3) throw fout;
        continue;
      }
      // De app is er wel mee bezig of klaar: toon wat er intussen bijkwam.
      for (;;) {
        for (const regel of stand.regels.slice(gelezen)) lees(regel);
        if (!stand.bezig) return;
        await pauze(500);
        stand = await zoekApp(verzoek);
      }
    }
  }
}
const GESTOPT = "Sluit dit venster en start Wifi checker opnieuw met het icoon op je bureaublad of in het startmenu.";
/** @param {() => Promise<void>} werk */
async function meet(werk) {
  zetBezig(true);
  inhoud.replaceChildren();
  try {
    await werk();
  } catch {
    beeld.replaceChildren();
    toonKop("stuk", "De app is gestopt", GESTOPT);
  } finally {
    zetBezig(false);
  }
}
/** @param {string} tekst */
function toonFout(tekst) {
  beeld.replaceChildren();
  toonKop("stuk", "De meting lukte niet", tekst);
}

/**
 * Het nummer van het scherm dat de server het laatst stuurde. Het gaat mee met elke stap, zodat de server een klik
 * op een verouderd scherm kan weigeren.
 */
let ronde = 0;

/** Opent een venster van Windows en geeft terug wat de app daarover meldt. @param {string} id */
async function openVenster(id) {
  let tekst = "";
  await vraag("/api/herstel", { id, ronde }, (r) => (tekst = r.melding ?? r.fout ?? tekst));
  return tekst;
}

/**
 * Knoppen voor wat de gebruiker zelf start. Een venster van Windows opent meteen. Een echte stap voert de app uit,
 * waarna ze opnieuw meet. @param {Knop[]} knoppen @param {HTMLElement} melding
 */
function knoppenrij(knoppen, melding) {
  return el(
    "div",
    { class: "knoppen" },
    ...knoppen.map((k) => {
      const knop = el("button", { type: "button", class: "knop" }, k.knop);
      knop.addEventListener("click", async () => {
        if (!k.venster) return voerUit(k.id);
        zetBezig(true);
        try {
          melding.textContent = await openVenster(k.id);
        } catch {
          melding.textContent = `De app is gestopt. ${GESTOPT}`;
        }
        zetBezig(false);
      });
      return knop;
    }),
  );
}

/** @param {any} r Eén regel van het antwoord op een controle of een herstelstap. */
function opRegel(r) {
  if (r.stap === "verbinding" && !beeld.querySelector(".poging")) beeld.replaceChildren(wachtendeKabel(1));
  if (r.poging) toonPoging(r.poging);
  if (r.uitkomst) toonUitkomst(r.uitkomst);
  if (r.fout) toonFout(r.fout);
}

/** De gebruiker zei ja, of drukte zelf op de knop. @param {string} id @param {number} [keuze] */
const voerUit = (id, keuze) =>
  meet(async () => {
    toonKop("rust", "De app is bezig", "Daarna meet ze opnieuw of het geholpen heeft.");
    await vraag("/api/herstel", { id, keuze, ronde }, opRegel);
  });

/** Wat er gevonden is en wat de app nu doet. @param {Poging} p */
function toonPoging(p) {
  toonKop(p.status, p.titel, `${p.bezig} Daarna meet ze opnieuw.`);
  const lijst = kabel(p.schakels);
  lijst.classList.add("poging");
  beeld.replaceChildren(lijst);
}

const OORDEEL = { hielp: "Dat hielp.", "hielp-niet": "Dat loste het niet op.", mislukt: "", gedaan: "" };

/** @param {Uitkomst} u */
function logboek(u) {
  return el(
    "section",
    { class: "logboek" },
    el("h2", {}, "Dit heeft de app gedaan"),
    ...(u.gevonden ? [el("p", { class: "uitleg" }, `De controle vond eerst: ${u.gevonden}.`)] : []),
    el(
      "ol",
      { class: "gedaan" },
      ...u.gedaan.map((g) =>
        el(
          "li",
          { "data-effect": g.effect },
          g.tekst,
          ...(OORDEEL[g.effect] ? [" ", el("strong", {}, OORDEEL[g.effect])] : []),
        ),
      ),
    ),
  );
}

/**
 * De app stelt een ingrijpende stap voor en wacht op het antwoord.
 * @param {Vraag} v @param {(keuze?: number) => void} opJa @param {() => void} [opNee]
 */
function vraagkaart(v, opJa, opNee = () => {}) {
  const kaart = el("article", { class: "vraag" }, el("h3", {}, v.vraag));
  if (v.eerder) kaart.append(el("p", { class: "uitleg" }, "De app deed dit al een keer. Nog eens kan."));
  if (v.gevolgen.length) kaart.append(el("ul", { class: "gevolgen" }, ...v.gevolgen.map((g) => el("li", {}, g))));
  const nee = el(
    "button",
    { type: "button", class: "knop" },
    v.antwoorden.length > 1 ? "Geen van deze" : "Nee, niet doen",
  );
  nee.addEventListener("click", () => {
    kaart.replaceChildren(el("p", { class: "uitleg" }, "Goed, de app doet dit niet."));
    opNee();
  });
  kaart.append(
    el(
      "div",
      { class: "knoppen" },
      ...v.antwoorden.map((a) => {
        const ja = el("button", { type: "button", class: "knop" }, a.tekst);
        ja.addEventListener("click", () => opJa(a.keuze));
        return ja;
      }),
      nee,
    ),
  );
  return kaart;
}

/** @param {Uitkomst} u */
function toonUitkomst(u) {
  ronde = u.ronde;
  toonKop(u.status, u.titel, u.uitleg);
  beeld.replaceChildren(kabel(u.schakels));
  start.textContent = "Controleer opnieuw";
  const melding = el("p", { class: "melding", role: "status" });
  if (u.gedaan.length) inhoud.append(logboek(u));
  if (u.vragen.length) {
    inhoud.append(
      el(
        "section",
        {},
        el(
          "h2",
          {},
          u.vragen.length > 1
            ? "De app kan nog meer doen, als jij dat wil"
            : "De app kan nog iets doen, als jij dat wil",
        ),
        ...u.vragen.map((v) => vraagkaart(v, (keuze) => voerUit(v.id, keuze))),
      ),
    );
  }
  if (u.stappen.length || u.knoppen.length) {
    inhoud.append(
      el(
        "section",
        // Naast een vraag van de app zijn dit de stille knoppen: de vraag is dan de eerste keuze.
        { class: u.vragen.length ? "naast-vraag" : "" },
        el("h2", {}, "Wat je zelf kunt doen"),
        el("ol", { class: "stappen" }, ...u.stappen.map((s) => el("li", {}, s))),
        knoppenrij(u.knoppen, melding),
      ),
    );
  } else if (u.status !== "stuk") {
    const verder = el("button", { type: "button", class: "knop" }, "Meet de snelheid");
    verder.addEventListener("click", () => kies("sneller", true));
    inhoud.append(
      el(
        "section",
        {},
        el("h2", {}, "Voelt het toch traag?"),
        el("p", { class: "uitleg" }, "Bij 'Sneller maken' meet je de snelheid en zie je wat de verbinding afremt."),
        el("div", { class: "knoppen" }, verder),
      ),
    );
  }
  // Wat er nog kan als de eerste stappen niet helpen. Hier staat geen nummering: het zijn losse mogelijkheden.
  for (const deel of u.meer) {
    inhoud.append(
      el(
        "section",
        { class: "meer" },
        el("h2", {}, deel.titel),
        el("ul", { class: "stappen" }, ...deel.stappen.map((s) => el("li", {}, s))),
        knoppenrij(deel.knoppen, melding),
      ),
    );
  }
  inhoud.append(melding);
  for (const o of u.opmerkingen) {
    const deel = el("section", { class: "opmerking" }, el("p", {}, o.tekst), knoppenrij(o.knoppen, melding));
    // Ook hier start een ingrijpende stap pas na een ja, met de gevolgen erbij.
    const { vraag: v } = o;
    if (v) deel.append(vraagkaart(v, (keuze) => voerUit(v.id, keuze)));
    inhoud.append(deel);
  }
}

const controle = () =>
  meet(async () => {
    toonKop("rust", "Even kijken waar het misgaat", "Dit duurt meestal vijf tot tien seconden.");
    beeld.replaceChildren(wachtendeKabel(0));
    await vraag("/api/controle", {}, opRegel);
  });

/** @param {PingReeks | null} p */
function mediaan(p) {
  const s = [...(p?.ms ?? [])].sort((a, b) => a - b);
  return s.length ? ((s[(s.length - 1) >> 1] ?? 0) + (s[s.length >> 1] ?? 0)) / 2 : null;
}
/** @param {number | null | undefined} n */
const getal = (n) => (n == null ? "–" : n < 10 ? n.toFixed(1).replace(".", ",") : `${Math.round(n)}`);

/** @param {{ naam: string, waarde: string, eenheid: string, extra?: string }[]} rijen */
const cijfers = (rijen) =>
  el(
    "dl",
    { class: "cijfers" },
    ...rijen.map((r) =>
      el(
        "div",
        {},
        el("dt", {}, r.naam),
        el(
          "dd",
          {},
          el("span", { class: "waarde" }, r.waarde),
          ` ${r.eenheid}`,
          el("br"),
          el("small", {}, r.extra ?? "\u00a0"),
        ),
      ),
    ),
  );

const BEWAARD = "vorige-snelheid";
/** @returns {{ down?: number, up?: number }} */
function vorige() {
  try {
    return JSON.parse(localStorage.getItem(BEWAARD) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

/**
 * Een verbetering die de app zelf kan uitvoeren. Het advies blijft staan: de app meet daarna kort opnieuw,
 * zonder snelheidstest, en zegt hier wat er veranderde. @param {Vraag} v
 */
function verbetervraag(v) {
  const plek = el("div", { class: "verbeter" });
  /** @param {string} id */
  const doe = async (id) => {
    zetBezig(true);
    plek.replaceChildren(el("p", { class: "melding", role: "status" }, "De app is bezig…"));
    /** @type {Uitkomst | undefined} */
    let storing;
    try {
      await vraag("/api/herstel", { id, ronde }, (r) => {
        if (r.poging)
          plek.replaceChildren(
            el("p", { class: "melding", role: "status" }, `${r.poging.bezig} Daarna meet ze opnieuw.`),
          );
        if (r.resultaat) toonResultaat(r.resultaat);
        if (r.fout) plek.replaceChildren(el("p", { class: "melding", role: "status" }, r.fout));
        if (r.uitkomst) storing = r.uitkomst;
      });
    } catch {
      plek.replaceChildren(el("p", { class: "melding", role: "status" }, `De app is gestopt. ${GESTOPT}`));
    }
    zetBezig(false);
    // De stap liet de verbinding stuk achter. Dan gaat het scherm naar de controle, met de storing en wat de app deed.
    if (storing) {
      kies("controle");
      toonUitkomst(storing);
    }
  };
  /** @param {Resultaat} r */
  const toonResultaat = (r) => {
    const tekst = el("p", { class: "melding", role: "status" }, r.tekst);
    if (r.hielp !== null) tekst.prepend(el("strong", {}, r.hielp ? "Dat hielp. " : "Dat hielp niet. "));
    plek.replaceChildren(tekst);
    const { terug } = r;
    if (terug) plek.append(vraagkaart(terug, () => doe(terug.id)));
  };
  plek.append(vraagkaart(v, () => doe(v.id)));
  return plek;
}

/** @param {Optimalisatie & { ronde: number }} r */
function toonAdvies({ advies, snelheid, rust, scan, ronde: nieuw }) {
  ronde = nieuw;
  toonKop("rust", advies.rem.titel, advies.rem.uitleg);
  start.textContent = "Meet opnieuw";
  const toen = vorige();
  /** @param {number | undefined} n */
  const vorigeKeer = (n) => (n === undefined ? "" : `Vorige keer ${getal(n)}`);
  const vol = [mediaan(snelheid.belastDownload), mediaan(snelheid.belastUpload)].filter((ms) => ms !== null);
  beeld.replaceChildren(
    cijfers([
      { naam: "Download", waarde: getal(snelheid.downloadMbps), eenheid: "Mbps", extra: vorigeKeer(toen.down) },
      { naam: "Upload", waarde: getal(snelheid.uploadMbps), eenheid: "Mbps", extra: vorigeKeer(toen.up) },
      {
        naam: "Reactietijd",
        waarde: getal(mediaan(rust)),
        eenheid: "ms",
        extra: vol.length ? `${getal(Math.max(...vol))} ms als de lijn vol zit` : "",
      },
    ]),
  );
  if (snelheid.downloadMbps !== null && snelheid.uploadMbps !== null) {
    localStorage.setItem(BEWAARD, JSON.stringify({ down: snelheid.downloadMbps, up: snelheid.uploadMbps }));
  }

  const melding = el("p", { class: "melding", role: "status" });
  inhoud.append(
    el(
      "section",
      {},
      el("h2", {}, advies.tips.length ? "Wat je kunt verbeteren" : "Hier valt weinig te winnen"),
      ...(advies.tips.length
        ? advies.tips.map((t) =>
            el(
              "article",
              { class: "tip" },
              el("h3", {}, t.titel),
              el("p", { class: "winst" }, t.winst === "groot" ? "Kan veel schelen" : "Kleine verbetering"),
              el("p", { class: "waarom" }, t.waarom),
              el("ol", { class: "stappen" }, ...t.stappen.map((s) => el("li", {}, s))),
              ...(t.vraag ? [verbetervraag(t.vraag)] : []),
              ...(t.knoppen.length ? [knoppenrij(t.knoppen, melding)] : []),
            ),
          )
        : [
            el(
              "p",
              { class: "uitleg" },
              "De metingen tonen geen zwakke plek. Merk je later iets, meet dan op dat moment opnieuw.",
            ),
          ]),
      melding,
    ),
  );
  if (scan.status === "ok" && scan.netwerken.length) {
    inhoud.append(omgeving(scan.netwerken));
  } else {
    const reden =
      scan.status === "geweigerd"
        ? "Windows laat deze app geen netwerken in de buurt zoeken. Zet locatie aan voor bureaublad-apps en meet opnieuw. Dan krijg je ook advies over kanalen."
        : "Er zijn geen netwerken in de buurt gevonden, dus er is geen advies over kanalen.";
    const knop =
      scan.status === "geweigerd" ? [{ id: "open-locatie", knop: "Locatie-instellingen", venster: true }] : [];
    inhoud.append(el("section", { class: "opmerking" }, el("p", {}, reden), knoppenrij(knop, melding)));
  }
}

const STAPPEN = /** @type {Record<string, string>} */ ({
  windows: "Eerst kijken of alles werkt",
  verbinding: "Eerst kijken of alles werkt",
  omgeving: "Netwerken in de buurt zoeken",
  download: "Downloadsnelheid meten",
  upload: "Uploadsnelheid meten",
});

const sneller = (ookMetDatalimiet = false) =>
  meet(async () => {
    /** @type {Record<string, number | undefined>} */
    const nu = {};
    const teken = () =>
      beeld.replaceChildren(
        cijfers([
          { naam: "Download", waarde: getal(nu.download), eenheid: "Mbps" },
          { naam: "Upload", waarde: getal(nu.upload), eenheid: "Mbps" },
          { naam: "Reactietijd", waarde: "–", eenheid: "ms" },
        ]),
      );
    teken();
    await vraag("/api/sneller", { ookMetDatalimiet }, (r) => {
      if (r.stap) {
        if (r.mbps !== undefined) nu[r.stap] = r.mbps;
        const kop = STAPPEN[r.stap] ?? "";
        if (titel.textContent !== kop) toonKop("rust", kop, "De hele meting duurt ongeveer twintig seconden.");
        teken();
      }
      if (r.advies) toonAdvies(r);
      if (r.uitkomst) toonUitkomst(r.uitkomst);
      if (r.fout) toonFout(r.fout);
      if (r.datalimiet) {
        beeld.replaceChildren();
        toonKop(
          "let-op",
          "Deze verbinding heeft een datalimiet",
          "De snelheidstest gebruikt hoogstens 500 MB. Op een hotspot van je telefoon kan dat geld kosten.",
        );
        const toch = el("button", { type: "button", class: "knop" }, "Toch meten");
        toch.addEventListener("click", () => sneller(true));
        inhoud.append(el("div", { class: "knoppen" }, toch));
      }
    });
  });

let deel = "controle";
/** @param {string} welk @param {boolean} [meteen] */
function kies(welk, meteen = false) {
  deel = welk;
  for (const knop of delen) {
    if (knop.dataset.deel === welk) knop.setAttribute("aria-current", "page");
    else knop.removeAttribute("aria-current");
  }
  inhoud.replaceChildren();
  if (welk === "controle") {
    toonKop(
      "rust",
      "Werkt je wifi niet?",
      "De controle volgt de weg van je laptop tot aan de websites en wijst aan waar het stukgaat. Ze werkt ook zonder internet.",
    );
    beeld.replaceChildren(kabel(NAMEN.map((naam) => ({ naam, status: "niet-getest", detail: "" }))));
    start.textContent = "Start de controle";
    if (meteen) controle();
  } else {
    toonKop(
      "rust",
      "Haal meer uit je wifi",
      "Meet je snelheid en krijg advies dat past bij jouw verbinding. Hiervoor heb je internet nodig.",
    );
    beeld.replaceChildren();
    start.textContent = "Start de meting";
    inhoud.append(
      el(
        "p",
        { class: "uitleg" },
        "De snelheidstest loopt via Cloudflare en gebruikt hoogstens 500 MB. Cloudflare ziet daarbij je IP-adres. De namen van netwerken blijven op je laptop.",
      ),
    );
    if (meteen) sneller();
  }
}
for (const knop of delen) knop.addEventListener("click", () => kies(knop.dataset.deel ?? "controle"));
start.addEventListener("click", () => (deel === "controle" ? controle() : sneller()));
kies("controle");

// Deze verbinding blijft open zolang het venster open is, zodat de app weet dat ze nodig is. Valt ze weg, bijvoorbeeld
// omdat het netwerk wisselt, dan legt het venster ze opnieuw. Vindt het de app een tijd niet meer, dan zegt het dat.
(async () => {
  let gestopt = false;
  for (let gemist = 0; ;) {
    try {
      const antwoord = await fetch("/api/leven");
      gemist = 0;
      if (gestopt) {
        // De app is terug, bijvoorbeeld omdat ze opnieuw gestart is. Het oude scherm klopt dan niet meer.
        gestopt = false;
        zetBezig(false);
        kies(deel);
      }
      await antwoord.body?.getReader().read();
    } catch {
      gemist++;
    }
    // Midden in een meting zegt de meting het zelf.
    if (gemist === 20 && !start.disabled) {
      gestopt = true;
      beeld.replaceChildren();
      inhoud.replaceChildren();
      toonKop("stuk", "De app is gestopt", GESTOPT);
      zetBezig(true);
    }
    await pauze(1000);
  }
})();
// Sluit of herlaadt het venster, dan neemt het afscheid. Zo weet de app dat ze mag stoppen en niet hoeft te wachten.
addEventListener("pagehide", () => navigator.sendBeacon("/api/dicht"));
