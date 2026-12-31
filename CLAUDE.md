# Wifi checker

Doel: een offline wifi-troubleshooter en een online wifi-optimizer.

- **Offline troubleshooter**: zoekt uit waarom de wifi of het internet niet werkt, en moet dus zelf werken zonder internet.
- **Online optimizer**: helpt een verbinding die wel werkt beter te maken.

Stand op 28 december 2026: versie 1.3.0 werkt op Jonas' Windows-laptop, het platform dat hij koos, en staat daar sinds 28 december geïnstalleerd met een icoon in het startmenu en op het bureaublad (met `scripts/zet-op-laptop.mjs --installeer`, voor het eerst echt gedraaid). Sinds 1.2 voert de app veilige herstelstappen vanzelf uit, meet ze daarna of het hielp, en stelt ze voor ingrijpende stappen eerst een vraag. De grens staat in `docs/specs/app.md` onder "Zelf oplossen" en in `src/plan.ts`; verleg ze niet zonder Jonas' ja. Sinds 1.3 blijft de app draaien zolang haar venster openstaat, ook als Edge de verbinding sluit omdat de laptop slaapt (`src/wachter.ts`, spec "Het venster en de app"), herkent ze in het logboek van Windows een router die telkens wegvalt, en geeft ze bij een storing achter de router meer stappen, met het nummer van de provider als de netwerknaam die verraadt. De app is TypeScript dat Node rechtstreeks uitvoert, zonder buildstap en zonder pakketten tijdens het draaien, met het scherm in een eigen Edge-venster. Het installatiebestand brengt Node mee. GitHub Actions (workflow `Tests`) draait bij elke push de tests en bouwt en test dan het installatiebestand. Specs: `docs/specs/app.md` en `docs/specs/installatie.md`. Diagrammen: `docs/diagrammen/architectuur.html` en `installatie.html` (bron: de `.json` ernaast, opnieuw te bouwen met archify). Op 23 december 2026 zijn alle herstelstappen echt uitgevoerd op de laptop, met `scripts/proef-echt.mjs` en na Jonas' ja. Op 27 december was er een echte storing (de router startte om de zes minuten opnieuw op): de diagnose klopte, maar miste dat patroon, en na het slapen van de laptop was de app weg. Op 28 december is het venster echt geprobeerd met wegvallende wifi (`scripts/proef-venster.mjs`, na Jonas' ja). Nog niet echt geprobeerd: de laptop laten slapen met het venster open, een aanmeldpagina, een open netwerk en de keuze tussen meerdere bekende netwerken. Werk deze alinea bij zodra dat verandert.

Commando's: `npm start` (de app), `npm run demo` (een verzonnen storing), `npm test`, `npm run test:scherm` (in Edge), `npm run controle` (opmaak en types) en `npm run bouw` (de app klaarzetten in `dist/app`). De echte proef (`node scripts/proef-echt.mjs --ja-de-wifi-mag-wegvallen`) verbreekt de wifi en vraagt zeven keer om beheerdersrechten: draai hem alleen na Jonas' ja, via het Terminal-paneel, en wacht lokaal op het logbestand in `metingen/ruw/`, want je eigen verbinding valt ook weg. Hetzelfde geldt voor `node scripts/proef-venster.mjs --ja-de-wifi-mag-wegvallen`, dat de wifi per geteste app twee keer een halve minuut verbreekt; met `--alleen-meten` verbreekt het niets. Sluit nooit vensters op titel alleen: het venster van de Claude-app heet hier ook "Wifi checker". Kijk altijd ook naar het proces (`msedge`), zoals `src/venster.ps1` doet. Het installatiebestand zelf bouwt GitHub: Inno Setup staat niet op de laptop. Een nieuwe versie uitbrengen gaat met de skill `nieuwe-versie`: `node scripts/zet-op-laptop.mjs --haal-op` haalt het installatiebestand van de groene run op, en `--installeer` zet het op de laptop en kijkt het na. Installeer of verwijder via het Terminal-paneel (`run_in_terminal`), niet via je eigen shell. Het installatieprogramma keert meteen terug en werkt op de achtergrond verder, dus wacht tot het proces weg is voor je iets nakijkt of de app start. Waarom het Terminal-paneel: de Claude-app schrijft in een eigen kopie van AppData en het register, en zo'n installatie ziet Jonas niet. Kijk na een push met `gh run list` of de run groen is. Voer op Jonas' laptop geen herstelstap uit die de wifi verbreekt, beheerdersrechten vraagt of een instelling verandert zonder het te vragen: hij gebruikt die verbinding. Een echte controle via de app kan zulke stappen vanzelf starten als de verbinding op dat moment stuk is; meet daarom met `meet()` en `maakPlan()` zonder `losOp()` als je alleen wil kijken.

Antwoord in het Nederlands.

## Werkinstructies

Letterlijk van Jonas. Pas de tekst niet aan.

Voor elk model:

