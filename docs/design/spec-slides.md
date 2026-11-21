# Design-Spezifikation Folien

Stand 2026-11-20. Alle Maße in Punkt auf der Leinwand 960 × 540 pt (16:9), Prozent bezogen auf Breite bzw. Höhe.
Belege mit Nummer verweisen auf `corpus.md`. „Gemessen“ heißt: aus dem Korpus; „Festlegung“ heißt: daraus
abgeleitete Entscheidung für Kontor.

## 1. Zwei Deck-Arten

Die wichtigste Festlegung: Jedes Deck hat einen Modus. Er steuert Schriftgrößen, Dichte, Animation und Lint-Grenzen.

| | `present` (Vortrag) | `read` (Lesedeck) |
|---|---|---|
| Zweck | wird vorgeführt | wird verschickt und allein gelesen |
| Vorbilder | Apple (1), Evans (2, 3), IPCC (11), Azure-Decks (18) | Novo (5), Siemens (6), NVIDIA (7), State of AI (8), McKinsey (9), OECD (12) |
| Wörter pro Folie, gemessen (Median / 90. Perzentil) | 0–44 / 28–65 | 58–145 / 99–301 |
| Titel, gemessen | 5–6 Wörter, 30–40 pt | 9–12 Wörter, 20–36 pt |
| Fließtext, gemessen | 16–24 pt | 10–14 pt (State of AI 18,5) |
| Seiten mit Beleg | wenige, dafür groß | 77–93 % |
| Animation | Rezepte aus `motion.md` | keine Auftritte, höchstens `fade` als Übergang |

Operation: `deck.create { mode: "present" | "read" }`, Standard `present`. Der Modus steht in den
Dokumenteigenschaften (`kt:mode`) und gilt für Archetypen und Lint.

## 2. Raster und Ränder

### Gemessen

| Quelle | Rand links | Rand rechts | Titel-Oberkante | unten |
|---|---|---|---|---|
| Microsoft-Master (17, 18) | 4,7–4,8 % | 4,8–4,9 % | 6,7–7,5 % | – |
| Evans 2018 / 2026 | 3,5 % / 4,3 % | – | 5,4 % / 4,7 % | 7 % (Fußzeile) |
| Siemens | 3,3 % | 5,3 % | 4,3 % | 3,0 % |
| OECD | 3,5 % | 4,7 % | 4,4 % | 3,3 % |
| Novo Nordisk | 5,3 % | 6,2 % | 4,6 % | 2,6 % |
| Duarte | 5,0 % | 5,1 % | 6,3 % | 2,4 % |
| Apple | 6,7 % | – | Text sitzt mittig | – |
| NVIDIA | 10,9 % | 10,9 % | 6,5 % | 11,1 % |

Der Inhaltsbereich beginnt im Microsoft-Master bei 20,9 % der Höhe; der Titel-Platzhalter ist 90,4 % breit.
Die Kontor-Themes liegen mit 56–76 pt (5,8–7,9 %) am oberen Ende. Das passt zum Vortrag, für Lesedecks ist es zu viel.

### Festlegung

| Token | `present` | `read` | Begründung |
|---|---|---|---|
| `grid.marginX` | 64 (6,7 %) | 46 (4,8 %) | Apple bzw. Microsoft-Master |
| `grid.titleTop` | 44 (8,1 %) | 30 (5,6 %) | etwas unter Microsoft (7,5 %) bzw. zwischen OECD und Evans |
| `grid.bodyTop` | 132 (24,4 %) | 112 (20,7 %) | Microsoft 20,9 %; im Vortrag mehr Luft unter dem Titel |
| `grid.marginBottom` | 44 (8,1 %) | 40 (7,4 %), darin die Fußzeile | Evans-Fußzeile bei 93 % |
| `grid.footerBaseline` | – | 518 (95,9 %) | Quelle links, Seitenzahl rechts |
| `grid.columns` | 12 | 12 | wie bisher |
| `grid.gutter` | 24 | 16 | |
| `grid.rows` | 6 Zeilen zwischen `bodyTop` und unterem Rand | 6 | für Bildhöhen und Diagrammflächen; zwei Zeilen ergeben ein Duarte-Feld (10) |

Regeln:

