# Google-Kompatibilität: Was übersteht die Umwandlung?

Weg A lädt eine OOXML-Datei per Drive hoch und lässt Google sie umwandeln (pptx → Slides, docx → Docs,
xlsx → Sheets). Diese Umwandlung ist **verlustbehaftet**. Die Tabelle sagt, was voraussichtlich verloren geht.

**Beleg-Spalte:**

- **documented**: Google sagt es selbst (API-Referenz oder Hilfe). Kontor verlässt sich darauf.
- **assumed**: erwartet (Erfahrungswerte, Zweitquellen), aber noch nicht geprüft.
- **verified**: mit einer echten Umwandlung im Google-Konto geprüft. **Diese Spalte setzt nur der Nutzer.**
  Bisher ist sie überall leer, weil es noch keine Zugangsdaten gibt.

Die Lint-Regeln `google/*` (Paket `@kontor/google`, `lintForGoogle`) warnen vor genau diesen Punkten, bevor man
hochlädt. Jede Meldung trägt ihr Beleg-Niveau in eckigen Klammern.

## Slides (pptx → Google Slides)

| Feature | Verhalten nach dem Import | Beleg | verified | Lint-Regel |
|---|---|---|---|---|
| Morph-Übergang (`p159:morph`) | entfällt; Slides kennt kein Morph | assumed | | `google/morph` |
| Übergänge fade/push/wipe | werden auf die wenigen Slides-Übergänge abgebildet, Dauer kann sich ändern | assumed | | `google/transition` |
| Animationen Eingang appear/fade/fly/zoom | bleiben meist, Timing und Trigger werden vereinfacht | assumed | | `google/animation` (info) |
| übrige Animationen (wipe, Hervorhebung pulse/grow/spin, Ausgang, Pfade) | gehen größtenteils verloren | assumed | | `google/animation` |
| Charts | werden zu statischen Bildern, Daten nicht mehr bearbeitbar | assumed | | `google/chart` |
| Bildeffekte (Duotone, Umfärben, künstlerische Effekte) | entfallen, Originalbild bleibt | assumed | | `google/image-effect` |
| Theme-Schriften außerhalb des Google-Angebots (z. B. Calibri, Fraunces) | werden ersetzt | assumed | | `google/font` |
| `kt:`-Namen (`p:cNvPr/@name`) | werden **keine** objectIds; Google vergibt eigene | documented ¹ | | `google/kt-names` |
| Sprechernotizen | bleiben | assumed | | – |
| Tabellen, Gruppen, Bilder (cover/contain) | bleiben, Zuschnitt kann abweichen | assumed | | – |

## Docs (docx → Google Docs)

| Feature | Verhalten nach dem Import | Beleg | verified | Lint-Regel |
|---|---|---|---|---|
| Inhaltssteuerelemente `w:sdt` | entfallen, Inhalt bleibt als normaler Text; damit gehen die `kt:`-Tags verloren | assumed | | `google/content-control` |
| Nachverfolgte Änderungen | werden zu Vorschlägen (Suggestions) | assumed | | `google/tracked-changes` |
| Inhaltsverzeichnis (TOC-Feld) | wird als Docs-Verzeichnis neu aufgebaut, Formatierung ändert sich | assumed | | `google/toc` |
| Felder (SEQ-Beschriftungen, Querverweise) | werden zu festem Text | assumed | | `google/fields` |
| Theme-Schriften | werden ersetzt, wenn Google sie nicht anbietet | assumed | | `google/font` |
| Kommentare, Fußnoten | bleiben | assumed | | – |
| Kopf-/Fußzeilen erste/gerade/ungerade, Spalten | bleiben weitgehend | assumed | | – |

## Sheets (xlsx → Google Sheets)

