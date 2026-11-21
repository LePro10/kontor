# Brief Phase 2: XLSX (`packages/xlsx` → `@kontor/xlsx`)

Lies zuerst:
- `CLAUDE.md`
- `docs/ARCHITECTURE.md`
- `docs/HANDOFF.md` (Abschnitt Phase 1)
- `docs/CODEMAP.md`
- `packages/pptx` als Vorbild für Struktur, Operationen, Lint und Tests

Nutze `@kontor/opc` und `@kontor/core` wieder.

## Ziel

Ein Agent erstellt und bearbeitet Excel-Mappen, die wie von einem guten Analysten gebaut wirken:
- **lebende Formeln** statt fest eingetragener Werte
- saubere Zahlenformate
- intelligente Tabellen
- fixierte Kopfzeilen
- dezente, konsistente Formatierung
- Diagramme
- Eingabezellen klar von Rechenzellen getrennt

Die Datei ist die Wahrheit:
- Existierende .xlsx öffnen und gezielt patchen.
- Unbekannte Inhalte bleiben erhalten: Pivot-Tabellen, VBA-Parts (`.xlsm`), Slicer, fremde Styles.
- Ein Round-Trip-Test prüft das.

Adressierung:
- über Zellbezüge (A1, Bereiche, `Sheet!A1`)
- über definierte Namen und Tabellennamen

## Operationen (Auswahl, sinnvoll erweitern)

**Mappe und Blätter**
- `workbook.create` (Theme, Sprache und Locale für Formate)
- `sheet.add`, `sheet.rename`, `sheet.move`, `sheet.remove`
- `sheet.setTabColor`, `sheet.setVisibility`

**Zellen und Formeln**
- `cells.set`
  - Werte, Formeln und Arrays per 2D-Array
  - Typen: Zahl, Text, Datum, Bool, Formel
  - Shared Strings korrekt verwalten
- Formeln
  - als `<f>` schreiben
  - Cache-Werte für einfache Fälle optional berechnen, sonst `fullCalcOnLoad` setzen, damit Excel und Google
    beim Öffnen rechnen
- `cells.format`
  - Zahlenformat, Font, Füllung, Rahmen, Ausrichtung, Umbruch
  - `styles.xml` mit deduplizierten `cellXfs` verwalten
  - Theme-basierte Benannte Zellformatvorlagen: Input, Calculation, Output, Header, Total, Note

**Layout**
- `cells.merge`
- `rows.setHeight`, `columns.setWidth`
- `columns.autofit` (über `measureText` aus core)
- `rows.insert`, `rows.delete`, `columns.insert`, `columns.delete`
  - Formelbezüge mitverschieben, mindestens im Blatt selbst; die Grenzen dokumentieren

**Strukturen**
- `table.add`: Excel-Tabelle (`ListObject`) mit Stil, Ergebniszeile und strukturierten Verweisen
- `name.define`
- `freeze` (Zeilen und Spalten fixieren)
- `filter.set` (AutoFilter)
- `conditionalFormat.add`
  - Farbskala, Datenbalken, Symbolsätze, Formelregeln
  - für die Erweiterungen in x14 das `extLst` sauber schreiben
- `validation.add`: Dropdown-Liste, Zahlbereich, Datum

**Diagramme und Druck**
- `chart.add`
  - Säule, Balken, Linie, Fläche, Kreis, Donut, Streu, Kombi
  - DrawingML-Chart mit Verweis auf echte Zellbereiche, also lebendig, nicht eingebettet
  - Chart-Code aus `packages/pptx` wenn möglich nach core oder in ein geteiltes Modul heben, nur additiv
- `comment.add`
  - Notiz bzw. Threaded Comment
- `print.setup`
  - Querformat, an Seite anpassen, Druckbereich, Kopf- und Fußzeile

## Archetypen (Mappen-Vorlagen)

Jeweils mit Eingabe-, Berechnungs- und Ausgabebereichen und echten Formeln:
- budget
- financial-model (3 Jahre, Annahmen-Blatt)
- project-tracker (Gantt per bedingter Formatierung)
- invoice
- kpi-dashboard (Diagramme)
- data-table (Import von Rohdaten mit sauberer Tabelle)

Seed-Variation, damit nicht alles gleich aussieht.

## Lint

- hartcodierte Zahlen in Formelspalten (Inkonsistenz innerhalb einer Spalte)
- Formeln, die auf leere oder fehlende Zellen bzw. Blätter zeigen
- `#REF!` in Formeln
- gemischte Zahlenformate in einer Spalte
- als Text gespeicherte Zahlen
- fehlende Kopfzeile oder fehlende Fixierung bei langen Tabellen
- zu viele Füllfarben
- zusammengeführte Zellen in Datenbereichen

## Abnahme

- Round-Trip-Test, inklusive einer echten Excel-Datei aus `tools/validate/test/fixtures`
- Unit-Tests für alle Operationen
- `tools/validate` meldet für alle Beispielmappen keine Fehler
- `examples/build-demo-workbooks.ts` (eigene Datei) schreibt mindestens 3 Mappen nach `out/`:
  - Budget
  - Finanzmodell
  - KPI-Dashboard mit Diagrammen
- Formeln mit LibreOffice prüfen, z. B. headless nach CSV oder PDF konvertieren und die Ergebnisse vergleichen
- Mappen mit `tools/preview` ansehen; Bilder vorher mit `sips -Z 1000` verkleinern
- `pnpm test` grün, `tsc -b` sauber

## Rahmen

- Arbeite in `packages/xlsx/` und `examples/build-demo-workbooks.ts`.
- Ein anderer Agent baut parallel `packages/docx`.
- `packages/core`
  - nur **additive** Änderungen
  - vor jedem Edit frisch lesen
- `packages/pptx`
  - nur, um Chart-Code in ein geteiltes Modul zu heben
  - ohne Verhaltensänderung, und die pptx-Tests bleiben grün
- CLI und `examples/package.json` nicht anfassen; nötige Änderungen in `docs/HANDOFF.md` notieren
- Nicht committen und nichts veröffentlichen

Am Ende:
- `docs/STATUS.md` ehrlich aktualisieren
- Abschnitt „Phase 2 XLSX“ in `docs/HANDOFF.md` mit einer Prüfliste für Excel Web und Google Sheets
- Antwort an den Leiter mit max. 25 Zeilen
