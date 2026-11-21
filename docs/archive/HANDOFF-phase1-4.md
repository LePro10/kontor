# HANDOFF – Kontor

**Stand 2026-11-20:** Der Leiter (Hauptsession) koordiniert. Die Pläne stehen in `docs/ARCHITECTURE.md`, `docs/ROADMAP.md` und `docs/briefs/`.

## Laufend (Update Leiter)

- Phase 1 PPTX und die Tools sind fertig und abgenommen. Die Vorschau sieht gut aus, Tests sind grün.
- Phase 2 läuft parallel:
  - DOCX: Fable-Agent, Brief `docs/briefs/phase2-docx.md`
  - XLSX: Opus-Agent, Brief `docs/briefs/phase2-xlsx.md`
- **Feedback des Nutzers: „sieht noch nach KI aus“.** Er will echte Bilder, bessere Animationen und keine
  Slop-Merkmale.
  - Läuft: Phase 3a, eine tiefe Design-Recherche mit Fable (`docs/briefs/phase3-design-research.md`).
    Ergebnisse kommen nach `docs/design/`.
  - Danach: Phase 3b, das Redesign von pptx und core (wartet, bis xlsx fertig ist, denn xlsx verschiebt
    eventuell Chart-Code aus pptx). Danach ein Design-Pass auf die docx-Vorlagen.
- **DOCX und XLSX: fertig.** Phase 2 ist abgeschlossen, die Abschnitte stehen unten. Offen ist nur die
  Integration:
  - `examples/package.json`: Abhängigkeiten `@kontor/docx` und `@kontor/xlsx` eintragen.
  - CLI für `.docx` und `.xlsx` anbinden. Das passiert erst nach Phase 3b, weil 3b die CLI anfasst.
- Danach: CLI-Integration für docx/xlsx, Ausnahme `a:buSzPct` im Validator, Phase 3

## Ursprünglicher Plan

- **Phase 1 PPTX** (Fable-Agent): `packages/opc`, `core`, `pptx`, `cli` und `examples/` gemäß `docs/briefs/phase1-pptx.md`
- **Tools** (Sonnet-Agent): `tools/validate` (XSD) und `tools/preview` (LibreOffice → PNG) gemäß `docs/briefs/tools-validate.md`

## Danach

1. Ergebnisse von Phase 1 prüfen: Round-Trip-Test, Validator, Vorschau ansehen.
2. Phase 2: DOCX und XLSX parallel gegen den bewährten Operations-Contract.
3. Test-Dateien gibt der Nutzer in Microsoft 365 Web und Google ab. Nur er setzt die Spalte **app**.

## Entscheidungen

- Name: Kontor
- Lizenz: Apache-2.0
- Stack: TypeScript/pnpm, Kern ohne native Abhängigkeiten
- Integration: zod-Schemas + `execute()`, MCP und HTTP als Adapter

## Phase 1 PPTX – Übergabe (Fable-Agent, 2026-11-20)

**Stand:** Abnahmekriterien des Briefs erfüllt. `pnpm test` grün (339 Tests in 10 Dateien; 2 davon brauchen `.tmp/research` und werden sonst übersprungen), `tsc -b` sauber,
vier Demo-Decks mit 0 Lint-Fehlern. Nichts committet, nichts veröffentlicht. Landkarte: `docs/CODEMAP.md`.

### Starten

```
pnpm install
pnpm test                                             # vitest, läuft direkt auf den TS-Quellen
npx tsc -b && node examples/dist/build-demo-decks.js  # schreibt out/demo-{editorial,swiss,midnight,terra}.pptx
node packages/cli/dist/bin.js inspect out/demo-swiss.pptx --slides 1
node packages/cli/dist/bin.js describe ops            # Katalog aller Operationen mit JSON-Schema
node tools/validate/validate.mjs out/demo-terra.pptx -q
tools/preview/preview.sh out/demo-terra.pptx .tmp/preview/terra
```

### Was es gibt

- `@kontor/opc`: Zip/OPC, Parts als rohe Bytes mit DOM bei Bedarf, nur geänderte Parts werden neu serialisiert.
- `@kontor/core`: `defineOp`/`execute` (atomar mit Rollback, Fehler mit Code, Meldung und Hinweis), 4 Themes
  (editorial, swiss, midnight, terra), `measureText` mit Metriken aus Carlito, Liberation, Gelasio, Caladea, Lint-Framework.
- `@kontor/pptx`: 24 Operationen (`deck.*`, `slide.*`, `shape.*`, `table.*`, `chart.add`, `anim.add/clear`),
  14 Archetypen mit je 2 Varianten, 10 Lint-Regeln, `inspectDeck`.
- `kontor` (CLI): `apply`, `lint`, `inspect`, zusätzlich `describe`. Exit-Codes 0 / 1 (Batch oder Lint-Fehler) / 2 (Aufruf).

### Entscheidungen, die vom Brief abweichen oder ihn auslegen

- **IDs:** `p:cNvPr/@name` ist `kt:<id>`, bei Morph-Teilnehmern `!!kt:<id>` (PowerPoint paart über `!!`-Namen).
  Die Suche ignoriert das `!!`. IDs sind pro Folie eindeutig; deckweit mehrdeutige IDs brauchen `slide`.
- **Folien-Schlüssel:** stehen als `kt:<key>` in `p:cSld/@name` (automatisch `s1`, `s2` …). Auto-IDs lauten
  `kt:<key>.<art><n>`, Archetyp-IDs `kt:<key>.<rolle>` (z. B. `kt:cover.title`).
- **Einheiten:** alle Koordinaten in Punkt auf 960 × 540 (16:9).
- **Theme in der Datei:** Rollen liegen auf den Schema-Slots (bg→bg1, text→tx1, surface→bg2, muted→tx2,
  accent1–3); Shapes nutzen `a:schemeClr` und `+mj-lt`/`+mn-lt`. Deck-Metadaten (`kontor.theme`, `kontor.seed`,
  `kontor.lang`) stehen in `docProps/custom.xml`.
- **Textmaß:** Archetypen entscheiden gegen 95 % der Boxbreite, weil Renderer um 1–3 % abweichen.
- **Text auf gefüllten Shapes** bekommt automatisch die besser lesbare Theme-Farbe, wenn keine Farbe angegeben ist.

### Änderungen außerhalb des Arbeitsbereichs (bitte prüfen)