- **Titelposition fest.** Auf allen Inhaltsfolien eines Decks steht der Titel an derselben Stelle (`marginX`,
  `titleTop`), linksbündig, oben verankert. Mehrzeilige Titel wachsen nach unten.
- **Erlaubte Spaltenteilungen:** 12 · 8+4 · 7+5 · 6+6 · 5+7 · 4+8 · 4+4+4 · 3+3+3+3. Andere Breiten nur bei
  absoluter Positionierung durch den Agenten.
- **Abstände** nur aus der Skala 4, 8, 12, 16, 24, 32, 48, 64, 96 (bleibt).
- **Anschnitt** ist erlaubt: Bilder dürfen über jede Kante laufen, Text nie.
- **Fußzeile** nur im Modus `read`: Quelle oder Decktitel links in Fußnotengröße, Seitenzahl rechts. Kein Logo auf
  jeder Folie, außer das Theme hat eines (dann oben rechts, Höhe höchstens 24 pt, wie Novo und Siemens).

## 3. Typografie

### Gemessen

| Quelle | Größen mit mindestens 2 % Textanteil | Anzahl |
|---|---|---|
| Apple (V) | 34 · 24 · 15 · 9 tragen 95 % | 4 tragende |
| Evans 2018 (V) | 32 · 24 · 21,5 · 18,5 · 16 · 13,5 | 6 |
| Evans 2026 (V) | 30 · 18 · 16 · 14 · 12 · 10 | 6 |
| IPCC (V) | 50 · 40 · 22,5 · 18,5 · 17 · 15 · 11 · 10 | 9 |
| Azure AI Studio (V) | 54 · 40 · 32 · 28 · 24 · 20 · 18 · 16 · 12 | 9 mit Sonderfolien |
| Novo (L) | 28 · 20 · 12 · 10 · 9 · 7 | 6 |
| Siemens (L) | 36 · 20 · 18 · 16 · 14 · 12 · 8 | 7 |
| State of AI (L) | 24 · 22,5 · 18,5 · 16 · 12 | 5 |
| NVIDIA (L) | 24 · 16 · 13,5 · 12 · 11,5 · 9 · 6,5 | 9 |
| Kontor `demo-editorial` | 60 · 44 · 34 · 32 · 21 · 20 · 19 · 18 · 17 · 16 · 13 · 10 | 12 |

Weitere Messwerte: Der Microsoft-Master setzt Titel mit Zeilenabstand 100 % und Laufweite −0,5 pt (`spc="-50"`),
Textebenen 20 / 16 / 14 / 12 / 10 pt bzw. 28 / 20 / 16 / 14 / 14 pt. Zeilenabstand im Fließtext 1,2 bis 1,45.
Zeichen pro Zeile (75. Perzentil): Vortrag 33–42, Lesedeck 45–76 (State of AI 94).

### Festlegung: Skala

Sechs Stufen plus Fußnote. Mehr gibt es nicht; die 11 Textstile der Themes werden darauf abgebildet.

| Stufe | `present` | `read` | Verwendung |
|---|---|---|---|
| `display` | 64 | 44 | nur Titelfolie und Folien mit einer einzigen Zeile |
| `title` | 36 | 26 | Titel jeder Inhaltsfolie; Kapitelfolien |
| `heading` | 24 | 16 | Zwischenüberschrift, Spaltenkopf, Zitat im Lesedeck |
| `lead` | 20 | 14 | Unterzeile unter dem Titel, Einleitungssatz |
| `body` | 18 | 12 | Fließtext, Aufzählung, Tabellenzellen |
| `small` | 14 | 10 | Beschriftung, Legende, Achsentext |
| `note` | 11 | 8 | nur Quelle, Fußzeile, rechtliche Hinweise |

- Kennzahlen nutzen `display`. Die Stile `kpi` (76–92 pt) und `kicker` entfallen als eigene Stufen.
- Zitate nutzen im Vortrag `title`, im Lesedeck `heading`, in der Überschriftenschrift.
- Kleinster Text mit Inhalt: `small`. Die Regel `min-font-size` prüft 14 pt (`present`) bzw. 10 pt (`read`) und
  lässt `note` nur in der Fußzone und direkt unter Diagrammen zu.

### Festlegung: Satz

