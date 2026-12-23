---
name: vault-bijwerken
description: Werk de projectnotities in de Obsidian-vault bij. Gebruik dit telkens als een taak af is, een PR geopend of gemerged is, er een beslissing valt of de architectuur verandert, en bij de start van een laptop-sessie als er bestanden in vault-updates/ staan.
---

# De vault bijwerken

Jonas volgt het project via zijn Obsidian-vault, niet via de chat. Wat daar niet staat, weet de volgende sessie niet en Jonas ook niet. Dit is zijn vaste opdracht: je hoeft er niet per keer toestemming voor te vragen.

## Waar

De projectnotities staan in `C:\Users\jonas\Obsidian Vault\Obsidian Vault\Wifi checker\` (in WSL: `/mnt/c/Users/jonas/Obsidian Vault/Obsidian Vault/Wifi checker/`):

- `Wifi checker.md`: de hub, met doel, stack, status en open punten.
- `Logboek.md`: per werksessie of afgewerkte taak een ingang, nieuwste bovenaan.
- `Beslissingen.md`: per beslissing een ingang, nieuwste bovenaan.
- `Architectuur.md`: hoe de app gebouwd is, met de diagrammen.

## Stappen

1. **Kijk eerst wat er al staat.** Lees de hub en de bovenste ingangen van `Logboek.md` en `Beslissingen.md`. Staat het werk van vandaag er al, vul die ingang dan aan in plaats van een tweede te maken.
2. **Logboek**: een ingang `## JJJJ-MM-DD · <onderwerp>` bovenaan, met wat er gedaan is, wat er getest is en wat niet, en links naar commits of PR's. Zeg erbij als iets alleen nagebootst is.
3. **Beslissingen**, als er iets beslist is: datum, wat, waarom, en welke opties afvielen. Zet in de titel wie besliste, `(Jonas)` of `(Claude)`, en bij een keuze van Claude die Jonas nog niet zag `(Claude, te bevestigen)`.
4. **Hub**: werk de status en de open punten bij. Haal een open punt weg zodra het opgelost is.
5. **Architectuur**: alleen bij een structurele wijziging. Bouw het diagram dan opnieuw met archify uit `docs/diagrammen/*.json` en zet de nieuwe afbeelding in de projectmap.
6. Zet `bijgewerkt` in de properties van elke notitie die je aanraakte op vandaag, en `status` als de versie veranderde.

## Hoe je schrijft

- Rechtstreeks als Markdown-bestanden, in Obsidian-flavored Markdown volgens obsidian-skills (properties, wikilinks, callouts). Op deze laptop staat geen WSL en de vault is niet geadopteerd door claude-obsidian: Jonas besliste op 22 december 2026 dat dat zo blijft, dus stel het niet opnieuw voor. claude-obsidian kan hier lezen en zoeken (`/claude-obsidian:wiki-query`), niet schrijven. Verandert dat ooit, gebruik dan `/claude-obsidian:save` voor een beslissing of inzicht en `/claude-obsidian:wiki-ingest` voor bronnen en onderzoek.
- Andere projecten hebben ook een `Logboek.md`, `Beslissingen.md` en `Architectuur.md`. Link daarom met het pad erbij: `[[Wifi checker/Logboek|Logboek]]`.
- De vault is privé, de repo is publiek. Toch horen netwerknamen, hardware-adressen en wifi-sleutels ook niet in de notities: schrijf "het thuisnetwerk".
- Schrijf alleen in de projectmap van dit project. Raak `.obsidian/` en Jonas' andere notities niet aan. Heeft Jonas een notitie zelf aangepast, vul dan aan en overschrijf zijn tekst niet.

## Als je de vault niet bereikt

In een cloud-sessie of op een ander toestel bestaat de map niet. Schrijf de update dan als `vault-updates/JJJJ-MM-DD-<onderwerp>.md` in de repo, met erin voor welke notitie elk stuk bedoeld is, en commit hem mee.

Bij de start van een sessie op de laptop: staan er bestanden in `vault-updates/`, verwerk ze dan eerst in de vault, verwijder ze en commit dat.

## Links nakijken

Doe dit bij elke mijlpaal, of minstens om de paar weken. De lint van claude-obsidian leest alleen een map `wiki/`, en die heeft deze vault niet: rechtstreeks op de vault meldt hij `no-pages-in-scope` en controleert hij niets. Draai hem daarom op een kopie:

```bash
P=$(ls -d ~/.claude/plugins/cache/agricidaniel-claude-obsidian/claude-obsidian/*/ | sort -V | tail -1)
T=$(mktemp -d); mkdir -p "$T/.obsidian" "$T/wiki"
cp -r "/c/Users/jonas/Obsidian Vault/Obsidian Vault/Wifi checker" "$T/wiki/"
python "$P/scripts/claude-obsidian.py" lint --vault "$(cygpath -w "$T")"; rm -rf "$T"
```

Kijk of `pages_scanned` gelijk is aan het aantal notities, en herstel wat er onder `dead_links` en `orphans` staat in de echte projectmap. De melding dat `created`, `updated` en `tags` ontbreken mag je negeren: Jonas' vault gebruikt `bijgewerkt`.
