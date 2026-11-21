# Selbstkritik DOCX-Design-Pass (Plan, Punkt 12)

Stand: 2026-11-21. Geprüft sind die acht Dokumente aus `examples/build-demo-docs.ts` in `out/docx-*.docx`:
Bericht, Brief, Angebot, Rechnung, Memo, Protokoll, Lebenslauf und ein Entwurf mit Änderungen.

## Kurzfassung

- Die Vorlagen folgen jetzt `spec-documents.md`. Umgesetzt sind Satzspiegel (30 mm, Brief nach DIN 5008),
  Schriftgrößenskala, Tabellen nur mit waagerechten Linien, nummerierte Bildunterschriften mit Quelle, eine
  Titelseite mit randabfallendem Foto, ein natives Diagramm statt eines PNG und der DIN-Brief mit Informationsblock,
  Falz- und Lochmarken.
- **Urteil der Blindkritik** (frischer Agent, nur Montagen und `anti-slop.md`, drei Runden):
  - Runde 1: Brief, Rechnung, Memo, Protokoll und Entwurf „nein“; Bericht, Angebot, Lebenslauf und Marke
    „grenzwertig“.
  - Runde 2: Bericht, Briefe, Protokoll und Entwurf „nein“; Memo, Lebenslauf und Marke „grenzwertig“.
  - Runde 3: Briefe, Memo und Protokoll, Lebenslauf und Entwurf „nein“; Bericht und Marke „grenzwertig“.
    Begründung: Mischung der Schriften, Diagramm im Excel-Stil, Absatz auf der neuen Seite getrennt von seiner
    Abbildung, dünne Marke.
- Die Urteile schwanken zwischen den Runden; jede Runde lief mit einem neuen Agenten. Nach Runde 3 habe ich noch
  H2 fett gesetzt und den doppelten Satz zur Abbildung gestrichen. **Diesen letzten Stand hat kein unabhängiger
  Blick mehr geprüft**, nur ich.
- **Ehrliches Gesamturteil:**
  - Die Briefe (Brief, Angebot, Rechnung) sind in allen drei Runden „nein“, also professionell.
  - Der Bericht ist **grenzwertig**: in Runde 1 und 3 „grenzwertig“, in Runde 2 „nein (knapp)“.
  - Lebenslauf und Memo sind sauber, haben aber keine eigene Handschrift.
  - Deck und Bericht wirken wie Geschwister, noch nicht wie eine Marke.
- Verglichen habe ich nur das Paar `editorial` (Deck `demo-editorial`, Bericht). Für `swiss` (Briefe) und `terra`
  (Memo) gibt es keinen Vergleich mit dem Deck.
- Gesehen habe ich alles nur in LibreOffice. Word, Word im Web und Google Docs sind **nicht geprüft**.

## Was geprüft wurde

| Prüfung | Ergebnis |
|---|---|
| `pnpm vitest run packages/docx` | 104 grün (vorher 94) |
| `pnpm test` (alle Pakete, letzter Stand) | 953 grün, 3 übersprungen (`packages/google`) |
| `tsc -b packages/docx examples` | keine Fehler. `pnpm build` bricht in `packages/cli` ab; das ist ein Fehler des Workers, nicht von mir. |
| `tools/validate` über alle acht Dokumente | gültig, 0 fehlerhafte Parts; das Diagramm-Part `chart1.xml` wird mitgeprüft |
| `tools/validate` über die Testsammlung (`test/sink.ts`) mit Diagramm, Seitenbild, Rahmen und Falzmarken | gültig (`validate.test.ts`) |
| Lint der acht Dokumente (alle Regeln, auch die neuen) | 0 Fehler, 0 Warnungen, 0 Hinweise |
| Bau ohne Netz (`KONTOR_OFFLINE=1`, letzter Stand) | läuft aus `.tmp/images-cache`, Lint ohne Befund |
| DIN-Maße, gemessen im PDF (`pdftotext -bbox`) | Rücksendezeile 45,0 mm; Informationsblock 50,0 mm / 125 mm von links; erste Anschriftzeile 62,5 mm (Soll 63,5, Muster 62,8); Betreff 98,3 mm (Soll 98,46); Zeilenabstand 4,5 mm (Muster 4,4) |
| DIN Form A, gerendert und gemessen (Probebrief, nicht im Demo-Satz) | Rücksendezeile 27,0 mm; Informationsblock 32,0 mm; erste Anschriftzeile 44,5 mm (27 + 17,7; Quelle B nennt 46,6); Betreff 80,3 mm. Gefunden und behoben: Die Kopfzeile der ersten Seite (15 mm) schob bei Form A den ganzen Kopf um 10 mm nach unten; Briefe setzen sie jetzt auf 4 mm. |
| Falz- und Lochmarken | in der Vorschau bei 105 / 148,5 / 210 mm sichtbar; Test für Form A (87 / 148,5 / 192 mm) |
| Dokumentart `letter` nach Speichern, Öffnen und `doc.setTheme` | Test |
| Word, Word im Web, Google Docs, Druck | **nicht geprüft** |

