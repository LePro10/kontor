# Umsetzungsplan Phase 3b: Redesign von `core` und `pptx`

Stand 2026-11-20. Begründungen verweisen auf `anti-slop.md` (Kennungen V, T, S, A), `spec-slides.md`, `motion.md`,
`images.md` und `corpus.md`. Aufwand: S = bis ein halber Tag, M = ein bis zwei Tage, L = mehrere Tage.

Vorbedingung laut `docs/HANDOFF.md`: Phase 3b startet, wenn der XLSX-Agent fertig ist, weil er eventuell Chart-Code
aus `packages/pptx` verschiebt.

## Reihenfolge

Die Punkte sind nach Wirkung pro Aufwand sortiert. 1 bis 3 beseitigen die sichtbarsten KI-Merkmale und hängen von
nichts ab. 4 und 5 ändern die Grundlage (Tokens, Layouts), auf der 6 bis 8 aufbauen.

| Nr. | Änderung | Pakete | Aufwand | hängt ab von |
|---|---|---|---|---|
| 1 | Label, Zierlinien und automatische Akzentfärbung entfernen | pptx | S | – |
| 2 | Anti-Slop-Lint, erste Welle | core, pptx | M | – |
| 3 | Animation: Pfad, Abbremsen, Staffelung, Rezepte | pptx | M | – |
| 4 | Deck-Modus, Größenskala, Raster-Tokens | core, pptx | M | – |
| 5 | Echte Layouts mit Platzhaltern | pptx | L | 4 |
| 6 | Bilder: Provider, Suche, Behandlung, Lint | neues Paket `images`, core, pptx, cli | L | – |
| 7 | Neue Folientypen und Rotation statt Zufall | pptx | L | 4, 5 |
| 8 | Storytelling-Operationen | pptx, cli | M | 7 |
| 9 | Themes überarbeiten, Schrift-Ziele, Metriken | core | M | 4 |
| 10 | Icons als native Form, SVG mit PNG-Rückfall | images, pptx | M | 6 |
| 11 | Demo-Decks neu bauen und abnehmen | examples | M | 1–9 |
| 12 | Design-Pass für DOCX-Vorlagen | docx | M | 9 |

## 1. Label, Zierlinien und automatische Akzentfärbung entfernen

- **Was:** In `packages/pptx/src/archetypes/builder.ts` entfallen `Builder.kicker()` und der Label-Teil von
  `Builder.header()`. Das Inhaltsfeld `kicker` wird in allen Archetypen (`archetypes/index.ts`) gestrichen; wer es
  noch sendet, bekommt `invalid_content` mit dem Hinweis auf `status` und `deck.setSections`.
  `accentEmphasis()` färbt nicht mehr selbst: Das Feld `emphasis` nimmt höchstens drei Wörter, die der Agent nennt.
  `ThemeStyle.decor` (`rule`, `bar`, `dot`, `edge`) gilt nur noch für Titel- und Kapitelfolien. Die Haarlinien in
  `title`, `bullets`, `kpi` und `two-column` entfallen; Linien bleiben in Tabellen und als Spaltenkopf in D1.
- **Neu:** optionales Feld `status` (Feld oben rechts) und der Tracker aus `deck.setSections`.
- **Warum:** V1 (31 von 45 Folien), V2, V6. Im Korpus hat kein Vortragsdeck ein Label; Lesedecks nutzen es als
  Tracker (McKinsey, State of AI) oder Status (Microsoft).
- **Fertig, wenn:** kein Demo-Deck ein Label oder eine Zierlinie außerhalb von Tabellen, Titel und Kapitel hat;
  Tests für `status` und Tracker grün.

## 2. Anti-Slop-Lint, erste Welle

- **Was:** neue Regeln in `packages/pptx/src/lint.ts`, Wortlisten in `packages/core/src/lint.ts` neben
  `findStockPhrases`. Jede Regel hat Optionen für ihre Schwellen.

