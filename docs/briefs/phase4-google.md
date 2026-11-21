# Brief Phase 4: Google (`packages/google` → `@kontor/google`)

Lies `CLAUDE.md`, `docs/ARCHITECTURE.md`, `docs/HANDOFF.md`, `docs/CODEMAP.md`.

## Ziel

Kontor arbeitet mit Google Slides, Docs und Sheets über zwei Wege.

### Weg A: Konvertierung (zuerst)

1. OOXML-Datei per Drive API v3 hochladen mit Ziel-MIME-Typ:
   - `application/vnd.google-apps.presentation`
   - `application/vnd.google-apps.document`
   - `application/vnd.google-apps.spreadsheet`
2. Zurück kommen ID und Link.
3. Umgekehrt: Export als pptx/docx/xlsx/pdf.

### Weg B: nativ, zum gezielten Bearbeiten bestehender Google-Dateien

- `kt:`-Operationen auf `batchUpdate`-Requests der Slides-, Docs- und Sheets-API abbilden.
- Mindestens diese Teilmenge:
  - **Slides:** Folie hinzufügen, Text setzen bzw. ersetzen, Bild einfügen, Shape aktualisieren.
  - **Docs:** Absatz und Überschrift einfügen, Text ersetzen.
  - **Sheets:** Werte und Formeln setzen, formatieren.
- Stabile IDs:
  - Slides: `objectId` (frei wählbar, z. B. abgeleitet aus `kt:`).
  - Docs: Named Ranges `kt:<id>`.
  - Sheets: Named Ranges.
- `inspect`: liest eine Google-Datei und liefert dieselbe kompakte Struktur wie `inspectDeck`, `inspectDocument` und `inspectWorkbook`.

## Technik

- **Kein `googleapis`-Riesenpaket:** schlanker `fetch`-Client gegen die REST-Endpunkte.
- **Auth ist injizierbar:** `getAccessToken(): Promise<string>`.
- **Helfer für Auth:**
  - Service-Account-JWT, signiert mit `node:crypto`.
  - OAuth-Installed-App-Flow mit lokalem Loopback und Refresh-Token-Speicher.
  - Pfad zum Refresh-Token-Speicher über `.env`, die Datei liegt nie im Repo.
- **Tests laufen offline:**
  - gemockter `fetch`.
  - Snapshot der erzeugten Requests.
- **Echter Integrationstest:**
  - Läuft nur, wenn `KONTOR_GOOGLE_*`-Variablen gesetzt sind; sonst `skip`.
  - Tokens und Keys nie loggen und nie in Dateien schreiben.
- **Setup-Anleitung** in `docs/google-setup.md` (deutsch, Schritt für Schritt):
  1. Google-Cloud-Projekt anlegen.
  2. APIs aktivieren: Drive, Docs, Slides, Sheets.
  3. OAuth-Client vom Typ Desktop anlegen.
  4. Scopes so knapp wie möglich wählen, z. B. `drive.file`.

## Rahmen

- Arbeite nur in `packages/google/`, `docs/google-setup.md` und `examples/google-*.ts`.
- Parallel arbeitet ein Agent an `packages/pptx` und `packages/core`. `core` nicht ändern.
- Root-`tsconfig.json` nur um die eigene Referenz ergänzen; vorher frisch lesen.
- Nicht committen, nichts veröffentlichen.
- Am Ende:
  - `docs/STATUS.md`: Google-Zeile ehrlich ausfüllen.
  - `docs/HANDOFF.md`: Abschnitt „Phase 4 Google“.
  - Antwort an den Leiter: max. 20 Zeilen.