## Was sich im Generator geändert hat

Alles ist eine Operation oder eine Option mit zod-Schema. Die Vorlagen schreiben kein eigenes XML.

**Tokens und Stile** (`tokens.ts`, `styles.ts`):

- Fließtext 11 pt (Georgia 10,5; Calibri 11,5 für dieselbe Zeichenzahl je Zeile).
- Durchschuss 1,35. Abstand 6 pt nach dem Absatz.
- Ränder A4 30 mm rundum (150 mm Satzbreite, rund 80 Zeichen je Zeile), Letter 1,2 Zoll. Kopf- und Fußzeile
  15 mm von der Blattkante.
- Titelseite 32 pt. Titel ohne Titelseite 26 pt.
- Überschriften: H1 20 pt, H2 14 pt, H3 11 pt fett. Neuer Stil `Lead` mit 13 pt.
- Zitat mit 1,5-pt-Linie links in `accent1`. Bildunterschrift 9 pt, Fußnote 8,5 pt, Tabellentext 9,5 pt.
- Schriftfamilien aus dem Theme des Decks: Titel, H1 und H2 nehmen die Titelschrift des Decks (H2 immer fett),
  H3 die Textschrift fett. Das weicht vom Deck ab: Dort steht die Zwischenüberschrift (`heading`) in Arial fett,
  im Bericht steht H2 in Georgia fett. Diese Angleichung habe ich nach zwei Blindkritiken an der
  Schriftmischung aufgegeben.
- Briefe, Angebote und Rechnungen haben eine eigene Dokumentart `letter` (`kontor.kind` in der Datei):
  - einfacher Zeilenabstand und eine Leerzeile zwischen Absätzen (DIN 5008);
  - Tabellen etwas enger.
  - `doc.setTheme` behält die Art bei.

**Tabellen:**

- Linien:
  - oben und unten 1 pt;
  - unter dem Kopf 0,75 pt;
  - zwischen den Zeilen 0,5 pt in `muted`, auf 40 % aufgehellt.
- Keine senkrechten Linien. Erste und letzte Spalte schließen bündig mit dem Satzspiegel ab.
- Neu: `total` (Summenzeile halbfett mit Linie darüber) und `source` (Quellenzeile unter der Tabelle).
- Tabellen bis 15 Zeilen bleiben auf einer Seite.

**Abbildungen:**

- Die Bezeichnung „Abbildung 1:“ ist halbfett und in `accent1` gesetzt.
- Die Unterschrift steht linksbündig unter Abbildungen über die volle Breite.
- Neu: `chart.add` bzw. der Inhaltsblock `chart` mit nativen DrawingML-Diagrammen. Die Werte stehen als
  Literale im Diagramm, ohne eingebettete Arbeitsmappe. Eine Reihe ist in der Akzentfarbe hervorgehoben, die
  übrigen sind grau; Linien haben keine Punktmarker.

**Seitenbild und Rahmen:**

- `image.add` mit `page: { x, y, width, height, focusY }` legt ein Bild hinter den Text, an eine feste Stelle der
  Seite, und beschneidet es per `a:srcRect` passend. Die Bilddatei selbst bleibt unverändert.
- Neue Absatzoption `frame`: ein Rahmen mit fester Lage zur Seite (`w:framePr`).
- `section.update` hat neu:
  - `marks: "din-a" | "din-b" | [Positionen]` für Falz- und Lochmarken. Sie sind als gerahmte, leere Absätze mit
    0,25-pt-Linie in der Kopfzeile der ersten Seite gesetzt.
  - `margins.header` und `margins.footer`.

**Vorlagen:**

- `report`:
  - Titelseite mit Titel bei 60 mm, optionalem Foto (`cover`) über die untere Blatthälfte und Bildnachweis darüber.
  - Fußzeile mit Kurztitel (`shortTitle`) links und Seitenzahl rechts; Kopfzeile standardmäßig leer.
  - Der erste kurze Absatz der Zusammenfassung wird als `Lead` gesetzt.
  - Inhaltsverzeichnis und Zusammenfassung teilen sich eine Seite.
  - Neu: `chapterBreaks` (H1 auf neuer Seite, Standard aus).
