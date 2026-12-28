---
name: netwerktest-toevoegen
description: Voegt een nieuwe meting, oorzaak of tip toe aan Wifi checker, van uitlezen tot scherm. Gebruik dit zodra de app iets nieuws moet herkennen of meten, zoals een nieuwe storing, een extra netwerktest, een herstelknop of een optimalisatietip, ook als Jonas alleen een klacht beschrijft die de app niet herkent.
---

# Een netwerktest toevoegen

De app scheidt meten van concluderen. `src/meting/` leest uit, `src/diagnose.ts` en `src/advies.ts` trekken conclusies uit gewone objecten. Daardoor is elke storing na te bootsen zonder kapotte wifi. Hou die scheiding aan.

## Volgorde

1. **Kijk of de gegevens er al zijn** in `Meting` (`src/types.ts`). Vaak is er alleen een nieuwe conclusie nodig, geen nieuwe meting.
2. **Schrijf eerst het voorbeeld en de test.**
   - Oorzaak: een ingang in `metingen` in `src/voorbeelden.ts`, met de oorzaak als sleutel, en de stukke schakel in `STUKKE_SCHAKEL` in `tests/diagnose.test.ts`.
   - Tip: een geval in `tests/advies.test.ts`, met ook een meting waarbij de tip juist wegblijft.
   - Gebruik alleen verzonnen namen en adressen: `Voorbeeldnetwerk`, `Buren A`, `192.0.2.x`, `00:00:5E:00:53:xx`. Moet het adres binnenshuis liggen, zoals voor de pagina van de router, neem dan `192.168.50.1`.
3. **Breid de meting uit**, als dat nodig is (zie hieronder).
4. **Schrijf de conclusie.** De eerste stukke schakel wint, dus de plaats in `diagnose()` telt. Bewijs dat verkeer werkt, gaat altijd voor op een test die niets terugkreeg: een router die ping weigert is niet stuk.
5. **Herstelstap nodig?** Voeg hem toe aan `HERSTEL` in `src/herstel.ts` en aan `HerstelId`, met de kenmerken die kloppen: `beheerder`, `verbreekt`, `blijvend` (met `terug`) of `venster`. Daaruit leidt `src/plan.ts` af of de app de stap vanzelf doet of eerst vraagt. Een stap zonder kenmerken loopt vanzelf, dus leg een nieuwe vanzelf-stap eerst aan Jonas voor. Namen komen uit de meting op de server, nooit van de pagina.
6. **Extra hulp** die pas telt als de eerste stappen niet helpen, hoort in `meer`: blokken met een eigen titel onder de stappen. Daar mogen alleen knoppen staan die een venster openen.
7. **Werk de tabel** in `docs/specs/app.md` bij.
8. **Controleer**: `npm test`, `npm run test:scherm`, `npm run controle`. Bekijk het scherm met `node src/start.ts --voorbeeld <oorzaak>` en doe één echte controle op de laptop.

## Regels voor een meting

- **Tijdslimiet**: elke netwerktest stopt vanzelf. Zonder internet moet de hele controle binnen 15 seconden klaar zijn, dus laat nieuwe tests naast de andere lopen in `meetBereik` of `meet`.
- **Taal**: Windows vertaalt tekstuitvoer. Gebruik een API (.NET of WinRT) of lees waarden in plaats van labels.
- **Snelheid**: `Get-NetIPConfiguration` en `Get-NetAdapter` duren seconden op een laptop met veel virtuele adapters. Meet hoelang een nieuw PowerShell-commando duurt.
- **Rechten**: meten gebeurt zonder beheerdersrechten.
- **Mislukt is iets anders dan nee**: kon een test niet draaien, geef dan `null` terug en trek er geen conclusie uit.
- **Data**: alleen de snelheidstest mag veel data gebruiken. Een nieuwe server op internet eerst aan Jonas voorleggen.

## Teksten

Schrijf voor iemand die met kapotte wifi zit: zeg in de titel wat er stuk is, in de uitleg hoe dat komt, en geef stappen die zonder internet uit te voeren zijn, de makkelijkste eerst. Haal de tekst door Humanizer.