- `tsconfig.json` (neu, nur Projekt-Referenzen), `vitest.config.ts` (Alias `@kontor/*` → `src/index.ts`),
  `pnpm-workspace.yaml` (`examples` aufgenommen; `allowBuilds: esbuild: false`, d. h. das Build-Skript von
  esbuild ist **abgelehnt**, nicht erlaubt), `docs/CODEMAP.md` (neu), `packages/cli/package.json` (`bin`).

### Bekannte Risiken

1. **Keine Datei wurde je in PowerPoint geöffnet.** XSD-gültig heißt nicht „kein Reparaturdialog“. Größte
   Unsicherheit: `p:timing`, Morph, Charts mit eingebettetem Excel.
2. **Ausgang fly und Ausgang wipe** haben keine echte PowerPoint-Vorlage; Ausgang zoom und pulse nur Zweitquellen.
3. **`p:cSld/@name`:** laut Schema erlaubt; ob PowerPoint es beim Speichern behält, ist ungeprüft. Geht es
   verloren, fallen Folien-Schlüssel auf Indizes zurück, Shape-IDs bleiben.
4. **`a:buSzPct val="50000"`** wird vom Validator abgelehnt, ist aber PowerPoints eigenes Format (siehe STATUS).
5. **Neu serialisierte Parts** sind semantisch gleich, nicht immer zeichengleich: z. B. wird `&#39;` in
   Attributen zu `'`. Unberührte Parts bleiben bytegleich (an 40 echten PowerPoint-Dateien getestet).
6. **Fonts:** Calibri und Cambria fehlen in Google Slides und auf Macs ohne Office; dort greift ein Ersatz
   (Carlito/Caladea sind metrisch gleich). Begründung in `packages/core/src/themes.ts`.
7. **Vorschau = LibreOffice:** zeigt Layout, aber weder Animationen noch Morph, und rendert Charts anders.

### Abnahme durch den Nutzer (setzt die Spalte „app“)

In PowerPoint Desktop und PowerPoint im Web jeweils `out/demo-*.pptx` öffnen:

1. Öffnet ohne Reparaturdialog?
2. Präsentation abspielen: Laufen Klick-Animationen, absatzweises Einblenden und Morph (z. B. swiss Folie 6→7,
   editorial 9→10, midnight 4→5, terra 7→8)?
3. Chart anklicken → „Daten bearbeiten“: Öffnet die eingebettete Tabelle (swiss Folie 8, terra Folie 3)?
4. Datei in PowerPoint speichern, dann `kontor inspect`: Sind `kt:`-Namen und Folien-Schlüssel noch da?
5. Dasselbe Deck in Google Slides importieren: Layout und Schriften in Ordnung?

### Nächste Schritte

- Befunde aus der Abnahme einarbeiten (vor allem Timing-XML, falls PowerPoint repariert).
- Fehlende Lint-Regeln aus der Architektur: Raster-Abweichung, zu viele Farben.
- Offen im PPTX-Umfang: Bildformate nur PNG/JPEG/GIF (kein SVG), Charts ohne Achsentitel und Kombi-Typen,
  keine Bewegungspfade, kein `kontor preview`.
- Phase 2 (DOCX/XLSX) kann `OpcPackage`, `defineOp`/`execute`, Themes und das Lint-Framework unverändert nutzen.

### Material außerhalb des Repos

`.tmp/research/` enthält echte PowerPoint-Dateien und Auszüge (Effekte, Timing, Übergänge), `.tmp/scripts/`
Hilfsskripte (`sink.mjs` baut ein Deck mit allen Operationen, `sig.mjs` vergleicht Effekte mit den Vorlagen).
Tests, die diese Dateien brauchen, werden übersprungen, wenn `.tmp` fehlt.

## Phase 2 XLSX – Übergabe (Opus-Agent, 2026-11-20)

**Stand:** Abnahmekriterien des Briefs erfüllt, bis auf die Prüfung in echten Apps. `packages/xlsx` (`@kontor/xlsx`):
35 Operationen, 6 Archetypen, 8 Lint-Regeln, `inspectWorkbook`. 99 Tests in 5 Dateien grün, `tsc -b packages/xlsx`
sauber, `tsc -b` im ganzen Repo sauber. Letzter `pnpm test`: 644 grün, 90 rot, alle in `packages/pptx` und
`packages/core` durch den laufenden Umbau von Phase 3b (nicht xlsx).
Nichts committet, nichts veröffentlicht.

### Starten

```
npx tsc -b packages/xlsx examples && node examples/dist/build-demo-workbooks.js   # out/demo-*.xlsx (7 Mappen)
node tools/validate/validate.mjs out/demo-kpi-dashboard.xlsx -q
node packages/xlsx/scripts/lo-verify.mjs out/demo-financial-model.xlsx             # Formeln gegen LibreOffice
tools/preview/preview.sh out/demo-kpi-dashboard.xlsx .tmp/preview/kpi
```

### Was es gibt

- Ops: `workbook.create`, `sheet.add/rename/move/remove/setTabColor/setVisibility/activate/setView`,
  `cells.set/fill/format/clear/merge/unmerge`, `rows.setHeight/insert/delete`, `columns.setWidth/autofit/insert/delete`,
  `table.add/remove`, `name.define/remove`, `freeze`, `filter.set`, `conditionalFormat.add/clear`, `validation.add`,
  `chart.add`, `comment.add`, `print.setup`, `archetype.apply`. Katalog: `xlsxOps.describe()`.
- Adressierung: `A1`, `B2:D9`, `Blatt!A1`, `'Mein Blatt'!A1`, `A:C`, `2:4`, definierte Namen, Tabellennamen.
- Formeln: eigener verlustfreier Tokenizer (Kopieren, Verschieben, Umbenennen, Lint). In Tabellen `[@Spalte]`; das wird
  beim Schreiben bzw. bei `table.add` zu `Tabelle[[#This Row],[Spalte]]` (Dateiform).
- Mappen-Design aus den core-Themes: helle Fläche auch bei dunklen Themes, Theme-Part mit Akzenten und Schriften,
  benannte Formatvorlagen Input/Calculation/Output/Header/Total/Note/Title, Zahlenformat-Presets je Locale
  (`currency` = `#,##0.00 "€"` für de-DE).
- Charts: geteilter Writer `packages/core/src/chart.ts` (`chartSpaceXml`), xlsx-Charts mit expliziten Farben.

### Entscheidungen, die vom Brief abweichen oder ihn auslegen

- **Cache-Werte statt nur `fullCalcOnLoad`:** LibreOffice zeigt gespeicherte `<v>` ungeprüft (getestet). Kontor rechnet
  mit eigenem Evaluator nach; was er nicht kann (z. B. `TEXT`, `TODAY`, Spills), steht ohne Cache in der Datei.
  `fullCalcOnLoad="1"` wird immer gesetzt, `calcChain.xml` bei Formeländerungen entfernt.