- `letter`, `offer`, `invoice`:
  - `form: "A" | "B"` und `info` (Informationsblock rechts neben dem Anschriftfeld, neue ID `kt:info`).
  - Falz- und Lochmarken.
  - Briefkopf mit dem Namen in `accent1` und Adresse und Kontakt klein in Grau.
  - Der letzte Absatz bleibt beim Gruß.
- `memo`: Der Betreff ist der Titel; „Memo“ steht nur noch da, wenn es keinen Betreff gibt.

**Neue Lint-Regeln** (Namen wie bei PPTX, wo es passt):

| Regel | Erkennt | Stufe |
|---|---|---|
| `kicker-overuse` | kurze Versalzeilen über Überschriften; Etiketten wie „OVERVIEW“ oder „KEY INSIGHT“ | Warnung |
| `decor-lines` | Absatzlinien über oder unter Text; Überschriftenstile mit Linie | Warnung |
| `bullet-ratio` | mehr als 50 % Listenpunkte (ab 6 Absätzen); fette Einleitungswörter mit Doppelpunkt oder Punkt vor mindestens 75 % einer Liste | Warnung |
| `heading-levels` | vierte Überschriftenebene | Warnung |
| `line-length` | über 95 Zeichen je Zeile (Hinweis unter 35) | Warnung |
| `table-borders` | senkrechte Linien | Warnung |
| `table-borders` | Zebra-Füllung | Hinweis |

`stock-phrases` war schon da, mit deutscher Liste. `line-length` hat im ersten Bau das Memo gefunden (101 Zeichen
je Zeile). Ich habe deshalb die Ränder geändert, nicht die Schwelle.

## Die Schleife

1. **Ausgangslage** (vor dem Pass): zentrierte Titelseite ohne Bild; Diagramm als PNG ohne Achsenbeschriftung;
   der Gruß stand allein auf Seite 2 des Angebots; Ränder 25 mm; keine Falzmarken, kein Informationsblock.
2. **Erster eigener Durchgang:** Tokens, Tabellen, Diagramm, Titelseite, DIN-Brief. Dabei gefundene Fehler:
   - Die letzte Falzmarke ging verloren, weil LibreOffice einen Rahmen als letzten Absatz einer Kopfzeile
     verwirft. Die Marken stehen jetzt vor dem Absatz der Kopfzeile.
   - Ein Rahmen, der den Abschnittswechsel trug, rutschte auf Seite 2.
   - Kurze Tabellen wurden geteilt.
3. **Blindkritik, Runde 1:**
   - Angebot: Schluss allein auf Seite 2.
   - Bericht: Inhaltsverzeichnis ohne Seitenzahlen; Bildnachweis so groß wie die Autorenzeile; Wechsel von
     Serife zu Grotesk.
   - Lebenslauf: unten leer.
   - Briefkopf neutral.

   Daraufhin:
   - Dokumentart `letter` mit DIN-Abständen.
   - Der Gruß bleibt beim letzten Absatz. Unterer Rand 23 mm.
   - Briefkopf mit Name in `accent1`.
   - Bildnachweis als kleiner Rahmen an der Bildkante.
   - Demo-Bericht ohne Inhaltsverzeichnis (bei vier Seiten unnötig, und ohne Word fehlen die Seitenzahlen).
   - Lebenslauf mit Publikationen.
4. **Blindkritik, Runde 2:**
   - Bericht: Lücke vor dem Diagramm, das allein auf die nächste Seite rutschte.
   - Mischung Serife/Grotesk noch einmal genannt.
   - Memo: „Memo“ als Titel.
   - Diagramm mit Markern.
   - Kleine Nebentexte.
   - Mikrotypografie: „58 / °C“ getrennt, Waisenwort im Titel, Aufgaben nicht nach Datum sortiert, IBAN nur in
     der Fußzeile.

   Daraufhin:
   - H2 in der Titelschrift.
   - Diagramm 150 pt hoch; der erklärende Satz steht danach.
   - Linien ohne Marker.
   - Bildbezeichnungen in `accent1`.
   - Memo-Betreff als Titel.
   - Geschützte Leerzeichen, Titel gekürzt, Aufgaben sortiert, Zahlungsblock mit IBAN.
   - CC0-Titelfoto (siehe „Bilder“).
