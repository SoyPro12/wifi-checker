# Spec: Wifi checker, versie 1.3

## Doel

Een app voor een Windows-laptop met twee functies:

- **Controle**: zoekt uit waar de verbinding stukgaat, legt het uit in gewone taal en lost zelf op wat veilig kan. Werkt zonder internet.
- **Sneller maken**: meet een verbinding die werkt, geeft advies met de meetwaarden erbij en voert na een ja uit wat de laptop zelf kan.

Veilige stappen doet de app vanzelf. Voor ingrijpende stappen stelt ze eerst een vraag. Zie [Zelf oplossen](#zelf-oplossen).

De gebruiker is iemand met wifiproblemen, geen netwerkbeheerder.

## Aannames

- Windows 11. De geïnstalleerde app brengt Node zelf mee; wie vanuit de code start, heeft Node 24 of nieuwer nodig. Andere systemen vallen buiten versie 1.
- De app draait met gewone rechten. Alleen herstelstappen die het nodig hebben, vragen beheerdersrechten via het Windows-venster daarvoor, en pas nadat de gebruiker in de app ja zei.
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
src/wachter.ts        beslist wanneer de app mag stoppen: pas als haar venster dicht is
src/venster.ps1       kijkt of het venster van de app nog op het scherm staat
src/server.ts         pagina en API, alleen voor dit toestel
src/meting/           leest Windows en het netwerk uit, trekt geen conclusies
src/verbinding.ts     welke adapter draagt het verkeer
src/diagnose.ts       meting -> oorzaak en oplossing (pure functie)
src/provider.ts       netwerknaam -> provider en het nummer van de klantendienst
src/advies.ts         meting -> advies (pure functie)
src/herstel.ts        de herstelstappen, een vaste lijst met per stap wat hij raakt
src/plan.ts           uitkomst -> wat mag vanzelf, wat vraagt de app, wat doe je zelf (pure functie)
src/oplossen.ts       voert de vanzelf-stappen uit en meet na elke stap opnieuw
src/radio.ps1         zet wifi aan
src/voorbeelden.ts    verzonnen metingen voor de tests en de demo
web/                  het scherm
```

## De controle

Vijf schakels, in volgorde: laptop, wifi, router, internet, websites. De eerste schakel die stuk is, bepaalt de oorzaak. Alles daarna heet "niet getest".

| Schakel  | Mogelijke oorzaken                                                                                                               |
| -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Laptop   | geen wifi-adapter, adapter uitgeschakeld, wifi-dienst gestopt, wifi uit of vliegtuigstand                                        |
| Wifi     | niet verbonden (met of zonder bekend netwerk in de buurt), netwerk dat telkens wegvalt                                           |
| Router   | geen IP-adres gekregen, geen router bekend, router antwoordt niet (met apart geval: te zwak signaal), router die telkens wegvalt |
| Internet | aanmeldpagina, vpn, mobiel internet weg, storing achter de router                                                                |
| Websites | DNS stuk (eigen server of overal), proxy stuk, klok fout, alle of alleen beveiligde sites geblokkeerd                            |

Werkt alles, maar vallen er pakketjes weg, dan meldt de app een onstabiele verbinding. Een router die niet op ping antwoordt terwijl internet werkt, is geen storing. Antwoordt hij niet op ping maar wel op een gewone verbinding, dan werkt hij en zoekt de controle verder.

### Een router die telkens wegvalt

De controle leest ook het logboek van de wifi-dienst van Windows over het voorbije uur (`Microsoft-Windows-WLAN-AutoConfig/Operational`, zonder beheerdersrechten). Zo ziet ze wat er gebeurde voor de app startte. Een netwerk telt als **verdwenen** als de verbinding wegviel en Windows het netwerk binnen twee minuten daarna niet terugvond. Verbrak de gebruiker of de app de verbinding zelf, dan noteert Windows dat met een eigen reden en telt het niet mee. Verdween het netwerk twee keer of vaker, dan is de oorzaak een router die telkens wegvalt, meestal omdat hij opnieuw opstart:

- geen internet, of een router die zwijgt: de breuk staat op de router (`router-valt-weg`), ook als de router op dat moment net antwoordt;
- niet verbonden: de breuk staat op de wifi (`netwerk-valt-weg`), en de app verbindt vanzelf zodra het netwerk weer te zien is, zoals bij "niet verbonden";
- alles werkt op dit moment: een waarschuwing (`router-viel-weg`).

Was het logboek niet te lezen, dan trekt de app er geen conclusie uit. De aanleiding: bij een echte storing op 27 december 2026 startte de router om de zes minuten opnieuw op, en de app zei alleen "De storing zit achter je router".

### Meer hulp bij een storing

Bij "De storing zit achter je router" en bij een router die wegvalt, toont het scherm onder de eerste stappen extra blokken: wat er nog te proberen valt, de pagina van de router zelf, verder werken via de hotspot van een telefoon, en wat je de helpdesk vertelt. In zo'n blok staan alleen knoppen die een venster openen. De knop "Pagina van je router" bestaat alleen als de meting op de router een pagina vond (poort 80 of 443) en het adres binnenshuis ligt.

Begint de netwerknaam met de merknaam van een grote Belgische provider (Proximus, Telenet, Orange, Scarlet, VOO), dan noemt de app die provider en het nummer van de klantendienst: zonder internet valt dat nummer niet op te zoeken. De nummers staan in `src/provider.ts` en zijn nagekeken op 28 december 2026. Wie zijn netwerk een eigen naam gaf, krijgt het algemene advies.

De controle gaat over de verbinding die het verkeer draagt (`src/verbinding.ts`): wifi, kabel of mobiel internet, ook met twee wifi-adapters of een vpn eroverheen. Alleen een adapter die verbonden is, telt: Windows laat een verbroken wifi nog een tijd haar adres en route houden. Op een netwerk met een verplichte proxy telt wat er via de proxy binnenkomt. Een proxyscript kan de app niet nagaan, en dat zegt ze er dan bij.

## Zelf oplossen

Na elke controle maakt de app een plan (`src/plan.ts`) en voert ze het veilige deel zelf uit (`src/oplossen.ts`). De server beslist wat vanzelf mag, niet de pagina.

### De grens

Een stap gaat **vanzelf** als alles hieronder klopt. Anders **vraagt** de app het eerst.

| Vanzelf als de stap…                               | Anders eerst vragen, omdat…                               |
| -------------------------------------------------- | --------------------------------------------------------- |
| geen beheerdersrechten nodig heeft                 | Windows dan iets op systeemniveau verandert               |
| geen instelling verandert die blijft staan         | de gebruiker die instelling bewust zo gezet kan hebben    |
| geen verbinding verbreekt die nog verkeer doorlaat | een download, gesprek of ander toestel in huis dan hapert |
| niet met een open netwerk verbindt                 | verkeer op een netwerk zonder wachtwoord mee te lezen is  |
| geen keuze van de gebruiker nodig heeft            | de app niet kan weten welk netwerk bedoeld is             |
| niet veel data gebruikt                            | dat op een verbinding met datalimiet geld kan kosten      |

Vensters van Windows opent de app nooit vanzelf. Die blijven knoppen onder "Wat je zelf kunt doen". De app verwijdert geen opgeslagen netwerken en past niets aan op de router.

### De stappen

| Stap                                           | Raakt                                   | Vanzelf of vragen                                                                     |
| ---------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------- |
| DNS-geheugen legen                             | niets wat blijft                        | vanzelf                                                                               |
| Verbinden met een bekend netwerk               | er is geen verbinding                   | vanzelf bij één beveiligd bekend netwerk; vragen bij meerdere of bij een open netwerk |
| Opnieuw verbinden                              | de wifi valt enkele seconden weg        | vanzelf als er niets meer door de verbinding komt; anders vragen                      |
| Wifi aanzetten                                 | instelling                              | vragen                                                                                |
| Wifi-adapter inschakelen                       | beheerdersrechten                       | vragen                                                                                |
| Wifi-adapter herstarten                        | beheerdersrechten, de wifi valt weg     | vragen                                                                                |
| Wifi-dienst starten                            | beheerdersrechten                       | vragen                                                                                |
| Openbare DNS-servers instellen                 | beheerdersrechten, blijvende instelling | vragen                                                                                |
| DNS terug op automatisch                       | beheerdersrechten, blijvende instelling | vragen                                                                                |
| Proxy uitzetten of weer aanzetten              | blijvende instelling                    | vragen                                                                                |
| Snelheidstest op een verbinding met datalimiet | veel data                               | vragen                                                                                |

"Er komt niets meer door de verbinding" betekent: de laptop kreeg geen adres, of de router antwoordt niet en er is geen enkel teken van verkeer. De router telt pas als zwijgend als hij niet op ping antwoordt en ook niet reageert op een gewone verbinding naar poort 53, 80 of 443. Een weigering telt daar als antwoord. Kon geen van beide tests lopen, dan vraagt de app het. Heeft de laptop wel een adres maar geen router, dan kan verkeer binnenshuis nog werken en vraagt de app het.

### Het verloop

1. De controle meet en stelt de oorzaak vast.
2. Is er een vanzelf-stap, dan toont het scherm wat er gevonden is en wat de app doet, voert de server de stap uit en meet hij opnieuw. Na een stap die verbinding maakt, wacht de app en meet ze zo nodig een tweede keer, want Windows heeft daar enkele seconden voor nodig.
3. Een stap **hielp** als de breuk daarna verder in de keten zit of weg is. Dat staat per stap in "Dit heeft de app gedaan".
4. De app gaat door met de volgende vanzelf-stap voor de nieuwe oorzaak. Elke stap loopt hoogstens één keer, met een maximum van vier stappen per controle.
5. Wat overblijft, stelt de app als vraag, met de gevolgen erbij en de knoppen "Ja, doe maar" en "Nee, niet doen". Na een ja voert ze de stap uit, meet ze opnieuw en gaat ze verder vanaf punt 2.
6. Een stap die een instelling verandert, blijft terug te zetten zolang de app open is. Onder de uitkomst staat dan de vraag om het terug te zetten. Terugzetten is zelf ook ingrijpend, dus ook dat loopt pas na een ja.

Hielp een vanzelf-stap niet, dan herhaalt "Controleer opnieuw" hem niet zolang de oorzaak dezelfde is. Hij staat dan als knop bij "Wat je zelf kunt doen". Zo duurt een nieuwe controle na het herstarten van de router niet langer dan nodig. Een ingrijpende stap wordt nooit zo'n knop: hij blijft een vraag met de gevolgen erbij, elke keer dat hij loopt. Dat geldt ook voor de stap bij een opmerking.

Mislukt de meting na een stap, dan staat de stap toch in het logboek en doet de app daarna niets meer uit zichzelf. Liep een stap maar half, zoals de wifi verbreken zonder daarna te verbinden, dan meet de app opnieuw, zodat ze ziet hoe het er nu voor staat. Zolang een stap loopt, stopt de app niet, ook niet als het venster dicht is.

De pagina stuurt alleen de naam van de stap, het nummer van het scherm waarop hij stond, en bij een keuze het volgnummer van het netwerk. Namen van netwerken en adapters komen uit de laatste meting op de server. De server voert alleen stappen uit die het laatste scherm aanbood, met een volgnummer dat daar stond. Een klik op een ouder scherm, bijvoorbeeld in een tweede venster, weigert hij.

### Bij Sneller maken

Wat de laptop zelf kan doen om sneller te worden, is altijd ingrijpend: opnieuw verbinden om op 5 of 6 GHz te komen verbreekt een werkende verbinding, en een snellere DNS-server is een blijvende instelling. De app stelt die stappen dus als vraag bij de tip. Na een ja meet ze kort opnieuw, zonder snelheidstest, en zegt ze wat er veranderde: de band, of de tijd om een website op te zoeken. De snelheidstest herhaalt de app niet vanzelf, omdat die veel data gebruikt. Advies over de router blijft advies.

## Het venster en de app

De app hoort te draaien zolang haar venster openstaat, en te stoppen als het dicht is. De pagina houdt daarvoor één verbinding open (`/api/leven`). Die verbinding alleen is geen betrouwbaar teken: Edge sluit alle verbindingen als de laptop gaat slapen, ook die naar de laptop zelf, en breekt verzoeken af op het moment dat het netwerk wisselt. Tot versie 1.2.1 stopte de app vijf seconden nadat die verbinding wegviel. Wie de laptop dichtklapte met het venster open, vond bij het openen een venster zonder app, en na herladen een foutpagina van Edge.

- De pagina legt de verbinding opnieuw zodra ze wegvalt, elke seconde tot het lukt.
- Sluit of herlaadt het venster, dan neemt de pagina afscheid (`/api/dicht`). Alleen dan stopt de app na vijf seconden.
- Valt de verbinding weg zonder afscheid, dan wacht de app tien minuten en kijkt ze dan of haar venster nog op het scherm staat (`src/venster.ps1`: een venster van Edge met precies de titel "Wifi checker"). Staat het er, dan wacht ze opnieuw. Is het weg, dan stopt ze. Liep de klok veel verder dan gepland, dan sliep de laptop en krijgt het venster eerst een minuut om zich te melden.
- Breekt een verzoek af terwijl de app meet of een stap uitvoert, dan haalt de pagina bij `/api/stand` op wat ze miste. Elk verzoek draagt een eigen nummer. Kent de app dat nummer niet, dan kwam het verzoek nooit aan en stuurt de pagina het opnieuw. Een nummer dat de app al kreeg, weigert ze: één ja is één stap, ook met een haperende verbinding of een tweede venster.
- Vindt de pagina de app vijftien seconden niet, dan zegt ze dat de app gestopt is en hoe je haar opnieuw start.

## Sneller maken

Meet het signaal, de band, het kanaal en de netwerken in de buurt, de reactietijd in rust en onder belasting, DNS-tijd, download en upload. Mogelijk advies: naar 5 of 6 GHz, dichter bij de router, ander kanaal, drukte op de lijn (bufferbloat), trage DNS, storing tussen laptop en router, vpn. De app zegt ook of wifi of de internetlijn de rem is.

De snelheidstest loopt via `speed.cloudflare.com`. Dat is de enige meting die veel data gebruikt: hoogstens 5 seconden of 250 MB per richting. De app zegt dat vooraf en waarschuwt bij een verbinding met datalimiet.

## Privacy en veiligheid

- De controle leest het logboek van de wifi-dienst van Windows over het voorbije uur. Daar staan netwerknamen in. De app telt er alleen mee en bewaart of toont ze niet.
- Netwerknamen en hardware-adressen blijven op de laptop. De app bewaart geen metingen op schijf; alleen de laatste snelheden staan in het venster zelf (localStorage).
- De controle maakt contact met Cloudflare en Google (`1.1.1.1`, `8.8.8.8`, `www.cloudflare.com`), Microsoft (`www.msftconnecttest.com`, `www.microsoft.com`) en de eigen DNS-server. Antwoordt die niet, dan zoekt Windows nog een andere bekende naam op, zoals `www.iana.org`. De pagina zelf laadt niets van buitenaf.
- De server luistert alleen op `127.0.0.1` en weigert verzoeken met een vreemde `Host` of `Origin`, zodat een website de API niet kan gebruiken.
- In de repo staan alleen verzonnen metingen.

## Tests

- Diagnose en advies: per oorzaak een nagebootste meting.
- Uitlezen: nagebootste `netsh`-uitvoer in het Engels, Frans en Nederlands, en geweigerde locatietoegang.
- Netwerktests: tegen lokale servers en onbereikbare documentatie-adressen, zodat ze geen internet nodig hebben.
- Plan: per stap of hij vanzelf mag of gevraagd wordt, voor elke nagebootste oorzaak. Geen stap met beheerdersrechten of een blijvende instelling staat ooit bij vanzelf, en de lijst van stappen die vanzelf kunnen lopen ligt vast in een test.
- Oplossen: de lus met nagebootste metingen: een stap die helpt, een die niet helpt, een die mislukt, en het maximum.
- Server: vreemde `Host` en `Origin` worden geweigerd, onbekende herstelstappen ook, en stappen die het laatste scherm niet aanbood of die van een ouder scherm komen. Voor elke nagebootste oorzaak voert een controle alleen veilige opdrachten uit. Een tweede start herkent de app die al draait.
- Wachter: met een nagebootste klok: stoppen na een afscheid, blijven draaien zolang het venster er staat, de laptop die sliep, en een stap die nog loopt.
- Scherm, verbinding met de app: een verbinding die wegvalt tijdens de controle, een verzoek dat nooit aankomt, opnieuw aanmelden, en een app die echt weg is.
- Installatie: wat er in het installatiebestand gaat. Het installeren zelf test GitHub bij elke push.
- Scherm: Playwright in Edge, met een controle dat de pagina niets buiten `127.0.0.1` opvraagt.
- Echte proef van het venster: `scripts/proef-venster.mjs` verbreekt twee keer de wifi terwijl de pagina openstaat in Edge, klikt meteen op "Controleer opnieuw" en herlaadt het venster zonder wifi. Alleen met de hand, na een ja.
- Echte proef: `scripts/proef-echt.mjs` maakt op de laptop zelf storingen (wifi verbreken, wifi uit, een dode proxy, de wifi-dienst stoppen, de adapter uitschakelen), laat de app ze oplossen en zet alles terug. De wifi valt daarbij weg en Windows vraagt zeven keer om beheerdersrechten, dus dit draait alleen met de hand en nooit op GitHub.

## Klaar als

- [x] Elke oorzaak in de tabel heeft een test en een oplossing op het scherm.
- [x] De controle is zonder internet binnen 15 seconden klaar (gemeten: 5,4 seconden met onbereikbare testadressen, nog niet met een echte storing).
- [x] De app draait op Jonas' laptop en geeft daar een kloppende uitkomst.
- [x] De pagina werkt zonder internet.
- [x] Veilige stappen lopen vanzelf, met de uitkomst van elke stap op het scherm (nagebootst).
- [x] Elke ingrijpende stap komt als vraag met de gevolgen erbij, en loopt pas na een ja (nagebootst).
- [x] De stappen die de wifi verbreken, beheerdersrechten vragen of een instelling veranderen, zijn op een echte laptop geprobeerd (23 december 2026, met `scripts/proef-echt.mjs`).
- [x] De app is geprobeerd bij een storing die niet nagemaakt is: bij een echte storing op 27 december 2026 viel de router telkens weg. De diagnose klopte voor dat ogenblik maar miste het patroon, en na het slapen van de laptop was de app weg. Beide zijn in 1.3.0 aangepakt.
- [x] Het venster blijft bruikbaar als de wifi wegvalt terwijl het openstaat (28 december 2026, met `scripts/proef-venster.mjs`: 87 seconden zonder wifi, de app verbond zelf opnieuw).
- [ ] De app is geprobeerd na het slapen van de laptop met het venster open. De klok en het venster zijn daarvoor nagebootst in de tests.

## Later

- Metingen bewaren en vergelijken over langere tijd (wanneer valt het weg?).
- Een rapport om naar de provider te sturen, zonder netwerknamen. Sinds 1.3 zegt het scherm al wat je de helpdesk vertelt.
- Providers buiten België, en het logboek van Windows verder terug dan een uur.
- Instellingen van de router zelf uitlezen of aanpassen.
- Op de achtergrond blijven controleren en melden als de verbinding wegvalt.
- De klok gelijkzetten en de voorkeursband van de adapter instellen.

## Grenzen

- **Altijd**: tests draaien voor een commit, verzonnen waarden in tests en voorbeelden.
- **Eerst vragen**: een pakket dat tijdens het draaien nodig is, een extra server buiten de laptop, gegevens bewaren of delen, een nieuwe stap die de app vanzelf mag doen.
- **Nooit**: een ingrijpende stap uitvoeren zonder ja van de gebruiker, een opgeslagen netwerk verwijderen, echte netwerknamen of adressen in de repo.
