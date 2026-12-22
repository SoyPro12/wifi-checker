// De herstelstappen. Een vaste lijst: de pagina stuurt alleen een naam, de rest komt uit de laatste meting.
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { NETSH, POWERSHELL, PS_OPTIES } from "./meting/powershell.ts";
import type { HerstelId, Meting } from "./types.ts";
import { kiesVerbinding } from "./verbinding.ts";

export interface Opdracht {
  programma: string;
  args: string[];
}
export interface HerstelStap {
  knop: string;
  gedaan: string;
  /** Windows vraagt eerst toestemming in een eigen venster. */
  beheerder?: true;
  /** Controleer daarna opnieuw. Bij het openen van een venster heeft dat nog geen zin. */
  opnieuwMeten?: true;
  /** null als de meting niet genoeg gegevens heeft voor deze stap. */
  opdrachten(m: Meting): Opdracht[] | null;
}

const EXPLORER = join(process.env.SystemRoot ?? "C:\\Windows", "explorer.exe");
const codeer = (script: string) => Buffer.from(script, "utf16le").toString("base64");
const ps = (script: string): Opdracht => ({
  programma: POWERSHELL,
  args: [
    ...PS_OPTIES,
    "-EncodedCommand",
    codeer(`$ProgressPreference='SilentlyContinue';$ErrorActionPreference='Stop';${script}`),
  ],
});
const tekst = (s: string) => `'${s.replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&")}'`;
/** Draait met beheerdersrechten en wacht tot het klaar is. */
const alsBeheerder = (script: string): Opdracht =>
  ps(
    `$p=Start-Process -FilePath ${tekst(POWERSHELL)} -Verb RunAs -WindowStyle Hidden -Wait -PassThru ` +
      `-ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${codeer(`$ErrorActionPreference='Stop';${script}`)}';exit $p.ExitCode`,
  );
const open = (doel: string) => (): Opdracht[] => [{ programma: EXPLORER, args: [doel] }];

const wifiNaam = (m: Meting) => kiesVerbinding(m.windows).wifi?.naam;
const verbind = (profiel: string, naam: string): Opdracht => ({
  programma: NETSH,
  args: ["wlan", "connect", `name=${profiel}`, `interface=${naam}`],
});

export const HERSTEL: Record<HerstelId, HerstelStap> = {
  "opnieuw-verbinden": {
    knop: "Opnieuw verbinden",
    gedaan: "De wifi heeft opnieuw verbinding gemaakt.",
    opnieuwMeten: true,
    opdrachten: (m) => {
      const naam = wifiNaam(m);
      return m.windows.profiel && naam
        ? [{ programma: NETSH, args: ["wlan", "disconnect", `interface=${naam}`] }, verbind(m.windows.profiel, naam)]
        : null;
    },
  },
  "bekend-netwerk": {
    knop: "Verbinding maken",
    gedaan: "Je laptop maakt verbinding met het bekende netwerk.",
    opnieuwMeten: true,
    opdrachten: (m) => {
      const naam = wifiNaam(m);
      const profiel = m.bekendInBereik?.[0];
      return profiel && naam ? [verbind(profiel, naam)] : null;
    },
  },
  "dns-legen": {
    knop: "DNS-geheugen legen",
    gedaan: "Het DNS-geheugen is leeg.",
    opnieuwMeten: true,
    opdrachten: () => [ps("Clear-DnsClientCache")],
  },
  "adapter-inschakelen": {
    knop: "Adapter inschakelen",
    gedaan: "De wifi-adapter staat weer aan.",
    beheerder: true,
    opnieuwMeten: true,
    opdrachten: (m) => {
      const naam = m.windows.uitgeschakeldeAdapter;
      return naam ? [alsBeheerder(`Enable-NetAdapter -Name ${tekst(naam)} -Confirm:$false`)] : null;
    },
  },
  "adapter-herstarten": {
    knop: "Adapter herstarten",
    gedaan: "De wifi-adapter is opnieuw gestart.",
    beheerder: true,
    opnieuwMeten: true,
    opdrachten: (m) => {
      const naam = wifiNaam(m);
      return naam ? [alsBeheerder(`Restart-NetAdapter -Name ${tekst(naam)} -Confirm:$false`)] : null;
    },
  },
  "dienst-starten": {
    knop: "Wifi-dienst starten",
    gedaan: "De wifi-dienst draait weer.",
    beheerder: true,
    opnieuwMeten: true,
    opdrachten: () => [alsBeheerder("Start-Service WlanSvc")],
  },
  "open-wifi": {
    knop: "Wifi-instellingen",
    gedaan: "De wifi-instellingen zijn open.",
    opdrachten: open("ms-settings:network-wifi"),
  },
  "open-vliegtuigstand": {
    knop: "Vliegtuigstand",
    gedaan: "De instellingen voor de vliegtuigstand zijn open.",
    opdrachten: open("ms-settings:network-airplanemode"),
  },
  "open-locatie": {
    knop: "Locatie-instellingen",
    gedaan: "De locatie-instellingen zijn open. Zet locatie aan, ook voor bureaublad-apps.",
    opdrachten: open("ms-settings:privacy-location"),
  },
  "open-proxy": {
    knop: "Proxy-instellingen",
    gedaan: "De proxy-instellingen zijn open.",
    opdrachten: open("ms-settings:network-proxy"),
  },
  "open-vpn": {
    knop: "Vpn-instellingen",
    gedaan: "De vpn-instellingen zijn open.",
    opdrachten: open("ms-settings:network-vpn"),
  },
  "open-klok": {
    knop: "Datum en tijd",
    gedaan: "De instellingen voor datum en tijd zijn open.",
    opdrachten: open("ms-settings:dateandtime"),
  },
  "open-dns": {
    knop: "Netwerkinstellingen",
    gedaan: "De netwerkinstellingen zijn open.",
    opdrachten: open("ms-settings:network-status"),
  },
  "open-aanmeldpagina": {
    knop: "Aanmeldpagina openen",
    gedaan: "De aanmeldpagina opent in je browser.",
    opdrachten: open("http://www.msftconnecttest.com/redirect"),
  },
};

export const isHerstelId = (id: unknown): id is HerstelId => typeof id === "string" && Object.hasOwn(HERSTEL, id);

export type Uitvoerder = (o: Opdracht) => Promise<void>;
const voerUit = promisify(execFile);
export const uitvoerder: Uitvoerder = async ({ programma, args }) => {
  try {
    // Ruim de tijd: bij een stap met beheerdersrechten moet iemand eerst op Ja klikken.
    await voerUit(programma, args, { timeout: 120_000, windowsHide: true });
  } catch (fout) {
    // explorer.exe geeft ook code 1 als het venster gewoon opengaat.
    if (programma !== EXPLORER) throw fout;
  }
};

export async function herstel(
  id: HerstelId,
  m: Meting,
  doe: Uitvoerder = uitvoerder,
): Promise<{ gelukt: boolean; tekst: string }> {
  const stap = HERSTEL[id];
  const opdrachten = stap.opdrachten(m);
  if (!opdrachten) return { gelukt: false, tekst: "Daarvoor ontbreken gegevens. Controleer eerst opnieuw." };
  try {
    for (const o of opdrachten) await doe(o);
    return { gelukt: true, tekst: stap.gedaan };
  } catch {
    return {
      gelukt: false,
      tekst: stap.beheerder
        ? "Dat lukte niet. Klik op Ja als Windows om toestemming vraagt."
        : "Dat lukte niet. Probeer het via de instellingen van Windows.",
    };
  }
}
