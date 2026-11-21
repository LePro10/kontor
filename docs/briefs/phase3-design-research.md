# Brief Phase 3a: Tiefe Design-Recherche – „Warum sieht es nach KI aus, und wie machen es Profis?“

## Anlass: Feedback des Nutzers zu den Demo-Decks

> „Das sieht immer noch nach KI aus. Ich will echte Bilder, bessere Animationen und weniger KI-Eigenschaften.
> Analysiere wirklich zutiefst, wie professionelle Dokumente und PowerPoints aufgebaut sind.“

Die aktuellen Decks liegen in `out/demo-*.pptx`. Vorschau: `tools/preview/preview.sh`.

## Beobachtungen des Leiters (Startpunkte, keine fertigen Schlüsse – prüfe sie selbst)

- Auf fast jeder Folie steht über der Überschrift ein kleines, gesperrtes Großbuchstaben-Label in der
  Akzentfarbe, z. B. „THESIS“, „OUTCOME“, „PIPELINE“. Typisches LLM-Muster.
- Überschriften, in denen ein Halbsatz in Akzentfarbe hervorgehoben ist.
- Wiederkehrende Muster:
  - KPI-Dreierreihe mit riesigen Zahlen
  - Timeline mit vier Punkten
  - Zitat-Folie
  - „Questions?“ als Schlussfolie
  - dünne Deko-Linien überall
- Alles ist linksbündig nach demselben Raster gebaut. Jede Folie folgt derselben Schablone.
- Die Platzhalterbilder sind unscharfe Farbverläufe. Echte Fotos, Screenshots, Diagramme und Icons fehlen.
- Die Animationen sind generisch: alles fadet ein. Sie erzählen nichts.

## Auftrag

Gründliche, belegte Recherche mit **echten Artefakten**, nicht aus dem Gedächtnis. Schreibe die Ergebnisse
nach `docs/design/` (deutsch, konkret, mit Zahlen).

### 1. Korpus professioneller Arbeiten sammeln und analysieren

Ziel: 15–30 Decks und 10–15 Dokumente. Ablage in `.tmp/design-corpus/` (nicht im Repo, Quellen notieren).

**Decks** aus öffentlichen Quellen, z. B.:

- Investor-, Strategie- und Keynote-Decks bekannter Firmen als PDF/PPTX
- McKinsey-, BCG- und Bain-Publikationen
- Pitch-Decks bekannter Startups
- Duarte- und Nancy-Duarte-Material
- Präsentationen von Design-Studios
- Apple-, Stripe- und Linear-artige Keynote-Ästhetik
- TED-Folien
- Regierungs- und Forschungspräsentationen

**Dokumente:**

- Geschäftsberichte
- Whitepaper
- gut gesetzte Berichte (z. B. Stripe Annual Letter, gute Behördenberichte, Consulting-Reports)
- professionelle Briefe und Angebote

**Analyse:**

- Rendere Seiten mit `pdftoppm` bzw. `tools/preview`. Bilder vor dem Ansehen mit `sips -Z 1000` verkleinern,
  mehrere Seiten als Montage.
- Bei echten .pptx zusätzlich die Struktur lesen:
  - Master und Layouts
  - wie Animationen eingesetzt werden: welche Effekte, Dauern, Choreografie
  - Morph-Nutzung
  - Bildbehandlung

**Notiere pro Artefakt** in `docs/design/corpus.md`, je ein Absatz:

- Raster
- Ränder
- Typo-Skala und Schriften
- Text pro Folie
- Bildanteil und Bildart
- Farbanzahl
- was es professionell macht

### 2. Anti-Slop-Katalog (`docs/design/anti-slop.md`)

- Alle erkennbaren Merkmale von KI-generierten Decks und Dokumenten:
  - visuell
  - textlich
  - strukturell
  - bei Animationen
- Vergleiche dazu mit echten KI-Outputs: Gamma, Beautiful.ai, Copilot und ChatGPT-pptx, soweit Beispiele
  öffentlich sind.
- Pro Merkmal:
  - warum es nach KI wirkt
  - was Profis stattdessen tun
  - ob und wie es sich als **Lint-Regel** automatisch erkennen lässt
- Wende den Katalog schonungslos auf unsere Demo-Decks an, Folie für Folie.

### 3. Design-Spezifikation (`docs/design/spec-slides.md`, `docs/design/spec-documents.md`)

**Raster und Ränder:**

