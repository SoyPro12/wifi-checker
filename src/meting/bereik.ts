// Test stap voor stap of internet bereikbaar is. Elke test heeft een tijdslimiet, zodat de controle ook offline snel klaar is.
import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { mediaan } from "../diagnose.ts";
import type { Bereik } from "../types.ts";

export interface Doelen {
  ip: { adres: string; poort: number }[];
  dnsOpenbaar: string[];
  dnsNaam: string;
  /** Namen die zelden in het DNS-geheugen van Windows zitten. */
  zeldzameNamen: string[];
  http: string;
  httpTekst: string;
  https: string[];
}

export const INTERNET: Doelen = {
  ip: [
    { adres: "1.1.1.1", poort: 443 },
    { adres: "8.8.8.8", poort: 443 },
    { adres: "2606:4700:4700::1111", poort: 443 },
  ],
  dnsOpenbaar: ["1.1.1.1", "8.8.8.8"],
  dnsNaam: "www.msftconnecttest.com",
  zeldzameNamen: ["www.iana.org", "www.icann.org", "www.ietf.org", "www.example.net"],
  http: "http://www.msftconnecttest.com/connecttest.txt",
  httpTekst: "Microsoft Connect Test",
  https: ["https://www.cloudflare.com/cdn-cgi/trace", "https://www.microsoft.com/"],
};

const LIMIET = 4000;

export function tcp(adres: string, poort: number, limiet = LIMIET): Promise<number | null> {
  return new Promise((klaar) => {
    const start = performance.now();
    const socket = net.connect({ host: adres, port: poort });
    const einde = (ms: number | null) => {
      socket.destroy();
      klaar(ms);
    };
    socket.setTimeout(limiet, () => einde(null));
    socket.once("connect", () => einde(performance.now() - start));
    socket.once("error", () => einde(null));
  });
}

/**
 * Leeft dit toestel? Een verbinding die lukt bewijst het, een verbinding die geweigerd wordt ook: dan antwoordde
 * het toestel zelf. Alleen stilte op elke poort telt als nee. Bedoeld voor de router, die ping soms negeert.
 * `open` zijn de poorten waarop echt iets luistert.
 */
export async function tast(
  adres: string,
  poorten = [53, 80, 443],
  limiet = 1500,
): Promise<{ leeft: boolean; open: number[] }> {
  const poging = (poort: number) =>
    new Promise<"open" | "geweigerd" | "stil">((klaar) => {
      const socket = net.connect({ host: adres, port: poort });
      const einde = (uitkomst: "open" | "geweigerd" | "stil") => {
        socket.destroy();
        klaar(uitkomst);
      };
      socket.setTimeout(limiet, () => einde("stil"));
      socket.once("connect", () => einde("open"));
      socket.once("error", (fout: NodeJS.ErrnoException) => einde(fout.code === "ECONNREFUSED" ? "geweigerd" : "stil"));
    });
  const antwoorden = await Promise.all(poorten.map(poging));
  return {
    leeft: antwoorden.some((a) => a !== "stil"),
    open: poorten.filter((_, i) => antwoorden[i] === "open"),
  };
}
export const leeft = (adres: string, poorten?: number[], limiet?: number): Promise<boolean> =>
  tast(adres, poorten, limiet).then((r) => r.leeft);

/** Vraagt de naam rechtstreeks aan deze servers, dus zonder het DNS-geheugen van Windows. */
export async function dnsVia(servers: string[], naam: string): Promise<number | null> {
  const pogingen = servers.map(async (server) => {
    const resolver = new dns.Resolver({ timeout: 2000, tries: 1 });
    resolver.setServers([server]);
    const start = performance.now();
    await resolver.resolve4(naam);
    return performance.now() - start;
  });
  return Promise.any(pogingen).catch(() => null);
}

/** De middelste van drie metingen, want de eerste vraag duurt vaak langer. */
export async function dnsTijd(servers: string[], naam: string): Promise<number | null> {
  const eerste = await dnsVia(servers, naam);
  if (eerste === null) return null;
  const rest = [await dnsVia(servers, naam), await dnsVia(servers, naam)];
  return mediaan([eerste, ...rest.filter((ms) => ms !== null)]);
}

async function dnsSysteem(servers: string[], d: Doelen): Promise<{ ok: boolean; ms: number | null }> {
  const ms = await dnsTijd(servers, d.dnsNaam);
  if (ms !== null) return { ok: true, ms };
  // Rechtstreeks lukte niet. Windows kan nog een andere weg hebben, zoals versleutelde DNS of een vpn.
  const naam = d.zeldzameNamen[Math.floor(Math.random() * d.zeldzameNamen.length)];
  if (!naam) return { ok: false, ms: null };
  const start = performance.now();
  const ok = await metLimiet(dns.lookup(naam).then(() => true));
  return { ok: ok ?? false, ms: ok ? performance.now() - start : null };
}

const metLimiet = <T>(belofte: Promise<T>): Promise<T | null> => {
  let klok: NodeJS.Timeout;
  const limiet = new Promise<null>((r) => (klok = setTimeout(r, LIMIET, null)));
  return Promise.race([belofte.catch(() => null), limiet]).finally(() => clearTimeout(klok));
};

