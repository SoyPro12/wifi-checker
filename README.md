# Wifi checker

[![Tests](https://github.com/SoyPro12/wifi-checker/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/SoyPro12/wifi-checker/actions/workflows/tests.yml)

Werkt je wifi niet? Wifi checker kijkt op je Windows-laptop waar het stukgaat, legt het uit en lost zelf op wat veilig kan. Voor al het andere vraagt de app het eerst. Dat werkt ook zonder internet. Werkt alles, dan meet de app je snelheid en zegt wat je kunt verbeteren.

## Installeren

Je hebt Windows 11 nodig, verder niets.

1. Open de laatste geslaagde run van [Tests](https://github.com/SoyPro12/wifi-checker/actions/workflows/tests.yml?query=branch%3Amain+is%3Asuccess) en download onderaan `Wifi-checker-Setup`. Daarvoor moet je ingelogd zijn op GitHub.
2. Pak het zipbestand uit en open `Wifi-checker-Setup-<versie>.exe`.
3. Zegt Windows dat het de pc beschermd heeft, klik dan op **Meer informatie** en **Toch uitvoeren**. Die melding komt er omdat het installatiebestand niet ondertekend is.

Daarna staat Wifi checker in het startmenu en op je bureaublad. De app opent in een eigen venster, stopt als je dat sluit en werkt ook zonder internet. Beheerdersrechten zijn niet nodig. Verwijderen doe je in Windows bij Instellingen, Apps.

## Starten vanuit de code

Met [Node.js](https://nodejs.org) 24 of nieuwer kan het ook zonder te installeren:

```powershell
git clone https://github.com/SoyPro12/wifi-checker.git
cd wifi-checker
npm start
```

## Wat de app doet

**Controle** test vijf schakels na elkaar: je laptop, de wifi, de router, internet en websites. Bij de eerste schakel die niet antwoordt, vertelt de app wat er aan de hand is.

Daarna probeert ze het zelf op te lossen. Na elke stap meet ze opnieuw, en je ziet per stap of hij hielp.

Zonder te vragen leegt de app het DNS-geheugen, verbindt ze met het ene bekende netwerk in de buurt, en verbindt ze opnieuw als er toch niets meer door de verbinding komt.

Voor de rest vraagt ze het eerst: alles waarvoor Windows beheerdersrechten vraagt, een instelling die blijft staan (wifi aanzetten, een andere DNS-server, de proxy uitzetten), een verbinding verbreken die nog werkt, verbinden met een netwerk zonder wachtwoord en kiezen tussen meerdere netwerken. De app zegt erbij wat het gevolg is, en je antwoordt met ja of nee. Wat ze aan een instelling veranderde, kun je daarna laten terugzetten.

Een opgeslagen netwerk verwijdert de app nooit, en aan je router verandert ze niets. De precieze grens staat in [docs/specs/app.md](docs/specs/app.md#zelf-oplossen).

**Sneller maken** meet je download, upload en reactietijd en bekijkt welke netwerken in de buurt zitten. Je krijgt advies over bijvoorbeeld de band, het kanaal of de plaats van je router. Kan je laptop zelf iets doen, zoals overstappen naar 5 GHz of een snellere DNS-server instellen, dan vraagt de app of ze dat mag. Daarna zegt ze wat er veranderde.

## Wat er over je netwerk naar buiten gaat

Netwerknamen en hardware-adressen blijven op je laptop. De app bewaart alleen je laatste snelheid, in het venster zelf.

De controle maakt kort contact met Cloudflare, Google en Microsoft om te zien of internet werkt. Lukt de DNS-server niet, dan zoekt ze ook een bekende website op. De snelheidstest loopt via Cloudflare en gebruikt hoogstens 500 MB. Op een verbinding met een datalimiet vraagt de app het eerst.

Windows geeft wifi-details alleen vrij als apps je locatie mogen gebruiken. Zonder die toestemming werkt de controle ook, maar zie je geen signaalsterkte en geen netwerken in de buurt.

## Ontwikkelen

```powershell
npm install
npm test
npm run test:scherm
npm run controle
```

`npm run demo` toont een verzonnen storing waarbij de app iets probeert en daarna een vraag stelt. Een andere kies je met `node src/start.ts --voorbeeld niet-verbonden` (de app lost het zelf op) of `--voorbeeld dns-eigen` (pas na een ja); een onbekende naam geeft de lijst. In de demo verandert er niets aan je laptop.

`node scripts/proef-echt.mjs` meet alleen en toont welke echte proeven er zijn. Met `--ja-de-wifi-mag-wegvallen` maakt het script op je eigen laptop storingen, laat het de app ze oplossen en zet het alles terug. Je wifi valt dan meermaals weg en Windows vraagt om beheerdersrechten.

GitHub draait de gewone tests bij elke push en bouwt dan ook het installatiebestand. Zelf de map met de app klaarzetten kan met `npm run bouw`; die staat daarna in `dist/app`.

De opbouw en de keuzes staan in [docs/specs/app.md](docs/specs/app.md) en [docs/specs/installatie.md](docs/specs/installatie.md).