| Größe | Zeilenabstand | Laufweite | Zeilenlänge |
|---|---|---|---|
| `display` | 0,95–1,0 | −1,0 bis −1,5 pt | höchstens 3 Zeilen, 24 Zeichen je Zeile |
| `title` | 1,0–1,08 | −0,5 pt | höchstens 2 Zeilen; `present` 44 Zeichen je Zeile, `read` 68 |
| `heading`, `lead` | 1,15–1,2 | 0 | |
| `body` | 1,25–1,35 | 0 | `present` höchstens 45 Zeichen, `read` 45–75 |
| `small`, `note` | 1,2–1,3 | 0 bis +0,2 pt | |

- Titel sind Sätze ohne Schlusspunkt, Großschreibung wie im Fließtext. Keine Versalien für Titel.
- Gesperrte Versalien nur für Tracker und Statusfeld (Abschnitt 6), 10 bis 12 pt, Laufweite +0,5 bis +1 pt.
- Hervorhebung im Text: halbfett. Unterstreichen nur für Links. Kursiv nur für Titel von Werken und für Zitate.
- Gewicht: Überschriften halbfett oder normal in der Überschriftenschrift; fett nur, wenn die Schrift kein
  Halbfett hat. Microsoft setzt das Gewicht über die Familie („Segoe UI Semibold“), nicht über `b="1"`.

### Festlegung: Wortmengen

| | `present` | `read` |
|---|---|---|
| Titel | 3–9 Wörter | 6–16 Wörter, höchstens 2 Zeilen |
| Folie gesamt, Ziel | bis 30 | 60–150 |
| Folie gesamt, Lint-Warnung ab | 60 | 260 |
| Aufzählungspunkte | höchstens 4, je höchstens 12 Wörter | höchstens 6, je höchstens 30 Wörter |

Die Obergrenze 260 entspricht dem 90. Perzentil von Novo. Roland Berger (16) liegt mit 303 im Median darüber und
gilt als zu dicht.

### Schriften

Welche Schrift wo vorhanden ist:

| Ziel | Gesicherte Auswahl | Grundlage |
|---|---|---|
| **überall** (PowerPoint Desktop und Web, Google Slides) | Arial, Georgia, Calibri, Cambria; dazu Times New Roman, Verdana, Trebuchet MS, Courier New | Kommentar in `packages/core/src/themes.ts`; die letzten vier sind vor der Umsetzung in Google Slides zu bestätigen |
| **Microsoft 365** (Cloud-Schriften, auch PowerPoint Web) | Aptos, Aptos Display, Aptos Serif, Aptos Mono, Sitka, Georgia Pro, Walbaum, Neue Haas Grotesk Text Pro, Avenir Next LT Pro, Source Sans Pro, Tenorite, Grandview, Seaford, Bahnschrift, Gill Sans Nova, Rockwell Nova, Trade Gothic Next, Univers, Sagona, Franklin Gothic, Posterama, Daytona, Biome, Verdana Pro, Arial Nova | Microsoft-Seite „Cloud fonts in Office“, per Textsuche geprüft am 2026-11-20 |
| **nicht** in Microsoft 365 | Montserrat, Inter, Roboto, Open Sans, Lato, Poppins, Playfair Display, Merriweather, IBM Plex, Noto, DM Sans, Work Sans, Lora, EB Garamond | dieselbe Seite: kein Treffer |
| **Google Slides** | alle Google Fonts | Annahme; nicht gesondert geprüft |

Folge: Es gibt keine moderne Schrift, die in beiden Welten sicher vorhanden ist. Ein Theme legt deshalb sein Ziel
fest (`theme.target: "portable" | "microsoft" | "google"`). Der Lint meldet eine Schrift, die zum Ziel nicht passt.

Empfohlene Paare (Überschrift + Text):

