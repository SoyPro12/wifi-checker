# Spec: installatiebestand en automatische tests

## Doel

- Wifi checker start met een icoon, op een Windows 11-pc zonder Node, zonder PowerShell en zonder beheerdersrechten.
- GitHub draait bij elke push de tests en bouwt het installatiebestand.

## Keuzes

- In het installatiebestand zitten `src/`, `web/` en de officiële `node.exe`. De geïnstalleerde app draait dus dezelfde bestanden als `npm start`, zonder bundel of buildstap ertussen.
- Inno Setup 6 maakt het installatiebestand. Het installeert alleen voor de gebruiker zelf, in `%LOCALAPPDATA%\Programs\Wifi checker`, en de app staat daarna bij de apps in Windows.
- GitHub bouwt het installatiebestand. Inno Setup staat op de Windows-machines van GitHub Actions, dus op de laptop hoeft er niets bij.
- Het installatiebestand is niet ondertekend, want een certificaat kost geld. Windows toont daarom bij een gedownload installatiebestand één keer een waarschuwing.

Afgevallen: Node en de app samensmelten tot één exe (vraagt een bundel, en dan draaien de tests andere code dan de gebruiker), Electron en Tauri (zelfde redenen als in `app.md`), MSIX (werkt alleen ondertekend).

## Opbouw

```
.node-version                    de Node die meegaat en waarmee GitHub test
installatie/runtime.json         controlesom van de officiële Node-zip, per versie
installatie/wifi-checker.iss     het script voor Inno Setup
scripts/bouw-installatie.mjs     zet dist/app klaar, en bouwt met --installatie het installatiebestand
scripts/test-installatie.mjs     installeert, start, werkt bij en verwijdert (voor GitHub)
scripts/zet-op-laptop.mjs        haalt het installatiebestand van de groene run op en zet het op de laptop
.github/workflows/tests.yml      de twee taken hieronder
```

## Wat het installatiebestand doet

- Zet de app in de map van de gebruiker en maakt een snelkoppeling in het startmenu en, als het vakje aan blijft, op het bureaublad.
- De snelkoppeling start `conhost.exe --headless` met de meegeleverde Node en `src\start.ts`. Zo komt er geen zwart venster.
- Draait de app nog bij het bijwerken of verwijderen, dan stopt het installatiebestand eerst die ene Node, met `src\stop.ps1` uit de map van de app. Een andere Node op de pc blijft draaien. Lukt het stoppen niet, dan gaat het bijwerken niet door en vraagt het installatiebestand om het venster te sluiten.
- Verwijderen via Windows haalt de map, de snelkoppelingen en de vermelding weg. De app bewaart zelf niets op schijf.

Twee keer op het icoon klikken start geen tweede app. `src/start.ts` vraagt op de vaste poort `/api/app?venster` op. Draait daar dezelfde versie voor dezelfde Windows-gebruiker, dan komt er alleen een venster bij, en de draaiende app wacht tot dat venster er is. Een andere gebruiker op dezelfde pc krijgt een eigen app, zodat herstelstappen in de eigen sessie draaien.

Grens: de app herkent zichzelf aan versie en gebruiker, niet aan een geheim. Een ander programma op de pc dat poort 4785 bezet en zich als Wifi checker voordoet, kan zo een venster krijgen. Dat vraagt al toegang tot de pc.

## Een nieuwe versie

1. Zet de versie in `package.json` (`npm version <versie> --no-git-tag-version`).
2. Push. GitHub bouwt `Wifi-checker-Setup-<versie>.exe` en bewaart het 30 dagen bij de run.
3. `node scripts/zet-op-laptop.mjs --haal-op` haalt het installatiebestand op, alleen van de groene run van de commit waar je op staat, en toont de controlesom.
4. `node scripts/zet-op-laptop.mjs --installeer` installeert het stil, wacht tot het installatieprogramma klaar is en kijkt na of de bestanden, de vermelding in Windows en de snelkoppelingen bij de versie horen. Draait de app, dan weigert het script, tenzij `--app-mag-sluiten` erbij staat. Zonder vlag kijkt het script alleen na en verandert het niets.

De hele werkwijze, met wanneer Jonas eerst ja moet zeggen, staat in de skill `nieuwe-versie`.

Een nieuwere Node: pas `.node-version` aan en zet de controlesom van `node-v<versie>-win-x64.zip` uit `SHASUMS256.txt` op nodejs.org in `installatie/runtime.json`.

## Automatische tests

De workflow `Tests` draait bij elke push, op elke branch, op `windows-2025`:

| Taak               | Wat                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| Tests              | `npm ci`, `npm run controle`, `npm test`, `npm run test:scherm`                                   |
| Installatiebestand | bouwen, daarna echt installeren, starten via de snelkoppeling, bijwerken, verwijderen, en bewaren |

Het installatiebestand wordt pas gebouwd als de tests groen zijn. De acties staan vast op een commit, en de workflow mag de repo alleen lezen.

Diagram: `docs/diagrammen/installatie.html` (bron: `installatie.json`).

## Privacy

- In het installatiebestand gaan alleen bestanden uit `src/` en `web/` die in git staan, plus Node en zijn licentie. Een losse meting op de laptop kan er dus niet in belanden.
- De tests gebruiken verzonnen metingen. De proefinstallatie op GitHub vraagt alleen `/api/app` en de pagina op, en start geen meting.
- `scripts/zoek-netwerknamen.mjs` werkt alleen op de laptop, want alleen die kent de echte netwerknamen. De hook `bescherm-prive.mjs` draait het voor elke push uit een sessie van Claude in deze map.

## Klaar als

- [x] De workflow is groen op `main` (22 december 2026).
- [x] Op een schone Windows lukt installeren, starten via de snelkoppeling, bijwerken en verwijderen (de taak Installatiebestand, 22 december 2026).
- [x] Op Jonas' laptop start de geïnstalleerde app vanuit het startmenu, zonder zwart venster. Opnieuw installeren over de draaiende app lukt daar ook. Verwijderen is alleen op GitHub geprobeerd.

Een openbare download bij een release komt er niet: dat besliste Jonas op 22 december 2026.

## Later

- Ondertekenen, als Jonas ervoor wil betalen of het project een licentie krijgt waarmee het gratis kan.
- De app laten melden dat er een nieuwere versie is.
