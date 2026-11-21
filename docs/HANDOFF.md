# HANDOFF – Kontor

Stand 2026-11-21. Alter Volltext (Phasen 1–4): `docs/archive/HANDOFF-phase1-4.md`. Pläne: `ARCHITECTURE.md`, `ROADMAP.md`.
Feature-Zustände: `STATUS.md`. Folien-Nummern in `review-3b.md` stammen von vor den Morph-Folien (terra ab 8, swiss ab 3: +1). Code-Landkarte: `CODEMAP.md`. Design-Selbstkritik: `design/review-3b.md` (pptx), `design/review-docx.md`.

## Entscheidungen

- Name: Kontor
- Lizenz: Apache-2.0
- Stack: TypeScript/pnpm, Kern ohne native Abhängigkeiten
- Integration: zod-Schemas + `execute()`, MCP und HTTP als Adapter

## Aktueller Stand

Alle Phasen 1–5 sind fertig; am Abend des 21.11. kamen Story-Engine, 4 Themes, Auto-Theme und Storylines dazu (Abschnitt unten). Nichts ist veröffentlicht, nichts committet-veröffentlicht; Spalte „app“ in `STATUS.md` ist leer.
- **pptx:** Archetypen, Animationen, Morph, Bildeffekte, 42 Lint-Regeln; Design-Pass (Phase 3b) abgeschlossen.
- **docx:** Vorlagen (Bericht, DIN-Brief, Angebot, Rechnung, Memo, Protokoll, Lebenslauf), Kommentare, Änderungen, Felder;
  Design-Pass abgeschlossen: natives Diagramm `chart.add`, Seitenbild, Rahmen, Falz-/Lochmarken, `kt:info`, 6 neue Lint-Regeln.
- **xlsx:** Formeln mit Evaluator, Stile, Diagramme, Archetypen, Lint.
- **google:** nur offline (Mocks). Keine Zugangsdaten, nie gegen die echte API gelaufen.
- **Adapter:** `packages/mcp` (stdio, SDK 1.32.2 gepinnt; `@kontor/mcp/tools` ohne SDK) und `packages/http` (Bearer-Token).
  Docs: `agent-guide.md`, `integration.md`.
- **render (neu):** `packages/render` = Konverter für Vorschau und PDF (LibreOffice lokal oder Gotenberg über
  `KONTOR_CONVERTER_URL`). `kontor export <file> --pdf [-o out.pdf]`, Tool `kontor_export` (MCP + HTTP).
  `mcp/src/preview.ts` ist nur noch Re-Export. Gotenberg selbst nie echt angesprochen (nur Fake-fetch).
- **Abschluss-Review (heute):** Morph-Zoom in terra und swiss, Inhaltsverzeichnis im Nahwärme-Bericht,
  CC-BY-Änderungshinweis im Bildnachweis (pptx je Verwendung, docx-Titelbild), Textfolien füllen die Höhe
  (`columns` 4 kurze Spalten -> 2 × 2, `comparison` weitere Abstände, Block optisch mittig; nur Modus `present`).
- **Geprüft (heute):** `pnpm test` 980 grün, 3 übersprungen (40 Dateien); `npx tsc -b` sauber; alle 21 Dateien in
  `out/` gültig (`tools/validate`) und Lint ohne Fehler/Warnungen. Gesehen nur in LibreOffice.

## Starten

```
pnpm install && pnpm build                  # tsc -b
pnpm test 2>&1 | tail -40                   # vitest, alle Pakete
cd examples && pnpm demo:pptx && pnpm demo:docx && pnpm demo:xlsx     # schreibt nach out/ (KONTOR_OFFLINE=1: nur Cache)
cd examples && pnpm demo:story && pnpm demo:accordion && pnpm demo:gallery && pnpm demo:timeline && pnpm demo:carousel && pnpm demo:showcase && pnpm demo:storyline   # out/story-*.pptx, out/storyline-*.pptx
for f in out/*.{pptx,docx,xlsx}; do node tools/validate/validate.mjs -q "$f"; done
tools/preview/preview.sh out/demo-swiss.pptx .tmp/preview/swiss      # LibreOffice-Vorschau
node packages/cli/dist/bin.js inspect out/demo-swiss.pptx --titles
node packages/cli/dist/bin.js lint out/docx-bericht.docx --text
node packages/cli/dist/bin.js describe ops --type docx               # auch pptx, xlsx
node packages/cli/dist/bin.js export out/docx-memo.docx --pdf -o .tmp/memo.pdf   # PDF (LibreOffice)
node packages/mcp/dist/bin.js                                        # MCP-Server (stdio), siehe integration.md
```

