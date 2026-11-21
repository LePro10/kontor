# Design-Spezifikation Dokumente

Stand 2026-11-20. Belege mit D-Nummer verweisen auf den Abschnitt „Dokumente“ in `corpus.md`. Maße in Millimeter
und Punkt; für `w:pgMar` gilt 1 mm = 56,7 Twips. Diese Spezifikation richtet sich an die Vorlagen in
`packages/docx` (Design-Pass nach Phase 2).

## 1. Drei Dokumentarten

| Art | Vorbilder | Merkmal |
|---|---|---|
| **Brief** | Stripe-Brief (D1), Berkshire-Brief (D3), Netflix (D4), DIN-Muster (D11) | eine Spalte, keine Titelseite, Anrede und Gruß |
| **Bericht** | IPCC (D5), Fed (D6), OECD (D7), Bain (D9), OpenAI (D8) | Titelseite, Gliederung, Abbildungen, Fußnoten |
| **Magazin-Bericht** | BCG (D10), Deloitte (D9), Apple (D2) | zwei bis drei Spalten, große Bilder, Aussagen als Bildtitel |

Kontor liefert für die ersten zwei Arten Vorlagen. Die dritte braucht Spaltensatz und Bildumfluss und ist ein
späterer Schritt.

## 2. Satzspiegel

### Gemessen

| Dokument | Format | Rand links / rechts | oben / unten | Fließtext | Zeichen je Zeile | Zeilenabstand | Wörter je Seite |
|---|---|---|---|---|---|---|---|
| Stripe-Brief 2023 (D1) | Letter | 25 / 25 mm | 25 / 25 mm | 10 pt Söhne | 102 | 1,6 | 488 |
| Stripe-Brief 2024/25 (D1) | Letter, Bildschirmfassung | 12 / 12 mm | 13 / 16 mm | 12 pt | 105 | 1,33 | 350–384 |
| Berkshire-Brief 2023 (D3) | 594 × 774 pt | 20 / 18 mm | 15 / 45 mm | 12 pt Times | 94 | 1,17 | 484 |
| Netflix (D4) | Letter | 25 / 25 mm | 26 / 32 mm | 11 pt Calibri | 100 | 1,36 | 402 |
| IPCC SPM (D5) | Letter | 28 / 25 mm | 8 / 16 mm | 10 pt Frutiger | 114 | 1,2 | 553 |
| Fed (D6) | Letter | 32 / 23 mm | 12 / 29 mm | 10 pt | 96 | 1,6 | 418 |
| OECD (D7) | A4 | 23 / 22 mm | 14 / 12 mm | 10 pt Noto Sans | 106 | 1,3 | 422 |
| OpenAI (D8) | Letter | 13 / 13 mm | 13 / 13 mm | 12 pt | 78 | 1,33 | 120 |
| Bain (D9) | Letter | 25 / 25 mm | 21 / 31 mm | 10 pt | 104 | 1,5 | 315 |
| BCG (D10) | A4, zweispaltig | 13 / 12 mm | 13 / 12 mm | 10 pt | 57 | 1,2 | 438 |
| Deloitte (D9) | Letter, zweispaltig | 19 / 7 mm | 35 / 21 mm | 9 pt | 56 | 1,33 | 437 |

Die Ränder sind aus der äußersten Textzeile gemessen; Kopf- und Fußzeilen drücken die Werte für oben und unten.

Beobachtungen:

- Einspaltige Berichte setzen 10 pt mit 94 bis 114 Zeichen je Zeile. Das ist nach Lehrbuch zu lang (als gut lesbar
  gelten 45 bis 75 Zeichen; dieser Wert stammt nicht aus dem Korpus). Die sorgfältiger gestalteten Dokumente lösen
  es mit zwei Spalten (56–57 Zeichen) oder größerer Schrift (OpenAI: 12 pt, 78 Zeichen).
- Seitenränder von 23 bis 32 mm sind bei Druckdokumenten üblich. Bildschirm-PDFs gehen auf 12 bis 13 mm.
- Text ist schwarz oder fast schwarz (`#231F20` bei Berkshire, IPCC und Fed). Stripe 2023 setzt Schiefergrau
  `#425366` mit Links in `#625BFF`.

### Festlegung (A4 hoch)

| Token | Brief | Bericht |
|---|---|---|
| Rand links | 25 mm | 30 mm |
| Rand rechts | 20 mm | 30 mm |
| Rand oben | 27 mm bzw. 45 mm auf Seite 1 (DIN, Abschnitt 8) | 30 mm |
| Rand unten | 25 mm | 30 mm |
| Satzbreite | 165 mm | 150 mm |
| Kopfzeile ab Blattkante | – | 15 mm |
| Fußzeile ab Blattkante | 10 mm | 15 mm |
| Fließtext | 11 pt | 11 pt |
| Zeilenabstand | 1,2 (einzeilig nach DIN) | 1,35 |
| Zeichen je Zeile (Arial/Calibri) | rund 90 | rund 80 |
| Absatzabstand | eine Leerzeile | 6 pt nach dem Absatz, kein Einzug |
| Ausrichtung | linksbündig, Flattersatz | linksbündig, Flattersatz; Silbentrennung an |

