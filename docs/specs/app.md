# Spec: Wifi checker, versie 1

## Doel

Een app voor een Windows-laptop met twee functies:

- **Controle**: zoekt uit waar de verbinding stukgaat, legt het uit in gewone taal en biedt herstelstappen aan. Werkt zonder internet.
- **Sneller maken**: meet een verbinding die werkt en geeft advies met de meetwaarden erbij.

De gebruiker is iemand met wifiproblemen, geen netwerkbeheerder.

## Aannames

- Windows 11. De geïnstalleerde app brengt Node zelf mee; wie vanuit de code start, heeft Node 24 of nieuwer nodig. Andere systemen vallen buiten versie 1.
- De app draait met gewone rechten. Alleen herstelstappen die het nodig hebben, vragen beheerdersrechten via het Windows-venster daarvoor.
- Windows mag in elke taal staan. De app leest daarom waarden en geen Engelse zinnen.

## Stack

- TypeScript dat Node rechtstreeks uitvoert, zonder buildstap en zonder pakketten tijdens het draaien. Klonen en starten is genoeg, ook offline.
- Een lokale server op `127.0.0.1` met een pagina in een eigen Edge-venster (`--app`). Edge zit standaard in Windows 11.
- PowerShell 5.1 voor wat alleen Windows weet (adapter, radio, scan, ping), `netsh` voor de huidige wifi-verbinding.
- Alleen voor ontwikkeling: `typescript`, `prettier`, `playwright` (met de Edge die er al staat).
- Een installatiebestand met Node erbij, gebouwd door GitHub Actions. Zie [installatie.md](installatie.md).

Afgevallen: Electron en Tauri (grote download of Rust nodig voor hetzelfde scherm), .NET (staat niet op de laptop).

## Commando's

| Doel                             | Commando              |
| -------------------------------- | --------------------- |
| Starten                          | `npm start`           |
| Een storing bekijken             | `npm run demo`        |
| Tests                            | `npm test`            |
| Schermtests in Edge              | `npm run test:scherm` |
| Opmaak en types nakijken         | `npm run controle`    |
| De app klaarzetten in `dist/app` | `npm run bouw`        |

## Opbouw

```
src/start.ts          start de server en opent het venster, of alleen een venster als de app al draait
src/server.ts         pagina en API, alleen voor dit toestel
src/meting/           leest Windows en het netwerk uit, trekt geen conclusies
src/verbinding.ts     welke adapter draagt het verkeer
src/diagnose.ts       meting -> oorzaak en oplossing (pure functie)
src/advies.ts         meting -> advies (pure functie)
src/herstel.ts        de herstelstappen, een vaste lijst
src/voorbeelden.ts    verzonnen metingen voor de tests en de demo
web/                  het scherm
```

## De controle

Vijf schakels, in volgorde: laptop, wifi, router, internet, websites. De eerste schakel die stuk is, bepaalt de oorzaak. Alles daarna heet "niet getest".

| Schakel  | Mogelijke oorzaken                                                                                    |
| -------- | ----------------------------------------------------------------------------------------------------- |
| Laptop   | geen wifi-adapter, adapter uitgeschakeld, wifi-dienst gestopt, wifi of vliegtuigstand                 |
| Wifi     | niet verbonden (met of zonder bekend netwerk in de buurt)                                             |
| Router   | geen IP-adres gekregen, geen router bekend, router antwoordt niet (met apart geval: te zwak signaal)  |
| Internet | aanmeldpagina, vpn, mobiel internet weg, storing achter de router                                     |
| Websites | DNS stuk (eigen server of overal), proxy stuk, klok fout, alle of alleen beveiligde sites geblokkeerd |

Werkt alles, maar vallen er pakketjes weg, dan meldt de app een onstabiele verbinding. Een router die niet op ping antwoordt terwijl internet werkt, is geen storing.

