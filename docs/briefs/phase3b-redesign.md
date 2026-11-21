# Brief Phase 3b: Redesign PPTX nach der Design-Recherche

## Grundlage

Lies zuerst:
- `CLAUDE.md`
- `docs/HANDOFF.md`
- `docs/CODEMAP.md`
- **Alles in `docs/design/`**. Der Umsetzungsplan ist `docs/design/plan.md`. Setze ihn in der dort angegebenen
  Reihenfolge um, Punkte 1 bis 11.

Punkt 12 (DOCX-Pass) machst du **nicht**, der kommt später.

## Entscheidungen des Leiters zu den offenen Fragen in `plan.md`

1. **Standardmodus:** `present` ist Standard von `deck.create`. `read` wird über `mode` gewählt.
2. **Themes:**
   - `editorial` und `terra` bleiben, werden aber ent-KI-isiert. Kein Creme-Hintergrund als Default; Creme und
     Serife nur noch als bewusste Variante.
   - Mindestens ein Theme bekommt einen wirklich eigenständigen Charakter.
   - Stärkere Unterschiede zwischen den Themes, ohne dass sie bunt werden.
3. **`kicker`:**
   - Das Feld wird noch eine Version lang angenommen, aber nicht mehr gerendert.
   - Wenn gesetzt: Lint-Hinweis mit Erklärung.
   - Ausnahme: echte Kapitel-Tracker gemäß `spec-slides.md` dürfen bleiben.
4. **Bilder:**
   - `@kontor/images` mit Openverse und Wikimedia als Rückfall ohne Schlüssel.
   - Unsplash und Pexels laufen nur, wenn `UNSPLASH_ACCESS_KEY` bzw. `PEXELS_API_KEY` in der Umgebung bzw. `.env`
     gesetzt sind. Keys nie loggen und nie in Dateien schreiben.
   - Herkunft und Attribution kommen in die Datei, gemäß `images.md`.
   - Tests laufen **offline** mit gemockten Providern.
5. **SVG/Icons:**
   - `@resvg/resvg-wasm` (MPL-2.0) ist ok, als optionale Abhängigkeit oder in `@kontor/images`. Der Kern bleibt
     schlank.
   - Icons wie in `plan.md` Punkt 10.
6. **App-Abnahme:**
   - Bildeffekte werden als DrawingML geschrieben (`a:duotone`/`a:grayscl`).
   - Zusätzlich eine Option, die Behandlung in die Pixel zu rechnen. Das ist der Fallback für Google Slides, falls
     das importierte DrawingML-Effekte dort nicht zeigt.

## Parallelität

Ein anderer Agent baut eventuell noch `packages/xlsx`.

- Er hebt eventuell Chart-Code aus `packages/pptx` in ein geteiltes Modul.
- Fass Chart-Dateien nicht an, außer es ist nötig. Dann vorher frisch lesen.
- In `packages/core` vor jedem Edit frisch lesen.
- `packages/docx` und `packages/xlsx` nicht anfassen.
- Die CLI darfst du für pptx-Belange erweitern.

## Messlatte (Abnahme)

1. **Demo-Decks neu bauen**
   - Gemäß `plan.md` Punkt 11.
   - Mit **echten Bildern** über den Provider ohne Schlüssel. Die Bilder werden beim Bauen geladen; Cache unter
     `.tmp/images-cache/`.
   - Mit echten Diagrammen und sinnvoller Storyline (Action Titles).
   - Die Animations-Presets müssen das Argument aufbauen und dürfen nicht dekorieren.
2. **Lint:** Alle Anti-Slop-Lint-Regeln laufen. Die Demo-Decks bestehen sie ohne Fehler und ohne Warnungen.
3. **Selbstkritik:**
   - Jedes Demo-Deck mit `tools/preview` rendern; Bilder vorher mit `sips -Z 1000` verkleinern, Montage.
   - Folie für Folie gegen `anti-slop.md` prüfen, als ob du der kritische Nutzer wärst. Iterieren, bis keine
     Slop-Merkmale mehr da sind.
   - Ergebnis in `docs/design/review-3b.md`, mit ehrlicher Bewertung.
4. **Technik:**
   - `tools/validate` ohne Fehler; die `a:buSzPct`-Ausnahme darfst du in `tools/validate` ergänzen.
   - `pnpm test` grün, `tsc -b` sauber.
5. **Doku:**
   - `docs/STATUS.md` ehrlich aktualisieren.
   - Abschnitt „Phase 3b“ in `docs/HANDOFF.md`.
   - Prüfliste für den Nutzer: PowerPoint Web und Google Slides.

## Rahmen

- Nicht committen, nichts veröffentlichen.
- Ausgaben filtern.
- Antwort an den Leiter: max. 30 Zeilen.
