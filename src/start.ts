// Start de server en opent het scherm in een eigen Edge-venster. Stopt vanzelf als dat venster dicht is.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { setTimeout as wacht } from "node:timers/promises";
import { parseArgs } from "node:util";
import { meet, meetSnelheden } from "./meting/verzamel.ts";
import { type Bron, maakServer } from "./server.ts";
import { type MetingNaam, metingen, snel, traag } from "./voorbeelden.ts";

const { values: opties } = parseArgs({
  options: {
    voorbeeld: { type: "string" },
    "geen-venster": { type: "boolean", default: false },
    // Een vaste poort, want de browser onthoudt de vorige snelheid per adres.
    poort: { type: "string", default: "4785" },
  },
});

/** Speelt een verzonnen meting af. Herstelstappen doen dan niets. */
function voorbeeld(naam: string): Bron {
  const optimaliseer = naam === "traag" ? traag : snel;
  if (naam !== "traag" && naam !== "snel" && !Object.hasOwn(metingen, naam)) {
    console.error(`Onbekend voorbeeld: ${naam}. Kies uit: traag, snel, ${Object.keys(metingen).join(", ")}.`);
    process.exit(1);
  }
  return {
    async meet(meld) {
      meld("windows");
      await wacht(600);
      meld("verbinding");
      await wacht(1200);
      return naam === "traag" || naam === "snel" ? optimaliseer().meting : metingen[naam as MetingNaam]();
    },
    async meetSnelheden(meting, meld) {
      const o = { ...optimaliseer(), meting };
      meld("omgeving");
      await wacht(600);
      for (const r of ["download", "upload"] as const) {
        meld(r);
        for (const deel of [0.4, 0.9, 1.05]) {
          await wacht(250);
          meld(r, o.snelheid[`${r}Mbps`]! * deel);
        }
      }
      return o;
    },
    async doe() {
      await wacht(400);
    },
  };
}

let sluiten: NodeJS.Timeout | undefined;
const sluitOver = (ms: number) => {
  clearTimeout(sluiten);
  if (!opties["geen-venster"]) sluiten = setTimeout(() => process.exit(0), ms);
};
const server = maakServer(opties.voorbeeld ? voorbeeld(opties.voorbeeld) : { meet, meetSnelheden }, (vensters) => {
  // Even wachten, want bij het vernieuwen van de pagina valt de verbinding ook kort weg.
  if (vensters) clearTimeout(sluiten);
  else sluitOver(5000);
});

server.once("error", (fout: NodeJS.ErrnoException) => {
  // EACCES: Windows heeft de poort gereserveerd, bijvoorbeeld voor Hyper-V.
  if (fout.code !== "EADDRINUSE" && fout.code !== "EACCES") throw fout;
  server.listen(0, "127.0.0.1");
});
server.on("listening", () => {
  const adres = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  console.log(`Wifi checker draait op ${adres}`);
  if (opties["geen-venster"]) return;
  sluitOver(60_000);
  const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA]
    .map((map) => join(map ?? "", "Microsoft", "Edge", "Application", "msedge.exe"))
    .find((pad) => existsSync(pad));
  const [programma, args] = edge ? [edge, [`--app=${adres}`, "--window-size=1080,860"]] : ["explorer.exe", [adres]];
  spawn(programma, args, { detached: true, stdio: "ignore" }).unref();
});
server.listen(Number(opties.poort), "127.0.0.1");