| Feature | Verhalten nach dem Import | Beleg | verified | Lint-Regel |
|---|---|---|---|---|
| Tabellen (ListObject) und strukturierte Verweise (`Tabelle[@Spalte]`) | Tabellen werden ggf. zu normalen Bereichen, Verweise umgeschrieben oder kaputt | assumed | | `google/table-object` |
| Datenbalken, Symbolsätze | entfallen; Sheets kennt nur Regeln mit Bedingung und Farbverläufe | documented ² | | `google/data-bar` |
| Farbskalen | bleiben (als Farbverlauf) | assumed | | – |
| VBA-Makros (`.xlsm`) | laufen nicht; Sheets nutzt Apps Script | assumed | | `google/macro` |
| Sparklines, Slicer, Pivot-Caches, Threaded Comments | gehen verloren oder werden neu aufgebaut | assumed | | `google/sheets-extra` |
| Definierte Namen | bleiben als benannte Bereiche, sofern es einfache Bereiche sind | assumed | | – |
| Formeln mit `_xlfn.`-Funktionen | bleiben, wenn Sheets die Funktion kennt | assumed | | – |

¹ Slides-API: Eine objectId wird beim Anlegen gewählt (5–50 Zeichen, `[a-zA-Z0-9_]` am Anfang, danach auch
`-` und `:`); es gibt keine Anfrage zum Umbenennen.
² Sheets-API: `ConditionalFormatRule` hat nur `booleanRule` und `gradientRule`.

## So behält Kontor die `kt:`-IDs trotzdem

`convertWithIds()` lädt hoch, liest die Google-Datei und ordnet ihre Elemente den `kt:`-IDs der Quelldatei zu
(Eingabe: die Ausgabe von `inspectDeck` / `inspectDocument` / `inspectWorkbook` derselben Datei).

| Ziel | Zuordnung | Gespeichert als |
|---|---|---|
| Slides | Folien nach Reihenfolge; Shapes zuerst über eindeutigen Text, sonst über Typ und nächste Position (relativ zur Foliengröße, max. 5 %) | Drive-`appProperties` `kt0` … `kt29`, Inhalt `id=objectId;…` |
| Docs | Blöcke in Reihenfolge über den Text; Listen und Gruppen über alle Zeilen; Tabellen über die Reihenfolge | Named Ranges `kt:<id>` |
| Sheets | definierte Namen und Tabellennamen der Quelle | Named Ranges mit demselben Namen |

Grenzen (documented, Drive- bzw. Sheets-API):

- **appProperties:** höchstens 30 Einträge je App und Datei, je Eintrag 124 Byte für Schlüssel plus Wert. Das
  reicht für etwa 100–130 Zuordnungen. Was nicht passt, meldet `ids.unsaved`; Kontor kürzt nie stillschweigend.
- **Sheets-Namen** erlauben nur Buchstaben, Ziffern und `_`. Neue IDs aus `name.add` heißen deshalb
  `kt_<id>` (`kt:sales.total` → `kt_sales_total`).
- **Mehrdeutige Treffer** (zwei fast gleiche Kandidaten) bleiben bei **Slides** absichtlich ohne Zuordnung
  (`ids.ambiguous`), denn eine falsche Zuordnung würde das falsche Element bearbeiten.
- **Docs** löst doppelten Text über die Reihenfolge auf. Fehlt ein früherer Block in der Google-Datei, kann eine
  spätere ID auf den falschen Zwilling rutschen. Nach `convertWithIds` deshalb kurz `inspectGoogleDocument` prüfen.
- Ob Google beim Import Reihenfolge, Text und Position so erhält, wie die Zuordnung es annimmt, ist **assumed**.

## Prüfliste für den Nutzer (füllt die Spalte „verified“)

1. `.env` einrichten (`docs/google-setup.md`).
2. Für je eine Demo-Datei `node examples/dist/google-convert.js out/<datei>` ausführen:
   `out/demo-stage.pptx`, `out/docx-bericht-nahwaerme.docx`, `out/demo-kpi-dashboard.xlsx`.
3. Die Datei über den ausgegebenen Link öffnen und jede Zeile oben abhaken: Was ist geblieben, was fehlt?
4. In der Ausgabe auf `unmatched` und `ambiguous` achten und notieren, welche IDs betroffen sind.
