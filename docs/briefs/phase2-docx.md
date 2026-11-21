# Brief Phase 2: DOCX (`packages/docx` → `@kontor/docx`)

**Vor dem Start lesen:**

- `CLAUDE.md`, `docs/ARCHITECTURE.md`, `docs/HANDOFF.md` (Abschnitt Phase 1), `docs/CODEMAP.md`
- `packages/pptx` als Vorbild für Struktur, Operationen, Archetypen, Lint und Tests. Nutze `@kontor/opc` und
  `@kontor/core` (`defineOp`/`execute`, Themes, `measureText`, Lint-Framework) wieder.

## Ziel

Ein Agent erstellt und bearbeitet Word-Dokumente, die wie von einem erfahrenen Menschen gesetzt wirken:

- echte Formatvorlagen statt direkter Formatierung
- saubere Hierarchie, echte Listen und echtes Inhaltsverzeichnis
- Dokumente, die in Word **weiter bearbeitbar** bleiben

Die Datei ist die Wahrheit:

- Existierende .docx öffnen, gezielt patchen, Unbekanntes erhalten.
- Unberührte Parts bleiben bytegleich (Round-Trip-Test wie bei PPTX).

**Stabile IDs:**

- Für Blöcke, die der Agent adressiert, `w:sdt` mit `w:tag w:val="kt:<id>"`. Prüfe, ob Word das sauber erhält.
  Alternative: Bookmarks `kt:<id>` um Absätze/Bereiche.
- Wähle eine Lösung, begründe sie und mach sie robust.
- Absätze ohne ID sind über Index, Überschriften-Text oder Pfad adressierbar (z. B. „Abschnitt 2.3, Absatz 4“).

## Operationen (Auswahl, sinnvoll erweitern)

**Dokument und Abschnitte:**

- `doc.create` (Theme, Papierformat A4/Letter, Ränder, Sprache)
- `doc.setTheme`
- `section.add`/`update`: Hoch-/Querformat, Spalten, Kopf- und Fußzeile (erste Seite / gerade / ungerade),
  Seitenzahlen als Feld

**Inhalt:**

- `heading.add`, `paragraph.add`/`setText`/`remove`/`move`
- Rich Runs: fett, kursiv, Link, Farbe, hochgestellt, Code
- `list.add` (Aufzählung und nummeriert, mehrstufig, über `numbering.xml` mit abstractNum, Neustart der
  Nummerierung)
- `table.add`/`setCell`/`mergeCells`: Tabellenformatvorlage, Kopfzeile wiederholen, Spaltenbreiten,
  Zellausrichtung
- `image.add`: inline und schwebend, Bildunterschrift mit SEQ-Feld, nie verzerrt
- `toc.add` (TOC-Feld mit `w:dirty` bzw. `updateFields`, damit Word es beim Öffnen aktualisiert, plus
  vorgefüllte Einträge)

**Verweise, Kommentare, Änderungen:**

- `footnote.add`, `endnote.add`
- `comment.add`: Kommentar an einem Textbereich, damit der Agent Feedback geben kann
- Track Changes: `revision.insert`/`delete` (`w:ins`/`w:del` mit Autor und Datum). So kann ein Agent
  „Änderungen vorschlagen“ statt hart zu überschreiben. Wichtig für menschliche Zusammenarbeit.
- `field.add`: Datum, Seitenzahl, Seitenzahl gesamt
- `pageBreak`, `sectionBreak`
- `bookmark` und Querverweis

**Styles:** Ein Theme erzeugt eine vollständige, schön abgestimmte `styles.xml`:

- Normal, Heading 1–4, Title, Subtitle, Quote, Caption, List Paragraph, TOC 1–3, Table-Style
- Typografische Werte: Zeilenabstand ca. 1.15–1.4, Abstände vor und nach Absätzen, Kontrolle von Hurenkindern
  und Schusterjungen, keep-with-next bei Überschriften, Silbentrennung optional

**Archetypen (Dokumentvorlagen):**

- memo, report (Titelseite, Inhaltsverzeichnis, Kapitel), letter (DIN 5008), proposal/offer, invoice,
  meeting-notes, cv
- Jede Vorlage ist ein Rezept aus Operationen, das Platzhalter mit sinnvollen IDs anlegt.
- Seed-Variation (z. B. Titelseiten-Varianten), damit nicht alles gleich aussieht.

## Lint

- Direkte Formatierung statt Styles: z. B. „fett + 16pt“ als Pseudo-Überschrift
- übersprungene Überschriftenebenen
- leere Absätze als Abstandshalter
- manuelle Nummerierung („1.“ als Text)
- Tabellen ohne Kopfzeile
- Bilder ohne Alt-Text
- zu lange Absätze
- KI-Floskeln (Regeln aus core/pptx wiederverwenden)
- Kontrast

## Abnahme

- Round-Trip-Test, Unit-Tests aller Operationen
- `tools/validate` gegen alle Beispieldokumente ohne Fehler
- `examples/build-demo-docs.ts` (eigene Datei) erzeugt mindestens 3 Dokumente in `out/`: Report mit
  Inhaltsverzeichnis, Fußnoten und Tabelle; Brief; Angebot
- Mit `tools/preview` ansehen (`sips -Z 1000` vor dem Ansehen) und typografisch nachbessern
- `pnpm test` grün, `tsc -b` sauber

## Rahmen

- Arbeite in `packages/docx/` und `examples/build-demo-docs.ts`.
- Ein anderer Agent baut parallel `packages/xlsx`.
- `packages/core`: nur **additive** Änderungen, also neue Dateien oder neue Exporte. Vor jedem Edit die Datei frisch
  lesen. Keine bestehenden Signaturen ändern.
- CLI und `examples/package.json` nicht anfassen. Benötigte Änderungen in `docs/HANDOFF.md` notieren, der Leiter
  integriert sie.
- Nicht committen und nichts veröffentlichen.
- Am Ende:
  - Zeile in `docs/STATUS.md` ehrlich setzen, app-Spalte leer lassen.
  - Abschnitt „Phase 2 DOCX“ in `docs/HANDOFF.md` schreiben, mit Prüfliste für den Nutzer (Word Web, Google
    Docs).
  - Antwort an den Leiter: max. 25 Zeilen.
