# Spec: drie hooks

Jonas koos deze op 22 december 2026 uit de aanbevelingen van de automation-recommender.

## 1. Privégegevens uit de repo houden (`.claude/hooks/bescherm-prive.mjs`)

Draait voor elke bewerking en voor elk commando met `git commit`.

- Houdt `.env`-bestanden tegen. `.env.example`, `.env.sample` en `.env.template` mogen.
- Houdt ruwe wifi-metingen tegen. Een meting is ruw als er een echt hardware-adres (MAC of BSSID) of een wifi-sleutel uit `netsh` in staat.
- Verzonnen adressen mogen: `00:00:5E:00:53:xx` (gereserveerd voor documentatie), `AA:BB:CC:DD:EE:FF`, en adressen met alleen nullen of alleen F.
- Ruwe metingen mogen wel in `metingen/ruw/`. Git negeert die map.
- Bij een commit kijkt de hook naar alles wat in de commit kan belanden: gewijzigde bestanden en nieuwe bestanden die git niet negeert.

Beperking: een netwerknaam op zich herkent de hook niet, want die kan elk woord zijn. Daarvoor is er `node scripts/zoek-netwerknamen.mjs`. Een commit buiten Claude om gaat niet langs de hook.

## 2. Herinnering aan de vault (`.claude/hooks/herinner-vault.mjs`)

Draait als Claude wil stoppen.

- Is de laatste commit nieuwer dan de laatste wijziging in de projectnotities, dan vraagt de hook één keer per beurt om de vault bij te werken met de skill `/vault-bijwerken`.
- Notities die tot 15 minuten voor de commit zijn bijgewerkt, tellen als bijgewerkt.
- Is de vault niet bereikbaar, dan telt een bestand in `vault-updates/` in de laatste commit, of een nieuw bestand daar.
- Werk zonder commit geeft geen herinnering.

## 3. Opmaak en types (`.claude/hooks/opmaak-types.mjs`)

Draait na elke bewerking met Edit of Write.

- Maakt het bewerkte bestand op met Prettier. `.prettierignore` geldt ook hier.
- Controleert de types van het hele project na een wijziging in `src/`, `web/` of `tests/`.
- Bij een fout ziet Claude de melding. De bewerking blijft staan.
- Doet niets buiten de repo, of als `npm install` nog niet gedraaid is.

Beperking: een bestand dat via een commando verandert, gaat niet langs de hook. Draai dan `npm run opmaak` en `npm run controle`.

## Testen

`node --test tests/hooks.test.mjs`
