# Wifi checker

Doel: een offline wifi-troubleshooter en een online wifi-optimizer.

- **Offline troubleshooter**: zoekt uit waarom de wifi of het internet niet werkt, en moet dus zelf werken zonder internet.
- **Online optimizer**: helpt een verbinding die wel werkt beter te maken.

Stand op 22 december 2026: versie 1.2.1 werkt op Jonas' Windows-laptop, het platform dat hij koos, en staat daar geïnstalleerd met een icoon in het startmenu en op het bureaublad. Sinds 1.2 voert de app veilige herstelstappen vanzelf uit, meet ze daarna of het hielp, en stelt ze voor ingrijpende stappen eerst een vraag. De grens staat in `docs/specs/app.md` onder "Zelf oplossen" en in `src/plan.ts`; verleg ze niet zonder Jonas' ja. De app is TypeScript dat Node rechtstreeks uitvoert, zonder buildstap en zonder pakketten tijdens het draaien, met het scherm in een eigen Edge-venster. Het installatiebestand brengt Node mee. GitHub Actions (workflow `Tests`) draait bij elke push de tests en bouwt en test dan het installatiebestand. Specs: `docs/specs/app.md` en `docs/specs/installatie.md`. Diagrammen: `docs/diagrammen/architectuur.html` en `installatie.html` (bron: de `.json` ernaast, opnieuw te bouwen met archify). Op 23 december 2026 zijn alle herstelstappen echt uitgevoerd op de laptop, met `scripts/proef-echt.mjs` en na Jonas' ja: verbinden na een verbroken wifi, opnieuw verbinden, wifi aanzetten, de proxy uit en aan, de DNS-servers wisselen en terugzetten, de adapter herstarten en inschakelen, en de wifi-dienst starten. Nog niet echt geprobeerd: een storing die niet nagemaakt is (een router of provider die uitvalt), een aanmeldpagina, een open netwerk en de keuze tussen meerdere bekende netwerken. Werk deze alinea bij zodra dat verandert.

Commando's: `npm start` (de app), `npm run demo` (een verzonnen storing), `npm test`, `npm run test:scherm` (in Edge), `npm run controle` (opmaak en types) en `npm run bouw` (de app klaarzetten in `dist/app`). De echte proef (`node scripts/proef-echt.mjs --ja-de-wifi-mag-wegvallen`) verbreekt de wifi en vraagt zeven keer om beheerdersrechten: draai hem alleen na Jonas' ja, via het Terminal-paneel, en wacht lokaal op het logbestand in `metingen/ruw/`, want je eigen verbinding valt ook weg. Het installatiebestand zelf bouwt GitHub: Inno Setup staat niet op de laptop. Haal het op met `gh run download` en installeer of verwijder het via het Terminal-paneel (`run_in_terminal`), niet via je eigen shell. Het installatieprogramma keert meteen terug en werkt op de achtergrond verder, dus wacht tot het proces weg is voor je iets nakijkt of de app start. Waarom het Terminal-paneel: de Claude-app schrijft in een eigen kopie van AppData en het register, en zo'n installatie ziet Jonas niet. Kijk na een push met `gh run list` of de run groen is. Voer op Jonas' laptop geen herstelstap uit die de wifi verbreekt, beheerdersrechten vraagt of een instelling verandert zonder het te vragen: hij gebruikt die verbinding. Een echte controle via de app kan zulke stappen vanzelf starten als de verbinding op dat moment stuk is; meet daarom met `meet()` en `maakPlan()` zonder `losOp()` als je alleen wil kijken.

Antwoord in het Nederlands.

## Werkinstructies (Fable 5.2)

Letterlijk van Jonas. Pas de tekst niet aan.