| Ziel | Paar | Charakter | Beleg |
|---|---|---|---|
| portable | Arial halbfett/fett + Arial | sachlich, streng | Siemens (6), McKinsey (9) |
| portable | Georgia + Arial | redaktionell | Duarte (10) mit Georgia kursiv und Arial |
| portable | Cambria + Calibri | weich, klassisch | – |
| portable | Georgia + Verdana | redaktionell, breiter Text | – |
| microsoft | Aptos Display + Aptos | aktueller Office-Standard, neutral | Microsoft-Decks 2024 (18, 19) |
| microsoft | Posterama + Daytona Condensed Light | elegant, Versalien-Titel | Vorlage „Scientific Discovery“ (20) |
| microsoft | Biome Light + Biome Light | ruhig, modern | Vorlage „Annual Review“ (20) |
| microsoft | Sitka + Aptos oder Georgia Pro + Source Sans Pro | redaktionell | Empfehlung, kein Korpusbeleg |
| microsoft | Neue Haas Grotesk Text Pro (zwei Gewichte) | Schweizer Stil | Empfehlung |
| google | Source Serif 4 + Source Sans 3, IBM Plex Serif + IBM Plex Sans | redaktionell bzw. technisch | Empfehlung |

Einschränkung für die Umsetzung: `measureText` kennt nur Carlito, Liberation, Gelasio und Caladea (metrisch gleich
zu Calibri, Arial, Georgia, Cambria). Jede weitere Schrift braucht eigene Metriken (`plan.md`, Punkt 9). Ohne
Metriken rechnet der Overflow-Lint mit einer Ersatzschrift und 8 % Sicherheitsaufschlag und meldet das als Hinweis.

## 4. Farbe

Gemessen: Im Median trägt eine Seite 0 bis 2 bunte Farbtöne (Apple, NVIDIA, NASA 0; Evans, BOND, OECD 1; Novo,
Siemens, IPCC 2). Text ist in mehreren Decks nicht schwarz, sondern dunkel in der Markenfarbe oder grau
(Novo `#00008F`, Siemens `#500978`, Evans `#545454`, Duarte `#696969`).

Festlegung:

- Rollen bleiben: `bg`, `surface`, `text`, `muted`, `accent1`. `accent2` und `accent3` sind nur noch Datenfarben.
- Pro Folie höchstens **eine** Akzentfarbe außerhalb von Diagrammen.
- Datenfarben: vier Helligkeitsstufen von `accent1` (100, 70, 45, 25 %) plus Neutralgrau; `accent2` dient
  ausschließlich der einen hervorgehobenen Reihe (OECD: ein roter Balken unter blauen).
- Hintergrund-Rollen einer Folie: `bg`, `surface`, `accent` (vollflächig, Text in `bg`), `dark`, `image`.
  Farbflächen-Folien gliedern das Deck (Evans, IPCC, OECD).
- Neue Regel `color-count` (in `docs/STATUS.md` als offen geführt): mehr als 2 bunte Farbtöne außerhalb von
  Diagrammen und Bildern auf einer Folie ergibt eine Warnung.

## 5. Master, Layouts, Platzhalter

Alle Microsoft-Decks hängen an benannten Layouts; die 17 Vorlagen haben im Median 13 (20). Kontor erzeugt künftig echte
Layouts und setzt Titel in Titel-Platzhalter. Erst dann füllen sich Gliederungsansicht und Folientitel für Screenreader.

Layouts, die `deck.create` anlegt (Name wie in PowerPoint üblich, Platzhalter in Klammern):

| Nr. | Name | Platzhalter | Geometrie |
|---|---|---|---|
| 1 | Title Slide | `ctrTitle`, `subTitle` | je Theme links oder zentriert |
| 2 | Section Header | `title`, `body` (eine Zeile) | Farbfläche, Titel auf 45–60 % der Höhe |
| 3 | Title Only | `title` | Titel an `titleTop`, Rest frei |
| 4 | Title and Content | `title`, `body` | Inhalt ab `bodyTop`, 12 Spalten |
| 5 | Two Content | `title`, zwei `body` | 6+6 |
| 6 | Content with Sidebar | `title`, `body`, `body` | 8+4 |
| 7 | Picture with Caption | `title`, `pic`, `body` | 5+7, Bild bis an die Kante |
| 8 | Full Picture | `pic`, `title` | Bild 100 %, Titel in der unteren Zone |
| 9 | Statement | `title` | eine Zeile, `display`, senkrecht mittig |
| 10 | Chart | `title`, `body` (Unterzeile), `chart`, `body` (Quelle) | Diagramm über 12 Spalten |
| 11 | Closing | `title`, `body` | wie 1, ohne Untertitel |
| 12 | Blank | – | für freie Positionierung |