function vraagHttp(d: Doelen): Promise<{ uitkomst: Bereik["http"]; klokVerschil: number | null }> {
  return new Promise((klaar) => {
    const niets = () => klaar({ uitkomst: "geen", klokVerschil: null });
    const verzoek = http.get(d.http, { agent: false, signal: AbortSignal.timeout(LIMIET) }, (antwoord) => {
      let tekst = "";
      antwoord.setEncoding("utf8");
      antwoord.on("data", (stuk: string) => {
        tekst += stuk;
        if (tekst.length > 10_000) antwoord.destroy();
      });
      antwoord.on("error", niets);
      antwoord.on("close", () => {
        if ((antwoord.statusCode ?? 500) >= 500) return niets();
        const goed = antwoord.statusCode === 200 && tekst.trim() === d.httpTekst;
        const servertijd = Date.parse(antwoord.headers.date ?? "");
        klaar({
          uitkomst: goed ? "goed" : "anders",
          klokVerschil: goed && !Number.isNaN(servertijd) ? Math.round((Date.now() - servertijd) / 1000) : null,
        });
      });
    });
    verzoek.on("error", niets);
  });
}

// Virusscanners en bedrijven zetten soms een eigen certificaat in Windows. Browsers vertrouwen dat, dus deze test ook.
let context: tls.SecureContext | undefined;
const vertrouwd = () =>
  (context ??= tls.createSecureContext({
    ca: [...tls.getCACertificates("default"), ...tls.getCACertificates("system")],
  }));

function vraagHttps(url: string): Promise<Bereik["https"]> {
  return new Promise((klaar) => {
    const opties = { agent: false, secureContext: vertrouwd(), signal: AbortSignal.timeout(LIMIET) };
    const verzoek = https.get(url, opties as https.RequestOptions, (antwoord) => {
      antwoord.on("error", () => {});
      antwoord.destroy();
      klaar("goed");
    });
    verzoek.on("error", (fout: NodeJS.ErrnoException) =>
      klaar(/CERT|SELF_SIGNED|ISSUER|ALTNAME/.test(fout.code ?? "") ? "certificaat" : "geen"),
    );
  });
}

/** Vraagt de testpagina via de proxy. Een 5xx-fout betekent dat de proxy zelf niet verder raakt. */
function vraagViaProxy(proxy: { adres: string; poort: number }, url: string): Promise<boolean> {
  return new Promise((klaar) => {
    const opties = { host: proxy.adres, port: proxy.poort, path: url, headers: { Host: new URL(url).host } };
    const verzoek = http.get({ ...opties, agent: false, signal: AbortSignal.timeout(LIMIET) }, (antwoord) => {
      antwoord.on("error", () => {});
      antwoord.destroy();
      klaar((antwoord.statusCode ?? 500) < 500);
    });
    verzoek.on("error", () => klaar(false));
  });
}

/** "10.0.0.1:8080", of per soort verkeer "http=a:80;https=b:443". */
export function leesProxy(instelling: string): { adres: string; poort: number } | null {
  const delen = instelling.split(";");
  const deel = delen.find((d) => d.startsWith("https=")) ?? delen.find((d) => !d.includes("=")) ?? delen[0]!;
  try {
    const url = new URL(`http://${deel.replace(/^\w+=/, "").replace(/^\w+:\/\//, "")}`);
    return { adres: url.hostname.replace(/^\[|\]$/g, ""), poort: Number(url.port || 80) };
  } catch {
    return null;
  }
}

export async function meetBereik(dnsServers: string[], proxy: string | null, d: Doelen = INTERNET): Promise<Bereik> {
  const tussenstation = proxy ? leesProxy(proxy) : null;
  vertrouwd(); // Het lezen van de certificaten houdt Node even op. Doe dat voor de tijdmetingen beginnen.
  const [ip, systeem, openbaarMs, web, beveiligd, proxyMs, viaProxy] = await Promise.all([
    Promise.all(d.ip.map((x) => tcp(x.adres, x.poort))),
    dnsSysteem(dnsServers, d),
    dnsTijd(d.dnsOpenbaar, d.dnsNaam),
    vraagHttp(d),
    Promise.all(d.https.map(vraagHttps)),
    tussenstation ? tcp(tussenstation.adres, tussenstation.poort) : null,
    tussenstation ? vraagViaProxy(tussenstation, d.http) : null,
  ]);
  const gelukt = ip.filter((ms) => ms !== null);
  return {
    ip: gelukt.length > 0,
    ipMs: gelukt.length ? Math.min(...gelukt) : null,
    dnsSysteem: systeem.ok,
    dnsSysteemMs: systeem.ms,
    dnsOpenbaar: openbaarMs !== null,
    dnsOpenbaarMs: openbaarMs,
    http: web.uitkomst,
    https: beveiligd.includes("goed") ? "goed" : beveiligd.includes("certificaat") ? "certificaat" : "geen",
    klokVerschil: web.klokVerschil,
    proxyBereikbaar: tussenstation ? proxyMs !== null : null,
    viaProxy,
  };
}