- Raster, Ränder und Weißraum in Zahlen
- Typografie:
  - Skalen
  - Zeilenlängen
  - Zeilenabstände
  - Laufweite
  - Schriftpaarungen, die in PowerPoint Web und Google verfügbar sind

**Folientypen**, wie Profis sie wirklich bauen:

- Bild-geführte Folien
- Diagramm-Folien mit „Action Title“, also einer Aussage als Titel
- Prozessdarstellungen
- Vergleiche
- Daten
- Text-Folien

Jeweils mehrere echte Varianten. Wichtig: **Was macht Vielfalt aus, ohne beliebig zu werden?** Also ein
Deck-System mit Konsistenz plus kontrollierter Variation.

**Storytelling und Struktur:**

- Pyramid Principle
- Action Titles
- Ghost Deck
- eine Aussage pro Folie

Das muss sich in Operationen und Archetypen abbilden lassen.

**Dokumente:**

- Satzspiegel
- Typo
- Überschriftensysteme
- Tabellen-Design
- Abbildungen und Bildunterschriften
- Titelseiten
- Briefe (DIN 5008)

### 4. Bilder (`docs/design/images.md`)

**Bildquellen**, jeweils Qualität, Lizenz, Attributionspflicht, API, Kosten:

- Unsplash API
- Pexels API
- Pixabay
- Openverse
- Wikimedia Commons
- KI-Bildgeneratoren

Empfiehl eine Provider-Architektur: injizierbar, keyless Fallback, Keys aus `.env`.

**Wie Profis Bilder einsetzen:**

- Full-Bleed
- Anschnitt
- Fokuspunkt
- Bildsprache konsistent halten durch Color Grading, Duotone, Entsättigung oder einheitliche Crops
- Bild-Text-Kontrast

**Was „Stockfoto-Slop“ ist:** Handschlag, Glühbirne, Roboter-Hand. Wie man das vermeidet, z. B. über
Suchstrategie, Filter und Kurations-Heuristiken.

**Icons** (z. B. Lucide, Phosphor, Tabler, alle mit MIT-Lizenz): wann sie passen und wann sie Slop sind.
Dazu: SVG in PPTX über `asvg:svgBlip` mit PNG-Fallback, die Rasterisierung in reinem JS/WASM und die
Machbarkeit davon.

**Bildbehandlung im Code** (Crop, Grading): mit welcher Bibliothek ohne native Abhängigkeiten?

### 5. Animationen (`docs/design/motion.md`)

**Wie Profis Animationen einsetzen:**

- Builds, die das Argument aufbauen
- Morph als Kamerafahrt oder Zoom in Details
- Konsistenz von Dauer und Easing (`accel`/`decel` in `p:cTn`)
- Stagger
- „weniger, aber bedeutungsvoll“

**Choreografie-Presets** konkret als Rezepte mit exakten Werten (Effekt, Dauer, Delay, Easing, Trigger), z. B.:

- Diagramm Schritt für Schritt
- Fokus-Wechsel
- Reveal
- Vergleich
- Datenreihe aufbauen
- Morph-Zoom

**Was Animations-Slop ist.**

### 6. Konkreter Umsetzungsplan (`docs/design/plan.md`)

Priorisierte Liste der Änderungen an `packages/core` (Themes, Tokens) und `packages/pptx` (Archetypen,
Lint, Animation-Presets, Bild-Provider). Die Umsetzung ist Phase 3b und macht ein anderer Agent bzw. du
danach. Jede Änderung mit Begründung aus der Recherche.

## Rahmen

- **Nur recherchieren und schreiben**, keinen Produktcode ändern. Parallel bauen andere Agents an
  `packages/docx` und `packages/xlsx`.
- Erlaubt sind kleine Skripte in `.tmp/` und Downloads in `.tmp/design-corpus/`. Downloads sind fremde Daten:
  nicht ausführen, nur ansehen bzw. entpacken.
- Lizenzen: Korpusdateien werden nur zur Analyse lokal genutzt und nicht ins Repo übernommen.
- Bilder immer verkleinern, bevor du sie ansiehst. Mehrere Seiten als Montage.
- Gründlichkeit vor Tempo. Die Spezifikation muss so konkret sein, dass ein Entwickler sie ohne Rückfragen
  umsetzen kann.
- Antwort an den Leiter: max. 30 Zeilen, die wichtigsten Erkenntnisse und die Top-10-Änderungen.