Im Modus `read` tragen die Layouts 3 bis 7 und 10 zusätzlich `ftr` und `sldNum`. Freie Formen eines Archetyps
(Linien, Karten, Bildreihen) bleiben normale Shapes mit `kt:`-Namen.

## 6. Label, Tracker, Status

Das Label über dem Titel verschwindet als Standard (`anti-slop.md`, V1). An seine Stelle treten zwei Dinge mit Funktion:

- **Tracker** (nur `read`, nur bei Decks mit Kapiteln): Name des Kapitels über dem Titel in `small`, Farbe `muted`
  oder `accent1`. Er wird vom Deck gesetzt (`deck.setSections`), nicht pro Folie, und ist innerhalb eines Kapitels
  auf jeder Folie gleich. Vorbild McKinsey (9) und State of AI (8).
- **Status** (beide Modi, höchstens auf 20 % der Folien): kleines Feld oben rechts mit einer Information, die sonst
  nirgends steht: „Entwurf“, „Beta“, „Stand 30.09.“, Kategorie. Vorbild Microsoft (17, 18).

`Builder.kicker()` und das Inhaltsfeld `kicker` der Archetypen entfallen; `tracker` und `status` ersetzen sie.

## 7. Folientypen

Jeder Typ nennt Varianten, wie sie im Korpus vorkommen. Spaltenangaben beziehen sich auf das 12er-Raster,
Höhen auf die Fläche zwischen `bodyTop` und unterem Rand („Inhaltshöhe“).

### A. Bild-geführt

| Variante | Aufbau | Maße | Vorbild |
|---|---|---|---|
| A1 Vollbild mit Textzone | Bild 100 %; Text in der ruhigsten Zone; darunter Verlauf | Verlauf 0 → 70 % Deckkraft über die unteren 45 %; Titel in `display` oder `title` | IPCC, NASA |
| A2 Vollbild mit Farbfeld | Bild 100 %; deckendes Feld in `accent1` ragt ins Bild | Feld 35–45 % der Breite, 30–40 % der Höhe, unten links, bündig mit `marginX` | Novo |
| A3 Halbbild | Bild füllt eine Hälfte bis zu drei Kanten; Text in der anderen | 6+6 oder 5+7; Bild ohne Rand, ohne Rundung | OECD-Titel |
| A4 Bildspalte | Hochformat über die volle Folienhöhe | 3 Spalten breit, rechts oder links, bis an die Kante | Siemens |
| A5 Bildreihe | 3–5 gleich große Ausschnitte mit Beschriftung darunter | gleiche Breite, Seitenverhältnis 3:4 oder 1:1, Abstand `gutter`; Beschriftung `small` | Siemens, Vorlage „Annual Review“ |
| A6 Screenshot im Rahmen | Text links, Screenshot rechts mit dünnem Rahmen und Schatten | 4+8 oder 5+7; Rahmen 0,75 pt in `muted`, Rundung 6 pt | Microsoft |
| A7 Belegstapel | 2–3 Ausrisse, je ±2° gedreht, überlappend, mit Schatten | Fläche 8 Spalten × Inhaltshöhe | Evans 2026 |
| A8 Objekt auf Fläche | freigestelltes Objekt mittig, eine Zeile Text | Objekt 50–70 % der Höhe; Text `heading` | Apple, Evans 2018 |

### B. Diagramm mit Aussage-Titel

Gemeinsam: Titel ist die Schlussfolgerung. Darunter eine Unterzeile in `lead` oder `small` mit Messgröße und
Einheit. Unten links die Quelle in `note`. Das Diagramm hat keinen Rahmen, höchstens 4 waagerechte Hilfslinien in
`muted` mit 25 % Deckkraft, Achsentext in `small`. Genau eine Reihe oder ein Wert ist hervorgehoben.

