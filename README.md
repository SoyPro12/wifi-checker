# Wifi checker

Werkt je wifi niet? Wifi checker kijkt op je Windows-laptop waar het stukgaat, legt het uit en helpt het op te lossen. Dat werkt ook zonder internet. Werkt alles, dan meet de app je snelheid en zegt wat je kunt verbeteren.

## Starten

Je hebt Windows 11 en [Node.js](https://nodejs.org) 24 of nieuwer nodig.

```powershell
git clone https://github.com/SoyPro12/wifi-checker.git
cd wifi-checker
npm start
```

De app opent in een eigen venster en stopt als je dat sluit. Doe dit terwijl je internet nog werkt, want daarna start de app ook offline.

Met `npm run snelkoppeling` zet je een snelkoppeling op je bureaublad.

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

De opbouw en de keuzes staan in [docs/specs/app.md](docs/specs/app.md).