- **pptx nicht auf den core-Chart-Writer umgestellt:** Der core-Writer erzeugt für die **Phase-1-Fassung** von
  `packages/pptx/src/chart.ts` byte-gleiche Ausgabe (224 Kombinationen, 0 Abweichungen; Skript `.tmp/golden/golden.mjs`,
  Phase-1-Quelle `.tmp/xlsx-backup/chart.ts`, Golden-Daten `.tmp/golden/pptx-chart-golden-phase1.json`). Die aktuelle
  pptx-Fassung von Phase 3b weicht davon ab (andere Serienfarben, 128 von 224 Kombinationen). Umstellen kann Phase 3b,
  wenn ihre Chart-Optionen fest sind.
- **Spalten in Tabellen einfügen/löschen** wird abgelehnt (Kontor ändert keine Tabellenspalten).
- **Threaded Comments** werden mit der Legacy-Notiz geschrieben, wie Excel selbst es tut.
- **Datenbalken:** Theme-Rollen (`accent1` …) werden um 55 % aufgehellt, damit Zahlen auf dem Balken lesbar bleiben;
  Hex-Farben gelten exakt. **Autofit** misst umbrochene Textzellen nach dem längsten Wort und gibt Zellen mit
  Symbolsätzen zwei Zeichen mehr Platz (Autofit nach `conditionalFormat.add` aufrufen).

### Änderungen außerhalb von packages/xlsx (bitte prüfen)

- `tsconfig.json` (+ `packages/xlsx`), `examples/tsconfig.json` (+ Referenz `../packages/xlsx`).
- `packages/core/src/chart.ts` (neu) und eine Zeile in `packages/core/src/index.ts` (`export * from "./chart.js"`).
- `examples/build-demo-workbooks.ts` lädt das Paket per Pfad, weil `examples/package.json` tabu war.
- `pnpm-lock.yaml` enthält den Eintrag `packages/xlsx` (Workspace-Paket, durch `pnpm install`).

### Für den Leiter zu tun

1. `examples/package.json`: Abhängigkeit `"@kontor/xlsx": "workspace:*"` und Skript `"demo:xlsx": "node dist/build-demo-workbooks.js"`;
   danach im Demo-Skript den Pfad-Import durch `import { … } from "@kontor/xlsx"` ersetzen.
2. CLI: `.xlsx`/`.xlsm` an `Workbook.open/empty`, `execute`, `lintWorkbook`, `inspectWorkbook`, `xlsxOps.describe()` anbinden;
   in `vitest.config.ts` den Alias `@kontor/xlsx` ergänzen, falls CLI-Tests das Paket importieren.
3. Phase 3b: pptx-Charts optional auf `chartSpaceXml` umstellen (Option `palette` für feste Farben existiert).

### Bekannte Risiken

1. Keine Mappe wurde je in Excel oder Google Sheets geöffnet. Größte Unsicherheit: x14-Datenbalken, Threaded Comments,
   Kombi-Chart mit zweiter Achse, `customBuiltin`-Formatvorlagen.
2. LibreOffice zeichnet eingebaute Tabellenstile mit eigener Palette, nicht mit den Theme-Akzenten; Excel nutzt die Akzente.
3. Dynamische Array-Funktionen (`FILTER`, `UNIQUE`, …) werden mit `_xlfn.` geschrieben, aber ohne Spill-Metadaten
   (Warnung an den Agenten).
4. Datumswerte sind Seriennummern im 1900-System; Mappen im 1904-System werden nicht umgerechnet.

### Prüfliste Excel im Web und Google Sheets (setzt die Spalte „app“)

In Excel im Web (Microsoft 365) und in Google Sheets (Datei importieren) jeweils `out/demo-*.xlsx` öffnen:

1. Öffnet ohne Reparatur- oder Fehlermeldung? (alle 7 Dateien)
2. **Budget:** Wert in „Actual“ ändern → Varianz, Summenzeile, „Remaining budget“ und Diagramm ändern sich.
3. **Finanzmodell:** auf „Assumptions“ das Wachstum ändern → „Model“ rechnet neu; Namen wie `Growth` im Namens-Manager.
4. **KPI-Dashboard:** drei Diagramme sichtbar, Kombi-Chart mit Prozentachse rechts; Kacheln zeigen Werte.
5. **Projektplan:** Gantt-Balken folgen geänderten Start-/Enddaten; Status-Dropdown vorhanden.
6. **Rechnung:** Summe, Steuer und Fälligkeitsdatum stimmen; Druckvorschau passt auf eine A4-Seite.
7. Formatvorlagen-Galerie (nur Excel): Input, Calculation, Output, Header, Total, Note, Title vorhanden.
8. **Alle Funktionen** (`out/demo-features.xlsx`): Datenbalken, Farbskala, Pfeil-Symbole und Fettdruck-Regel auf „Sales“;
   Notiz an `Sales!B1`, Threaded Comment von „Anna“ an `Inputs!B2`; Dropdown und Datums-/Zahlenprüfung auf „Inputs“;
   sechs Diagramme (Säule, Kombi mit 2. Achse, Ring, Punkt, gestapelte Fläche, Kreis mit Prozenten);
   Druckvorschau „Sales“ quer, eine Seite breit, Zeile 1 wiederholt, Fußzeile „Page x of y“.
9. Kopfzeilen bleiben beim Scrollen stehen (Fixierung), Filterknöpfe in den Tabellen.

## Phase 2 DOCX – Übergabe (Fable-Agent, 2026-11-20)

**Stand:** Abnahmekriterien des Briefs erfüllt, bis auf die Prüfung in echten Apps. `packages/docx` (`@kontor/docx`)
ist fertig: 36 Operationen, 7 Vorlagen, 11 Lint-Regeln, `inspectDocument`. 94 Tests in 6 Dateien grün,
`tsc -b packages/docx` sauber (kalt gebaut, auch ohne Symlink). Nichts committet, nichts veröffentlicht.

**Achtung, Stand der letzten Läufe (2026-11-20, spät):** Über das ganze Repo sind `pnpm test` und `tsc -b`
zurzeit **nicht** grün, aber nicht wegen DOCX. Parallel wird `packages/core/src/themes.ts` umgebaut (6 statt 4
Themes): 3 Tests in `core` und `pptx/archetypes` schlagen fehl, `tsc -b` meldet Fehler in `packages/pptx`,
`packages/xlsx` und `examples/build-demo-workbooks.ts`. Davor (22:10 Uhr) waren alle 439 Tests grün. DOCX baut
und testet auch gegen den geänderten core fehlerfrei. Nach dem Theme-Umbau die DOCX-Vorschau noch einmal ansehen,
weil `docTokens()` Schriften und Farben aus dem Theme ableitet.

