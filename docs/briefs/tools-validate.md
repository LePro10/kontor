# Brief: Validierungs- und Vorschau-Werkzeuge

Lies zuerst `CLAUDE.md`. Arbeite **nur** in `tools/validate/` und `tools/preview/`. Parallel baut ein anderer
Agent die Pakete unter `packages/`. Fass diese nicht an.

## 1. `tools/validate`: XSD-Validierung von OOXML

1. **Schemas laden:**
   - ECMA-376 Transitional laden, nach `tools/validate/schemas/` (steht in `.gitignore`).
   - Dazu die Microsoft-Erweiterungsschemas, die PowerPoint und Word typischerweise schreiben: p14, p15,
     p159 (Morph), a14, w14, w15, x14, mc.
   - Quellen: ECMA-376 5th ed. Part 4 (Transitional) und die [MS-OI29500]/[MS-ODRAWXML]/[MS-PPTX]-XSDs,
     alternativ die Schemas aus dem Open-XML-SDK-Repo.
   - Ein Download-Skript `fetch-schemas.sh` legt die Schemas reproduzierbar ab.
2. **Validator** `tools/validate/validate.mjs <datei.pptx|docx|xlsx>`:
   - Entpackt die Datei in ein Temp-Verzeichnis.
   - Ordnet jedem XML-Part über `[Content_Types].xml` das passende Root-Schema zu: presentation, slide,
     slideLayout, slideMaster, theme, notes, document, styles, numbering, workbook, worksheet, sharedStrings,
     chart, drawing, rels, content-types.
   - Validiert mit `xmllint --schema` (libxml2 ist auf macOS vorhanden). Eine andere schlanke Lösung ist ok,
     wenn sie besser funktioniert.
   - **Markup Compatibility vorher auflösen:** `mc:AlternateContent` durch den `mc:Fallback`-Zweig ersetzen
     **und** zusätzlich den `mc:Choice`-Zweig gegen die Erweiterungsschemas prüfen. Ignorable-Namespaces
     entfernen, so wie Office es beim Laden macht.
   - Ausgabe: pro Part OK oder kompakte Fehler. Exit-Code ≠ 0 bei Fehlern. `--json` für Maschinen-Ausgabe.
3. Zusätzlich strukturelle Checks, die ein Schema nicht sieht:
   - Jede Relationship zeigt auf einen existierenden Part.
   - Jeder Part hat einen Content-Type.
   - Keine doppelten Shape-IDs pro Folie.
   - `r:id`-Referenzen existieren.
   - Für Animationen: `spid` in `p:timing` zeigt auf existierende Shapes.
4. **Selbsttest:** eine minimale gültige und eine kaputte Datei als Fixture. Wenn möglich, eine echte, von
   PowerPoint erzeugte .pptx aus einer offenen Quelle als Positiv-Test, z. B. Test-Fixtures aus python-pptx
   oder dem Open-XML-SDK. Lizenz beachten.

## 2. `tools/preview`: Vorschau-Bilder

- LibreOffice installieren: `brew install --cask libreoffice`. Disk vorher prüfen, mindestens 3 GB sollten
  frei bleiben.
- `tools/preview/preview.sh <datei> [outdir]`:
  - Wandelt per `soffice --headless --convert-to pdf` um, dann per `pdftoppm -r 50 -png` in Bilder.
  - Erzeugt eine Kontaktbogen-Montage (eine PNG mit allen Folien bzw. Seiten, max. 1600 px breit).
  - Ohne ImageMagick, z. B. per kleinem Node- oder Python-Skript. Python 3.15 ist via Homebrew da, Pillow
    falls nötig in ein venv unter `tools/preview/.venv`.
- Hinweis in der README: LibreOffice zeigt keine Animationen oder Morph, das Werkzeug dient nur der
  Layout-Kontrolle.

## Abschluss

- `tools/validate/README.md` und `tools/preview/README.md`, je kurz.
- Antwort an den Leiter in max. 20 Zeilen: was funktioniert und welche Schemas oder Checks fehlen.