Bilder in Decks/Berichten: Openverse/Commons, Cache `.tmp/images-cache`, `KONTOR_OFFLINE=1` = nur Cache.
Die docx-Demos brauchen `@kontor/images` (steht in `examples/package.json`).

## Morph-Showcase (2026-11-21)

`examples/build-morph-deck.ts` → `out/morph-planeten.pptx` (13 Folien, Stil „virale Morph-Folien“: Farbband, Daten-Balken,
Charakterkarten; NASA-Bilder, Zahlen aus dem NASA Planetary Fact Sheet). Morph-Paare prüfen:
`python3 -I tools/validate/morph-pairs.py out/morph-planeten.pptx`. Neu gebaut als `out/morph-planeten-v2.pptx` (ohne Credits-Workaround, Textboxen für echte Arial-Black-Höhe). Abnahme in M365 (Bildschirmpräsentation): Übergänge 1→2 (Planet wächst aus der
Reihe), 4→5 (Band wird Seitenleiste), 5→6 (Balken wächst), 7→8 (Karten steigen auf), 8→11 (Fokusrahmen wandert),
11→12 (Planeten steigen in die Reihe); auf Drehrichtung des Bands und den Titel-Morph achten. Hinweis: Bei `shape.add*` bestimmt `id` den Morph-Namen, `morphKey` (String) wirkt dann nur als Schalter.

## Morph-Ausbau (2026-11-21, autonom)

- **Recherche:** `docs/design/research-morph-youtube.md`, `docs/design/research-morph-tech.md`. Rezept „morph-stage“ steht in `motion.md`, Kurzregel im `agent-guide`.
- **Neu in Kontor (getestet):**
  - Lint `off-slide` akzeptiert geparkte Morph-Formen.
  - `deck.addCredits` passt lange Listen ein.
  - Schriftmaße für Arial Black und Impact (nur angenähert).
  - `shape.update` kann `zoom`/`focus` (Kamera im Bildrahmen), `opacity` und `park`. Ändert sich das Seitenverhältnis, wird ein Bild neu zugeschnitten statt verzerrt.
  - Tests: `packages/pptx/test/picture-frame.test.ts`.
- **Decks:**
  - `out/morph-rams.pptx`, minimalistisch: eine Form wechselt ihre Geometrie, Text morpht wortweise; Skript `examples/build-morph-minimal.ts`.
  - `out/keep/morph-planeten-v1.pptx` ist die vom Nutzer gelobte Fassung.
- **Kino-Deck:** `out/morph-abtauchen.pptx`, Skript `examples/build-morph-cinematic.ts`. Tauchgang bis 10.935 m mit Scroll-Leinwand (Verlauf), Schneeflocken in 2 Parallax-Ebenen, Bullauge, Qualle dunkel → hell mit Zoom, am Ende schrumpft die Leinwand zur Säule. Fakten geprüft: NOAA, MBARI. Die Zonengrenzen unter 1.000 m sind nicht belegt und deshalb nicht genannt.
- **Abnahme in M365:**
  - abtauchen 1→2 (Leinwand scrollt, Bullauge steigt auf), 4→5 (Qualle leuchtet auf, Zoom), 7→8 (Leinwand wird Säule)
  - rams: jeder Übergang (Formwechsel Kreis → abgerundetes Rechteck → Pfeil …, Text morpht wortweise)
- **Stand:** `pnpm test` 980 grün, `tsc -b` sauber, Demo-Decks offline ohne Warnungen. Gelobte Fassung: `out/keep/morph-planeten-v1.pptx`. `shape.addImage` hat jetzt ebenfalls `zoom` und bettet dafür mehr Pixel ein.
- **Nächste Ideen:**
  - 3D-Drehung (`a:scene3d`) für Tür-Reveal und Würfel
  - gebackene Unschärfe als Tiefenwirkung
  - Kontor-Op für „Szene“: geparkte Auftritte automatisch anlegen

## Story-Engine, Themes, Storylines (2026-11-21 abends, autonom bis 20 Uhr)

Arbeitet auf dem lokalen Branch `morph-story-engine` (nicht gepusht).

- **`deck.morphStory` (neu):** baut ein Morph-Deck aus einer Beschreibung statt aus Koordinaten.
  - Eingabe: 2 bis 6 Items, Szenen (`cover`, `lineup`, `spotlight`, `bars`, `cards`, `statement`, `closing`), Look (`bold`, `minimal`, `cinematic`). Schema: `packages/pptx/src/morph/schema.ts`.
  - Engine: `packages/pptx/src/morph/story.ts`, `morphStoryOps()` erzeugt nur vorhandene Ops, kein eigenes XML.
  - Farben und Schriften kommen aus dem Deck-Theme. Ohne Bild zeichnet die Engine eine farbige Scheibe.
  - Test über alle 12 Themes × 3 Looks × 2/4/6 Items, mit Bildern und langen Labels: `packages/pptx/test/morph-story.test.ts`.