### Starten

```
pnpm install && npx tsc -b packages/docx
npx vitest run packages/docx                       # 94 Tests; validate.test.ts ruft tools/validate auf
npx tsc -p examples && node examples/dist/build-demo-docs.js   # 8 Dokumente nach out/docx-*.docx
node tools/validate/validate.mjs out/docx-brief.docx -q
tools/preview/preview.sh out/docx-bericht-nahwaerme.docx
```

In Code: `Document.empty()` / `Document.open(bytes)`, `execute(doc, ops)`, `inspectDocument(doc)`,
`lintDocument(doc)`, `doc.save()`, `docxOps.describe()`, `describeTemplates()`, `templateOps(doc, name, content)`.

### Was der Leiter noch tun muss (ich durfte es nicht anfassen)

1. `examples/package.json`: Abhängigkeit `"@kontor/docx": "workspace:*"` und ein Skript für
   `node dist/build-demo-docs.js` ergänzen, dann `pnpm install`. Bis dahin liegt ein **von Hand gesetzter Symlink**
   `examples/node_modules/@kontor/docx`; der nächste `pnpm install` entfernt ihn vermutlich.
2. CLI: `kontor apply/lint/inspect/describe` für `.docx` anbinden (`execute`, `lintDocument`, `inspectDocument`,
   `docxOps.describe()`, `describeTemplates()`). Die Signaturen entsprechen denen von pptx.
3. Optional `vitest.config.ts`: Alias `@kontor/docx`, sobald ein Test das Paket über den Namen importiert
   (die DOCX-Tests importieren `../src`).

### Änderungen außerhalb von `packages/docx`

- `tsconfig.json`: Referenz `packages/docx` ergänzt.
- `examples/tsconfig.json`: Referenz `../packages/docx` und `paths` für `@kontor/docx` (damit `tsc` ohne Symlink baut).
- `examples/build-demo-docs.ts` (neu), `examples/node_modules/@kontor/docx` (Symlink, siehe oben).
- `docs/STATUS.md` (DOCX-Zeilen, Fußnoten 4–6), `docs/CODEMAP.md` (Abschnitt `packages/docx`, Tests, Beispiel).
- **Keine** Änderung an `packages/core`, `packages/opc`, `packages/cli`, `examples/package.json`.

### Entscheidung: IDs über Content Controls

- Ein Block mit Id steckt in `w:sdt` mit `w:tag w:val="kt:<id>"` (dazu `w:alias`, eigene `w:id`, verborgene
  Darstellung über `w15:appearance`). Eine Liste, eine Tabelle mit Beschriftung oder eine Gruppe ist **ein** Block.
- Warum nicht Lesezeichen: Namen dürfen kein `:` enthalten, ein Lesezeichen fällt beim Überschreiben des Textes
  zusammen, und es kann keine Tabelle oder mehrere Absätze sauber „besitzen“. Lesezeichen gibt es als Feature für
  Querverweise (`bookmark.add`, `crossRef.add`).
- Robustheit: Ein von Hand neu getippter Absatz behält die Id (Test). Doppelte Tags (kopierter Block) melden
  `ambiguous_target`. Das Inhaltsverzeichnis wird auch ohne Tag erkannt.
- **Beleg, ehrlich:** Word ist hier nicht installiert. LibreOffice 26.8 (docx → docx) behielt 13 von 15 Tags.
  Verloren: das Tag am Inhaltsverzeichnis und das am Block direkt danach. Ob Word, Word Web und Google Docs die
  Tags behalten, muss der Nutzer prüfen (Prüfliste unten).
- Blöcke ohne Id: `index` (1-basiert, -1 = letzter), `heading` (Text oder Gliederungsnummer „2.3“) plus
  `paragraph`/`table`, oder `path` („2.3/p4“, „2/t1“, „p2“). In Gruppen: `kt:body/p2`.

### Abweichungen und Grenzen

- **Inhaltsverzeichnis ohne Seitenzahlen:** Die vorbefüllten Einträge sind Links ohne Seitenzahl, weil Kontor den
  Seitenumbruch nicht kennt. Das Feld ist `w:dirty` (Markierung am einzelnen Feld statt `w:updateFields` für das ganze Dokument). Wie Word
  darauf reagiert (Rückfrage oder stilles Aktualisieren), steht auf der Prüfliste.
- **Brief nach DIN 5008:** Form B, Maße in `templates/letterhead.ts` (`DIN`). Das Anschriftfeld entsteht über
  berechnete Absatzabstände, nicht über Rahmen. Mehr Absenderzeilen verschieben es nicht (wird ausgeglichen), ein
  nachträglich von Hand verlängerter Absender schon. Keine Falzmarken.
- **Gestaltung bewusst zurückhaltend** (Feedback „sieht nach KI aus“): Überschriften in Textfarbe, Akzent nur für
  Links, Tabellen mit Linien oben/unten, keine Zierlinien, keine Versal-Etiketten. **Alle** Gestaltungswerte stehen
  in `packages/docx/src/tokens.ts`; der Design-Pass ändert nur diese Datei (und bei Bedarf die Rezepte in `templates/`).
- Zusätzlich zum Brief: `sectionBreak.add`, `paragraph.update`, `table.addRow/removeRow`, `toc.update`,
  `content.add`, `comment.remove`, `revision.replace/accept/reject`, `heading.setNumbering`, `template.apply`,
  Lint-Regeln `placeholder` und `toc-stale`. `paragraph.remove/move` gelten für jeden Block.
- Nicht enthalten: SVG-Bilder, verschachtelte Tabellen, Textfelder, Formeln, Antworten auf Kommentare,
  nachverfolgte Formatänderungen, Bearbeiten vorhandener Fußnoten, eigene Styles anlegen (vorhandene Styles eines
  fremden Dokuments lassen sich über ihren Namen verwenden).
- Serializer (opc, Phase 1): In **geänderten** Parts werden drei Dinge außerhalb des Inhalts normalisiert
  (Zeilenumbruch nach der XML-Deklaration, Leerraum nach dem Wurzelelement, `&#xA;` → `&#10;`). Der Inhalt bleibt
  zeichengleich (Test mit zwei Word-Dateien).
- `tools/validate` meldet `default.docx` (python-docx-Vorlage) schon im Original als ungültig (`w:zoom` ohne
  `w:percent`). Der Test vergleicht deshalb gegen das Original.