5. **Blindkritik, Runde 3:** Briefe, Memo und Protokoll, Lebenslauf und Entwurf „nein“; Bericht und Marke
   „grenzwertig“. Bemängelt:
   - Bericht:
     - Schriftmischung; H2 zu schwach.
     - Ein Absatz auf Seite 3 gehört zur Abbildung auf Seite 2.
     - Seitenzählung: Die Titelseite zählt nicht, „ab Seite 1“ verwirrt.
     - Diagramm mit Gitter und Legende statt Direktbeschriftung.
   - Marke zu dünn.
   - Briefkopf: Brief und Angebot/Rechnung unterschiedlich (Informationsblock bzw. Bezugszeichenzeile).
   - Auf der Deck-Folie ein Versal-Label (V1). Das gehört zu PPTX, nicht zu diesem Pass.

   Daraufhin:
   - H2 immer fett.
   - Den doppelten Satz gestrichen; die Aussage steht in der Bildunterschrift.

   Nicht geändert:
   - Die Seitenzählung: Sie beginnt nach der Titelseite bei 1, so beschreibt es die Vorlage.
   - Die Direktbeschriftung: Sie bräuchte eine Option in `chartSpaceXml` im Kern.
   - Die Briefköpfe: Beide Formen sind DIN.

## Abweichungen von der Spezifikation

| Spezifikation | Umgesetzt | Grund |
|---|---|---|
| H1 im Bericht auf neuer Seite | Option `chapterBreaks`, Standard aus | Bei kurzen Berichten entstehen sonst halbleere Seiten. |
| H2 halbfett, H3 fett | H2 fett in der Titelschrift (bei `editorial` Georgia), H3 fett in der Textschrift | Die Blindkritik hat die Mischung Serife/Grotesk in zwei Runden bemängelt. |
| Abbildungstitel über der Abbildung | Die Aussage steht in der Unterschrift („Abbildung 1: Im Winter verbrauchte …“) | Ein eigener Stil für Abbildungstitel fehlt noch. |
| Fußnoten-Trennlinie 40 mm | Vorgabe der App | nicht gebaut |
| Kopfzeile ab Seite 2 im Brief | keine | Die Spezifikation lässt das offen. |
| Absatzabstand Bericht 6 pt, Listen | Listen ohne Abstand zwischen den Punkten, mit vollem Abstand danach (kontextueller Abstand) | wie bei den Stilen von Word |
| Unterer Rand Brief | 23 mm, als „nicht normgeprüft“ markiert | Damit endet der Text 4 mm über der zweizeiligen Fußzeile. |

## Was noch nach Generator aussieht

1. **Lebenslauf:** sauber, aber austauschbar (Name in Serife, Abschnitte untereinander). Ein Gestalter würde eine
   Spalte für die Zeiträume und einen kräftigeren Kopf setzen.
2. **Marke:** Deck und Bericht teilen Schrift, Weiß, Blau mit Grau im Diagramm und jetzt die blauen
   Bildbezeichnungen. Die Blindkritik urteilt in allen drei Runden „grenzwertig“. Ein wiederkehrendes Element wie Logo oder Fußzeilenmuster gibt es nicht. Das wäre Sache des
   Themes, nicht der Vorlage.
3. **Bericht:** In Runde 3 „grenzwertig“ (Schriftmischung, Diagramm im Standardstil). Das Diagramm hat Gitter
   und Legende; Direktbeschriftung am Linienende fehlt.
4. **Seitenumbruch:** Abbildungen fließen nicht. Was nicht passt, springt auf die nächste Seite und lässt Weiß
   zurück. Im Demo-Bericht habe ich das über Größe und Reihenfolge gelöst, nicht im Generator.
5. **Die letzte Seite des Berichts** ist halb leer. Das ist normal, fällt in der Montage aber auf.
6. **Kleine Nebentexte:** Rücksendezeile 8 pt und Informationsblock 9 pt sind DIN-Muster; Bildnachweis 7,5 pt.
7. **Memo:** wirkt in Cambria fett und Calibri (`terra`) wie ein Formular. Der Kopf ist eine randlose Tabelle in
   Tabellenschrift.

## Bilder

- Ein Foto, auf der Titelseite des Berichts: Fernheizwerk Øster Toreby, Wikimedia Commons `135358985`, Hanno Böck,
  **CC0**. Es ist festgelegt über `{ provider: "commons", id }` und liegt im Cache.
- Der Nachweis steht auf der Titelseite und, mit dem Motiv, im Alternativtext.
- Zuerst hatte ich ein passenderes Motiv gewählt: ein Hackschnitzel-Heizwerk im Allgäu, Commons `128743722`,
  CC BY-SA 4.0. Ich habe es ersetzt, weil `images.md` Share-Alike standardmäßig ausschließt.