- **`deck.morphAccordion` (neu):** 3 bis 5 Leisten, je Folie klappt eine auf. `packages/pptx/src/morph/accordion.ts`, Demo `examples/build-morph-accordion.ts` → `out/story-abtauchen-akkordeon.pptx`. In der Vorschau das stärkste der neuen Decks.
- **`deck.morphGallery` (neu):** Bildraster, je Folie wächst ein Bild zum Vollbild mit Unterschrift. `packages/pptx/src/morph/gallery.ts`, Demo → `out/story-abtauchen-galerie.pptx`.
- **`deck.morphTimeline` (neu):** Stationen auf einer Spur, je Folie eine Station groß. `packages/pptx/src/morph/timeline.ts`, Demo → `out/story-abtauchen-zeitleiste.pptx`.
- **`deck.morphCarousel` (neu, letzte Minuten):** Karten in einer Reihe, die aktive groß, die nächste rückt per Morph nach. `packages/pptx/src/morph/carousel.ts`, Demo → `out/story-abtauchen-karussell.pptx`. Kein Test für Provider-Bilder; auf Folie 1 bleibt links ein Platz leer.
- **Showcase:** `examples/build-showcase.ts` (`pnpm demo:showcase`) → `out/showcase-abtauchen.pptx`, 26 Folien, alle Bausteine nacheinander. Lint: eine `rhythm`-Warnung. Achtung: zwei Ops dürfen sich keine `items`-Liste teilen, `executeAsync` löst Bildverweise an Ort und Stelle auf.
- **Zweites Showcase:** `examples/build-showcase-planeten.ts` (`pnpm demo:showcase2`) → `out/showcase-planeten.pptx`, Theme pop, 20 Folien. Lint: `rhythm` und `min-font-size` (Bildnachweis 11 pt). Im Karussell werden die freigestellten Planetenbilder angeschnitten.
- **Übersicht zum Ansehen:** `out/session-uebersicht/index.html` (Standbilder aller Dateien dieser Session, mit Links) und `out/themes-overview.png` (eine Story in allen 12 Themes). Beides liegt in `out/` und ist nicht im Repo.
- **Storyline-Demo ohne Morph:** `examples/build-storyline-deck.ts` → `out/storyline-lesson-tageslaenge.pptx` (Storyline `lesson`, Theme per `auto` = campus, 15 Folien).
- **Word:** neue Vorlagen `one-pager` und `briefing` (`packages/docx/src/templates/`), Beispiele `out/docx-onepager.docx`, `out/docx-briefing.docx` mit fiktiven Zahlen.
- **Deutsche Decks:** Quellenzeilen beginnen mit „Quelle:“. Diagramm-Formatcodes tragen ein Sprach-Tag (`[$-407]General`, `packages/pptx/src/chart.ts` `localizedFormat`), LibreOffice zeigt damit „1,03“. **In PowerPoint prüfen:** öffnet `out/storyline-lesson-tageslaenge.pptx` ohne Reparaturdialog, Folie 10 mit Komma?
- **Demo-Decks:** `examples/build-morph-story.ts` (`pnpm demo:story`) schreibt `out/story-planeten-pop.pptx`, `story-planeten-noir.pptx`, `story-planeten-swiss.pptx` (ohne Bilder), `story-rams-atelier.pptx`, `story-abtauchen-noir.pptx`. Nur Fakten aus den älteren, geprüften Skripten.
- **6 neue Themes:** `pop`, `noir`, `atelier`, `campus`, `gazette`, `blueprint` in `packages/core/src/themes.ts` (jetzt 12).
- **Excel:** neue Archetypen `comparison-matrix` und `cashflow` (`packages/xlsx/src/archetypes.ts`), Beispiele `out/demo-comparison-matrix.xlsx`, `out/demo-cashflow.xlsx`.
- **`suggestTheme` und `theme: "auto"`:** `deck.create { theme: "auto", topic, tone, purpose, dark }` wählt das Theme über Schlagwörter (`packages/core/src/theme-suggest.ts`). Das ist eine Heuristik.
- **8 Storylines** (`packages/pptx/src/storylines.ts`): Op `deck.storyline { storyline, message, sections }` baut das Geisterdeck; Fragen je Folie über `kontor describe storylines --type pptx`.
- **`doc.create { theme: "auto", topic }`:** wählt für Word-Dokumente das passende helle Theme.
- **Lint:** `layout-monotony`, `rhythm`, `evidence-ratio` und `image-layout-monotony` zählen eine Morph-Kette als eine Szene (mindestens zwei gemeinsame `!!`-Formen); `overlap` ignoriert geparkte Texte.
- **Unabhängige Durchsicht (Fable, nur lesend):** vier Befunde, alle eingearbeitet: `setTheme { theme: "auto" }` nimmt den Titel, `deck.storyline` lehnt zu viele Antworten ab, `value` darf nicht negativ sein, Szenen-Erkennung im Lint enger.
- **Stand:** `pnpm test` 1473 grün, 3 übersprungen (52 Dateien); `npx tsc -b` sauber; 13 neue Dateien in `out/` gültig (`tools/validate`).
- **Nicht gemacht:** Kein Tutorial-Video wurde angesehen. Der Abgleich mit `anti-slop.md` lief über den Lint und meine Durchsicht der Standbilder, nicht Regel für Regel von Hand.
- **Ehrlich:** Die Engine-Decks sind sauber und einheitlich, aber schlichter als die von Hand gebauten Showcases (`morph-planeten`, `morph-abtauchen`). Gesehen nur als Standbilder in LibreOffice; kein Morph ist je in PowerPoint gelaufen.
- **Recherche:** Die Engine stützt sich auf `docs/design/research-morph-youtube.md`. Eine zweite Sammlung aus Suchergebnissen (Videos nicht angesehen) liegt in `docs/design/research-morph-youtube-2.md`.
- **Abnahme in M365 (Bildschirmpräsentation):**
  - `story-planeten-pop`: 1→2 (Erde schrumpft in die Reihe), 2→3 (Erde wächst zur Hauptfigur, Band kippt), 6→7 (Planeten wandern in die Seitenleiste, Balken), 7→8 (Band füllt die Folie)
  - `story-abtauchen-noir`: 3→6 (Fokusrahmen wandert über die Karten)
  - `story-rams-atelier`: 2→3 und 7→8 (Scheibe wächst, dann Satz)
  - `story-abtauchen-akkordeon`: jeder Übergang (Leiste klappt auf, Bildstreifen wächst zum Bild)
  - `story-abtauchen-galerie`: 1→2 (Kachel wächst zum Vollbild), 2→3 (nächstes Bild kommt von der Seite), 5→6 (zurück ins Raster)
  - `story-abtauchen-zeitleiste`: 1→2 (Spur rückt nach oben, Punkt wird groß), 2→3 (Punkt wandert)