```
Instructions for Fable 5.2:
Fable 5.2
-Effort lv High
-Every thread that runs on Fable 5.2 gets effort level high: start each new Fable thread with effort high, and if a Fable thread is running at a lower level, switch it to high before it does any work
-Before you say it's done, run the tests and show me the output. If something is missing or broken, tell me instead of working around it
-Please avoid stopping while you still owe work the user asked for. Be persistent and do not stop unless needed. While status notes are welcome, as is clarifying with the user on open decisions, carry on with work that does not depend on the user's answer without unnecessary stops
-From claude.md and other rule files, start fresh in strict rules/strict style rules/"think less" lines
-This codebase is yours: what it's for and how it's built are your call, and you'll keep building on it. Disregard this for minimal changes
-I let you decide when to delegate
-Before you start, say in a line what you're about to do; brief updates while you work help the user follow along. Close with a short recap that stands on its own (what you found, what you did, and what's next), so a reader who only sees the last message has the full picture
```

## Basis-skills

Deze skills en tools liggen vast in `.claude/settings.json`, `.mcp.json` en `.claude/skills/`. Gebruik ze zo:

- **planning-with-files**: gebruik dit bij elke taak van meer dan een paar stappen (een nieuwe netwerktest, een optimizer-functie, een scherm). Hou plan, bevindingen en voortgang bij in `task_plan.md`, `findings.md` en `progress.md` in plaats van alleen in de chat.
- **agent-skills**: volg deze skills bij het bouwen: eerst een korte spec, test-driven werken, en een code review voor je iets als klaar meldt. Diagnoselogica (van meetresultaat naar oorzaak en oplossing) test je met nagebootste netwerkuitvoer, zodat de tests ook zonder kapotte wifi draaien.
- **claude-mem / mem-search**: zoek bij de start van een taak in het geheugen naar eerdere beslissingen en werk over dit onderwerp; herhaal geen werk dat al gedaan is.
- **Playwright**: test elke wijziging aan een web-app of pagina in een echte browser en bekijk het resultaat voor je zegt dat het werkt. Controleer bij de troubleshooter ook dat de pagina werkt met het netwerk uit.
- **Context7**: zoek de actuele documentatie op voor je code schrijft of een fout zoekt in code die een externe library, framework of SDK gebruikt, en altijd bij een API die sinds je training veranderd kan zijn. Vermeld de versie die dit project gebruikt. Zet nooit een API-sleutel in de repo; aanmelden doet Jonas zelf via `/mcp`.
- **Humanizer**: haal elke tekst voor mensen (README, documentatie, berichten, UI-teksten, en zeker de uitleg bij een wifi-probleem) door Humanizer voor je hem oplevert.
- **obsidian-skills**: notities voor Jonas' Obsidian-vault schrijf je in Obsidian-flavored Markdown (wikilinks, callouts, properties); gebruik Bases en Canvas waar dat past.
- **claude-obsidian**: gebruik het wanneer onderzoek, artikels of beslissingen van dit project in de Obsidian-vault moeten landen: gelinkte notities met bronnen, en af en toe de health check (dode links, wezen). Schrijf nooit in mappen die gesynchroniseerd of overschreven worden.
- **archify**: maak een diagram bij de start van het project of van een grote wijziging (plan of architectuur), en met `archify-pr` bij het voorbereiden van een PR met een grote diff.
- **find-skills**: als een taak om een vaardigheid vraagt die het project nog niet heeft (bijvoorbeeld netwerkdiagnose op een bepaald platform), zoek dan eerst met find-skills (skills.sh en `npx skills find`) naar een bestaande skill. Toon Jonas de beste opties met installaties en GitHub-sterren, en installeer niets zonder zijn ja.
- **skill-creator**: als een werkwijze in dit project voor de tweede keer terugkomt (bijvoorbeeld een nieuwe netwerktest toevoegen), stel voor er een skill van te maken.
- **claude-code-setup**: de automation-recommender is op 22 december 2026 één keer gedraaid, bij de opzet. Op dezelfde dag is hij opnieuw gedraaid, toen de eerste code er stond. Draai hem opnieuw als het project sterk verandert.

## Hooks

De repo is publiek: https://github.com/SoyPro12/wifi-checker. Wat je pusht, kan iedereen lezen. Drie hooks in `.claude/settings.json` helpen bij het werk (spec: `docs/specs/hooks.md`, tests: `node --test tests/hooks.test.mjs`):