| Regel | Stufe | Merkmal |
|---|---|---|
| `kicker-overuse` | Warnung, Fehler bei Folientyp-Wort | V1 |
| `accent-phrase-overuse` | Warnung | V2 |
| `kpi-row` | Hinweis, ab 2. Folie Warnung | V3 |
| `decor-lines` | Warnung | V6 |
| `card-grid` | Hinweis, ab 3. Folie Warnung | V7 |
| `type-scale` | Warnung | V8 |
| `layout-monotony` | Warnung | V10 |
| `title-claim`, `title-pattern`, `title-lines` | Warnung, Hinweis, Warnung | T1, T2 |
| `closing-cliche` | Hinweis | T4 |
| `missing-source` | je Modus | T6 |
| `title-placeholder` | Warnung | S1 |
| `archetype-bingo`, `evidence-ratio` | Hinweis, Warnung | S2, S4 |
| `anim-uniform`, `anim-easing`, `anim-clicks`, `anim-timing`, `anim-gimmick`, `morph-start-state`, `transition-mix` | siehe `anti-slop.md` | A1–A7 |
| `color-count` | Warnung | `spec-slides.md` 4; in `docs/STATUS.md` als offen geführt |

- Schwellen: maßgeblich ist die Tabelle in `spec-slides.md`, Abschnitt 10.
- Dazu: `stock-phrases` um deutsche Floskeln, Stakkato-Dreier und Gedankenstrich-Titel erweitern (T3, T5).
- Bildregeln (`placeholder-image`, `image-layout-monotony`, `image-attribution`, `icon-overuse`) kommen mit Punkt 6.
- **Warum zuerst:** Der Lint ist die Rückmeldung an den Agenten (`docs/ARCHITECTURE.md`, Leitprinzip 5). Mit ihm
  lassen sich die folgenden Schritte messen: Die heutigen Demo-Decks müssen die Befunde aus `anti-slop.md` auslösen.
- **Fertig, wenn:** ein Test je Regel mit Positiv- und Negativfall; die vier heutigen Demo-Decks als Fixture melden
  mindestens die im Audit gezählten Befunde (31 Folien mit Label, 64 von 68 Effekten `fade`, 30 Klicks, 45 Folien
  ohne Titel-Platzhalter, zwei Decks mit gemischten Übergängen).

## 3. Animation

- **Was in `packages/pptx/src/anim.ts`:**
  - `EffectSpec` erhält `accel` und `decel` (0 bis 100000), geschrieben als Attribute am Effekt-`p:cTn`.
  - neuer Effekt `path` (`presetClass="path"`, `presetID="42"`) mit `dx` und `dy` als Bruchteil der Folie;
    erzeugt `p:animMotion` nach dem Muster in `motion.md`, Pfad endet immer bei `0 0`.
  - zwei Effekte auf einer Form: je Effekt ein `p:bldP` mit eigener `grpId`.
  - `EMPHASIS_EFFECTS` bleibt, aber `spin` und `pulse` lösen `anim-gimmick` aus.
- **Neue Operation `anim.preset`:** `{ slide, preset: "enter" | "stagger" | "diagram-steps" | "focus" | "reveal" |
  "compare" | "data-build" | "morph-zoom", targets: [...] }`. Werte aus den Tokens `theme.motion` (`motion.md`).
- **`Builder.animate()`:** Standard wird das Paar aus `fade` 500 ms und Pfad 600 ms mit `decel: 100000`, Trigger
  `withPrevious` ab Folienbeginn. Die Archetypen rufen `anim.preset` auf statt einzelner Effekte. Im Modus `read`
  setzen sie keine Auftritte.
- **Übergänge:** Standard `fade` mit `p14:dur="700"`; Morph mit `option="byObject"`.
- **Warum:** A1 bis A5. Gemessen an 562 Effekten aus vier Microsoft-Decks.
- **Risiko:** Für den Pfad gibt es wörtliche Vorlagen (Microsoft-Decks, 13 Fälle in `.tmp/research`). Nicht belegt
  sind Ausgang `fly` und `wipe` (siehe `docs/STATUS.md`) und der Diagramm-Aufbau je Reihe; beides bleibt draußen.
- **Fertig, wenn:** XSD-gültig; Struktur stimmt mit dem Auszug in `motion.md` überein (Test gegen eine Fixture aus
  dem Microsoft-Deck); der Nutzer hat `enter` und `stagger` in PowerPoint bestätigt (Spalte **app**).

## 4. Deck-Modus, Größenskala, Raster-Tokens

