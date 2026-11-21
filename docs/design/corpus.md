# Korpus: professionelle Decks und Dokumente

Stand 2026-11-20. Teil der Phase-3a-Recherche (`docs/briefs/phase3-design-research.md`).
Verwandte Dateien: `anti-slop.md`, `spec-slides.md`, `spec-documents.md`, `images.md`, `motion.md`, `plan.md`.

## Methode

- **Ablage:** `.tmp/design-corpus/` (nicht im Repo). Jede Datei liegt in einem eigenen Ordner. `sources.tsv` nennt
  Art, Name, URL, Datum, Größe und SHA-256-Anfang. Die Dateien wurden nur gelesen, gerendert und entpackt, nie ausgeführt.
- **Messung PDF** (`.tmp/design-scripts/pdf_stats.py`): `pdfinfo`, `pdffonts`, `pdftohtml -xml` (Schriftgröße, Farbe und
  Position jeder Textzeile) und `pdftoppm` mit 40 dpi. Pro Datei höchstens 30 gleichmäßig verteilte Seiten.
- **Messung PPTX** (`.tmp/design-scripts/pptx_stats.py`): Zip lesen, Master, Layouts, `p:timing`, `p:transition`,
  `a:srcRect`, `svgBlip` und Schriften zählen.
- **Ansicht:** Montagen mit je 8 Seiten pro Datei, 1000 px breit (`multisheet.sh`).

So sind die Zahlen zu lesen:

- **Schriftgrößen von Querformat-Folien** sind auf eine Folienhöhe von 540 pt (7,5 Zoll) umgerechnet. Das ist die Höhe
  einer 16:9-Folie in PowerPoint und die Leinwand der Kontor-Themes (960 × 540 pt). Hochformat-Dokumente stehen in echten Punkt.
- **Ränder** sind der Abstand der äußersten Textzeile zum Seitenrand in Prozent der Seitenbreite bzw. -höhe (Median über
  die Seiten). Bilder, die bis zum Rand laufen, zählen dabei nicht.
- **„Foto-Anteil“** ist der Anteil der 16-px-Kacheln mit 28 oder mehr Farbtönen (bei 5 Bit je Kanal). Das trifft Fotos
  und Screenshots, aber keine Flächen, Diagramme oder weichen Farbverläufe.
- **„Leer“** ist der Anteil der Kacheln, die nur die Hintergrundfarbe zeigen (Median über die Seiten).
- **„Wörter“** sind Median / 10. Perzentil / 90. Perzentil pro Seite.

Zwei Sorten Decks sind zu trennen, weil ein Mittelwert aus beiden keine von beiden beschreibt:

- **Vortragsdecks** (V): werden vorgeführt, der Redner trägt den Inhalt. Wenig Text, große Schrift.
- **Lesedecks** (L): werden verschickt und allein gelesen (Investor Relations, Beratung, Behörden). Viel Text, kleine
  Schrift, Aussage im Titel.

Zum Vergleich die eigenen Demo-Decks (`out/demo-editorial.pptx`, über LibreOffice gerendert): 12 Größen mit je
mindestens 2 % Textanteil, Fließtext 13 pt, kleinste Größe 10 pt, Wörter 27 / 11 / 67, 76 % leer, Foto-Anteil 6,7 %.
Die Farbverlauf-„Bilder“ werden vom Foto-Maß gar nicht als Foto erkannt.

## Decks als PDF

### 1. Apple WWDC 2018, Session 803 „Designing Fluid Interfaces“ (V)

Quelle: devstreaming-cdn.apple.com, 281 Seiten, 3840 × 2160 px.

- **Raster:** kein sichtbares Spaltenraster. Entweder eine Zeile Text links auf mittlerer Höhe oder ein Objekt mittig.
- **Ränder:** Text beginnt bei 6,7 % von links (kleinster Wert 5,0 %).
- **Typo:** eine Familie (SF Hello). Vier Stufen tragen 95 % des Textes: 34 / 24 / 15 / 9 pt. Zeilenabstand 1,78 bei
  den seltenen Mehrzeilern.
- **Text:** Median 0 Wörter pro Seite, 90. Perzentil 28. Die meisten Seiten sind ein Bild oder ein Zustand einer Animation.
- **Bilder:** Hand mit Gerät, freigestellt auf Schwarz. Screenshots laufen angeschnitten über den Folienrand. Das
  Foto-Maß zeigt nur 2,1 %, weil die Objekte auf schwarzem Grund klein sind; inhaltlich ist fast jede Seite ein Bild.
- **Farben:** Schwarz, Weiß, drei Grautöne für Nebentext, in Diagrammen ein Grau und ein Orange.
- **Warum professionell:** Ein Gedanke pro Folie. 281 Seiten bedeuten, dass eine „Animation“ aus vielen Einzelzuständen
  besteht. Kein Logo, keine Fußzeile, keine Linie, kein Label über dem Titel.

### 2. Benedict Evans, „The End of the Beginning“ (2018) (V)

Quelle: ben-evans.com, 106 Seiten, 720 × 405 pt.