### Abnahme durch den Nutzer (Spalte „app“)

Dateien: `out/docx-bericht-nahwaerme.docx`, `docx-brief`, `docx-angebot`, `docx-rechnung`, `docx-memo`,
`docx-protokoll`, `docx-lebenslauf`, `docx-entwurf-review` (Kommentare und nachverfolgte Änderungen).

In **Word (Desktop)** und **Word Web**:
1. Öffnen alle Dateien ohne Reparaturdialog?
2. Bericht: Fragt Word nach dem Aktualisieren der Felder, und stehen danach Seitenzahlen im Inhaltsverzeichnis?
   Stimmen Kapitelnummern, Fußnoten, „Abbildung 1“/„Tabelle 1“ und der Querverweis „ab Seite …“?
3. Bericht: Deckblatt ohne Seitenzahl, Inhaltsseite beginnt mit Seite 1?
4. Brief: Sitzt die Anschrift im Fenster eines DIN-lang-Umschlags (Ausdruck falten)? Firmenzeile im Fuß nur auf
   Seite 1, ab Seite 2 „Seite x von y“ (Angebot hat zwei Seiten)?
5. `out/docx-entwurf-review.docx`: Sind die zwei Kommentare und die nachverfolgten Änderungen (einfügen, löschen,
   ersetzen, neuer Absatz) mit Autorin und Datum sichtbar? Funktionieren „Annehmen“ und „Ablehnen“?
6. Formatvorlagen-Liste: Erscheinen Überschrift 1–4, Titel, Zitat usw. mit deutschen Namen?
7. **IDs:** Eine Datei in Word ändern und speichern, dann `inspectDocument` (oder später `kontor inspect`):
   Sind die `kt:`-Ids noch da? Das ist die wichtigste offene Frage.

In **Google Docs** (hochladen, öffnen, als .docx herunterladen):
8. Layout und Schriften in Ordnung? Kopf-/Fußzeilen, Tabellen, Listen?
9. Sind die `kt:`-Ids nach dem Herunterladen noch da? (Google verwirft Content Controls vermutlich. Dann braucht
   es für Google einen zweiten Anker, zum Beispiel Lesezeichen.)

### Nächste Schritte

- Befunde aus der Abnahme einarbeiten. Falls Word oder Google die Tags verlieren: Lesezeichen als zweiten Anker.
- Design-Pass auf `tokens.ts` und die Vorlagen (nach `docs/design/`).
- Seitenzahlen im Inhaltsverzeichnis über eine Render-Stufe (`@kontor/render`), falls gewünscht.
- CLI-Integration und `examples/package.json` (siehe oben).

### Material außerhalb des Repos

`.tmp/docx/` enthält die Testausgaben (alle Operationen, alle Vorlagen, ergänzte Word-Dateien), `.tmp/preview/`
die Vorschau-Bilder, `.tmp/lo-rt/` den LibreOffice-Round-Trip für die ID-Prüfung.

## Phase 3b – Redesign PPTX – Übergabe (Fable-Agent, 2026-11-21)

Brief: `docs/briefs/phase3b-redesign.md`, Plan: `docs/design/plan.md` (Punkte 1–11).

### Ausgangslage (vor der ersten Änderung festgehalten)

- Damals: `pnpm test`: 404 grün, 2 rot, beide in `packages/docx` (`roundtrip` office-comments-ac, `lint` manual-numbering).
- `tsc -b`: Fehler nur in `packages/xlsx/src/page.ts:165,168` und `examples/build-demo-workbooks.ts:3`.
- Beides gehört anderen Agenten. Ziel für 3b: dieselben Fehler wie vorher, keine neuen.
- Sicherung der alten Stände: `packages/pptx/test/fixtures/phase1/demo-*.pptx` (alte Demo-Decks, Fixture für den
  Lint-Test) und `.tmp/phase3b-backup/` (alte Quellen von pptx, core, cli, examples).

### Architektur-Entscheidungen

- **Textstile:** 7 Stufen (`display`, `title`, `heading`, `lead`, `body`, `small`, `note`). Die alten Namen
  (`h1`–`h3`, `caption`, `kicker`, `kpi`, `quote`) bleiben als Alias in `Theme.type`, weil `packages/docx` sie liest.
- **Modus:** `deck.create { mode }`, Standard `present`; gespeichert als `kontor.mode` in `docProps/custom.xml`.
  `Deck.theme().tokens` liefert Skala und Raster des Modus.
- **Platzhalter:** Folien hängen an echten Layouts; Titel und Haupttext sind `p:ph`-Shapes mit eigener Geometrie und
  ausgeschriebener Formatierung (rendert überall gleich, Gliederung und Screenreader funktionieren).
- **Bilder:** `@kontor/images` nutzt `jpeg-js` und `pngjs` statt `jimp`. Grund: beide dekodieren synchron, so bleibt
  der Lint synchron; `jimp` baut auf denselben Codecs auf und wäre zehnmal so groß. `@kontor/pptx` hängt von
  `@kontor/images` ab (Bildanalyse für den Lint, eingerechnete Behandlung, Skalieren).
- **Netz:** `execute()` bleibt synchron und atomar. `executeAsync()` löst vorher `image.search`, Bild-Referenzen
  `{ provider, id }` und Icon-Namen auf (Download in den Cache) und ruft dann `execute()`.
- **Reihenfolge:** Punkt 4 (Tokens) vor Punkt 1, weil Punkt 1 im Neubau der Archetypen aufgeht.
- **Charts:** `packages/pptx/src/chart.ts` bekommt nur additive Optionen (Hervorhebung, Schriftgröße). Die Datei ist
  noch nicht auf `packages/core/src/chart.ts` (XLSX-Agent) umgestellt.

### Stand

Plan-Punkte 1–11 sind umgesetzt, mit Lücken in 7 (fünf Folientypen fehlen), 9 (`kontor fonts add`, Hinweis auf
fehlende Metriken) und 10 (Icons in der Vorschau nur als Stichprobe angesehen). Punkt 12 (DOCX) war nicht Teil des
Auftrags. Nichts ist committet oder
veröffentlicht.

- **Geprüft:** `pnpm test` 916 grün, 3 übersprungen (`packages/google`, fremd); `tsc -b` ohne Fehler; `tools/validate`
  über alle fünf Demo-Decks gültig; Lint der Demo-Decks ohne Fehler, Warnungen und `title-claim`-Hinweise;
  LibreOffice-Vorschau aller Folien angesehen. Die Fehler der Ausgangslage (docx, xlsx) haben andere Agenten
  inzwischen behoben; neue sind nicht dazugekommen.
