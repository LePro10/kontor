# Kontor – Projektregeln

- Lies zuerst `docs/ARCHITECTURE.md`, danach `docs/STATUS.md` und `docs/HANDOFF.md`. Die Code-Landkarte steht in `docs/CODEMAP.md`.
- Stack:
  - TypeScript (ESM, strict), pnpm-Monorepo unter `packages/*`, Tests mit vitest unter `packages/<p>/test/`.
  - Node ≥ 20. In den Kern-Paketen keine nativen Abhängigkeiten.
- **Die Datei ist die Wahrheit:**
  - OOXML wird gezielt gepatcht und nicht neu generiert. Unbekannte Parts, Attribute und Elemente bleiben erhalten.
  - Stabile IDs tragen das Präfix `kt:`.
- Jede Agent-Operation hat ein zod-Schema und läuft über `execute()`. Code, Kommentare und Bezeichner sind englisch. Die Doku in `docs/` ist deutsch.
- Feature-Zustände in `docs/STATUS.md` sind ehrlich zu führen:
  - **impl**: implementiert und getestet
  - **xsd**: Schema-Validierung bestanden
  - **app**: in einer echten App bestätigt (setzt nur der Nutzer)
- Ausgaben filtern, z. B. `pnpm test 2>&1 | tail -40`. Keine großen Dateien komplett lesen.
- Nichts veröffentlichen (npm, GitHub) ohne ausdrückliche Freigabe.