- Die Bilddatei wird unverändert eingebettet; der Ausschnitt ist nur eine Anzeigeeinstellung. Ob das Allgäu-Bild
  trotzdem erlaubt ist, entscheidet der Nutzer.
- Andere Dokumente haben kein Foto, absichtlich: Briefe und Lebenslauf brauchen keins. Ein Personenfoto im
  Lebenslauf wäre ein echtes Gesicht für eine erfundene Person.
- Das Diagramm ist echt (DrawingML). Die Zahlen und Organisationen sind erfunden.

## Bekannte Lücken

- `chart.add` in DOCX bettet keine Arbeitsmappe ein; in Word ist „Daten bearbeiten“ nicht möglich. Es gibt nur
  Linie, Säule, Balken, Fläche, Kreis und Ring. Die Punktmarker entferne ich per Ersetzung im erzeugten XML von
  `chartSpaceXml`; besser wäre eine Option im Kern.
- Rahmen (`frame`) und Falzmarken sind gegen das XSD geprüft und in LibreOffice angesehen, **nicht in Word**.
  Word zeichnet `w:framePr` normalerweise zuverlässig.
- Ob Word den Rahmen des Bildnachweises genau an die Bildkante setzt, ist ungeprüft.
- Inhaltsverzeichnisse haben ohne Word keine Seitenzahlen; Kontor kann nicht umbrechen.
- Die Dokumentart `letter` gilt nur bei `doc.create` mit Vorlage `letter`, `offer` oder `invoice`. `template.apply`
  auf einem leeren Dokument behält die normalen Abstände.
- Die Regeln `kicker-overuse`, `bullet-ratio` und `line-length` sind Heuristiken. `line-length` misst mit der
  ersten Textabsatzschrift und unseren Metriken.
- Falz- und Lochmarken stehen in der Kopfzeile der ersten Seite. Wer `headerFirst` später neu setzt, löscht sie.
  Danach muss `marks` wieder gesetzt werden.

## Übergabe an den Worker (STATUS, CODEMAP, README)

- **Neue Datei:** `packages/docx/src/charts.ts` (`addChart`, `ChartArgs`).
- **Neue Operation:** `chart.add`. Neuer Inhaltsblock `{ type: "chart", kind, … }`; `kind`, weil `type` dort der
  Blocktyp ist.
- **Neue Optionen:**
  - `image.add`: `page`.
  - Absatz-Eigenschaften: `frame`.
  - `section.add` und `section.update`: `marks`, `margins.header`, `margins.footer`.
  - `table.add` und der Tabellenblock: `total`, `source`.
  - `doc.create` setzt bei Brief, Angebot und Rechnung `kontor.kind = letter`.
- **Neuer Stil:** `Lead`. Neue Tokens: `table.ruleMid`, `table.rowRuleColor`, `layout.coverTitleTop`,
  `layout.coverTitleSize`, `layout.reportMargins`; `ParaToken.ruleLeft`. Neuer Typ `DocKind`; `docTokens` hat
  einen dritten Parameter `kind`.
- **Neue Lint-Regeln:** `kicker-overuse`, `decor-lines`, `bullet-ratio`, `heading-levels`, `line-length`,
  `table-borders`.
- **Vorlagenfelder:**
  - `report`: `shortTitle`, `cover`, `chapterBreaks`.
  - `letter`, `offer`, `invoice`: `form`, `info`; neue ID `kt:info`.
- **Verhaltensänderungen** für die Doku:
  - `report.runningHeader` ist jetzt standardmäßig `false`.
  - Die Varianten des Berichts heißen jetzt „sender above the title“ und „sender below the title“.
  - Der Bericht hat eine Fußzeile mit Kurztitel und Seitenzahl.
  - Standardränder A4 30 mm statt 25 mm.
  - Der Titelstil ist 26 pt statt 2,5 × Textgröße.
  - Calibri wird mit 11,5 pt gesetzt.
  - Memo: Der Betreff ist der Titel.
  - Bildbezeichnungen sind halbfett und in `accent1` gesetzt.
- **STATUS-Vorschlag:** `chart.add`, Seitenbild, Rahmen, Falzmarken und die sechs Lint-Regeln sind **impl** und
  **xsd**. Nichts davon ist **app**.
- **Demo:** `examples/build-demo-docs.ts` braucht jetzt `@kontor/images`; das steht schon in
  `examples/package.json`. `examples/png.ts` nutzt das Skript nicht mehr.
