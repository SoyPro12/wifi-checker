---
name: nieuwe-versie
description: Brengt een nieuwe versie van Wifi checker uit, van versienummer tot de app op Jonas' laptop. Gebruik dit zodra een wijziging aan de app (src/ of web/) af is en bij Jonas moet belanden, ook als hij alleen vraagt om "de app bij te werken", "het te installeren" of "zet het op mijn laptop".
---

# Een nieuwe versie uitbrengen

Jonas gebruikt de geïnstalleerde app, niet `npm start`. Een wijziging bestaat voor hem dus pas als de nieuwe versie op zijn laptop staat. Het installatiebestand bouwt GitHub (Inno Setup staat niet op de laptop), en alleen van code die door de tests kwam.

## Volgorde

1. **Lokaal groen.** `npm run controle`, `npm test` en `npm run test:scherm`. Raakte de wijziging de herstelstappen of het plan, laat dan de subagent `grenscontrole` kijken. Zitten er nieuwe tests, voorbeelden, schermfoto's of documentatie bij, dan ook `privacycontrole`.
2. **Versienummer.** `npm version <versie> --no-git-tag-version` zet het in `package.json` en `package-lock.json`. Een herstelde fout verhoogt het laatste cijfer (1.2.1 wordt 1.2.2), iets nieuws dat de gebruiker ziet het middelste (1.3.0). Werk de alinea "Stand" bovenaan `CLAUDE.md` mee bij.
3. **Commit en push** naar `main`. De hook draait `scripts/zoek-netwerknamen.mjs` voor de push; loopt de sessie niet in deze map, draai het script dan zelf.
4. **Wacht op de run.** `gh run watch <id> --exit-status` (het id uit `gh run list --branch main --limit 1`). Dat duurt ruim twee minuten. Is de run rood, los dat eerst op: er is dan ook geen installatiebestand.
5. **Haal het installatiebestand op**: `node scripts/zet-op-laptop.mjs --haal-op`. Het script neemt alleen de groene run van de commit waar je op staat, zet het bestand in `dist/setup-<versie>/` en toont de controlesom. Dit kan in je eigen shell.
6. **Installeer, via het Terminal-paneel** (`run_in_terminal`, niet je eigen shell): `node scripts/zet-op-laptop.mjs --installeer`. Het script wacht tot het installatieprogramma klaar is en kijkt daarna na of de bestanden, de vermelding in Windows en de twee snelkoppelingen bij de nieuwe versie horen. Lees de uitvoer met `read_terminal`: elke regel moet met `goed` beginnen.
7. **Leg het vast.** Draai `/vault-bijwerken`: een ingang in het logboek met de commits, de status in de hub en de property `status`. Werk ook het geheugen bij als daar een versie in staat.

## Wanneer je het eerst vraagt

- **Installeren.** Vroeg Jonas om de wijziging of om de installatie, dan is dat zijn ja. Bracht je zelf een versie uit zonder dat hij erom vroeg, meld dan dat ze klaarstaat en vraag of ze op de laptop mag.
- **De app draait.** Het script weigert dan, want installeren sluit zijn venster. Vraag het Jonas. Pas na zijn ja: `--installeer --app-mag-sluiten`.
- **De app starten.** Het script start de app niet. Een controle in de app kan vanzelf herstelstappen uitvoeren als de verbinding op dat moment stuk is. Laat Jonas op het icoon klikken, of vraag het eerst.

## Wat niet

- Geen release op GitHub en geen openbare download van het installatiebestand: Jonas zei daar op 22 december 2026 nee op. Het bestand blijft bij de run staan, 30 dagen, alleen voor wie ingelogd is.
- Geen tag: de versie staat in `package.json` en in de naam van het installatiebestand.
- Niet zelf bouwen op de laptop en niet installeren uit een run van een andere commit. Wat Jonas krijgt, is wat GitHub testte.

## Als het misgaat

- `--haal-op` vindt geen run: de commit is niet gepusht, of je staat op een andere commit dan `origin/main`.
- Na het installeren klopt een punt niet: draai `node scripts/zet-op-laptop.mjs` zonder vlag (in het Terminal-paneel) om opnieuw te kijken. Het installatieprogramma schrijft soms nog na. Blijft het fout, meld het aan Jonas met de uitvoer en laat de oude situatie zoals ze is.
- Een nieuwere Node meesturen staat in `docs/specs/installatie.md` onder "Een nieuwe versie".
