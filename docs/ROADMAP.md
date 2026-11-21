# Roadmap

## Phase 1: Vertikaler Schnitt PPTX

Ziel ist eine geschlossene Schleife:

- Erstellen, gezielt bearbeiten, prüfen (lint), Vorschau
- Die Datei öffnet ohne Reparatur.
- Bausteine: `@kontor/opc`, Operations-Contract und Dispatcher in `@kontor/core`, `@kontor/pptx` (Shapes,
  Text, Bilder, Themes, Archetypen, Animationen, Morph), Overflow-Lint mit echten Metriken, CLI
- XSD-Validierung der erzeugten Teile
- Abnahme: Round-Trip-Test (fremde Änderung bleibt erhalten) und Beispiel-Decks

## Phase 2: DOCX und XLSX gegen den bewährten Contract

Zwei Subagents arbeiten parallel in getrennten Paketen.

## Phase 3: Design-Qualität

- Mehrere eigenständige Themes und viele Archetypen
- Seed-Variation
- Prüfer-Ausbau: Kontrast, Raster, Dichte, Floskeln
- Vorlagen und Presets: Pitch, Report, Angebot, Rechnung, Budget, Projektplan

## Phase 4: Google und PDF

- Google: native `batchUpdate`-Builder und Drive-Konvertierung
- PDF: über einen Konverter (LibreOffice oder Gotenberg)
- Import fremder Dateien

## Phase 5: Adapter und Open Source

- MCP-Server und HTTP-Server
- Doku, Beispiele, CI, Veröffentlichung (nur nach Freigabe durch den Nutzer)