- **Nicht geprüft:** PowerPoint, PowerPoint im Web, Keynote, Google Slides. Animationen und Bewegungspfade zeigt
  LibreOffice nicht. Unsplash und Pexels sind ohne Schlüssel ungeprüft.
- **Selbstkritik und Messwerte:** `docs/design/review-3b.md`. Dort stehen auch die Lint-Regeln, die ich während
  der Arbeit angepasst habe, und was eine unabhängige Blindkritik an den Decks noch bemängelt.

### Starten

```sh
pnpm install && pnpm build
pnpm --filter @kontor/examples demo          # baut out/demo-{terra,swiss,editorial,stage,midnight}.pptx
KONTOR_OFFLINE=1 pnpm --filter @kontor/examples demo   # dasselbe ohne Netz, nur aus .tmp/images-cache
bash examples/make-screenshots.sh            # nur nötig, wenn sich die Decks ändern, die demo-midnight zeigt
bash tools/preview/preview.sh out/demo-swiss.pptx .tmp/preview/swiss
```

Die Bilder der Demo-Decks sind über `{ provider, id }` festgelegt und werden beim ersten Bau von Openverse und
Wikimedia Commons geladen (kein Schlüssel). `demo-midnight` zeigt Bildschirmfotos aus `examples/assets/`.
`out/demo-v2-stage.pptx` ist die Kopie von `demo-stage.pptx`, die der Leiter als Zwischenstand bekommen hat.

### Was es gibt

- **Tokens und Modus:** 7 Textstile, Skala und Raster je Modus (`present`, `read`), Bewegungs-Tokens (`MOTION`).
  Sechs Themes; `stage` (schwarz, große Schrift, zentriert) ist das Theme mit eigenem Charakter.
- **Layouts:** 12 Layouts; Titel und Haupttext jeder Folie sind Platzhalter mit eigener Geometrie.
- **Archetypen:** 23 Stück in `packages/pptx/src/archetypes/index.ts`, Bauhelfer in `builder.ts`. Kein Label über
  dem Titel (`kicker` wird angenommen, nicht gezeichnet, und gewarnt). Deck-Rezept (`recipe.ts`) für Titel,
  Kapitel, Bildbehandlung; Varianten-Rotation über die Foliensignatur (`signature.ts`), die auch der Lint nutzt.
  Textfolien werden im Modus `present` skaliert und senkrecht ausgewogen (`Builder.balance`), zweizeilige Titel
  gleichmäßig umbrochen.
- **Bilder:** `@kontor/images` (Suche, Kuratieren, Cache, Lizenz, Analyse) und `executeAsync` in
  `packages/pptx/src/async.ts`. Nachweis in `kontor.credits`, in den Notizen und über `deck.addCredits`.
- **Animation:** Bewegungspfade mit Abbremsen, Rezepte über `anim.preset`; `slide.add { animate: true }` wendet
  die Rezepte der Archetypen an, aber nur im Modus `present`.
- **Lint:** 42 Regeln, `deckMetrics` für die Messlatte. Testdecks der ersten Fassung liegen als Fixture unter
  `packages/pptx/test/fixtures/phase1/`.
- **Storytelling:** `deck.outline`, `deck.setSections`, `slide.add { replace }`, `kontor inspect --titles`.
- **CLI:** `apply` lädt Bilder und Icons (`--offline`, `--cache`), Schlüssel aus Umgebung oder `.env`.

### Entscheidungen, die vom Brief abweichen oder ihn auslegen

- **Diagramm-Grautöne** sind deckende Mischfarben (`chartTones`), weil LibreOffice die Transparenz der Reihe auf
  den hervorgehobenen Datenpunkt vererbt. `packages/pptx/src/chart.ts` ist weiter die eigene Kopie; die
  Zusammenführung mit `packages/core/src/chart.ts` (XLSX-Agent) steht aus.
- **Bildsuche:** Commons filtert ohne `allowShareAlike` schon in der Suche auf CC0, CC BY und gemeinfrei; Openverse
  fragt ab 1400 px `size=large` an und schließt die Quelle rawpixel aus, weil sie nur WebP liefert. Ein geladenes
  Bild, das kein JPEG, PNG oder GIF ist, wird mit `image_format_unsupported` abgelehnt. Pixabay ist nicht angebunden.
- **User-Agent:** Standard ist neutral (`image-search-client/0.1`), damit kein Projektname an fremde Dienste geht.
  Vor einer Veröffentlichung sollte der Nutzer einen eigenen Namen setzen (Wikimedia verlangt einen erkennbaren
  Client).
- **Demo-Inhalte:** Organisationen und Zahlen sind erfunden und auf der Titelfolie und in jeder Quellenzeile als
  „illustrative figures“ gekennzeichnet. `demo-stage` zitiert eine echte Studie (Kyba et al., Science 379, 2023);
  `demo-midnight` misst dieses Repository. Alle Fotos sind CC0, gemeinfrei oder CC BY.
- **Hervorhebung im Satz** (`statement.emphasis`): nur für eine Zahl und nur einmal je Deck (Hinweis des Leiters).
- **Lesedeck:** Bilder neben Text bleiben im Inhaltsbereich (Variante 2), damit Fußzeile und Seitenzahl frei sind.
- **`animate`** bleibt eine Option, die man setzen muss.
- **`tools/validate`** führt `a:buSzPct` als akzeptierte Abweichung.

### Änderungen außerhalb von `packages/pptx` (bitte prüfen)

- `packages/core`: Themes und Tokens (`themes.ts`), Bildtypen (`images.ts`, neu `sharpEdges`), Titel-Helfer und
  Floskel-Listen im Lint (`lint.ts`).
- `packages/images`: neues Paket. `packages/cli`: asynchrones `apply`, `.env`, `inspect --titles`.
- `examples`: `build-demo-decks.ts` neu, `make-screenshots.sh`, `assets/`, Abhängigkeit auf `@kontor/images`.
- `tools/validate/validate.mjs`: Ausnahme `a:buSzPct`.
- Nicht angefasst: `packages/docx`, `packages/xlsx`.

### Bekannte Lücken

- Aus `spec-slides.md` nicht gebaut: A7, A8, C2, C4, D2. `comparison` und `closing` haben je nur eine Gestalt.
- Text auf Vollbildern steht immer unten; das ruhigste Drittel des Bildes wird nicht gesucht.
- Hinweiskasten im Diagramm (B4) hat keine Verbindungslinie zum Datenpunkt. Diagramme haben keine Option für den
  Achsenanfang.