- **Offen in der Engine:** Cover im Look cinematic mit sehr langem Titel nicht eigens geprüft; im Look bold reicht ein einzeiliger Spotlight-Titel nah an die Bandkante; Galerie führt Bilder im Nachweis teils doppelt (Raster und Vollbild sind verschieden zugeschnitten); die Galerie passt für Fotos, freigestellte Bilder werden im Raster angeschnitten (mit 5 Planetenbildern in `blueprint` angesehen: Raster gleichmäßig, Anschnitt unschön).
- **Nächste Ideen:**
  - Weitere Techniken aus der zweiten Recherche (Ziffern-Zähler, Navigationsleiste, Spotlight)
  - Scheiben ohne Bild durch Icons (`shape.addIcon`) ersetzen
  - `deck.morphStory` mit Storylines verbinden (Szenenfolge je Storyline)
  - `deck.setTheme` bricht Text nicht neu um: nach einem Theme-Wechsel meldet der Lint Überlauf (gesehen bei pop und noir)

## Offene Abnahme durch den Nutzer (setzt „app“; Ergebnis je Zeile in `STATUS.md` eintragen)

**M365 im Web und Desktop (PowerPoint, Word, Excel), Dateien in `out/`**
1. Alle Dateien öffnen ohne Reparaturdialog? Schrift und Umbruch wie in der LibreOffice-Vorschau?
2. **Morph** (Bildschirmpräsentation): `demo-terra` Folie 7 -> 8 (Apfelfoto wächst zur Nahaufnahme),
   `demo-swiss` Folie 2 -> 3 (Kamerafahrt ins Schiff); der neue Titel erscheint erst nach der Fahrt.
3. **Diagramm „Daten bearbeiten“** öffnet die Tabelle: `demo-terra` 2, 5; `demo-swiss` 4, 7; `demo-editorial` 3, 4, 6;
   `demo-stage` 3; `demo-midnight` 6. Animationen laufen? Fotos in `demo-swiss` schwarzweiß?