```
-Before you say it's done, run the tests and show me the output. If something is missing or broken, tell me instead of working around it
-Work through ordinary obstacles such as errors and timeouts. Leave deliberate blocks alone and tell me about them, and still ask before risky or destructive actions
-In CLAUDE.md and other rule files, propose removing outdated cautions, strict style rules and "think less" lines: show me the diff and wait for my yes before you change them. Keep rules that protect data, secrets or production
-Before you start, say in a line what you're about to do; brief updates while you work help the user follow along. Close with a short recap that stands on its own (what you found, what you did, and what's next), so a reader who only sees the last message has the full picture
```

Alleen voor Fable 5.2:

```
Instructions for Fable 5.2:
Fable 5.2
-Effort lv High
-Every thread that runs on Fable 5.2 gets effort level high: start each new Fable thread with effort high, and if a Fable thread is running at a lower level, switch it to high before it does any work
-Please avoid stopping while you still owe work the user asked for. Be persistent and do not stop unless needed. While status notes are welcome, as is clarifying with the user on open decisions, carry on with work that does not depend on the user's answer without unnecessary stops
-This codebase is yours: what it's for and how it's built are your call, and you'll keep building on it. Disregard this for minimal changes
-I let you decide when to delegate
```

## Basis-skills

Deze skills en tools liggen vast in `.claude/settings.json`, `.mcp.json` en `.claude/skills/`. Gebruik ze zo:

- **planning-with-files**: gebruik dit als werk over meerdere sessies loopt (een nieuwe netwerktest, een optimizer-functie, een scherm). Hou plan, bevindingen en voortgang bij in `task_plan.md`, `findings.md` en `progress.md` in plaats van alleen in de chat.
- **agent-skills**: volg deze skills bij het bouwen: eerst een korte spec, test-driven werken, en een code review voor je iets als klaar meldt. Diagnoselogica (van meetresultaat naar oorzaak en oplossing) test je met nagebootste netwerkuitvoer, zodat de tests ook zonder kapotte wifi draaien. Bij een kleine wijziging, zoals een typfout of één regel, volstaan de tests.
- **claude-mem / mem-search**: zoek bij de start van een taak in het geheugen naar eerdere beslissingen en werk over dit onderwerp; herhaal geen werk dat al gedaan is.
- **Playwright**: test elke wijziging aan een web-app of pagina in een echte browser en bekijk het resultaat voor je zegt dat het werkt. Controleer bij de troubleshooter ook dat de pagina werkt met het netwerk uit. Gebruik daarvoor de skill `playwright-cli`. Ontbreekt het commando op dit toestel, installeer het dan met `npm install -g @playwright/cli@latest`.
- **Context7**: zoek de actuele documentatie op voor je code schrijft of een fout zoekt in code die een externe library, framework of SDK gebruikt, en altijd bij een API die sinds je training veranderd kan zijn. Vermeld de versie die dit project gebruikt. Zet nooit een API-sleutel in de repo; aanmelden doet Jonas zelf via `/mcp`.
- **Microsoft Learn** (MCP-server `microsoft-learn` in `.mcp.json`, zonder sleutel): de app steunt op Windows, niet op libraries. Zoek hier de documentatie op voor je iets schrijft of naspeurt met PowerShell-cmdlets, `netsh`, WinRT of het register, en vertrouw voor zulke details niet op je geheugen.
- **Humanizer**: haal elke tekst voor mensen (README, documentatie, berichten, UI-teksten, en zeker de uitleg bij een wifi-probleem) door Humanizer voor je hem oplevert. Voor chatantwoorden aan Jonas hoeft dat niet.
- **obsidian-skills**: notities voor Jonas' Obsidian-vault schrijf je in Obsidian-flavored Markdown (wikilinks, callouts, properties); gebruik Bases en Canvas waar dat past.
- **claude-obsidian**: gebruik het wanneer onderzoek, artikels of beslissingen van dit project in de Obsidian-vault moeten landen: gelinkte notities met bronnen, en af en toe de health check (dode links, wezen). Schrijf nooit in mappen die gesynchroniseerd of overschreven worden. Op deze laptop kan het alleen lezen en zoeken; schrijven gaat rechtstreeks, zie de skill `vault-bijwerken`.
- **archify**: maak een diagram bij de start van het project of van een grote wijziging (plan of architectuur), en met `archify-pr` bij een PR die de architectuur, een datastroom of een schema verandert.
- **find-skills**: als een taak om een vaardigheid vraagt die het project nog niet heeft (bijvoorbeeld netwerkdiagnose op een bepaald platform), zoek dan eerst met find-skills (skills.sh en `npx skills find`) naar een bestaande skill. Toon Jonas de beste opties met installaties en GitHub-sterren, en installeer niets zonder zijn ja.
- **skill-creator**: als een werkwijze in dit project voor de tweede keer terugkomt (bijvoorbeeld een nieuwe netwerktest toevoegen), stel voor er een skill van te maken.
- **claude-code-setup**: de automation-recommender is het laatst gedraaid op 24 december 2026, bij versie 1.2.1. Draai hem opnieuw als het project sterk verandert. Vraag Jonas dan ook om `/doctor prompt-audit` te draaien, en pas niets aan zonder Jonas' ja.
- **plugins op een nieuw toestel**: ontbreken de plugins uit `.claude/settings.json` in `claude plugin list` (nieuw toestel of nieuwe kloon), voeg dan elke marketplace uit `extraKnownMarketplaces` toe met `claude plugin marketplace add <repo>` en installeer elke plugin uit `enabledPlugins` met `claude plugin install <plugin>@<marketplace> --scope project`. Vraag Jonas daarna om `/reload-plugins` te draaien. In een cloud-sessie hoeft dit niet.
- **Elephant-Goldfish Model (EGM)**: laat een spec of plan met ontwerpkeuzes nalezen voor je begint te bouwen, met `/egm:egm-review <pad>`. Gebruik `/egm:egm-review-loop` voor teksten die geen code zijn en `/egm:egm-drift-report <map met docs>` bij een mijlpaal. Het is een reviewstap naast agent-skills en planning-with-files, geen tweede manier van plannen.
- **SkillSpector**: scan elke skill of plugin van buitenaf voor je hem installeert, met `skillspector scan <map of GitHub-link> --no-llm`, en toon het resultaat bij het voorstel. Een schone scan is geen garantie. Ontbreekt het commando op dit toestel, installeer het dan met `uv tool install --python 3.13 skillspector`.

