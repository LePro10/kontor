# Brief Phase 1: Vertikaler Schnitt PPTX

Lies zuerst `CLAUDE.md` und `docs/ARCHITECTURE.md`. Die Root-Konfiguration existiert bereits: `package.json`,
`pnpm-workspace.yaml`, `tsconfig.base.json`, `vitest.config.ts`.

## Ziel

Ein KI-Agent kann über typisierte JSON-Operationen ein PowerPoint-Deck **erstellen und gezielt bearbeiten**.
Das Ergebnis soll aussehen wie von einem guten menschlichen Designer gemacht, nicht wie ein
python-pptx-Skript. Die Datei öffnet in PowerPoint (auch im Web) ohne Reparaturdialog.

## Pakete, die du baust

### 1. `packages/opc` → `@kontor/opc`

- ZIP lesen und schreiben mit `fflate`.
- OPC-Modell:
  - Parts, `[Content_Types].xml`, Relationships (`_rels/*.rels`)
  - Part hinzufügen und entfernen, Rel-IDs vergeben
  - `getXml(partName)` liefert ein DOM (`@xmldom/xmldom`), `setXml` schreibt es zurück.
- Nicht angefasste Parts werden **byte-identisch** zurückgeschrieben. Nur geänderte Parts werden neu
  serialisiert.
- Namespaces bleiben erhalten, auch `mc:Ignorable` und `mc:AlternateContent`.
- Kleine XPath-artige Helfer in eigener, schlanker Implementierung, ohne schwere Abhängigkeit.

### 2. `packages/core` → `@kontor/core`

- Operations-Framework:
  - `defineOp({name, schema: zod, apply(ctx, args)})`
  - `execute(doc, ops[]) → {results, warnings}`
  - Fehler sind präzise und agentenfreundlich, z. B. „id kt:foo not found; existing ids: …“.
- Themes und Design-Tokens:
  - Farbpalette als Rollen (bg, surface, text, muted, accent1..3), Typo-Skala, 12-Spalten-Raster, Spacing-Skala
  - **Mindestens 4 deutlich verschiedene Themes**, z. B.:
    - editorial: Serif-Display, viel Weißraum
    - swiss: Grotesk, strenges Raster, ein Akzent
    - midnight: dunkel, ein leuchtender Akzent
    - warm/organic
  - Fonts so wählen, dass sie in PowerPoint Web **und** Google verfügbar sind oder sauber fallen, z. B.
    Aptos/Calibri/Georgia/Arial bzw. Google-Fonts-kompatibel. Begründe die Wahl in den Kommentaren.
- Font-Metriken für Text-Messung:
  - Advance-Width-Tabellen für die gewählten Fonts als kleine generierte JSON-Dateien.
  - Wenn eine Font nicht lizenzfrei ist, die metrisch kompatible freie Font nehmen: Carlito für Calibri,
    Liberation für Arial/Times, Gelasio für Georgia.
  - `measureText(text, font, sizePt, boxWidthEmu) → {lines, heightEmu}` mit Wortumbruch.
- Lint-Framework: `lint(doc) → Finding[]` mit `{severity, rule, target id, message, fix hint}`.

### 3. `packages/pptx` → `@kontor/pptx`

**Neues Deck** aus einem minimalen, sauberen Basis-Template:

- Selbst geschriebenes XML, kein Binär-Template, das von woanders kopiert ist.
- Theme-Farben und -Fonts stehen in `theme1.xml`, damit Nutzer in PowerPoint das Design weiter ändern können.

**Öffnen beliebiger existierender .pptx.**

**Operationen** (Auswahl, erweitere sinnvoll):

- `deck.create`, `deck.setTheme`
- `slide.add` (mit Archetyp), `slide.remove`, `slide.move`, `slide.duplicate`, `slide.setBackground`, `slide.setNotes`
- `shape.addText`, `shape.addImage` (cover/contain-Crop über `a:srcRect`, nie verzerren), `shape.addShape`
  (Preset-Geometrien, Linien), `shape.setText` (Rich Text: Runs, fett, kursiv, Farbe, Links, Absatz-Ebenen,
  echte Aufzählungen mit `a:buChar`/`a:buAutoNum`)
- `shape.update` (Position, Größe, Füllung, Linie, Schatten, Rotation), `shape.remove`, `shape.group`
- `shape.align`/`distribute`, `table.add`, `table.setCell`
- **Animationen** (`p:timing`):
  - Eingang, Ausgang und Hervorhebung: fade, wipe, fly-in, zoom, appear
  - Trigger: onClick, withPrevious, afterPrevious, mit Dauer, Delay und Richtung
  - Absatzweise einblenden (build by paragraph)