- **Was in `packages/core/src/themes.ts`:**
  - `TextStyleName` schrumpft von 11 auf 7 Stufen: `display`, `title`, `heading`, `lead`, `body`, `small`, `note`.
    `kpi`, `kicker`, `quote`, `caption`, `h1` bis `h3` werden abgebildet oder entfallen (Tabelle in `spec-slides.md` 3).
  - Jedes Theme trägt zwei Skalen und zwei Raster (`present`, `read`) mit den Werten aus `spec-slides.md` 2 und 3.
  - `ThemeGrid` erhält `titleTop`, `bodyTop`, `footerBaseline`, `rows`.
  - neue Sektionen `motion` (Punkt 3) und `imageTreatment` (Punkt 6); `target` für die Schriftwahl (Punkt 9).
- **Was in `pptx`:** `deck.create` nimmt `mode`; gespeichert in den Dokumenteigenschaften (`customPropsXml`).
  `min-font-size` und `text-density` lesen den Modus.
- **Warum:** V8 (12 Größen statt 4 bis 7), Trennung Vortrag und Lesedeck (`corpus.md`, Methode).
- **Fertig, wenn:** kein Archetyp eine Größe außerhalb der Skala setzt; `type-scale` meldet 0 Befunde auf neuen Decks.

## 5. Echte Layouts mit Platzhaltern

- **Was:** `deck.create` schreibt die 12 Layouts aus `spec-slides.md` 5 (heute: 2 Layouts, genutzt wird nur
  „Blank“). Archetypen wählen ein Layout über `Deck.layoutPart()` und füllen Titel und Text in Platzhalter
  (`p:ph type="title"` und so weiter). Die `kt:`-Namen bleiben an den Platzhalter-Shapes. Freie Formen wie bisher.
- **Warum:** S1. In PowerPoint füllt sich die Gliederungsansicht, Screenreader finden Titel, Layout- und
  Designwechsel greifen. Alle untersuchten Microsoft-Decks arbeiten so.
- **Risiko:** größter Eingriff in `shapes.ts`, `text.ts` und die Messung (Platzhalter erben Größe und Farbe vom
  Layout). Round-Trip-Test und Validator müssen danach unverändert bestehen. Bestehende Dateien mit „Blank“-Folien
  bleiben lesbar und bearbeitbar.
- **Fertig, wenn:** jede Archetyp-Folie einen Titel-Platzhalter hat; `title-placeholder` meldet 0; der Nutzer sieht
  in PowerPoint die Titel in der Gliederung.

## 6. Bilder

- **Was:** neues Paket `@kontor/images` (ohne native Abhängigkeiten) nach `images.md`:
  - Provider `local`, `openverse`, `commons`, `pexels`, `unsplash`, `pixabay`; Typen in `@kontor/core`.
  - Operationen `image.search` und `deck.addCredits`; `shape.addImage` nimmt `src: { provider, id }`, dazu
    `treatment` und automatischen Fokus.
  - Bildbearbeitung mit `jimp`: Skalieren vor dem Einbetten, Messungen für den Lint, eingerechnete Behandlung für
    Ziele ohne DrawingML-Effekte.
  - `packages/pptx/src/image.ts`: `a:grayscl`, `a:duotone`, `a:lum` im `a:blip`.
  - Lint: `placeholder-image`, `image-layout-monotony`, `image-attribution`; `contrast` misst auch Text auf Bild;
    `off-slide` erlaubt Anschnitt.
  - CLI und MCP laden `.env` und reichen Provider an `execute()` weiter.
- **Warum:** V4, V5, S4. Kein Demo-Deck hat ein echtes Bild; der Nutzer verlangt ausdrücklich echte Bilder.
- **Risiko:** Lizenzbedingungen (vor allem Unsplash, siehe `images.md`), Netzabhängigkeit in Tests (Provider
  bekommen aufgezeichnete Antworten als Fixture).
- **Fertig, wenn:** `image.search` ohne Schlüssel über Openverse Ergebnisse liefert; ein eingebettetes Bild trägt
  Nachweis in Notizen und Alternativtext; `placeholder-image` schlägt bei `abstractImage` aus `examples/png.ts` an.

## 7. Neue Folientypen und Rotation statt Zufall