De controle gaat over de verbinding die het verkeer draagt (`src/verbinding.ts`): wifi, kabel of mobiel internet, ook met twee wifi-adapters of een vpn eroverheen. Op een netwerk met een verplichte proxy telt wat er via de proxy binnenkomt. Een proxyscript kan de app niet nagaan, en dat zegt ze er dan bij.

## Herstelstappen

Een vaste lijst: opnieuw verbinden, met een bekend netwerk verbinden, DNS-geheugen legen, adapter inschakelen, adapter herstarten, wifi-dienst starten, en de juiste Windows-instellingen openen. Ze starten alleen als de gebruiker op de knop drukt. De pagina stuurt alleen de naam van de stap; de netwerk- en adapternaam komen uit de laatste meting op de server.

## Sneller maken

Meet het signaal, de band, het kanaal en de netwerken in de buurt, de reactietijd in rust en onder belasting, DNS-tijd, download en upload. Mogelijk advies: naar 5 of 6 GHz, dichter bij de router, ander kanaal, drukte op de lijn (bufferbloat), trage DNS, storing tussen laptop en router, vpn. De app zegt ook of wifi of de internetlijn de rem is.

De snelheidstest loopt via `speed.cloudflare.com`. Dat is de enige meting die veel data gebruikt: hoogstens 5 seconden of 250 MB per richting. De app zegt dat vooraf en waarschuwt bij een verbinding met datalimiet.

## Privacy en veiligheid

- Netwerknamen en hardware-adressen blijven op de laptop. De app bewaart geen metingen op schijf; alleen de laatste snelheden staan in het venster zelf (localStorage).
- De controle maakt contact met Cloudflare en Google (`1.1.1.1`, `8.8.8.8`, `www.cloudflare.com`), Microsoft (`www.msftconnecttest.com`, `www.microsoft.com`) en de eigen DNS-server. Antwoordt die niet, dan zoekt Windows nog een andere bekende naam op, zoals `www.iana.org`. De pagina zelf laadt niets van buitenaf.
- De server luistert alleen op `127.0.0.1` en weigert verzoeken met een vreemde `Host` of `Origin`, zodat een website de API niet kan gebruiken.
- In de repo staan alleen verzonnen metingen.

## Tests

- Diagnose en advies: per oorzaak een nagebootste meting.
- Uitlezen: nagebootste `netsh`-uitvoer in het Engels, Frans en Nederlands, en geweigerde locatietoegang.
- Netwerktests: tegen lokale servers en onbereikbare documentatie-adressen, zodat ze geen internet nodig hebben.
- Server: vreemde `Host` en `Origin` worden geweigerd, onbekende herstelstappen ook. Een tweede start herkent de app die al draait.
- Installatie: wat er in het installatiebestand gaat. Het installeren zelf test GitHub bij elke push.
- Scherm: Playwright in Edge, met een controle dat de pagina niets buiten `127.0.0.1` opvraagt.

## Klaar als

- [x] Elke oorzaak in de tabel heeft een test en een oplossing op het scherm.
- [x] De controle is zonder internet binnen 15 seconden klaar (gemeten: 5,4 seconden met onbereikbare testadressen, nog niet met een echte storing).
- [x] De app draait op Jonas' laptop en geeft daar een kloppende uitkomst.
- [x] De pagina werkt zonder internet.

## Later

- Metingen bewaren en vergelijken over langere tijd (wanneer valt het weg?).
- Een rapport om naar de provider te sturen, zonder netwerknamen.
- Instellingen van de router zelf uitlezen of aanpassen.

## Grenzen

- **Altijd**: tests draaien voor een commit, verzonnen waarden in tests en voorbeelden.
- **Eerst vragen**: een pakket dat tijdens het draaien nodig is, een extra server buiten de laptop, gegevens bewaren of delen.
- **Nooit**: herstelstappen uitvoeren zonder klik, echte netwerknamen of adressen in de repo.