| Variante | Aufbau | Maße | Vorbild |
|---|---|---|---|
| B1 Ein Diagramm | Diagramm über die ganze Breite | 12 Spalten × Inhaltshöhe abzüglich Quelle | Evans, McKinsey |
| B2 Zwei Diagramme | nebeneinander, bezeichnet mit „A.“ und „B.“, je eigener Untertitel | 6+6 | OECD, EU-Kommission |
| B3 Text und Diagramm | links 2–4 Aussagen, rechts Diagramm | 4+8 oder 5+7 | State of AI |
| B4 Diagramm mit Kommentar | wie B1, dazu ein Kasten mit einem Satz und Linie zum Datenpunkt | Kasten höchstens 3 Spalten, Fläche `surface` oder Rand in `accent2` | McKinsey |
| B5 Zahlentabelle | 2–4 Kennzahlen × 2–4 Zeitpunkte als Tabelle statt Kennzahlen-Reihe | Zeilenhöhe 40–48 pt, nur waagerechte Linien | Siemens „Our ambitions“ |

### C. Prozess

| Variante | Aufbau | Maße | Vorbild |
|---|---|---|---|
| C1 Kette mit Fokus | 3–6 Kästen in einer Reihe, einer hervorgehoben; Erläuterung darunter; Folgefolie verschiebt den Fokus per Morph | Kastenhöhe 2 Rasterzeilen, Abstand `gutter` | eigenes `demo-midnight` 4 und 5 |
| C2 Knoten mit Bildern | 3 Knoten als Fotos oder Screenshots, verbunden mit Linien, Beschriftung darunter | Bild 3 Spalten breit | NVIDIA |
| C3 Schritte senkrecht | Nummer links, fette Zeile und ein Satz rechts; höchstens 4 Schritte | Nummer in `heading`, Spalte 1; Text Spalten 2–8 | – |
| C4 Zwei Pole | zwei Kreise oder Felder mit Pfeil dazwischen | Durchmesser 3 Rasterzeilen | Evans 2018 |
| C5 Zeitleiste mit Belegen | echte Daten (Jahr, Ereignis), je ein Bild oder eine Zahl darüber | 3–5 Stationen, sonst Tabelle | Siemens |

Ein Zeitstrahl ohne echte Daten oder mit weniger als drei Stationen ist kein Prozess, sondern eine Aufzählung.

### D. Vergleich

| Variante | Aufbau | Vorbild |
|---|---|---|
| D1 Zwei freie Spalten | Spaltenkopf in `heading`, darunter Linie 1 pt, Text ohne Kartenfläche; die bevorzugte Seite trägt die Akzentfarbe im Kopf | Novo, Siemens |
| D2 Vorher / Nachher | zwei Bilder oder Screenshots mit gleichem Ausschnitt, Beschriftung darunter | – |
| D3 Tabelle mit markierter Spalte | Kriterien als Zeilen, Optionen als Spalten, eine Spalte mit Fläche `surface` | Copilot-Beispiel, als Tabelle richtig |
| D4 Zwei Pole | wie C4, ohne Pfeil | Evans 2018 |

### E. Daten und Zahlen

| Variante | Aufbau | Regel |
|---|---|---|
| E1 Eine Zahl | eine Zahl in `display`, ein Satz Einordnung in `lead`, Quelle | höchstens einmal pro Deck |
| E2 Zahl im Diagramm | Kennzahl als hervorgehobener Wert in B1 | Standard für Kennzahlen |
| E3 Zahlentabelle | wie B5 | wenn mehrere Kennzahlen nötig sind |
| E4 Tabelle | Kopf halbfett mit Linie 1 pt darunter, Zeilenlinien 0,5 pt, Zahlen rechtsbündig, keine senkrechten Linien | höchstens 7 Zeilen × 6 Spalten im Vortrag, 14 × 8 im Lesedeck |

Die Kennzahlen-Reihe (drei große Zahlen nebeneinander) bleibt als Archetyp erhalten, wird aber vom Lint ab der
zweiten Verwendung gemeldet und verlangt eine Quelle (`anti-slop.md`, V3).

### F. Text

| Variante | Aufbau | Vorbild |
|---|---|---|
| F1 Eine Zeile | ein Satz in `display` oder `title`, links auf mittlerer Höhe; sonst nichts | Apple |
| F2 Zitat | Zitat in Akzentfarbe und Überschriftenschrift auf einem Feld in `surface` oder `bg`; darunter Name und Funktion in `small`; keine Zier-Anführungszeichen | Evans 2026 |
| F3 Spalten mit Zwischenzeilen | 2–4 Spalten, je fette Zeile in `heading` und 1–3 Sätze | Microsoft, Novo |
| F4 Absatz mit Randspalte | Text 7 Spalten, Randspalte 4 Spalten für Kennzahl oder Zitat | Accenture, Duarte |
| F5 Kapitel | Farbfläche mit einer Zeile; wahlweise große Ziffer in 160–220 pt mit 15–25 % Deckkraft hinter dem Titel | OECD, Duarte, Vorlage „Annual Review“ |
| F6 Zusammenfassung | 3–5 Aussagen als nummerierte Sätze, erste Folie nach dem Titel im Lesedeck | McKinsey-Schule |