- **Was in `packages/pptx/src/archetypes/index.ts`:**
  - neue Varianten nach `spec-slides.md` 7. Vorrang haben die mit dem größten Abstand zu heute: A6
    (Screenshot im Rahmen), A2 (Vollbild mit Farbfeld), A5 (Bildreihe), B1 bis B4 (Diagramm mit Titel, Unterzeile,
    Quelle, Kommentar), B5 (Zahlentabelle), D1 (Vergleich ohne Karten), F1 (eine Zeile), F2 (Zitat ohne
    Anführungszeichen-Zierde), F6 (Zusammenfassung).
  - `kpi`, `timeline`, `quote` bleiben, mit den Auflagen aus dem Lint (Quelle, echte Daten).
  - `applyArchetype()` wählt die Variante nicht mehr mit `Math.floor(rnd() * archetype.variants)`, sondern nach der
    Signatur, die im Deck am längsten nicht vorkam. Der Seed bestimmt einmalig das Deck-Rezept (`spec-slides.md` 8).
- **Warum:** S2, V10, V3, V7.
- **Fertig, wenn:** `layout-monotony` und `archetype-bingo` auf den neuen Demo-Decks 0 Befunde melden; jede Variante
  hat einen Layout-Test (Grenzen, Overflow) wie die bestehenden.

## 8. Storytelling-Operationen

- **Was:** `deck.outline` (Ghost Deck mit `kt:todo`-Formen), `deck.setSections` (Kapitel, Tracker, Kapitelfolien),
  Regel `ghost-unresolved`, `kontor inspect --titles`. Inhalts-Schemas: `source`, `unit`, `callout`, `status`,
  `emphasis`; Beschreibung von `title` als Aussage (`spec-slides.md` 9).
- **Warum:** T1, S3, T6. Die Titelfolge ist bei Evans, OECD und McKinsey die Zusammenfassung des Decks.
- **Fertig, wenn:** ein Agent aus einer `deck.outline` ein Deck füllen kann und `inspect --titles` die
  Argumentation zeigt; der Operationskatalog (`kontor describe ops`) nennt die Regeln für Titel.

## 9. Themes, Schrift-Ziele, Metriken

- **Themes:** `editorial` und `terra` sehen den Copilot-, Claude-Design- und Gamma-Folien von 2026 sehr ähnlich
  (V9). Der Beleg ist dünn: drei Bildschirmfotos aus zwei Artikeln, eines davon mit gewählter Stilrichtung
  (`anti-slop.md`, „Befundlage“). Deshalb ist das ein Vorschlag, über den der Nutzer entscheidet, kein Befund,
  der die Themes zwingend erledigt. Vorschlag:
  - `editorial` behält Georgia und Arial, wechselt aber auf weißen Grund `#FFFFFF`, Text `#1A1A1A` und eine
    kräftige Akzentfarbe statt Petrol auf Creme.
  - `terra` wird ersetzt durch ein Theme „ink“: Text in dunkler Markenfarbe statt Schwarz (Vorbild Novo, Siemens),
    eine Farbe in vier Stufen für Daten.
  - `swiss` und `midnight` bleiben; `midnight` bekommt Screenshot-Rahmen statt Kartenflächen.
  - neu „stage“: schwarzer Grund, eine Familie, vier Größen (Vorbild Apple, NVIDIA).
- **Schrift-Ziel:** `theme.target` mit `portable`, `microsoft`, `google` und der Regel `font-target`. Erste
  Microsoft-Paare: Aptos Display mit Aptos; Posterama mit Daytona; Biome (belegt durch Microsoft-Vorlagen).
- **Metriken:** `measureText` kennt nur vier Familien. Nötig: ein Werkzeug, das aus einer Schriftdatei des Nutzers
  eine Metrik-Tabelle erzeugt (`kontor fonts add datei.ttf`), fertige Tabellen für die OFL-Schriften des
  Google-Ziels und ein Ersatzwert mit 8 % Aufschlag samt Hinweis, wenn Metriken fehlen. Ob Tabellen für
  Microsoft-Cloud-Schriften mitgeliefert werden dürfen, ist eine Lizenzfrage und offen.
- **Fertig, wenn:** der Nutzer über die Themes entschieden hat und, falls er zustimmt, kein Theme mehr Creme mit
  Terrakotta oder Petrol kombiniert; `font-target` und der Hinweis bei
  fehlenden Metriken getestet sind.

## 10. Icons