- Bild- und Diagrammrahmen sind freie Formen, keine `pic`- oder `chart`-Platzhalter.
- Ein Statusfeld über einem randabfallenden Bild wird nicht versetzt.
- `kontor fonts add` und der Hinweis auf fehlende Schriftmetriken fehlen.
- Icons: gebaut und getestet, in der Vorschau nur als Stichprobe angesehen; kein Demo-Deck nutzt sie.
- **Titelumbruch:** Zweizeilige Titel stehen in einem schmaleren Rahmen, damit sie gleichmäßig umbrechen (mit 6 %
  Luft). Andere Schriftmetriken (PowerPoint im Web, Schrift-Ersatz in Google Slides) können daraus drei Zeilen
  machen; Punkt 2 der Prüfliste deckt das ab.
- **CC BY:** Die Nachweise nennen Titel, Urheber, Lizenz und Quelle, aber nicht, dass ein Bild beschnitten oder in
  Graustufen gesetzt wurde. CC BY verlangt einen Hinweis auf Änderungen; das ist offen.
- **Lint-Tests:** Für vier nachträgliche Regeländerungen gibt es keinen eigenen Test (Anteil harter Kanten,
  `fade` mit Bewegung, drei Titelzeilen auf Sonderfolien, Ausnahmen für den Bildnachweis). Die Zählungen der alten
  Fixture-Decks stimmen weiter.
- `shape.addIcon` und `process`-Schritte vergeben IDs ohne Folienschlüssel (`kt:ic`, `kt:process.step1`). Bei
  `process` ist das Absicht (Morph-Paare), bei Icons eine Eigenheit, die man vereinheitlichen sollte.

### Abnahme durch den Nutzer (setzt die Spalte „app“)

Dateien: `out/demo-swiss.pptx`, `out/demo-stage.pptx`, `out/demo-terra.pptx`, `out/demo-midnight.pptx` (alle
`present`) und `out/demo-editorial.pptx` (`read`).

**PowerPoint im Web** (powerpoint.cloud.microsoft, Datei hochladen):

1. Öffnen alle fünf Dateien ohne Reparaturdialog?
2. Stimmen Schrift und Umbruch mit der Vorschau überein? Besonders: große Sätze (swiss Folie 7, stage Folien 2
   und 9), zweizeilige Titel, Tabellen (swiss Folie 8, editorial Folie 5).
3. Sind die Fotos in `demo-swiss` schwarzweiß (Bildeffekt, nicht eingerechnet)? Sitzt der Bildausschnitt?
4. Ansicht → Gliederung: Steht dort zu jeder Folie der Titel als Satz?
5. Bildschirmpräsentation, `demo-terra` und `demo-swiss`: Kommen die Elemente mit kurzem, abbremsendem Aufstieg
   statt hartem Einblenden? Baut sich das Säulendiagramm (terra Folie 2) auf? Braucht eine Folie mehr als einen
   Klick? Ist der Übergang überall dasselbe ruhige Überblenden?
6. `demo-terra` Folie 9 (Zeitstrahl): Zeichnet sich erst die Achse, dann Punkt für Punkt?
7. Diagramm anklicken → „Daten bearbeiten“: Öffnet sich die Tabelle mit den Werten?
8. Notizen: Steht unter den Bildfolien der Bildnachweis?
9. `demo-editorial`: Fußzeile, Seitenzahl und Kapitelzeile („Results“, „Side effects“, „Recommendation“) auf den
   Inhaltsfolien, nicht auf Titel, Schluss und Bildnachweis?

**Google Slides** (Datei → Importieren oder in Drive öffnen):

1. Öffnen alle fünf Dateien? Fehlen Folien oder Bilder?
2. Schrift: Google ersetzt fehlende Schriften. Bricht ein Titel anders um oder läuft Text über?
3. Bildeffekte: Sind die Fotos in `demo-swiss` schwarzweiß? Wenn nicht: Deck mit `imageEffects: "baked"` bauen
   (rechnet die Behandlung in die Pixel ein) und noch einmal prüfen.
4. Verlauf unter dem Text auf Vollbildern (swiss Folie 2, stage Folien 1 und 4): Ist der Text lesbar?
5. Diagramme: Erscheinen sie als Diagramm oder als Bild? Stimmen Farben und Hervorhebung?
6. Animationen: Welche kommen an (Google kennt keine Bewegungspfade)? Bleibt nach dem Import etwas unsichtbar?
7. Platzhalter: Lässt sich der Titel in der Gliederung bzw. über Tab erreichen?

Bitte das Ergebnis je Zeile in `docs/STATUS.md` in die Spalte **app** eintragen (nur der Nutzer setzt sie).

### Nächste Schritte

1. Befunde aus der Abnahme einarbeiten (Schrift-Ersatz, Bildeffekte in Google Slides, Wiedergabe der Pfade).
2. Die Punkte aus `docs/design/review-3b.md`, Abschnitt „Was noch nach Generator aussieht“.
3. `chart.ts` mit `packages/core/src/chart.ts` zusammenführen, dabei Achsenanfang als Option.
4. Zweite Gestalt für `comparison` und `closing`; fehlende Folientypen A7, A8, C2, C4, D2.
5. Tests für die vier nachträglichen Lint-Änderungen; Änderungshinweis im Bildnachweis (CC BY).

## Phase 4 Google – Übergabe (Opus-Agent, 2026-11-21)

Paket `packages/google` (`@kontor/google`), Brief `docs/briefs/phase4-google.md` plus Zusatzauftrag des Leiters
(Kompatibilitätsmatrix, Lint-Ziel `google`, `kt:`-IDs nach Umwandlung). **Nichts davon lief je gegen die echte
API** – es gibt keine Zugangsdaten. Alles ist offline mit gemocktem `fetch` getestet.

### Starten

- Tests: `npx vitest run packages/google` (41 Tests, Integrationstest ohne `KONTOR_GOOGLE_*` übersprungen).
- Build: `npx tsc -b packages/google`; Beispiele: `node examples/dist/google-convert.js out/demo-stage.pptx`
  (ohne Zugangsdaten nur der Offline-Lint), `node examples/dist/google-auth.js` (einmalige OAuth-Zustimmung).
- Einrichtung für den Nutzer: `docs/google-setup.md`. Was die Umwandlung verliert: `docs/google-compat.md`.

### Was es gibt

- `http.ts`: `GoogleClient` (schlanker `fetch`-Client, `getAccessToken()` injizierbar, Fehler als `KontorError`
  `google_http_<status>` mit Hinweis, nie mit Token). Kein `googleapis`.