### G. Titel und Schluss

- **Titel:** Variante mit Vollbild (A1 oder A2), mit Halbbild (A3) oder rein typografisch mit Farbfläche.
  Inhalt: Titel, eine Unterzeile, Absender und Datum in `small`. Keine Linie, kein Label.
- **Schluss:** die Kernaussage oder der nächste Schritt als F1 oder F6, darunter Kontakt in `small`. „Danke“ allein
  ist möglich, wenn die Folie davor die Zusammenfassung war.

## 8. Vielfalt ohne Beliebigkeit

Im Korpus bleiben innerhalb eines Decks konstant: Schriften, Größenskala, Ränder, Titelposition, Fußzeile,
Farbpalette, Bildbehandlung. Es wechseln: Komposition, Hintergrund, Spaltenteilung, Dichte.

**Konstanten pro Deck** (vom Seed einmal gewählt, als „Deck-Rezept“ in den Dokumenteigenschaften gespeichert):

| Entscheidung | Auswahl |
|---|---|
| Titelfolie | Vollbild · Halbbild · Farbfläche |
| Kapitelfolie | Farbfläche mit Zeile · große Ziffer · Halbbild |
| Ausrichtung der Sonderfolien (Titel, Kapitel, F1, Schluss) | links · zentriert |
| Bildbehandlung | `natural` · `mono` · `duotone` · `muted` |
| Karten | keine · Fläche · Linie oben |
| Akzentfläche | wo `accent1` vollflächig erscheint: Kapitel · Kapitel und Schluss · nie |

**Variablen pro Folie:** Folientyp und Variante aus Abschnitt 7, Spaltenteilung, Hintergrund-Rolle. Die Variante
wählt nicht mehr der Zufall je Folie, sondern eine Rotation: Der Archetyp nimmt die Variante, deren Signatur im
Deck am längsten nicht vorkam.

**Rhythmus-Regeln** (Lint `layout-monotony` und `rhythm`):

- Signatur einer Folie: Typ-Buchstabe, Spaltenteilung, Hintergrund-Rolle, Bildanteil in Stufen (0, unter 30 %,
  30–60 %, über 60 %).
- höchstens 3 Folien in Folge mit derselben Signatur. Im Modus `read` gilt das nicht für Diagrammfolien (B),
  die dort legitim in Serie stehen (OECD).
- kein Folientyp über 40 % der Folien im Modus `present`.
- nach spätestens 6 Inhaltsfolien eine „Atempause“: Kapitel (F5), eine Zeile (F1) oder Vollbild (A1, A2).
- Hintergrund: mindestens 70 % der Folien auf `bg`; `accent` und `dark` zusammen höchstens 20 %.

## 9. Storytelling in Operationen

Was Profis tun und wie Kontor es abbildet:

| Prinzip | Bedeutung | Abbildung |
|---|---|---|
| Pyramid Principle | zuerst die Antwort, dann 2–4 stützende Aussagen, darunter die Belege | `deck.outline` mit `message`, `sections[].claim`, `slides[].claim` |
| Aussage-Titel | der Titel ist ein Satz mit dem Ergebnis | Inhaltsfeld `title`; Lint `title-claim` und `title-pattern` |
| Ghost Deck | erst alle Titel und Beleg-Platzhalter, dann füllen | `deck.outline` erzeugt Folien mit Titel und einer Form `kt:todo` je erwartetem Beleg |
| Eine Aussage pro Folie | ein Titel, ein Hauptbeleg | Archetypen nehmen genau einen Hauptbeleg; B2 verlangt die Bezeichner A und B |
| Waagerechte Logik | die Titel allein ergeben die Geschichte | `kontor inspect --titles`; F6 wird aus den Kapitel-Aussagen erzeugt |
| Senkrechte Logik | der Inhalt belegt den Titel | Beleg-Feld ist Pflicht für B- und E-Typen; Lint `missing-source` |

