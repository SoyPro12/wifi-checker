// @ts-check
import { el } from "./el.js";
import { omgeving } from "./grafiek.js";

/** @typedef {import("../src/types.ts").PingReeks} PingReeks */
/** @typedef {{ id: string, knop: string, beheerder: boolean }} Knop */
/** @typedef {{ id: string, naam: string, status: string, detail: string }} Schakel */
/** @typedef {{ status: string, titel: string, uitleg: string, stappen: string[], herstel: Knop[], schakels: Schakel[], opmerkingen: { tekst: string, herstel: Knop[] }[] }} Uitkomst */
/** @typedef {{ id: string, winst: "groot" | "klein", titel: string, waarom: string, stappen: string[], herstel: Knop[] }} Tip */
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

/**
 * Stuurt een verzoek en geeft elke regel van het antwoord door.
 * @param {string} pad @param {object} gegevens @param {(regel: any) => void} opRegel
 */
async function vraag(pad, gegevens, opRegel) {
  const antwoord = await fetch(pad, { method: "POST", body: JSON.stringify(gegevens) });
  if (!antwoord.ok || !antwoord.body) return opRegel({ fout: (await antwoord.json()).fout });
  let rest = "";
  const lezer = antwoord.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { done, value } = await lezer.read();
    if (done) break;
    const regels = (rest + value).split("\n");
    rest = regels.pop() ?? "";
    for (const regel of regels) opRegel(JSON.parse(regel));
  }
}
/** @param {() => Promise<void>} werk */
async function meet(werk) {
  zetBezig(true);
  inhoud.replaceChildren();
  try {
    await werk();
  } catch {
    beeld.replaceChildren();
    toonKop("stuk", "De app antwoordt niet", "Sluit dit venster en start Wifi checker opnieuw.");
  } finally {
    zetBezig(false);
  }
}
/** @param {string} tekst */
function toonFout(tekst) {
  beeld.replaceChildren();
  toonKop("stuk", "De meting lukte niet", tekst);
}

/** @param {Knop[]} knoppen @param {HTMLElement} melding */
function herstelknoppen(knoppen, melding) {
  return el(
    "div",
    { class: "knoppen" },
    ...knoppen.map((k) => {
      const knop = el("button", { type: "button", class: "knop" }, k.knop);
      if (k.beheerder) knop.append(el("small", {}, "Windows vraagt toestemming"));
      knop.addEventListener("click", async () => {
        zetBezig(true);
        melding.textContent = `${k.knop}: bezig…`;
        let opnieuw = false;
        try {
          const antwoord = await fetch("/api/herstel", { method: "POST", body: JSON.stringify({ id: k.id }) });
          const r = await antwoord.json();
          melding.textContent = r.tekst ?? r.fout;
          opnieuw = r.opnieuwMeten === true;
          if (opnieuw) {
            melding.textContent += " De controle start zo opnieuw.";
            await new Promise((klaar) => setTimeout(klaar, 4000));
          }
        } catch {
          melding.textContent = "De app antwoordt niet. Start Wifi checker opnieuw.";
        }
        zetBezig(false);
        if (opnieuw) kies("controle", true);
      });
      return knop;
    }),
  );
}

/** @param {Uitkomst} u */
function toonUitkomst(u) {
  toonKop(u.status, u.titel, u.uitleg);
  beeld.replaceChildren(kabel(u.schakels));
  start.textContent = "Controleer opnieuw";
  const melding = el("p", { class: "melding", role: "status" });
  if (u.stappen.length) {
    inhoud.append(
      el(
        "section",
        {},
        el("h2", {}, "Wat je kunt doen"),
        el("ol", { class: "stappen" }, ...u.stappen.map((s) => el("li", {}, s))),
        herstelknoppen(u.herstel, melding),
      ),
    );
  } else {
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
  inhoud.append(melding);
  for (const o of u.opmerkingen) {
    inhoud.append(el("section", { class: "opmerking" }, el("p", {}, o.tekst), herstelknoppen(o.herstel, melding)));
  }
}

const controle = () =>
  meet(async () => {
    toonKop("rust", "Even kijken waar het misgaat", "Dit duurt meestal vijf tot tien seconden.");
    beeld.replaceChildren(wachtendeKabel(0));
    await vraag("/api/controle", {}, (r) => {
      if (r.stap === "verbinding") beeld.replaceChildren(wachtendeKabel(1));
      if (r.uitkomst) toonUitkomst(r.uitkomst);
      if (r.fout) toonFout(r.fout);
    });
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

/** @param {Optimalisatie} r */
function toonAdvies({ advies, snelheid, rust, scan }) {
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
              ...(t.herstel.length ? [herstelknoppen(t.herstel, melding)] : []),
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
      scan.status === "geweigerd" ? [{ id: "open-locatie", knop: "Locatie-instellingen", beheerder: false }] : [];
    inhoud.append(el("section", { class: "opmerking" }, el("p", {}, reden), herstelknoppen(knop, melding)));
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

// Deze verbinding blijft open. Sluit je het venster, dan weet de app dat ze mag stoppen.
fetch("/api/leven").catch(() => {});
