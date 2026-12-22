# Wifi checker

[![Tests](https://github.com/SoyPro12/wifi-checker/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/SoyPro12/wifi-checker/actions/workflows/tests.yml)

Werkt je wifi niet? Wifi checker kijkt op je Windows-laptop waar het stukgaat, legt het uit en helpt het op te lossen. Dat werkt ook zonder internet. Werkt alles, dan meet de app je snelheid en zegt wat je kunt verbeteren.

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

**Controle** test vijf schakels na elkaar: je laptop, de wifi, de router, internet en websites. Bij de eerste schakel die niet antwoordt, vertelt de app wat er aan de hand is en wat je kunt doen. Sommige stappen voert ze voor je uit, zoals opnieuw verbinden of de wifi-adapter herstarten. Dat gebeurt alleen als je op de knop drukt.

**Sneller maken** meet je download, upload en reactietijd en bekijkt welke netwerken in de buurt zitten. Je krijgt advies over bijvoorbeeld de band, het kanaal of de plaats van je router.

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

`npm run demo` toont een verzonnen storing. Een andere kies je met `node src/start.ts --voorbeeld dns-eigen`; een onbekende naam geeft de lijst.

GitHub draait deze tests bij elke push en bouwt dan ook het installatiebestand. Zelf de map met de app klaarzetten kan met `npm run bouw`; die staat daarna in `dist/app`.

De opbouw en de keuzes staan in [docs/specs/app.md](docs/specs/app.md) en [docs/specs/installatie.md](docs/specs/installatie.md).