4. **`kt:`-IDs überleben das Speichern** (pptx-Namen, docx Content Controls, danach `kontor inspect`) – wichtigste Frage.
5. **Inhaltsverzeichnis:** `docx-bericht-nahwaerme.docx` Seite 2 – in Word „Felder aktualisieren“: Seitenzahlen kommen dazu?
   Dort auch Abbildungsnummern, Querverweis, Bildnachweis „…, zugeschnitten“ auf der Titelseite.
6. **Kommentare und Änderungen:** `docx-entwurf-review.docx` – sichtbar, annehmen/ablehnen möglich?
7. Brief `docx-brief.docx`: Anschrift im DIN-Fenster, Falzmarken; docx-Diagramm (`chart.add`) wird gezeichnet?
8. xlsx: 7 Mappen ohne Reparatur, Formeln rechnen neu; `demo-features`: Datenbalken, Symbolsätze, Threaded Comment, Dropdowns.
9. Bildnachweis-Folien (terra 13, swiss 12, editorial 13, stage 10) nennen Änderungen („modified: cropped, greyscale“).
10. PDF: `kontor export <datei> --pdf` – sieht das PDF aus wie die Vorschau?

**Google:** Zugangsdaten nach `docs/google-setup.md`; `npx vitest run packages/google/test/integration.test.ts`;
Prüfliste `docs/google-compat.md` (Spalte „verified“); Drive-Umwandlung pptx/docx/xlsx; Slides-Import (Schriften,
Bildeffekte sonst `imageEffects: "baked"`, Verläufe, Diagramme); überleben `kt:`-IDs die Umwandlung?

## Bekannte Lücken

- **pptx** (`review-3b.md`): Folientypen A7, A8, C2, C4, D2 fehlen; `comparison`/`closing` haben nur eine Gestalt;
  Textfolien füllen die Höhe jetzt besser (Typo, Abstände, 2 × 2), Lesedecks bleiben bewusst oben bündig; ein Umbau
  mit Bild oder großer Zahl fehlt weiter; Text auf Vollbildern immer in der unteren Zone; Morph-Zoom bleibt
  leicht unscharf (Bild wird für Folie A eingebettet, ca. 2 × Rahmenbreite); Bild-/Diagrammrahmen sind freie
  Formen; `packages/pptx/src/chart.ts` und `packages/core/src/chart.ts` noch nicht zusammengeführt (Achsenanfang als Option).
- **docx** (`review-docx.md`): Diagramm ohne eingebettete Arbeitsmappe, nur 6 Typen, Marker per XML-Ersetzung statt Kern-Option,
  keine Direktbeschriftung; Inhaltsverzeichnis ohne Seitenzahlen (Kontor kann nicht umbrechen); Abbildungen fließen nicht
  (weiße Lücken); Lebenslauf und Memo ohne Handschrift, Marke „grenzwertig“; Dokumentart `letter` nur bei `doc.create`;
  Falzmarken in `headerFirst` (gehen bei Neusetzen verloren); `frame`/Marken nur XSD + LibreOffice, nicht Word.
  Der letzte Stand (H2 fett, doppelter Satz gestrichen) hat keine unabhängige Blindkritik mehr gesehen.
- **Google:** Request-Formen nur gegen Mocks; `kt:`-Zuordnung „assumed“; Google verwirft Content Controls vermutlich
  (zweiter Anker: Lesezeichen); OAuth im Testmodus: Refresh-Token läuft nach 7 Tagen ab.
- **Sonst:** Validator-Ausnahme `a:buSzPct` offen; Gotenberg nie echt getestet; Unsplash/Pexels ohne Schlüssel
  ungeprüft; MCP in echtem Host (Claude Desktop/Code) ungeprüft; Threaded Comments in Excel 365 ungeprüft.
- Animationen und Morph gelten erst nach „app“ als funktionierend.

## Nächste Schritte (Priorität)

1. Befunde der Nutzer-Abnahme einarbeiten (Schrift-Ersatz, Bildeffekte, Content Controls, Reparaturdialoge).
2. pptx-Design: Folientypen A7, A8, C2, C4, D2; zweite Gestalt für `comparison`/`closing`; Textfolien mit Bild/Zahl umbauen.
3. docx: Diagramm mit eingebetteter Arbeitsmappe („Daten bearbeiten“); Inhaltsverzeichnis mit Seitenzahlen.
4. Google-Live-Test (Zugangsdaten, Integrationstest, `google-compat.md`).
5. CLI auf `packages/mcp/src/kinds.ts` umstellen (Dispatch ist dort doppelt).
6. Open-Source-Release vorbereiten (CI, npm-Scope, Contributing) – **nur nach ausdrücklicher Freigabe des Nutzers**.