- **Raster:** Titel immer oben links, darunter eine Unterzeile, darunter genau ein Objekt (Diagramm, Schema oder Foto).
- **Ränder:** links 3,5 %, oben 5,4 %.
- **Typo:** Photina (Serife) für Titel, Proxima Nova für den Rest. Sechs Größen: 32 / 24 / 21,5 / 18,5 / 16 / 13,5 pt.
- **Text:** 22 / 6 / 32 Wörter. Titel im Median 5 Wörter.
- **Bilder:** 6,6 % Foto-Anteil. Diagramme dominieren; einzelne Produktfotos freigestellt auf Weiß (Stuhl, Seite 91).
- **Farben:** dunkles Grau als Grund, Weiß als Text, ein Orange. Abschnittsfolien sind vollflächig orange oder rot.
- **Warum professionell:** Die Titel ergeben hintereinander gelesen den Vortrag („Ecommerce is big in dollar terms“,
  „And think about what happens to gas stations“, „What's the opportunity?“). Die Unterzeile nennt die Messgröße
  („US advertising as % US GDP“). Diagramme haben keine Rahmen, wenige Achsenstriche und höchstens vier Farben.

### 3. Benedict Evans, „AI eats the world“ (Mai 2026) (V, wird auch gelesen)

Quelle: ben-evans.com, 79 Seiten, 1920 × 1080 px.

- **Raster:** wie 2018, aber heller Grund. Diagramm oder Beleg füllt etwa 70 % der Fläche unter dem Titel.
- **Ränder:** Titel bei 4,7 % von oben; Fußzeile mit Name, Datum, Seitenzahl bei 93 %.
- **Typo:** Messina Modern (Serife) für Titel, Messina Sans für Text. 30 / 18 / 16 / 14 / 12 / 10 pt.
- **Text:** 44 / 12 / 65 Wörter. Titel im Median 6 Wörter, oft als Frage („If the task becomes ‚free‘ what does that unlock?“).
- **Bilder:** Belege statt Schmuck: Screenshots echter Zeitungsartikel, leicht gedreht und mit Schatten gestapelt
  (Seite 46). 47 % leer.
- **Farben:** Grau `#545454` für Text, ein Rot `#EB483F` für Titel-Akzente, Zitate und die eine hervorgehobene Datenreihe.
- **Warum professionell:** Zitate stehen als roter Serifentext in einem weißen Feld, ohne Anführungszeichen-Deko. Die
  eine Akzentfarbe markiert nur das, worum es auf der Folie geht.

### 4. BOND (Mary Meeker), „Trends – Artificial Intelligence“ (Mai 2025) (L)

Quelle: bondcap.com, 340 Seiten, 720 × 540 pt (4:3).

- **Raster:** blauer Titelbalken oben über die ganze Breite, darunter ein Diagramm oder ein Raster aus 2 × 3 Belegen.
- **Ränder:** links 3,5 %, rechts 6,0 %, oben 2,0 %.
- **Typo:** Theinhardt und Chronicle Display. Titel 22 pt, Quellenzeilen 8 pt (31 % der Zeichen sind Quellenangaben).
- **Text:** 71 / 10 / 226 Wörter. Titel im Median 12 Wörter und immer eine Aussage mit Zahl („AI User Growth … = +8x to
  800MM in Seventeen Months“).
- **Bilder:** 7,3 %. Screenshots von Produkten als Beleg. 39 % leer.
- **Farben:** ein Blau für Balken und Datenreihen, ein Rot für die Trendlinie, Grau.
- **Warum professionell (und wo nicht):** Jede Folie trägt eine Quelle. Übergangsfolien bestehen nur aus drei
  zentrierten kursiven Zeilen. Gestalterisch ist das Deck schlicht, aber es wirkt glaubwürdig, weil jede Behauptung
  belegt ist.

### 5. Novo Nordisk, Capital Markets Day 2026, „Corporate strategy“ (L)

Quelle: novonordisk.com, 13 Seiten, 960 × 540 pt.

- **Raster:** Titel oben links über zwei Zeilen, Inhalt in 2 bis 4 Spalten, Logo oben rechts, Quelle und Seitenzahl unten.
- **Ränder:** links 5,3 %, rechts 6,2 %, oben 4,6 %, unten 2,6 %.
- **Typo:** Hausschrift Novo Office. 28 / 20 / 12 / 9 / 7 pt.
- **Text:** 142 / 19 / 259 Wörter. Titel im Median 12 Wörter („Novo aims to navigate semaglutide loss of exclusivity by
  extending today's business and building tomorrow's growth engines“).
- **Bilder:** 24 % Foto-Anteil. Titelfolie mit vollflächigem Reportagefoto (zwei Menschen im Gespräch, warmes Licht),
  Führungsteam als Gruppenfoto über die ganze Breite.
- **Farben:** ein Dunkelblau `#00008F` für allen Text (83 %), dazu Hellblau und bis zu drei Datenfarben in Diagrammen.
- **Warum professionell:** Text ist nie schwarz, sondern markenblau. Icons sitzen in gleich großen Kreisen und nur dort,
  wo drei gleichrangige Punkte nebeneinanderstehen.

### 6. Siemens Energy / Siemens Gamesa, Capital Market Day 2025 (L)

Quelle: assets.siemens-energy.com, 21 Seiten, 960 × 540 pt.

- **Raster:** Titel oben links über zwei Zeilen (bis etwa 65 % der Breite), Logo oben rechts, Inhalt in zwei Blöcken
  mit eigener Zwischenüberschrift.
- **Ränder:** links 3,3 %, rechts 5,3 %, oben 4,3 %, unten 3,0 %.
- **Typo:** Arial. 36 / 20 / 18 / 16 / 14 / 12 / 8 pt.
- **Text:** 119 / 27 / 177 Wörter. Titel im Median 9 Wörter („We leverage our strengths to deliver the turnaround“).
- **Bilder:** 22 %. Echte Anlagenfotos (Windräder auf See) als schmale Hochformat-Spalte oder als Bildreihe mit fünf
  gleich großen Ausschnitten (Seite 21, Zeitleiste mit echten Projekten).
- **Farben:** ein Violett in vier Helligkeitsstufen. Text `#500978` statt Schwarz.
- **Warum professionell:** Im Titel ist der entscheidende Halbsatz heller gefärbt („… to **drive profitability**“). Das
  Muster gibt es also auch bei Profis. Der Unterschied zu KI-Decks: Der Titel ist ein vollständiger Satz mit Aussage,
  und die Färbung trifft das Ergebnis, nicht irgendein Satzende. Balkendiagramme nutzen Stufen derselben Farbe.

### 7. NVIDIA, Non-Deal Roadshow (Oktober 2025) und Quartalspräsentation Q1 FY26 (L)

Quelle: s201.q4cdn.com, 15 und 30 Seiten, 2880 × 1620 px.

- **Raster:** Titel zentriert oben, grüne Unterzeile, darunter ein großes Objekt über etwa 80 % der Breite.
- **Ränder:** links und rechts je 10,9 % (Roadshow), oben 6,5 %.
- **Typo:** Hausschrift NVIDIA Sans. Titel 24 pt, Fließtext 11,5 pt, Fußnoten 6,5 pt.
- **Text:** 70 / 5 / 301 Wörter (Roadshow), 145 / 6 / 189 (Quartal).
- **Bilder:** 10 %. Echte Produktaufnahmen (Rechner-Racks, freigestellt auf Schwarz), Schemata aus echten Fotos statt
  aus Icons (Seite 5 und 7 der Roadshow: drei Rechner-Typen als Fotos, mit Linien verbunden).
- **Farben:** Schwarz, Weiß, ein Grün `#76B800`. Das Quartalsdeck ist durchgehend schwarz.
- **Warum professionell:** Drei aufeinanderfolgende Folien tragen denselben Titel („$3-4 Trillion AI Infrastructure
  Spend by 2030“) und bauen das Bild schrittweise auf. Der Aufbau steckt also in Folien, nicht in Klick-Animationen.

### 8. State of AI Report 2026 (Air Street Capital) (L)

Quelle: stateof.ai, 244 Seiten, 720 × 405 pt.

- **Raster:** Kopfzeile mit Kapitel-Navigation („Introduction | Research | Industry | Politics | Safety | Predictions“,
  aktives Kapitel fett) und Seitenzahl. Darunter Titel, dann links Text, rechts Diagramm oder Screenshot.
- **Ränder:** 1,0 % links, 2,2 % oben. Das Deck ist randvoll (18 % leer).
- **Typo:** PT Sans, Titelfolie in Francois One. Titel 24 pt fett, Fließtext 18,5 pt (72 % der Zeichen).
- **Text:** 145 / 80 / 194 Wörter. Titel im Median 10 Wörter und immer eine Aussage („Agents produce functional patches
  66% of the time, but match the intended bug in 22%“).
- **Bilder:** 18,5 %. Auf 28 von 30 Stichprobenseiten ein Beleg: Diagramm aus einer Studie, Screenshot, Tabelle.
- **Farben:** Schwarz auf Weiß, ein Dunkelblau für Kopfzeile und Balken, Rot für den hervorgehobenen Wert.
- **Warum professionell:** Die Navigation oben ist echte Orientierung in 244 Seiten. Sie ändert sich nur am
  Kapitelwechsel und ist damit das Gegenteil eines Schmuck-Labels, das auf jeder Folie anders lautet.

### 9. McKinsey & Company für USPS, „Future Business Model“ (März 2010) (L)

Quelle: about.usps.com, 39 Seiten, als Letter-Hochformat gedruckt (Folien liegen quer auf der Seite).

- **Raster:** zweizeiliger Titel oben links, darunter ein Diagramm mit eigenem Titelbalken und Einheitenzeile
  („Cumulative increase from 1973, percent“), unten Fußnote, Quelle, Firmenname und Seitenzahl.
- **Ränder:** 6,6 % links, 7,7 % oben.
- **Typo:** Arial. Titel 19–20 pt fett in Dunkelblau, Diagrammtext 14–16 pt, Fußnoten 10 pt.
- **Text:** 99 / 20 / 182 Wörter.
- **Bilder:** keine Fotos. 24 von 30 Seiten tragen ein Diagramm.
- **Farben:** Dunkelblau `#1E2D5D`, Mittelblau, Grau, dazu Orange nur für Hervorhebungen und Kommentarkästen.
- **Warum professionell:** Der Titel ist die Schlussfolgerung („Volume will decline significantly over the next decade
  driven by a steady decline in First-Class Mail, the most profitable segment“). Über dem Titel steht klein in Orange
  der Abschnitt („Base Case: Volume decline“). Dieses Label ist ein **Tracker**: Es bleibt über alle Folien eines
  Abschnitts gleich. Kommentarkästen im Diagramm sagen, was man sehen soll.

### 10. Nancy Duarte, „Slidedocs“ (L, als Buch im Folienformat)

Quelle: Duarte (HubSpot-Host), 165 Seiten, 720 × 540 pt (4:3).

- **Raster:** ausdrücklich dokumentiert (Seite „Typical Slidedoc 4×3 Grid“): 4 Felder waagerecht, 3 senkrecht.
  Text läuft in 1 bis 4 Spalten, Bilder belegen ganze Felder.
- **Ränder:** 5,0 % links, 5,1 % rechts, 6,3 % oben.
- **Typo:** Georgia kursiv für Einleitungen und Randnotizen, Arial für Text. 22 / 15 / 11 / 8 pt. Fließtext 11 pt mit
  Zeilenabstand 1,45 und rund 42 Zeichen pro Zeile.
- **Text:** 164 / 39 / 241 Wörter.
- **Bilder:** 12 %. Schwarz-Weiß-Porträt, das links aus der Seite läuft (Seite 165), sonst Schemata.
- **Farben:** Grau `#696969` für Text, Türkis und Grün als zwei Akzente, Gelb nur als Markierung.
- **Warum professionell:** Kapiteltrenner mit großer Ziffer („01“) rechts unten statt eines Labels. Ein kursiver
  Einleitungssatz in Akzentfarbe fasst die Seite zusammen; darunter folgen Spalten mit fetten Zwischenüberschriften.

### 11. IPCC, AR6 Synthesis Report, Foliensatz zur Pressekonferenz (2023) (V)

Quelle: ipcc.ch, 16 Seiten, 1920 × 1080 px.

- **Raster:** Titel links auf mittlerer Höhe (Median 22 % von oben), rechts Inhalt.
- **Ränder:** 4,5 % links, 7,1 % rechts.
- **Typo:** Frutiger. 50 / 40 / 22,5 / 18,5 / 17 pt.
- **Text:** 32 / 8 / 56 Wörter. Titel im Median 6 Wörter.
- **Bilder:** vollflächige Landschaftsaufnahme (Küstenstraße im Nebel) auf Titel- und Schlussfolie; Text sitzt im
  dunklen Bildteil. Icons nur als Katalog: 15 weiße Icons in Kreisen für 15 Auswirkungen (Seite 5).
- **Farben:** ein Blau `#5090C8` als Grund, Schwarz für „Die Hoffnung“-Folien, Weiß als Text.
- **Warum professionell:** Hervorhebung im Titel durch ein dunkles Feld hinter einem Wort („The path **forward** is
  clear“, „Increased **financing** for climate action“). Markiert wird ein Wort, nicht ein halber Satz. Zwei
  Hintergrundfarben gliedern das Deck in Problem und Lösung.

### 12. OECD, Employment Outlook 2025, Foliensatz zur Vorstellung (L, vorgetragen)

Quelle: oecd.org, 19 Seiten, 960 × 540 pt.

- **Raster:** Titel über zwei Zeilen oben, darunter zwei Diagramme nebeneinander mit Bezeichnung „A.“ und „B.“,
  blauer Fußbalken mit Titel des Berichts und Seitenzahl.
- **Ränder:** 3,5 % links, 4,7 % rechts, 4,4 % oben, 3,3 % unten.
- **Typo:** Calibri und Arial. Titel 32 pt, Text 12–20 pt.
- **Text:** 58 / 5 / 99 Wörter. Titel im Median 10 Wörter („Real wages are growing, but have not yet caught up with
  inflation in half of countries“).
- **Bilder:** Reportagefoto auf Titel und Schluss (Werkstatt, mehrere Personen mit Helm bei der Arbeit, keine blickt
  in die Kamera). Dazwischen nur Diagramme.
- **Farben:** Dunkelblau für Balken, ein Rot für genau einen Balken (OECD-Schnitt), Hellblau für Trenner.
- **Warum professionell:** In jedem Diagramm ist genau eine Reihe farbig hervorgehoben, der Rest ist einfarbig.
  Kapiteltrenner bestehen aus einer Zeile („III. Boost older workers employability“) auf hellblauem Grund.

### 13. Accenture Song, „Life Trends 2025“ (L, Magazin im Folienformat)

Quelle: accenture.com, 93 Seiten, 960 × 540 pt.

- **Raster:** Kapitelaufmacher mit vollflächigem Foto und großem, dünnem Titel; Textseiten zweispaltig mit schmaler
  Randspalte für Zitate und Kennzahlen.
- **Ränder:** 4,7 % links, 2,8 % rechts, Text beginnt bei 15 % von oben.
- **Typo:** Graphik. Titel 24 pt (auf Aufmachern deutlich größer, im Bild gesetzt), Fließtext 11 pt mit Zeilenabstand
  1,45 und rund 50 Zeichen pro Zeile.
- **Text:** 296 / 145 / 454 Wörter.
- **Bilder:** 18 %, auf 22 von 30 Seiten. Durchgehend dieselbe Bildsprache: Bewegungsunschärfe, Nahaufnahmen,
  einheitlich violett-magenta eingefärbt (Color Grading), auch auf blauen Kapiteln bleibt die Unschärfe.
- **Farben:** Schwarz für Text, ein Violett `#7500C0` für Zwischentitel und Zitate.
- **Warum professionell:** Die Fotos sind so einheitlich bearbeitet, dass 93 Seiten wie aus einem Guss wirken, obwohl
  die Motive wechseln. Zitate stehen als farbiger Text in der Randspalte, mit Angabe der Person.

### 14. Europäische Kommission, Frühjahrsprognose 2025 (V/L)

Quelle: ec.europa.eu, 20 Seiten, Breitformat 2,27:1.

- **Raster:** Titel zentriert oben, darunter zwei Diagramme nebeneinander, jedes mit eigenem grünem Untertitel.
- **Ränder:** 8,3 % links, 11,6 % rechts, 4,6 % oben; unten 21,5 % frei für Logo und Muster.
- **Typo:** Hausschrift EC Square Sans. 37 / 31 / 28 / 21,5 / 12,5 / 11 pt.
- **Text:** 74 / 11 / 111 Wörter. Titel im Median 6 Wörter („Inflation to continue declining“).
- **Bilder:** keine Fotos außer auf dem Titel. Diagramme mit Linien in zwei bis drei Farben.
- **Farben:** Schwarz und ein Grün `#80A26E` (40 % des Textes), Orange als Datenfarbe.
- **Warum professionell:** Titel sind kurze Aussagen im Stil einer Schlagzeile. Die Schlussfolie fasst als einzige
  mit Aufzählung zusammen.

### 15. NASA, „FY 2026 Budget Request – Technical Supplement“ (Mai 2025) (L)

Quelle: nasa.gov, 28 Seiten, 960 × 540 pt.

- **Raster:** Titel oben links, Haushaltstabelle über die ganze Breite, darunter Text links und Foto rechts.
- **Ränder:** Tabellen laufen bis an den Rand; Titel bei 4,6 % von oben.
- **Typo:** Nasalization für Titel, Arial und Calibri für Text. 16 / 14 / 12 / 10 pt.
- **Text:** 199 / 22 / 311 Wörter.
- **Bilder:** 24 %, auf 26 von 28 Seiten. Ausschließlich eigene Aufnahmen (Astronaut, Raumstation, Galaxie),
  vollflächig auf Kapitelfolien, sonst als Spalte.
- **Farben:** Schwarz als Grund, Hellgrau `#D9D9D9` für Text, Blau für Tabellenköpfe.
- **Warum professionell (und wo nicht):** Die Bilder sind echt und einzigartig. Der Text ist für eine Vorführung zu
  dicht (nur 7,6 % leer); als Lesedokument funktioniert es.

### 16. Weitere Lesedecks (kurz)

- **Roland Berger, Trend Compendium 2050, Trend 5** (72 Seiten, 960 × 540 pt): Titel 20 pt, im Median 19 Wörter über
  zwei Zeilen, Fließtext 10 pt, 303 Wörter pro Seite. Nur 20 % leer. Beleg für die obere Grenze eines Lesedecks.
- **BCG, „The Widening AI Value Gap“ (2025)**, A4-Hochformat, 24 Seiten: eine Hausschrift (Henderson BCG Sans), 10 pt
  Fließtext, 438 Wörter pro Seite, ein Grün als einzige Akzentfarbe. Diagramme heißen „Exhibit 1“ und tragen eine Aussage als Titel.

## Decks als PPTX (mit Struktur)

Gemessen mit `pptx_stats.py`. „Layouts genutzt / vorhanden“ zählt die Folienlayouts.

### 17. Microsoft, „What's new in Microsoft Agent 365 – Ignite 2026“ und „What's new in Microsoft Copilot – Ignite 2026“

Quelle: github.com/martinboam/whats-new-presentations (Releases), 34 und 50 Folien, PowerPoint 16, Microsoft-Markenvorlage.
Beide Decks stammen vom selben Autor. Sie zählen deshalb für Aussagen über Morph als **eine** Quelle.

- **Struktur:** 6 von 6 bzw. 5 von 5 Layouts genutzt („Title and Content“ 27- bzw. 38-mal, dazu Titel-, Abschnitts-,
  Leer- und Schlusslayout). 2 bzw. 1 Master.
- **Raster:** links Text (etwa 40 % der Breite) mit fetten Zwischenzeilen, rechts ein Produkt-Screenshot im
  Fensterrahmen. Oben rechts ein kleines Feld mit der Kategorie („Management“, „Governance“, „Security“).
- **Typo:** Segoe UI und Segoe Sans Display; Gewicht über die Schriftfamilie („Semibold“), nicht über Fettdruck.
  Größen 28 / 18 / 16 / 14 / 12 / 9 pt; 16 pt trägt den Fließtext.
- **Text:** Median 83 bzw. 93 Wörter.
- **Bilder:** 61 bzw. 56 Bilder, fast alle Screenshots des Produkts. 3 bzw. 1 SVG mit PNG-Rückfall (`asvg:svgBlip`).
- **Übergänge:** Morph auf 31 von 34 bzw. 43 von 50 Folien: `<p159:morph option="byObject"/>` mit `spd="slow"` und
  `p14:dur="2000"`. Kein einziger Name mit `!!`. Im Median tragen 6–7 Shapes denselben Namen wie auf der Vorfolie,
  davon ändern 2 Lage oder Größe. Morph hält also den Rahmen ruhig und lässt wenige Teile gleiten.
- **Animation:** 96 bzw. 138 Effekte. 93 bzw. 121 davon starten mit `withEffect`, also ohne Klick beim Folienwechsel.
  Fast jeder Auftritt ist ein Paar aus Einblenden (`fade`, 200 oder 500 ms) und einem Bewegungspfad
  (`presetClass="path"`, `presetID="42"`, 500–700 ms, `decel="100000"`), der das Objekt um 3,5–3,9 % der Folienhöhe
  an seinen Platz schiebt. Verzögerung meist 100 ms.

### 18. Microsoft, „Getting started with Azure AI Studio“ und „Generative AI for .NET Devs“ (2024)

Quelle: github.com/microsoft/community-content (Releases), 38 und 34 Folien.

- **Struktur:** 17 von 27 Layouts (9 Master) bzw. 13 von 126 Layouts (5 Master) genutzt. Die Vorlage bietet helle und
  dunkle Fassungen jedes Layouts.
- **Raster:** dunkler Grund. Titel zentriert oder links, darunter 3 bis 5 gleich breite Spalten mit Icon, Stichwort
  und zwei Zeilen Text. Demo-Folien bestehen nur aus dem Wort „Demo“ und einem Thema.
- **Typo:** Segoe UI Semibold für Titel, Segoe UI für Text. Größen 54 / 40 / 32 / 28 / 24 / 20 / 18 / 16 / 12 pt.
- **Text:** Median 23 bzw. 18 Wörter, 90. Perzentil 64 bzw. 97.
- **Bilder:** Produkt-Screenshots, gerenderte Markengrafik auf Titel und Abschnitten, Maskottchen-Illustrationen im
  .NET-Deck. 16 bzw. 7 SVG-Icons mit PNG-Rückfall. 5 bzw. 1 Bild beschnitten (`a:srcRect`).
- **Übergänge:** `p:fade` auf 36 bzw. 28 Folien, `p14:dur="700"`.
- **Animation:** 221 bzw. 107 Effekte auf 21 bzw. 9 Folien, im Median 10–11 pro animierter Folie, aber im Median
  0–1 Klick. Dasselbe Paar aus `fade` (500 ms) und Pfad (600–700 ms, `decel="100000"`). Gestaffelt in Schritten von
  100 ms (Folie 11: Verzögerungen 0, 100, 200, 300, 400, 500, 600 ms) oder in zwei Gruppen bei 0 und 400 ms.
  Pfade: 3,5 % der Höhe senkrecht oder 3,0 % der Breite waagerecht. Daneben `wipe` (500–1000 ms) für Linien und
  Pfeile und `split` für Flächen. Kein Hüpfen, Drehen oder Zoomen.
- **Besonderheit:** Statusfelder über dem Titel („General availability“, „Announcing“). Sie tragen eine Information,
  die sonst nirgends steht.

### 19. Microsoft, Quartalsfolien FY25 Q4 und FY26 Q1 (Investor Relations)

Quelle: cdn-dynmedia-1.microsoft.com, 21 und 22 Folien.

- Jede Folie besteht aus genau einem PNG, das die ganze Folie füllt. Kein Text, keine Animation, kein Übergang.
- Lehre: Wer Layouttreue über alle Programme will, liefert Bilder. Bearbeitbar ist das Ergebnis dann nicht mehr.
  Für Kontor ist das kein Vorbild, aber ein Maßstab dafür, wie wichtig Profis die exakte Darstellung ist.

### 20. Microsoft-Vorlagen aus dem Vorlagenkatalog (17 Dateien, `.potx`)

Quelle: binaries.templates.cdn.office.net (`tf…_win32.potx`). Angesehen: „Scientific Discovery“ (tf67061901) und
„Annual Review“ (tf16411245).

- **Struktur:** im Median 13 Layouts pro Vorlage (Spanne 3 bis 64, zwölf der 17 liegen zwischen 11 und 17). Jede Beispielfolie hängt an einem benannten
  Layout mit Platzhaltern.
- **Animation:** In 15 von 17 Vorlagen keine. Eine hat `p:fade` auf allen 11 Folien, eine einen Medienstart.
  Animation ist bei Profi-Vorlagen also nicht Teil der Vorlage, sondern wird je Vortrag gesetzt.
- **Schriften:** 9 von 17 nutzen Calibri Light mit Calibri. Die neueren nutzen Paare mit Charakter: Posterama mit
  Daytona Condensed Light, Biome Light, Bookman Old Style mit Franklin Gothic Book, Corbel mit Calibri Light.
- **Bilder:** echte Fotos in einheitlicher Tonalität. „Annual Review“: Flatlays und Pflanzen in Salbeigrün und Sand,
  Porträts mit gleichem Ausschnitt in einer Fünferreihe. „Scientific Discovery“: Makroaufnahme von Wassertropfen,
  oben angeschnitten, darunter zentrierter Titel in Versalien.
- **Vielfalt:** Titel sitzen mal links, mal zentriert, mal neben einem Bild; Abschnittsnummern stehen als große,
  blasse Ziffer hinter dem Titel („01“). Die Konstanten sind Schrift, Farbpalette und Bildton.

### 21. NASA, „Spring 2020“ (NTRS 20205001866)

Quelle: ntrs.nasa.gov, 19 Folien, PowerPoint 16. Gegenprobe für ein gewöhnliches Fach-Deck ohne Gestaltungsanspruch.

- **Struktur:** 3 von 11 Layouts genutzt, Standardschriften Calibri Light und Calibri, kein Übergang.
- **Text und Bild:** Median 19 Wörter; 34 Bilder auf 19 Folien, 7 Folien zu mehr als der Hälfte Bild.
- **Animation:** 19 Effekte, davon 11-mal „Erscheinen“ ohne Dauer und 8 Medienstarts; 12 warten auf einen Klick.
- **Einordnung:** nur gemessen, nicht einzeln angesehen. Das Animationsprofil (Erscheinen per Klick) entspricht der
  Gegenprobe unten, nicht den Microsoft-Markendecks.

### Gegenprobe: 731 gewöhnliche PowerPoint-Dateien

Aus den Testdateien von LibreOffice, Apache POI, ShapeCrawler und Open-XML-SDK (`.tmp/research/fixtures`, nur Dateien,
die laut `docProps/app.xml` aus PowerPoint stammen, Duplikate entfernt):

- 91 Dateien mit Animation, 75 mit Übergang.
- 497 Effekte: Hereinfliegen (`entr:2`) 120, Einblenden 101, „Box“ 57, Erscheinen 36.
- 67 % der Effekte starten per Klick (334 von 497).
- Dauer 500 ms in 506 Fällen (der PowerPoint-Standard), 1000 ms in 80, 2000 ms in 29.
- Übergänge: `fade` 115, `zoom` 33, `wipe` 17. `p14:dur="700"` in 16 Fällen.

Der Unterschied zu den Microsoft-Decks ist deutlich: Laien lassen Objekte per Klick hereinfliegen. Die Markendecks
blenden ein, schieben wenige Prozent nach, bremsen ab und brauchen dafür keinen Klick.

## Dokumente

Maße in Millimeter, umgerechnet aus den gemessenen Prozentwerten. Eine Tabelle aller Satzspiegel steht in
`spec-documents.md`, Abschnitt 2.

### D1. Stripe, Jahresbriefe 2023, 2024 und 2025

Quelle: assets.ctfassets.net und assets.stripeassets.com, 12 bis 14 Seiten, Letter.

- **Satzspiegel:** eine Spalte. 2023 mit 25 mm Rand ringsum; 2024 und 2025 als Bildschirmfassung mit 12 mm.
- **Typo:** 2023 Söhne 10 pt mit Zeilenabstand 1,6; 2024/25 12 pt mit 1,33. Eine Größe trägt 96 bis 98 % des Textes.
  Zwischenüberschriften in Textgröße, fett.
- **Text:** 350 bis 488 Wörter je Seite, 102 bis 105 Zeichen je Zeile.
- **Bilder:** Liniendiagramme auf voller Satzbreite mit Titel darüber und Quellenzeile darunter; keine Fotos.
- **Farben:** 2023 Schiefergrau `#425366` für Text und ein Violett `#625BFF` für Links; 2024/25 Schwarz.
- **Warum professionell:** kein Deckblatt, kein Schmuck. Der Brief beginnt mit Datum und Anrede. Die Gestaltung
  besteht aus einer guten Schrift, großzügigem Zeilenabstand und ruhigen Diagrammen.

### D2. Apple, Environmental Progress Report 2025

Quelle: apple.com, 126 Seiten, Querformat 16:9 (1087 × 612 pt).

- **Satzspiegel:** drei bis vier Spalten, Navigation oben. Rand links 2,9 %, rechts 4,9 %.
- **Typo:** SF Hello; auf dem Bildschirmformat 7 pt Fließtext mit Zeilenabstand 1,5, Titel 11,5 bis 13 pt. Das ist für
  die Vollbildansicht gedacht und kein Maß für A4.
- **Text:** 366 / 36 / 743 Wörter.
- **Bilder:** 14 %; Kacheln mit Produkt- und Anlagenfotos auf dunklem Grund auf dem Titel.
- **Farben:** Grau `#6E6E70` für Fließtext (66 %), Schwarz für Überschriften.
- **Warum professionell:** Fließtext in Grau, Überschriften in Schwarz; die Hierarchie entsteht über die Farbe statt
  über die Größe.

### D3. Berkshire Hathaway, Aktionärsbrief 2023 und Geschäftsbericht 2025

Quelle: berkshirehathaway.com, 16 und 154 Seiten.

- **Satzspiegel:** eine Spalte, Rand links 20 mm, rechts 18 mm (Brief).
- **Typo:** Times New Roman 12 pt (Brief) bzw. 10 pt (Bericht), Zeilenabstand 1,17 bis 1,2.
- **Text:** 484 bzw. 687 Wörter je Seite; 94 bzw. 106 Zeichen je Zeile.
- **Bilder:** keine; Tabellen mit feinen Linien.
- **Farben:** ein Schwarz `#231F20`; der Umschlag des Berichts ist braun mit weißem Namen.
- **Warum professionell (und wo nicht):** Die Form ist seit Jahrzehnten gleich und dadurch unverwechselbar.
  Typografisch ist sie eng und lang; als Vorbild taugt die Schlichtheit, nicht der Satz.

### D4. Netflix, Aktionärsbrief Q4 2025

Quelle: ir.netflix.net, 17 Seiten, Letter.

- **Satzspiegel:** eine Spalte, 25 mm Rand links und rechts, oben 26 mm, unten 32 mm mit Logo und Seitenzahl.
- **Typo:** Calibri 11 pt, Zeilenabstand 1,36; Tabellen 8 bis 9 pt.
- **Text:** 402 Wörter je Seite, 100 Zeichen je Zeile.
- **Bilder:** einzelne Szenenbilder und Diagramme in Satzbreite.
- **Farben:** Schwarz; Rot nur im Logo.
- **Warum professionell:** Tabellen nur mit waagerechten Linien, Zahlen rechtsbündig, Zwischenüberschriften fett in
  Textgröße. Ein Beispiel dafür, dass ein Standard-Word-Dokument mit Sorgfalt genügt.

### D5. IPCC, AR6 Synthesis Report, Summary for Policymakers

Quelle: ipcc.ch, 42 Seiten, Letter.

- **Satzspiegel:** eine Spalte, Rand links 28 mm, rechts 25 mm; farbige Griffmarke am Seitenrand je Kapitel.
- **Typo:** Frutiger 10 pt, Fußnoten 8 pt, Zeilenabstand 1,2.
- **Text:** 553 Wörter je Seite, 114 Zeichen je Zeile.
- **Bilder:** Titel mit Foto über die untere Hälfte; ganzseitige Infografiken (23 von 30 Seiten mit Grafikanteil).
- **Farben:** Schwarz `#231F20`, ein Dunkelblau.
- **Warum professionell:** nummerierte Absätze (A.1, A.1.1) mit fett gesetzter Kernaussage am Anfang. Das ist das
  Pyramid Principle im Fließtext.

### D6. Federal Reserve, Monetary Policy Report (Juni 2025)

Quelle: federalreserve.gov, 81 Seiten, Letter.

- **Satzspiegel:** eine Spalte, Rand links 32 mm, rechts 23 mm.
- **Typo:** Franklin Gothic für Überschriften und Abbildungen, Times für Text; 10 pt, Zeilenabstand 1,6.
- **Text:** 418 Wörter je Seite, 96 Zeichen je Zeile.
- **Bilder:** Abbildungen mit blauem Titelbalken und Nummer; zwei übereinander in einer Spalte neben dem Text.
- **Farben:** Schwarz `#231F20` und ein Blau `#236092`.
- **Warum professionell:** einheitlicher Rahmen für jede Abbildung; Kästen („Box 2“) für Exkurse.

### D7. OECD, Employment Outlook 2025 (Bericht)

Quelle: oecd.org, 309 Seiten, A4.

- **Satzspiegel:** eine Spalte, Rand 23 und 22 mm.
- **Typo:** Noto Sans 10 pt, Zeilenabstand 1,3; 9 pt für Anmerkungen (21 % der Zeichen).
- **Text:** 422 Wörter je Seite, 106 Zeichen je Zeile.
- **Farben:** Schwarz, Dunkelblau `#002F6C`, Linkblau.
- **Einordnung:** nur gemessen, nicht Seite für Seite angesehen. Der zugehörige Foliensatz ist Eintrag 12.

### D8. OpenAI, „A practical guide to building agents“

Quelle: cdn.openai.com, 34 Seiten, Letter.

- **Satzspiegel:** eine schmale Spalte mit viel Luft (56 % der Seite leer), Rand 13 mm.
- **Typo:** 12 pt Fließtext, 10 pt Tabellen, Zeilenabstand 1,33, 78 Zeichen je Zeile.
- **Text:** 120 / 84 / 203 Wörter je Seite.
- **Bilder:** abstrakte Farbfläche auf dem Titel; im Inneren nur Tabellen und Schemata.
- **Farben:** Schwarz auf Weiß und Hellgrau.
- **Warum professionell:** Titel in großer Schrift oben links, sonst nichts. Tabellen mit drei Spalten und nur
  waagerechten Linien. Fußzeile mit Seitenzahl und Kurztitel.

### D9. Bain, Global Private Equity Report 2025, und Deloitte, Tech Trends 2025

Quellen: Spiegel auf cdn.prod.website-files.com (Bain, 68 Seiten) und www2.deloitte.com (72 Seiten), Letter.

- **Bain:** eine Spalte, 25 mm Rand, 10 pt, Zeilenabstand 1,5, 104 Zeichen je Zeile, 315 Wörter. Graphik und
  Reckless Neue. Ein Rot als Akzent.
- **Deloitte:** zwei Spalten, 9 pt, Zeilenabstand 1,33, 56 Zeichen je Zeile, 437 Wörter. Adelle Sans und Sabon.
  Schwarz, kaum Farbe.
- **Einordnung:** nur gemessen. Beide paaren eine Serife mit einer Serifenlosen und halten den Zeilenabstand groß.

### D10. BCG, „The Widening AI Value Gap“ (2025)

Siehe Eintrag 16. Zwei Spalten unter ganzseitigen „Exhibits“, 57 Zeichen je Zeile, ein Grün; Titelseite mit
dunklem Vollbild.

### D11. DIN-5008-Musterbrief Form A und B

Quelle: din5008.net (PDF und DOCX). Arial 11 pt, Informationsblock 9 pt, Rücksendeangabe 8 pt, Fußzeile 7 pt.
Nachgemessene Positionen und die Maßtabelle stehen in `spec-documents.md`, Abschnitt 8.

### D12. Corporate-Design-Handbücher: Universität Wien (2025) und Universität Hamburg (2026)

Quellen: univie.ac.at (78 Seiten) und fid.uni-hamburg.de (46 Seiten). Beide regeln Logo, Farben, Schriften und
Vorlagen. Für diese Recherche dienten sie als Beleg dafür, dass Einrichtungen eine Hausschrift mit einer
Ersatzschrift für Office paaren (Wien: Source Sans und Source Serif neben Corbel und Optima; Hamburg: TheSans UHH
neben Arial). Die Detailregeln für PowerPoint wurden nicht ausgewertet.

## Lücken im Korpus

- **Startup-Pitch-Decks:** keine direkte Quelle gefunden; die bekannten Decks liegen nur auf SlideShare, Scribd oder
  hinter Formularen.
- **TED-Folien und Decks von Designstudios** (Pentagram, IDEO und andere): nicht öffentlich als Datei auffindbar.
- **McKinsey aktuell:** Der Server lehnt automatische Abrufe ab. Vertreten ist die Firma durch das USPS-Deck von 2010.
- **Animierte PPTX außerhalb von Microsoft:** keine gefunden. Alle Aussagen zu Animation und Morph beruhen auf
  Microsoft-Decks und sind in `motion.md` entsprechend gekennzeichnet.
- **Angebote:** keine echten Beispiele (vertraulich).
- **KI-Ausgaben:** nur Bildschirmfotos, keine Dateien (siehe `anti-slop.md`).

Zählung: 63 Dateien geladen. Ausgewertet sind 17 Decks als PDF, 26 PPTX- und POTX-Dateien (8 Microsoft-Decks,
17 Microsoft-Vorlagen, 1 NASA) und 19 Dokumente (darunter 3 Briefvorlagen und 2 Handbücher). Eine weitere Datei
(EZB, Anhang zu einer Anhörung, 26 Seiten Fließtext in Calibri 12 pt) wurde geladen, aber nicht ausgewertet.

Die Spalte „Art“ in der Quellenliste unten nennt den Ablageordner, nicht die Einordnung: Im Ordner `decks` liegen
21 Dateien, davon sind Bain, Deloitte und BCG als Dokumente ausgewertet (D9, D10; BCG zusätzlich kurz unter
Eintrag 16) und die EZB-Datei gar nicht. Im Ordner `docs` liegen 16 Dateien. Das ergibt 17 Decks und 19 Dokumente.

## Quellenliste

Alle Abrufe am 2026-11-20, erzeugt aus dem Abrufprotokoll `.tmp/design-corpus/sources.tsv` (dort auch Größe und
Prüfsumme). Ablage je Datei: `.tmp/design-corpus/<Art>/<Name>/`. Die Bildschirmfotos der KI-Werkzeuge stehen
nicht im Protokoll; ihre Artikel sind in `anti-slop.md` genannt.

| Art | Name | Quelle |
|---|---|---|
| decks | `accenture-lifetrends-2025` | <https://www.accenture.com/content/dam/accenture/final/accenture-com/document-3/Accenture-Life-Trends-2025-Report.pdf> |
| decks | `apple-wwdc18-fluid` | <https://devstreaming-cdn.apple.com/videos/wwdc/2018/803lpnlacvg2jsndx/803/803_designing_fluid_interfaces.pdf> |
| decks | `bain-pe-2025` | <https://cdn.prod.website-files.com/6790c23724cac00b732581ae/67e3320c2f25ea0a72341494_bain-report_global-private-equity-report-2025.pdf> |
| decks | `bcg-ai-value-gap-2025` | <https://media-publications.bcg.com/The-Widening-AI-Value-Gap-Sept-2025.pdf> |
| decks | `benedict-evans-2018` | <https://www.ben-evans.com/s/2018-Benedict-Evans-End-of-the-beginning.pdf> |
| decks | `benedict-evans-2026` | <https://static1.squarespace.com/static/50363cf324ac8e905e7df861/t/6a14a48160477b0e9a99301f/1779737729030/2026-Spring-AI.pdf> |
| decks | `bond-ai` | <https://www.bondcap.com/report/pdf/Trends_Artificial_Intelligence.pdf> |
| decks | `deloitte-techtrends-2025` | <https://www2.deloitte.com/content/dam/insights/articles/us187540_tech-trends-2025/DI_Tech-trends-2025.pdf> |
| decks | `duarte-slidedocs` | <https://1619981.fs1.hubspotusercontent-na1.net/hubfs/1619981/Duarte_Slidedocs_Ebook.pdf> |
| decks | `ec-forecast-2025` | <https://ec.europa.eu/economy_finance/brussels-economic-forum/2025/documents/ECforecast_Spring2025.pdf> |
| decks | `ecb-annex-2025` | <https://www.ecb.europa.eu/press/key/date/2025/html/ecb.sp251006_1_annex1~b0605bc99a.en.pdf> |
| decks | `ipcc-ar6-slides` | <https://www.ipcc.ch/report/ar6/syr/downloads/press/IPCC_AR6_SYR_SlideDeck.pdf> |
| decks | `mckinsey-usps-2010` | <https://about.usps.com/future-postal-service/mckinsey-usps-future-bus-model2.pdf> |
| decks | `nasa-fy26-budget` | <https://www.nasa.gov/wp-content/uploads/2025/05/fy2026-budget-request-summary-briefing-finalv2-05292025-430pm.pdf> |
| decks | `novo-cmd-2026` | <https://www.novonordisk.com/content/dam/nncorp/global/en/investors/pdfs/capital-markets-day/2026/corporate-strategy-presentation-cmd-2026.pdf> |
| decks | `nvidia-ndr-2025` | <https://s201.q4cdn.com/141608511/files/doc_presentations/2025/10/NVIDIA-2025-NDR-Deck-1.pdf> |
| decks | `nvidia-q1fy26` | <https://s201.q4cdn.com/141608511/files/doc_financials/2026/q1/NVDA-F1Q26-Quarterly-Presentation-FINAL.pdf> |
| decks | `oecd-emo-2025-launch` | <https://www.oecd.org/content/dam/oecd/en/publications/support-materials/2025/07/oecd-employment-outlook-2025_5345f034/EMO%202025%20LAUNCH%20-%20Paris%20-%209%20July%202025_final.pdf> |
| decks | `rolandberger-trend5` | <https://www.rolandberger.com/publications/publication_pdf/roland_berger_trend_compendium_2050_trend_5_technology_and_innovation.pdf?v=1394667> |
| decks | `siemens-energy-cmd-2025` | <https://assets.siemens-energy.com/dam/1026450c-9599-4c45-8cfd-b39b004f7a6d/251120_CMD-2025_Siemens_Gamesa_FINAL-pdf_Original%20file.pdf> |
| decks | `stateofai-2026` | <https://www.stateof.ai/State-of-AI-Report-2026.pdf> |
| docs | `apple-env-2025` | <https://www.apple.com/environment/pdf/Apple_Environmental_Progress_Report_2025.pdf> |
| docs | `berkshire-2023` | <https://www.berkshirehathaway.com/letters/2023ltr.pdf> |
| docs | `berkshire-ar-2025` | <https://www.berkshirehathaway.com/2025ar/2025ar.pdf> |
| docs | `din5008-form-a` | <https://din5008.net/vorlagen/geschaeftsbrief-din-5008-form-a.pdf> |
| docs | `din5008-form-b` | <https://din5008.net/vorlagen/geschaeftsbrief-din-5008-form-b.pdf> |
| docs | `din5008-form-b-docx` | <https://din5008.net/vorlagen/geschaeftsbrief-din-5008-form-b.docx> |
| docs | `fed-mpr-2025` | <https://www.federalreserve.gov/monetarypolicy/files/20250620_mprfullreport.pdf> |
| docs | `ipcc-ar6-spm` | <https://www.ipcc.ch/report/ar6/syr/downloads/report/IPCC_AR6_SYR_SPM.pdf> |
| docs | `netflix-letter-q4-2025` | <https://ir.netflix.net/files/doc_financials/2025/q4/FINAL-Q4-25-Shareholder-Letter.pdf> |
| docs | `oecd-emo-2025-report` | <https://www.oecd.org/content/dam/oecd/en/publications/reports/2025/07/oecd-employment-outlook-2025_5345f034/194a947b-en.pdf> |
| docs | `openai-agents-guide` | <https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf> |
| docs | `stripe-letter-2023` | <https://assets.ctfassets.net/fzn2n1nzq965/1gMd12owbzJaSe4Y560OEJ/d21e289c93952e70e964de8f0fa847c9/Stripe_2023_annual_letter.pdf> |
| docs | `stripe-letter-2024` | <https://assets.stripeassets.com/fzn2n1nzq965/2pt3yIHthraqR1KwXgr98U/2d69cad44de990455e9ec8744933a446/Stripe-annual-letter-2024.pdf> |
| docs | `stripe-letter-2025` | <https://assets.stripeassets.com/fzn2n1nzq965/3LlGw839Q6kUwxZlLZDtH6/75ddcbada4aa7743dd8ec7d0f9ca497e/Stripe-annual-letter-2025-desktop.pdf> |
| docs | `uhh-cd-manual` | <https://www.fid.uni-hamburg.de/corporate-manual.pdf> |
| docs | `uniwien-cd-manual` | <https://www.univie.ac.at/fileadmin/user_upload/univie/dokumente/Corporate_Design_Manual_2025/Corporate_Design_Manual_Universitaet_Wien.pdf> |
| pptx | `ms-agent365-ignite-2026` | <https://github.com/martinboam/whats-new-presentations/releases/download/agent365-2026-11-special-microsoftignite2026-r4/Whats_new_in_Microsoft_Agent_365_-_MS_Ignite_2026.pptx> |
| pptx | `ms-azure-ai-studio` | <https://github.com/microsoft/community-content/releases/download/SeasonOfAI-June2024/Getting.Started.with.Azure.AI.Studio.pptx> |
| pptx | `ms-copilot-adventures` | <https://github.com/microsoft/community-content/releases/download/SeasonOfAI-Copilots/CopilotAdventures-2024.pptx> |
| pptx | `ms-copilot-ignite-2026` | <https://github.com/martinboam/whats-new-presentations/releases/download/copilot-2026-11-special-edition/Whats-New-in-Microsoft-Copilot-Microsoft-Ignite-2026-Edition.pptx> |
| pptx | `ms-fy25q4` | <https://cdn-dynmedia-1.microsoft.com/is/content/microsoftcorp/SlidesFY25q4.pptx> |
| pptx | `ms-fy26q1` | <https://cdn-dynmedia-1.microsoft.com/is/content/microsoftcorp/SlidesFY26Q1.pptx> |
| pptx | `ms-genai-dotnet` | <https://github.com/microsoft/community-content/releases/download/SeasonOfAI-June2024/Generative.AI.for.dotnet.Devs.June2024.pptx> |
| pptx | `ms-teams-whatsnew-2026` | <https://github.com/martinboam/whats-new-presentations/releases/download/teams-2026-07/Whats-New-in-Teams-Calling-Meetings-Devices-July-2026.pptx> |
| pptx | `mstpl-tf02787947` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf02787947_win32.potx> |
| pptx | `mstpl-tf10001108` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf10001108_win32.potx> |
| pptx | `mstpl-tf11964407` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf11964407_win32.potx> |
| pptx | `mstpl-tf16411245` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf16411245_win32.potx> |
| pptx | `mstpl-tf22712842` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf22712842_win32.potx> |
| pptx | `mstpl-tf33552983` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf33552983_win32.potx> |
| pptx | `mstpl-tf33968143` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf33968143_win32.potx> |
| pptx | `mstpl-tf44868783` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf44868783_win32.potx> |
| pptx | `mstpl-tf45331398` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf45331398_win32.potx> |
| pptx | `mstpl-tf55661986` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf55661986_win32.potx> |
| pptx | `mstpl-tf56160789` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf56160789_win32.potx> |
| pptx | `mstpl-tf66722518` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf66722518_win32.potx> |
| pptx | `mstpl-tf67061901` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf67061901_win32.potx> |
| pptx | `mstpl-tf78438558` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf78438558_win32.potx> |
| pptx | `mstpl-tf78884036` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf78884036_win32.potx> |
| pptx | `mstpl-tf89118109` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf89118109_win32.potx> |
| pptx | `mstpl-tf89338750` | <https://binaries.templates.cdn.office.net/support/templates/en-us/tf89338750_win32.potx> |
| pptx | `nasa-spring2020` | <https://ntrs.nasa.gov/api/citations/20205001866/downloads/Spring2020.pptx> |