- `auth.ts`: `serviceAccount` (JWT RS256 mit `node:crypto`), `authorizeInstalledApp` (Loopback auf 127.0.0.1,
  PKCE, `state`, Refresh-Token in `KONTOR_GOOGLE_TOKEN_FILE` mit 0600), `installedApp`, `authFromEnv`,
  `loadDotEnv` (Node `process.loadEnvFile`). Standard-Scope nur `drive.file`.
- `drive.ts` (Weg A): `uploadAndConvert` (multipart, ab 5 MB resumable), `exportFile`, `createEmpty`,
  `deleteFile`, `getFile`, `setAppProperties`.
- Weg B: je Datei eine Session (`SlidesSession`, `DocsSession`, `SheetsSession`). `open()` lädt die Datei,
  Operationen laufen synchron über `execute()` aus core (zod, atomar per snapshot/restore), `applySlides/
  applyDocs/applySheets` schicken alles in **einem** `batchUpdate` (Slides/Docs mit `requiredRevisionId`).
- `inspectPresentation` / `inspectGoogleDocument` (Struktur wie `inspectDeck`/`inspectDocument`, Boxen in pt)
  und `inspectSpreadsheet` (Textformat wie `inspectWorkbook`, async, liest ein Fenster 12 × 10).
- `match.ts`: `convertWithIds`, `matchSlideIds`/`persistSlideIds`, `matchDocIds`/`persistDocIds`,
  `persistSheetIds`. Mehrdeutiges bleibt bei Slides absichtlich unzugeordnet und wird gemeldet.
- `lint.ts`: `lintForGoogle` (+ `lintDeckForGoogle`, `lintDocumentForGoogle`, `lintWorkbookForGoogle`),
  `scanOoxmlFeatures(bytes)` für Dinge, die inspect nicht zeigt (Duotone, Datenbalken, Makros, Theme-Fonts …),
  `GOOGLE_RULES` mit Beleg-Niveau documented/assumed. Gibt core-`Finding`s zurück, core ist unverändert.

### Entscheidungen und Auslegungen

- **Sheets-Namen:** Sheets erlaubt nur Buchstaben, Ziffern, `_`; `kt:sales.total` wird `kt_sales_total`
  (`sheetsRangeName`). Docs nutzt `kt:<id>` unverändert. Unbekannte `kt:`-IDs und Tippfehler werden nie als
  Spaltenbereich gelesen (`id_not_found` bzw. `invalid_range`).
- **Slides-objectIds:** neue Objekte bekommen den `kt:`-Namen als objectId (bereinigt, 5–50 Zeichen). Musste
  er geändert werden (z. B. `.` → `_`), landet die Zuordnung in den appProperties. Konvertierte Elemente
  behalten Googles objectId; Zuordnung in `kt0` … `kt29` (Limit 30 × 124 Byte, Überlauf wird gemeldet).
- **Docs-Indizes:** Die Session führt Absatzgrenzen und Named Ranges lokal nach. `text.replace` mit anderer
  Länge macht sie unbrauchbar; danach verweigern indexbasierte Ops im selben Batch mit `commit_first`.
- `paragraph.add`/`heading.add` mit `after`: Folgt direkt ein Absatz, wird an dessen Anfang eingefügt, sonst
  (Tabelle, Verzeichnis, Ende) wird der Absatz vor seinem Zeilenumbruch geteilt. Ist er ein Listenpunkt, erbt
  der neue Absatz vermutlich die Aufzählung (ungeprüft).
- **Abgelehnter batchUpdate:** `commit()` verwirft die Requests, lädt die Datei neu, und `apply*` liefert
  `ok: false` mit `op: "(commit)"` (batchUpdate ist atomar, es wurde nichts angewendet).
- `shape.update` setzt die Transformation absolut ohne Scherung, d. h. eine Drehung geht dabei verloren.
- `shape.addImage` braucht eine URL, die Google selbst abrufen kann (öffentlich oder Drive).
- `inspectSpreadsheet` kennt den genutzten Bereich nur im gelesenen Fenster („+“ bzw. „… more row(s)“).
- Lint für Theme-Fonts nutzt eine kleine Liste bekannter Google-Schriften; Calibri/Cambria gelten als
  „wird ersetzt“ (assumed).

### Änderungen außerhalb von `packages/google`

- `tsconfig.json`: Referenz `packages/google` (vor `examples`).
- `examples/google-convert.ts`, `examples/google-auth.ts` (neu): laden die Pakete per Pfad aus `dist`, weil
  `examples/package.json` tabu war.
- `pnpm-lock.yaml`: Eintrag `packages/google` (Workspace-Paket, durch `pnpm install --offline`).
- `docs/google-setup.md`, `docs/google-compat.md` (neu), `docs/STATUS.md` (Google-Zeilen, Fußnote ᴳ, Blocker).
- **Nicht angefasst:** `packages/core`, `packages/pptx`, `vitest.config.ts`, `examples/package.json`,
  `docs/CODEMAP.md`.

### Für den Leiter zu tun

1. `examples/package.json`: `"@kontor/google": "workspace:*"` (danach Pfad-Importe in den Beispielen ersetzen).
2. `docs/CODEMAP.md`: Abschnitt `packages/google` ergänzen (Dateien oben unter „Was es gibt“).
3. Optional `vitest.config.ts`: Alias `@kontor/google`, falls CLI/MCP das Paket in Tests importieren.
4. CLI/MCP: `kontor lint --target google` an `lintForGoogle` + `scanOoxmlFeatures` anbinden.

### Abnahme durch den Nutzer

1. Zugangsdaten nach `docs/google-setup.md` einrichten (OAuth-Desktop, Scope `drive.file`).
2. `npx vitest run packages/google/test/integration.test.ts` – legt Docs/Slides/Sheets an, bearbeitet sie über
   Weg B, exportiert, lädt wieder hoch, löscht alles am Ende.
3. Prüfliste in `docs/google-compat.md` abarbeiten und die Spalte „verified“ füllen.

### Bekannte Risiken

- Request-Formen sind aus der API-Referenz abgeleitet und nur gegen Mocks geprüft. Die ersten echten Läufe
  zeigen vermutlich Kleinigkeiten (Feldmasken, Einheiten, Fehlercodes).
- Die Zuordnung nach der Umwandlung setzt voraus, dass Google Reihenfolge, Text und Positionen erhält (assumed).
  Docs löst doppelten Text über die Reihenfolge auf und kann bei fehlenden Blöcken danebenliegen.
- OAuth im Testmodus: Refresh-Tokens laufen nach 7 Tagen ab.