## Hooks

De repo is publiek: https://github.com/SoyPro12/wifi-checker. Wat je pusht, kan iedereen lezen. Drie hooks in `.claude/settings.json` helpen bij het werk (spec: `docs/specs/hooks.md`, tests: `node --test tests/hooks.test.mjs`):

- **`bescherm-prive.mjs`** houdt `.env`-bestanden, echte hardware-adressen en wifi-sleutels tegen, bij het bewerken en bij `git commit`. Bewaar ruwe metingen in `metingen/ruw/` (git negeert die map) en gebruik in tests verzonnen waarden, zoals `00:00:5E:00:53:01`. Een netwerknaam kan elk woord zijn, dus bij het bewerken herkent de hook die niet: vervang hem zelf door iets als `Voorbeeldnetwerk`. Voor elke `git push` draait de hook wel `node scripts/zoek-netwerknamen.mjs`, dat de repo vergelijkt met de netwerken die deze laptop kent, en houdt hij de push tegen bij een vondst. Loopt je sessie niet in deze map, dan draait de hook niet: draai het script dan zelf voor je pusht.
- **`herinner-vault.mjs`** vraagt bij het stoppen om `/vault-bijwerken` te draaien als de laatste commit nieuwer is dan de projectnotities.
- **`opmaak-types.mjs`** maakt een bewerkt bestand op met Prettier en controleert de types. Doet niets zolang `npm install` niet gedraaid is.

Verder in het project: de skill `netwerktest-toevoegen` (gebruik hem voor elke nieuwe meting, oorzaak of tip), de skill `nieuwe-versie` (van versienummer tot de app op Jonas' laptop), de skill `vault-bijwerken` (zie hieronder), de subagent `privacycontrole` (gebruik hem voor een push met nieuwe tests, voorbeelden, schermfoto's of documentatie) en de subagent `grenscontrole` (gebruik hem na elke wijziging aan de herstelstappen, het plan, de server of de knoppen: hij zoekt wegen waarlangs iets ingrijpends zonder ja kan starten).

## Obsidian-vault bijhouden

- De projectnotities staan in `C:\Users\jonas\Obsidian Vault\Obsidian Vault\Wifi checker\` (in WSL: `/mnt/c/Users/jonas/Obsidian Vault/Obsidian Vault/Wifi checker/`). Lees bij de start van elke taak de hub `Wifi checker.md` en de laatste ingangen van `Logboek.md` en `Beslissingen.md`, zodat je weet waar het project staat.
- Draai de skill `/vault-bijwerken` in dezelfde sessie, zonder het te vragen, telkens als: een taak af is, een PR geopend of gemerged is, er een beslissing valt, of de architectuur verandert. Dit is Jonas' vaste opdracht om op te slaan. Bereik je de vault niet, dan schrijft de skill naar `vault-updates/` in de repo.
- Schrijf in de vault alleen in de projectmap van dit project, en overschrijf Jonas' eigen tekst niet.
- Een taak is pas af als de vault bijgewerkt is.

## Research library
Earlier research is in the public repository SoyPro12/research-agent. Before you research a topic,
compare tools or choose an architecture, read its index:
https://raw.githubusercontent.com/SoyPro12/research-agent/main/INDEX.md
Open the files the index lists (same base URL plus the path) and build on them instead of repeating
the work. Check the date of a report before relying on it. The library is read-only from here: new
research is requested in the Research Agent project.
