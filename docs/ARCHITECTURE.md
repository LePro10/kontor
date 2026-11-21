# Kontor – Architektur

Kontor ist ein Open-Source-Office-Backend für KI-Agenten (Apache-2.0). Es erstellt **und bearbeitet**
PowerPoint, Word und Excel (OOXML), Google Slides, Docs und Sheets sowie PDF. Die Ergebnisse sollen
wirkungsvoll, sauber und menschlich gemacht aussehen.

## Leitprinzipien

1. **Die Datei ist die Wahrheit.** Kontor liest das OOXML-Paket, ändert es gezielt und schreibt es zurück.
   Es gibt kein privates Modell, aus dem neu generiert wird.
   - Unbekannte Teile und XML bleiben unangetastet: Shapes, Erweiterungen und Custom-XML, die ein Mensch in
     PowerPoint ergänzt hat.
   - Abnahmetest: Datei erzeugen, außerhalb verändern, eine Operation per ID anwenden. Alles andere bleibt
     bytegleich bzw. semantisch gleich.
2. **Stabile IDs in der Datei.**
   - PPTX: `p:cNvPr/@name` mit dem Präfix `kt:` (z. B. `kt:title`). Der Name taucht im Auswahlbereich auf,
     PowerPoint behält ihn bei, Morph nutzt `!!name`.
   - DOCX: Inhaltssteuerelemente `w:sdt` mit `w:tag="kt:…"` oder Bookmarks.
   - XLSX: Zelladressen, definierte Namen und Tabellennamen.
3. **Operationen statt Skripte.** Der Agent schickt typisierte Operationen, z. B.
   `{"op":"slide.add", "layout":"statement", …}` oder `{"op":"shape.setText", "id":"kt:title", …}`.
   - Jede Operation hat ein zod-Schema.
   - Ein Dispatcher `execute(doc, ops)` wendet sie an.
   - Kleine Änderungen sind damit lokal und verschieben kein Layout.
4. **Design-System statt Zufall.**
   - Themes setzen Tokens: Farben, Typo-Skala, Raster, Abstände.
   - Layout-Archetypen liefern die Struktur, z. B. Statement, KPI, Vergleich, Timeline oder Bild mit Text.
   - Seed-basierte Variation sorgt dafür, dass nicht jedes Deck gleich aussieht.
   - Absolute Positionierung ist jederzeit erlaubt.
5. **Prüfer (Lint) als Feedback-Schleife für den Agenten.** Geprüft werden unter anderem:
   - Text-Overflow, gemessen mit echten Font-Metriken und einer Sicherheitsmarge
   - Mindestschriftgröße und Kontrast nach WCAG
   - Überlappung und Raster-Abweichung
   - Textdichte und Bild-Verzerrung
   - zu viele Farben oder Schriften
   - typische KI-Floskeln
6. **Framework-neutral.** Der Kern ist eine reine Node/TS-Bibliothek ohne native Abhängigkeiten. Darauf sitzen
   dünne Adapter für MCP-Server, HTTP-Server und CLI. Renderer für Vorschau und PDF sind injizierbar: lokales
   Chromium/LibreOffice oder ein HTTP-Konverter wie Gotenberg.

## Pakete (pnpm-Monorepo)

| Paket | Inhalt |
|---|---|
| `@kontor/opc` | Zip und OPC-Paket: Parts, Relationships, Content-Types. Erhält unbekannte Teile, XML-DOM-Helfer. |
| `@kontor/core` | Operations-Contract (zod), Dispatcher, Themes und Tokens, Font-Metriken, Lint-Framework, Bild-Typen |
| `@kontor/images` | Bildquellen (Openverse, Wikimedia Commons, Unsplash, Pexels), Cache, Kuratierung, Bildnachweis, Pixelarbeit (Netz nur hier) |
| `@kontor/pptx` | Folien, Archetypen, Shapes, Text, Bilder, Tabellen, Charts, **Animationen (`p:timing`)**, **Übergänge inkl. Morph**, Notizen, Lint |
| `@kontor/docx` | Vorlagen, Styles, Überschriften, Listen, Inhaltsverzeichnis, Fußnoten, Kopf- und Fußzeilen, Abschnitte, Tabellen, Bilder, Diagramme, Kommentare, Änderungen |
| `@kontor/xlsx` | Formeln (mit Evaluator), Zahlenformate, Styles, Tabellen, bedingte Formatierung, Datenvalidierung, Fixieren, Charts, Namen, Archetypen |
| `@kontor/render` | Vorschau-PNG und PDF-Export über einen injizierbaren Konverter: lokales LibreOffice (+ pdftoppm) oder HTTP (Gotenberg, `KONTOR_CONVERTER_URL`). Nur Kindprozesse und fetch, keine nativen Module |
| `@kontor/google` | Native Slides-, Docs- und Sheets-API (`batchUpdate`) sowie Drive-Upload mit Konvertierung (nur gegen Mocks getestet) |
| `@kontor/mcp` | Transportneutrale Tool-Oberfläche (`@kontor/mcp/tools`: create, apply, inspect, lint, preview, export, describe, google_*) und MCP-Server (stdio) |
| `@kontor/http` | Dieselben Tools als JSON über `node:http` mit Bearer-Token |
| `kontor` (CLI) | `kontor apply`, `lint`, `inspect`, `describe`, `export --pdf` |

## Datenfluss

```
Agent ──ops(JSON)──▶ execute() ──▶ OPC-Paket (DOM, erhält Unbekanntes) ──▶ .pptx/.docx/.xlsx
                         │                                  │
                         └──▶ lint() ◀──────────────────────┘──▶ @kontor/render ──▶ PNG/PDF
                                                            └──▶ google.* ──▶ Slides/Docs/Sheets
```

## Integration (z. B. NeuralHub/Luna)

- Luna nutzt `defineTool` mit zod.
- Kontor exportiert dafür die Operations-Schemas und `execute()`. Ein Luna-Tool ist damit ein Wrapper von
  ca. 20 Zeilen.
- PDF läuft über den vorhandenen Gotenberg-Dienst als HTTP-Konverter.
- Kontor enthält keinen Luna-spezifischen Code.