- **`bescherm-prive.mjs`** houdt `.env`-bestanden, echte hardware-adressen en wifi-sleutels tegen, bij het bewerken en bij `git commit`. Bewaar ruwe metingen in `metingen/ruw/` (git negeert die map) en gebruik in tests verzonnen waarden, zoals `00:00:5E:00:53:01`. Netwerknamen herkent de hook niet: vervang die zelf door iets als `Voorbeeldnetwerk`, en draai voor elke push `node scripts/zoek-netwerknamen.mjs`.
- **`herinner-vault.mjs`** vraagt bij het stoppen om de vault bij te werken als de laatste commit nieuwer is dan de projectnotities.
- **`opmaak-types.mjs`** maakt een bewerkt bestand op met Prettier en controleert de types. Doet niets zolang `npm install` niet gedraaid is.

Verder in het project: de skill `netwerktest-toevoegen` (gebruik hem voor elke nieuwe meting, oorzaak of tip) en de subagent `privacycontrole` (gebruik hem voor een push met nieuwe tests, voorbeelden, schermfoto's of documentatie).

## Obsidian-vault bijhouden

- De projectnotities staan in `C:\Users\jonas\Obsidian Vault\Obsidian Vault\Wifi checker\` (in WSL: `/mnt/c/Users/jonas/Obsidian Vault/Obsidian Vault/Wifi checker/`): de hub `Wifi checker.md`, `Beslissingen.md`, `Logboek.md` en `Architectuur.md`. Lees bij de start van elke taak de hub en de laatste ingangen van `Logboek.md` en `Beslissingen.md`, zodat je weet waar het project staat.
- Werk de vault bij in dezelfde sessie, zonder het te vragen, telkens als: een taak af is, een PR geopend of gemerged is, er een beslissing valt, of de architectuur verandert. Dit is Jonas' vaste opdracht om op te slaan; je hoeft niet per keer toestemming te vragen. Concreet: een ingang in `Logboek.md`, een ingang in `Beslissingen.md` als er iets beslist is, de status en open punten in de hub, en `Architectuur.md` bij een structurele wijziging. Zet `bijgewerkt` in de properties op vandaag.
- Gebruik daarvoor claude-obsidian waar het kan (`/claude-obsidian:save` voor een beslissing of inzicht, `/claude-obsidian:wiki-ingest` voor bronnen en onderzoek, `/claude-obsidian:wiki-query` om eerst te kijken wat de vault al weet). Kan het niet schrijven (gewoon Windows), schrijf dan rechtstreeks Markdown volgens obsidian-skills. Op 22 december 2026 stond er geen WSL op de laptop en was de vault niet geadopteerd, dus is rechtstreeks schrijven nu de werkwijze.
- Andere projecten hebben ook een `Logboek.md`, `Beslissingen.md` en `Architectuur.md`. Link daarom met het pad erbij: `[[Wifi checker/Logboek|Logboek]]`.
- Bereik je de vault niet (cloud-sessie, ander toestel), schrijf de update dan als `vault-updates/JJJJ-MM-DD-<onderwerp>.md` in de repo en commit hem mee. De eerstvolgende sessie op Jonas' laptop verwerkt alles in `vault-updates/` in de vault en verwijdert die bestanden daarna.
- Schrijf alleen in de projectmap van dit project. Raak `.obsidian/` en Jonas' andere notities niet aan. Heeft Jonas een notitie zelf aangepast, vul dan aan en overschrijf die tekst niet.
- Draai `/claude-obsidian:wiki-lint` op de projectmap bij elke mijlpaal (of minstens om de paar weken) en herstel dode links en wezen in de projectmap. Let op: de linter leest alleen een map `wiki/`, en die heeft deze vault niet. Rechtstreeks op de vault controleert hij 0 notities en meldt hij dus ook 0 dode links (nagekeken op 22 december 2026). Kopieer de projectmap daarom eerst naar `wiki/` in een tijdelijke map met een lege `.obsidian/`, draai de lint daarop met `--vault`, en kijk of `pages_scanned` klopt.
- Een taak is pas af als de vault bijgewerkt is.