- **Was:** `shape.addIcon { name, set }` schreibt das Icon als `a:custGeom` in Themefarbe; beliebige SVGs gehen über
  `asvg:svgBlip` mit PNG aus `@resvg/resvg-wasm`. Regel `icon-overuse`.
- **Warum:** Icons kommen im Korpus als Katalog gleichrangiger Dinge vor (Novo, IPCC, Microsoft); als native Form
  bleiben sie bearbeitbar und folgen dem Theme.
- **Fertig, wenn:** 20 Icons aus zwei Sets XSD-gültig erzeugt und in der Vorschau korrekt sind.

## 11. Demo-Decks neu bauen

- **Was:** `examples/build-demo-decks.ts` mit echten Bildern (über Fixture-Provider, damit der Build ohne Netz
  läuft), `abstractImage` aus `examples/png.ts` entfällt. Je ein Deck im Modus `present` und `read`.
- **Messlatte** (alle Werte aus dem Lint bzw. `pptx_stats.py`):

| Kennzahl | heute | Ziel |
|---|---|---|
| Folien mit Label über dem Titel | 31 von 45 | 0, außer Tracker im Lesedeck |
| echte Bilder | 0 | mindestens 1 je 4 Folien (`present`) |
| Folien mit Beleg (Bild, Diagramm, Tabelle) | 6 von 45 | mindestens 30 % (`read`), 20 % (`present`) |
| Schriftgrößen je Deck | 12 | höchstens 7 |
| genutzte Layouts | 1 („Blank“) | mindestens 5 |
| Anteil `fade` ohne Bewegung | 94 % (64 von 68) | unter 50 % |
| Effekte mit Klick | 44 % (30 von 68) | unter 15 % |
| Effekte mit Abbremsen | 0 | alle Bewegungen |
| Übergangsarten je Deck neben Morph | bis zu 3 | 1 |
| Titel als Aussage (`title-claim`) | nicht geprüft | 0 Warnungen und Hinweise; zusätzlich Durchsicht von Hand, weil die Regel nur Länge und Verb prüft |

- **Abnahme:** Der Nutzer sieht die Decks in PowerPoint und entscheidet. Nur er setzt **app**.

## 12. Design-Pass für DOCX

Nach `spec-documents.md`: Satzspiegel, Stile, Tabellen, Titelseite, DIN-Brief Form A und B, Angebot. Zuständig ist
der DOCX-Agent; dieser Plan liefert nur die Werte.

## Was ausdrücklich nicht getan wird

- Keine Ausgabe als Bildfolien (wie die IR-Decks von Microsoft): Das widerspräche „Die Datei ist die Wahrheit“.
- Keine KI-generierten Fotos von Menschen, Produkten oder Orten.
- Keine weiteren Effekte ohne wörtliche PowerPoint-Vorlage.
- Kein Mitliefern ganzer Icon-Bibliotheken oder fremder Schriftdateien.

## Offene Fragen an den Leiter und den Nutzer

1. **App-Abnahme:** Animation, Morph, DrawingML-Bildeffekte und Platzhalter in PowerPoint Desktop und Web sowie
   nach dem Import in Google Slides. Davon hängt ab, ob Bildbehandlung in die Pixel gerechnet werden muss.
2. **Lizenzen:** volle Lizenztexte von Unsplash, Pexels und Pixabay (bisher nur Kurzfassungen gelesen, siehe
   `images.md`); Unsplash-Richtlinie zum Einbetten; MPL-2.0 für `@resvg/resvg-wasm`; Metrik-Tabellen für
   Microsoft-Cloud-Schriften.
3. **Schriften in Google Slides:** Times New Roman, Verdana und Trebuchet MS dort bestätigen.
4. **Standardmodus:** `present` als Standard von `deck.create` ist ein Vorschlag. Agenten erzeugen oft Decks zum
   Verschicken; falls das der Hauptfall ist, sollte `read` Standard sein.
5. **Themes:** Sollen `editorial` und `terra` umgebaut werden (Punkt 9)? Der Beleg dafür ist dünn; die Antwort
   hängt am Geschmack des Nutzers.
6. **Bestehende Aufrufer:** Das Streichen von `kicker` bricht bestehende Operationen. Alternative: Feld eine
   Version lang annehmen, ignorieren und per Lint melden.