- **Übergänge**:
  - fade, push, wipe
  - **Morph** über `mc:AlternateContent` mit `p159:morph` und Fallback auf fade
  - Morph-Paare über `!!name`-Namen, z. B. Option `morphKey`
- `chart.add`: Säule, Balken, Linie, Kreis/Donut als native DrawingML-Charts mit eingebettetem Excel. Das darf ein
  zweiter Schritt sein. Charts an den Schluss stellen, wenn die Zeit knapp wird.

**Stabile IDs:** `p:cNvPr/@name = "kt:<id>"`, wenn der Aufrufer eine ID vergibt. Shapes ohne `kt:` sind adressierbar
über `slideIndex` + `cNvPr/@id` oder über den Namen.

**Archetypen** (Layout-Rezepte, die positionierte Shapes über das Theme-Raster erzeugen):

- Mindestens: title, section, statement (eine große Aussage), bullets, two-column, image-left/right,
  full-bleed-image mit Overlay-Text, kpi (2–4 Kennzahlen), quote, timeline, comparison, closing
- Die Archetypen müssen typografisch gut sein: klare Hierarchie, großzügige Ränder, optischer Ausgleich.
  Sie dürfen nicht einfach „Titel + Bulletliste überall“ sein.
- Seed-basierte Variation, z. B. Akzentposition, Ausrichtung, Dekor-Linie ja/nein, damit Decks nicht
  identisch aussehen.

**Lint-Regeln für PPTX:**

- Text-Overflow über `measureText` mit Sicherheitsmarge
- Mindestschriftgröße
- mehr als ca. 6 Bullets oder ca. 40 Wörter pro Folie
- Kontrast nach WCAG zwischen Text und Füllung bzw. Hintergrund
- Shape außerhalb der Folie
- unbeabsichtigte Überlappung
- verzerrte Bilder
- mehr als 2 Font-Familien
- leere Shapes
- typische KI-Floskeln als Warnung, z. B. „delve“, „unlock the power“, „In today's fast-paced world“,
  Emoji-Bullets

### 4. `packages/cli` → `kontor`

- `kontor apply <file.pptx> <ops.json> [-o out.pptx]`
- `kontor lint <file>`
- `kontor inspect <file>`: Folien, Shapes, IDs, Text kompakt als JSON, damit ein Agent eine Datei „sehen“ kann

## Abnahme (Tests)

1. **Round-Trip:**
   - Deck erzeugen.
   - Die Datei mit roher XML-Manipulation „wie ein Mensch“ verändern: fremdes Shape und unbekanntes
     `p:extLst`/Custom-Part hinzufügen.
   - `shape.setText` auf `kt:title` anwenden.
   - Prüfen: Das fremde Shape und der Custom-Part sind unverändert, unangetastete Parts sind byte-identisch.
2. Alle Operationen haben Unit-Tests.
3. Animationen und Morph: Test auf korrekte XML-Struktur, orientiert an der Struktur, die PowerPoint selbst
   schreibt.
   - Ordne `p:par`/`p:cTn`-Bäume korrekt: `tmRoot` → `mainSeq` → Klick-Gruppen.
   - Pro Effekt `presetClass`/`presetID`/`presetSubtype`, `p:bldLst` mit `p:bldP` für Absatz-Builds.
   - Recherchiere die echte Struktur gründlich. Hier entstehen am häufigsten Reparaturdialoge.
4. `examples/`: Skript `examples/build-demo-decks.ts`, das 3 Demo-Decks in verschiedenen Themes nach
   `out/` schreibt, jeweils 8–12 Folien mit Animationen und einem Morph-Paar.
5. `pnpm test` ist grün, `tsc -b` ist sauber.

## Rahmen

- Arbeite nur in `packages/opc`, `packages/core`, `packages/pptx`, `packages/cli` und `examples/`.
- Ein paralleler Agent baut `tools/validate` (XSD-Validator) und `tools/preview` (LibreOffice → PNG). Fass
  diese Ordner nicht an. Wenn sie fertig sind (`tools/validate/README.md` existiert), nutze sie zur
  Validierung deiner Demo-Decks.
- Abhängigkeiten schlank halten: `fflate`, `@xmldom/xmldom`, `zod`. Weitere nur mit Begründung.
- Am Ende:
  - `docs/STATUS.md` aktualisieren: Feature-Matrix ehrlich führen, app-Spalte leer lassen.
  - `docs/HANDOFF.md` schreiben.
  - Antwort an den Leiter: max. 30 Zeilen, was geht, was fehlt, bekannte Risiken.