Für Letter gelten dieselben Werte in Zoll gerundet (1,0 Zoll und 1,2 Zoll).

## 3. Schrift

- **Paare:** dieselben Familien wie in `spec-slides.md`, Abschnitt 3. Für Dokumente, die überall gleich aussehen
  sollen: Georgia mit Arial, Cambria mit Calibri oder Arial allein.
- **Serife oder nicht:** Im Korpus setzt Berkshire Times; Stripe, IPCC, OECD, BCG und OpenAI setzen eine
  Serifenlose; Fed und Bain mischen beides. Beides ist professionell; entscheidend sind Größe, Zeilenabstand und Satzbreite.
- **Größen** (Festlegung):

| Stil | Größe | Gewicht | Abstand davor / danach | Hinweis |
|---|---|---|---|---|
| Titel (Titelseite) | 32 pt | normal oder halbfett | – | Zeilenabstand 1,05, höchstens 3 Zeilen |
| Untertitel | 14 pt | normal, `muted` | 12 / 0 pt | |
| Überschrift 1 | 20 pt | halbfett | 24 / 8 pt | beginnt im Bericht auf neuer Seite |
| Überschrift 2 | 14 pt | halbfett | 18 / 6 pt | |
| Überschrift 3 | 11 pt | fett | 12 / 3 pt | gleiche Größe wie Text |
| Fließtext | 11 pt | normal | 0 / 6 pt | Zeilenabstand 1,35 |
| Einleitung (Lead) | 13 pt | normal | 0 / 12 pt | erster Absatz nach Überschrift 1, höchstens 3 Zeilen |
| Zitat | 11 pt | kursiv | 6 / 6 pt | Einzug links 10 mm, Linie links 1,5 pt in `accent1` |
| Bildunterschrift | 9 pt | normal, `muted` | 4 / 12 pt | „Abbildung 3:“ halbfett |
| Fußnote | 8,5 pt | normal | – | Zeilenabstand 1,2 |
| Kopf- und Fußzeile | 8,5 pt | normal, `muted` | – | |
| Tabellentext | 9,5 pt | normal | – | Kopfzeile halbfett |

- Höchstens drei Überschriftenebenen. Nummerierung („2.1“) nur in Berichten mit Inhaltsverzeichnis; IPCC nummeriert
  sogar Absätze („A.1.1“), weil dort zitiert wird.
- Überschriften sind wie Folientitel Aussagen oder Tätigkeiten, wo es passt („Fighting industrialized fraud“ bei Stripe),
  sonst klare Themen. Kein Doppelpunkt-Muster („Thema: Unterthema“) als Standard.
- Hervorhebung: halbfett im Text sparsam; keine Unterstreichung außer Links; keine Versalien-Absätze.

## 4. Titelseiten

Gesehene Bauarten:

| Bauart | Aufbau | Vorbild |
|---|---|---|
| Typografisch | Titel groß oben links, darunter abstraktes Bild oder Fläche, Absender oben | OpenAI (D8) |
| Bild unten | Titelblock auf Farbfläche oben, Foto über die untere Hälfte bis an den Rand | IPCC (D5), Fed (D6) |
| Vollbild dunkel | Bild über die ganze Seite, Titel weiß oben links, Logo unten rechts | BCG (D10) |
| Schlicht | Farbfläche, Name mittig, Jahr | Berkshire (D3) |
| Keine | Brief beginnt mit Datum und Anrede | Stripe (D1), Netflix (D4) |

Festlegung für die Berichtsvorlage: Titel in 32 pt an `Rand links`, Oberkante bei 60 mm; Untertitel darunter;
Absender, Datum und Version in 9 pt am unteren Satzspiegelrand. Wahlweise Bild über die unteren 50 % der Seite bis
an drei Kanten. Keine Kopf- oder Fußzeile auf der Titelseite, keine Linien, kein Label über dem Titel.

## 5. Tabellen

Gemessen an OpenAI (D8), Netflix (D4), Stripe (D1) und Fed (D6): nur waagerechte Linien, Kopfzeile halbfett, viel
Luft in den Zeilen.

Festlegung:

- Linien: oben und unten 1 pt in Textfarbe, unter der Kopfzeile 0,75 pt, zwischen Zeilen 0,5 pt in `muted` mit
  40 % Deckkraft. Keine senkrechten Linien, keine Zebra-Füllung als Standard.