Operation `deck.outline` (neu):

```json
{ "op": "deck.outline",
  "message": "Affected-only builds cut deploy time from 34 to 11 minutes",
  "sections": [
    { "claim": "Build was two thirds of the old pipeline",
      "slides": [
        { "claim": "23 of 34 minutes went into rebuilding every service", "evidence": "chart" },
        { "claim": "Only one service in six changes per commit", "evidence": "chart" } ] } ] }
```

- Ergebnis: Titelfolie, im Modus `read` eine Zusammenfassung (F6) aus den `claim`-Sätzen der Kapitel, je Kapitel
  eine Kapitelfolie (bei mehr als 8 Folien), je Eintrag eine Folie mit Titel und `kt:todo`-Form in der Fläche des
  erwarteten Belegs (`chart`, `image`, `table`, `quote`, `text`, `diagram`).
- `kt:todo`-Formen sind gestrichelt und tragen den Text „Beleg: Diagramm“. Die Regel `ghost-unresolved` meldet
  jede verbliebene als Fehler.
- `deck.setSections` legt Kapitel fest; daraus entstehen Tracker und Kapitelfolien.

Änderungen an den Inhalts-Schemas der Archetypen:

| Feld | Änderung |
|---|---|
| `kicker` | entfällt (Abschnitt 6) |
| `title` | Beschreibung im Schema: „Aussage als Satz, kein Thema“ |
| `subtitle` / `unit` | neu bei B-Typen: Messgröße und Einheit |
| `source` | neu bei B- und E-Typen; Pflicht im Modus `read` |
| `callout` | neu bei B4: Satz und Datenpunkt |
| `status` | optional, alle Typen |
| `emphasis` | ersetzt die automatische Einfärbung von `accentEmphasis`: Der Agent markiert höchstens drei Wörter |

## 10. Lint-Grenzen im Überblick

Diese Tabelle ist maßgeblich. `anti-slop.md`, `motion.md` und `plan.md` beschreiben die Regeln und verweisen für
die Zahlen hierher. Alle Werte sind Startwerte und Optionen der jeweiligen Regel.

| Regel | `present` | `read` |
|---|---|---|
| `min-font-size` | 14 pt (Fußzone 11 pt) | 10 pt (Fußzone 8 pt) |
| `text-density` Warnung | über 60 Wörter | über 260 Wörter |
| `type-scale` | über 7 Größen im Deck | über 8 |
| `title-claim` | Warnung unter 3 Wörtern; Hinweis ohne Verb und ohne Fragezeichen | Warnung unter 6 Wörtern oder ohne Verb |
| `title-lines` | über 2 Zeilen | über 2 Zeilen |
| `evidence-ratio` | unter 20 % | unter 30 % |
| `missing-source` | Hinweis | Warnung |
| `layout-monotony` | ab der 4. Folie in Folge mit gleicher Signatur, oder über 50 % aller Folien | gleich, Diagrammfolien (B) ausgenommen |
| `rhythm` | ein Folientyp über 40 %; mehr als 6 Inhaltsfolien ohne Atempause | nur Hinweis |
| `anim-clicks` | über 2 Klicks pro Folie (`diagram-steps`: über 4) oder im Schnitt über 1,5 pro animierter Folie | jeder Klick ergibt eine Warnung |
| `anim-uniform` | über 80 % der Effekte ein Typ ohne Bewegung, ab 8 Effekten | – |
| `anim-timing` | über 3 verschiedene Dauern im Deck; Auftritt über 1000 ms; Folie nach 1600 ms nicht fertig | gleich |
| `anim-easing`, `anim-gimmick`, `morph-start-state` | wie in `anti-slop.md` | gleich |
| `transition-mix` | mehr als eine Übergangsart neben `morph` und `cut` | gleich |
| alle `anim-*` | aktiv | jede Auftritts-Animation ergibt zusätzlich einen Hinweis |
| `kicker-overuse`, `decor-lines`, `card-grid`, `kpi-row`, `closing-cliche`, `placeholder-image` | wie in `anti-slop.md` | gleich |