- Zellabstand: oben und unten 4 pt, links 0 in der ersten Spalte, sonst 6 pt.
- Zahlen rechtsbündig mit gleicher Zahl an Nachkommastellen; Text linksbündig; Einheit in die Kopfzeile.
- Summenzeile: halbfett mit Linie 0,75 pt darüber.
- Tabellenbreite gleich Satzbreite. Tabellenüberschrift über der Tabelle („Tabelle 2: …“ in 9 pt), Quelle darunter.
- Kopfzeile wiederholt sich auf Folgeseiten; Zeilen brechen nicht über die Seite.

## 6. Abbildungen und Bildunterschriften

- **Breite:** volle Satzbreite oder halbe Satzbreite, nichts dazwischen. Im Korpus stehen Diagramme fast immer auf
  voller Breite (Stripe, Fed, OECD).
- **Titel:** über der Abbildung, halbfett, als Aussage (BCG: „Future-Built Companies Get It Right with Joint Business-IT
  Ownership and C-Level Accountability“; Stripe: „Median time to annualized revenue milestone“ als Thema). Die Fed setzt den Titel in einen
  farbigen Balken mit Nummer („Figure n.“).
- **Unterschrift:** unter der Abbildung, 9 pt, beginnt mit „Abbildung n:“ und nennt Quelle und Stand.
- **Diagrammstil:** wie in `spec-slides.md`, Typ B: kein Rahmen, wenige Hilfslinien, eine hervorgehobene Reihe,
  Achsentext mindestens 8 pt im Druck.
- **Fotos:** mit derselben Bildbehandlung im ganzen Dokument (`images.md`); randabfallend nur auf Titel- und
  Kapitelseiten.
- **Abstand:** 12 pt vor dem Titel und nach der Unterschrift. Abbildung und Unterschrift bleiben auf einer Seite.

## 7. Kopf- und Fußzeilen, Seitenzahlen

- Bericht: Fußzeile mit Kurztitel links und Seitenzahl rechts in 8,5 pt (OpenAI, Netflix mit Logo). Kopfzeile leer
  oder mit Kapitelname. Keine Linie über die ganze Breite als Standard.
- Brief: Seitenzahl erst ab Seite 2 in der Form „Seite 2 von 3“ (DIN 5008).
- Fußnoten: Trennlinie 40 mm, Ziffern hochgestellt, Text 8,5 pt.

## 8. Geschäftsbrief nach DIN 5008

Die Norm selbst ist kostenpflichtig und lag nicht vor. Die Werte stammen aus zwei Ratgeberquellen und einer
Nachmessung; wo nur eine Quelle den Wert nennt, steht das dabei.

- Quelle A: din5008.net/musterbrief (Maßtabelle, abgerufen 2026-11-20)
- Quelle B: brief-wechsel.de/posts/brief-nach-din-5008 (abgerufen 2026-11-20)
- Quelle C: Nachmessung der Mustervorlage von A (`geschaeftsbrief-din-5008-form-b.pdf`) mit `pdftohtml`

| Element | Form A | Form B | Quelle |
|---|---|---|---|
| Papier | A4 hoch | A4 hoch | B |
| Höhe Briefkopf | 27 mm | 45 mm | A, B |
| Anschriftfeld: Lage | 20 mm von links, 27 mm von oben | 20 mm von links, 45 mm von oben | A, B |
| Anschriftfeld: Größe | 85 × 45 mm | 85 × 45 mm | A, B |
| davon Zusatz- und Vermerkzone | 17,7 mm hoch, bis 5 Zeilen | 17,7 mm hoch, bis 5 Zeilen | B (für Form A nicht gesondert genannt) |
| davon Anschriftzone | 27,3 mm hoch, bis 6 Zeilen | 27,3 mm hoch, bis 6 Zeilen | B |
| erste Zeile der Anschrift | 46,6 mm | 63,5 mm (Muster: 62,8 mm) | B, C |
| Rücksendeangabe | in der Vermerkzone, eine Zeile | in der Vermerkzone, im Muster bei 45,9 mm in 8 pt | B, C |
| Informationsblock: Lage | 125 mm von links, 32 mm von oben | 125 mm von links, 50 mm von oben | A, B, C |
| Informationsblock: Breite | höchstens 75 mm | höchstens 75 mm, endet 10 mm vor der Blattkante | B |
| Betreff | – | 98,46 mm von oben (Muster: 98,8 mm) | B, C |
| Falzmarken | 87 und 192 mm | 105 und 210 mm | A (Form B auch B) |
| Lochmarke | 148,5 mm | 148,5 mm | A, B |
| Rand links (Fluchtlinie) | 25 mm | 25 mm | A, B, C |
| Rand rechts | mindestens 20 mm üblich | mindestens 20 mm üblich; neben dem Informationsblock mindestens 10 mm | A, B |

Aufbau und Abstände (Quelle B, im Muster C bestätigt, soweit messbar):

| Teil | Regel |
|---|---|
| Schrift | 11 oder 12 pt empfohlen; im Muster Arial 11 pt, Informationsblock 9 pt, Rücksendeangabe 8 pt, Fußzeile 7 pt |
| Zeilenabstand | einzeilig; bei 12 pt sind das 4,23 mm je Zeile (im Muster rund 4,4 mm bei 11 pt) |
| Betreff | fett, ohne das Wort „Betreff“, ohne Schlusspunkt; zwei Leerzeilen danach |
| Anrede | mit Komma; danach eine Leerzeile |
| Text | linksbündig an der Fluchtlinie; Absätze durch eine Leerzeile getrennt; Blocksatz erlaubt |
| Gruß | eine Leerzeile davor; „Mit freundlichen Grüßen“ ohne Satzzeichen |
| Unterschrift | drei Leerzeilen Platz, dann der Name |
| Anlagen | eine Leerzeile unter dem Namen; das Wort „Anlagen“ fett, darunter die Liste |
| Datum | im Informationsblock; Schreibweise 2026-11-03, 03.11.2026 oder 3. November 2026 |
| Seitenzahl | nur bei mehreren Seiten, „Seite 1 von 2“ |
| Fußzeile | Firma mit Rechtsform, Sitz, Registergericht und -nummer, Geschäftsführung, Bankverbindung; im Muster ab 282 mm in 7 pt |

Nicht belegt und deshalb vor der Umsetzung zu klären: der untere Seitenrand, die genaue Lage der Rücksendeangabe
innerhalb der Vermerkzone und die Kopfzeile ab Seite 2. Die Vorlage sollte diese Werte als Konstanten mit einem
Kommentar „nicht normgeprüft“ führen.

Umsetzung in DOCX:

- Anschriftfeld und Informationsblock als verankerte, rahmenlose Textfelder oder Tabellen mit fester Lage zur
  Seite (nicht zum Absatz), damit Text sie nicht verschiebt. Stabile IDs: `kt:address`, `kt:returnLine`, `kt:info`,
  `kt:subject`, `kt:body`, `kt:closing`.
- Falz- und Lochmarken als 0,25-pt-Linien von 5 mm Länge am linken Blattrand in der Kopfzeile der ersten Seite.
- Seite 1 mit eigenem Abschnitt (`w:titlePg`), damit Briefkopf und Fußzeile nur dort stehen.
- Der Brieftext beginnt bei Form B frühestens bei 98,46 mm; die Vorlage setzt dafür den oberen Rand der ersten Seite
  und Platzhalter fester Höhe, keine Leerzeilen-Stapel.

## 9. Angebot

Im Korpus gibt es kein veröffentlichtes Angebot eines Unternehmens; echte Angebote sind vertraulich. Die Vorlage
leitet sich deshalb aus Brief (Abschnitt 8) und Tabelle (Abschnitt 5) ab:

1. Seite 1 als DIN-Brief Form B mit Betreff „Angebot Nr. …“, Bezug und Gültigkeit im Informationsblock.
2. Einleitung in zwei bis drei Sätzen.
3. Positionstabelle: Pos., Beschreibung, Menge, Einheit, Einzelpreis, Gesamtpreis; Zahlen rechtsbündig;
   Zwischensumme, Umsatzsteuer, Gesamtbetrag als Summenzeilen.
4. Bedingungen als kurze Liste: Gültigkeit, Lieferzeit, Zahlungsziel.
5. Gruß und Unterschrift; Anlagen.

## 10. Was Dokumente nach KI aussehen lässt

Dieselben Muster wie bei Folien (`anti-slop.md`), übertragen:

- Label in Versalien über jeder Überschrift; farbige Halbsätze in Überschriften
- Kästen mit „Key Takeaways“ und drei Stichpunkten nach jedem Abschnitt
- Aufzählungen statt Absätzen; fette Einleitungswörter mit Doppelpunkt vor jedem Punkt
- Emoji oder Icons vor Überschriften
- Tabellen mit Zebra-Füllung in Akzentfarbe und Rahmen um jede Zelle
- Zierlinien unter jeder Überschrift
- Titelseite mit Farbverlauf statt Bild oder Typografie

Lint-Regeln für DOCX (Vorschlag, gleiche Namen wie bei PPTX, wo möglich): `kicker-overuse`, `bullet-ratio`
(Warnung, wenn über 50 % der Absätze Listenpunkte sind), `heading-levels` (mehr als 3 Ebenen), `line-length`
(über 95 Zeichen im Mittel), `table-borders` (senkrechte Linien), `stock-phrases`.
