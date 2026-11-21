# STATUS – Kontor

Stand: 2026-11-21 abends (neu: Morph-Story-Engine, 4 Themes, Auto-Theme, Storylines; davor Abschluss-Review: Morph-Demos, PDF-Export, Inhaltsverzeichnis-Demo, CC-BY-Änderungshinweis, Textfolien-Balance)

## Feature-Matrix

Jedes Feature hat einen von drei Zuständen:

- **impl**: implementiert und getestet
- **xsd**: gegen die ECMA-376-Schemas validiert
- **app**: in einer echten App bestätigt (PowerPoint, Word, Excel, Google)

Animationen und Morph gelten erst ab dem Zustand **app** als „funktioniert“.

| Bereich | Feature | impl | xsd | app |
|---|---|---|---|---|
| opc | Paket lesen/schreiben, Unbekanntes erhalten (unberührte Parts bytegleich) | ✓ | n/a | |
| core | Operations-Framework (zod, `execute`, atomare Batches), 12 Themes (editorial, editorial-paper, swiss, midnight, terra, stage; neu: pop, noir, atelier, campus, gazette, blueprint) mit 7-stufiger Schriftskala je Modus, Raster- und Bewegungs-Tokens, Font-Metriken, Lint-Framework | ✓ | n/a | |
| core | `suggestTheme({ topic, tone, dark, purpose })`: schlägt zu einem Thema ein Theme vor (Schlagwörter deutsch und englisch, feste Reihenfolge); `deck.create { theme: "auto", topic }` nutzt den ersten Vorschlag, `doc.create { theme: "auto", topic }` den ersten hellen ¹⁵ | ✓ | n/a | |
| pptx | Deck erzeugen/öffnen, `deck.setTheme`, Folien add/remove/move/duplicate, Hintergrund, Notizen | ✓ | ✓ | |
| pptx | Shapes, Rich Text (Runs, Listen, Links), Bilder (cover/contain), Gruppen, align/distribute | ✓ | ✓ ¹ | |
| pptx | Modi `present` und `read` (`deck.create { mode }`): eigene Schriftskala, im Lesedeck Fußzeile, Seitenzahl und Kapitel-Tracker (`deck.setSections`) | ✓ | ✓ | |
| pptx | 12 echte Layouts; Titel und Haupttext jeder Folie stehen in Platzhaltern (`p:ph`) mit eigener Geometrie | ✓ | ✓ | |
| pptx | 23 Archetypen (title … closing) ohne Label über dem Titel; Varianten rotieren über die Foliensignatur, ein Deck-Rezept hält Sonderfolien einheitlich; Textfolien (`columns`, `comparison`, `summary`/`steps`) füllen im Modus `present` die Höhe (größere Stufe, weitere Abstände, vier kurze Spalten als 2 × 2-Raster, Block in der optischen Mitte) ¹⁰ | ✓ | ✓ ¹ | |
| pptx | Echte Bilder: `image.search` und `{ provider, id }` über `executeAsync` (Openverse und Wikimedia Commons ohne Schlüssel; Unsplash und Pexels mit Schlüssel aus Umgebung oder `.env`), Cache, Lizenzfilter, Nachweis in der Datei (`kontor.credits`, Notizen, `deck.addCredits`) mit Änderungshinweis nach CC BY je Verwendung („modified: cropped, greyscale“ / „bearbeitet: zugeschnitten, schwarzweiß“; aus `a:srcRect`, `a:grayscl`, `a:duotone`, `a:lum`, eingebrannte Effekte über `credit.changes`); docx-Bericht: „zugeschnitten“ am Titelbild-Nachweis ¹¹ | ✓ | ✓ | |
| pptx | Bildbehandlung je Deck (natural, mono, duotone, muted) als DrawingML-Effekt oder in die Pixel eingerechnet (`imageEffects`) | ✓ | ✓ | |
| pptx | Storytelling: `deck.outline` (Geisterfolien), `slide.add { replace }`, `inspect --titles` | ✓ | ✓ | |
| pptx | Storylines: 8 Erzählvorlagen für `deck.outline` (pitch, decision, status-report, lesson, research-findings, product-launch, project-review, story). Je Kapitel und Folie steht die Frage, die die Aussage beantworten muss, und die Belegart; die Op `deck.storyline { storyline, message, sections }` baut daraus das Geisterdeck (wie `deck.outline`); `kontor describe storylines --type pptx`, MCP `kontor_describe` (dort ohne eigenen Test) | ✓ | n/a | |
| pptx | Icons als native Formen (`shape.addIcon`, Lucide und Tabler) ¹² | ✓ | ✓ | |
| pptx | Animationen Eingang (appear, fade, fly, wipe, zoom), Trigger, Dauer/Delay, nach Absatz | ✓ | ✓ | |
| pptx | Bewegungspfade (`p:animMotion`, mit Abbremsen) und Rezepte über `anim.preset` (enter, stagger, diagram-steps, focus, reveal, compare, data-build, morph-zoom); `slide.add { animate }` wendet sie nur im Modus `present` an ¹³ | ✓ | ✓ | |
| pptx | Animationen Ausgang und Hervorhebung (pulse, grow, spin) ² | ✓ | ✓ | |
| pptx | Übergänge fade/push/wipe/cut, exakte Dauer (`p14:dur`) | ✓ | ✓ | |
| pptx | Morph (`p159:morph` in `mc:AlternateContent`, Paare über `!!kt:`-Namen); Morph-Zoom in den Demos `demo-terra` 7→8 und `demo-swiss` 2→3 (Lint `off-slide` erlaubt dort den Anschnitt) | ✓ | ✓ | |
| pptx | Morph-Bühne: `!!`-Form wartet neben der Folie und fliegt per Morph ein/aus (Lint `off-slide` erlaubt das, wenn die Nachbarfolie sie zeigt); Showcase `examples/build-morph-deck.ts` → `out/morph-planeten.pptx`; Strukturcheck `tools/validate/morph-pairs.py` | ✓ | ✓ | |
| pptx | Morph-Story-Engine `deck.morphStory`: Items, Szenen (cover, lineup, spotlight, bars, cards, statement, closing) und Look (bold, minimal, cinematic) rein, Morph-Deck in den Farben und Schriften des Themes raus; ohne Bild farbige Scheibe; Provider-Bilder über `executeAsync`; Demo `examples/build-morph-story.ts` → `out/story-*.pptx` ¹⁶ | ✓ | ✓ | |
| pptx | `deck.morphAccordion`: 3 bis 5 Leisten, je Folie klappt eine auf (Füllung, Text, Bild in voller Höhe), die anderen bleiben schmale Leisten mit Bildstreifen; Demo `examples/build-morph-accordion.ts` → `out/story-abtauchen-akkordeon.pptx` ¹⁶ | ✓ | ✓ | |
| pptx | `deck.morphGallery`: 3 bis 6 Bilder als Raster, je Folie wächst eines zum Vollbild mit Bildunterschrift, am Ende zurück zum Raster; Demo `examples/build-morph-gallery.ts` → `out/story-abtauchen-galerie.pptx` ¹⁶ | ✓ | ✓ | |
| pptx | `deck.morphCarousel`: 3 bis 8 Karten in einer Reihe, die aktive groß, Nachbarn kleiner und abgedunkelt; Demo `examples/build-morph-carousel.ts` → `out/story-abtauchen-karussell.pptx`; kein Test für Provider-Bilder ¹⁶ | ✓ | ✓ | |
| pptx | `deck.morphTimeline`: 3 bis 8 Stationen auf einer Spur; je Folie wird eine Station groß (Marke, Überschrift, Text), die Spur rückt nach oben; Demo `examples/build-morph-timeline.ts` → `out/story-abtauchen-zeitleiste.pptx` ¹⁶ | ✓ | ✓ | |
| pptx | `shape.update` für Bilder: `zoom`/`focus` (Kamera im Rahmen, Morph animiert den Zuschnitt), `opacity`, Neu-Zuschnitt bei anderem Seitenverhältnis statt Verzerren; `park` (Form knapp neben die Folie) | ✓ | ✓ | |
| core | Schriftmaße Arial Black und Impact (angenähert über Arial Bold, Faktor gemessen; Überlaufprüfung rechnet sicher) | ✓ | – | |
| pptx | `deck.addCredits` passt lange Bildnachweise in die Folie (small → note) | ✓ | ✓ | |
| pptx | Deutsche Decks: Quellenzeilen der Archetypen beginnen mit „Quelle:“ (Decksprache `de`), Diagramm-Textstile ohne festes `en-US`; Achsen und Datenbeschriftungen tragen ein Sprach-Tag im Formatcode (`[$-407]General`), damit LibreOffice „1,03“ zeigt. Wie PowerPoint das Tag behandelt, ist ungeprüft | ✓ | ✓ | |
| pptx | Tabellen | ✓ | ✓ | |
| pptx | Charts (Säule, Balken, Linie, Kreis, Donut) mit eingebettetem Excel ³ | ✓ | ✓ | |
| docx | Dokument erzeugen/öffnen, `doc.setTheme`, vollständige styles.xml aus dem Theme (Normal, Heading 1–4, Title, Subtitle, Quote, Caption, List Paragraph, TOC 1–3, Tabellen-Styles) | ✓ | ✓ | |
| docx | Stabile IDs (`w:sdt` mit `w:tag kt:…`), Adressierung über Index, Überschrift, Pfad; Round-Trip (unberührte Parts bytegleich, fremdes Markup zeichengleich) ⁴ | ✓ | ✓ | |
| docx | Absätze, Überschriften, Rich Runs (fett, kursiv, Link, Farbe, hoch/tief, Code), Listen (numbering.xml, Neustart), Tabellen (setCell, mergeCells, Zeilen) | ✓ | ✓ | |
| docx | Bilder inline und umflossen, Beschriftung mit SEQ-Feld, nie verzerrt | ✓ | ✓ | |
| docx | Abschnitte (Format, Ränder, Spalten, Kopf-/Fußzeilen erste/gerade/ungerade, Seitenzahl-Felder), Seiten- und Abschnittswechsel | ✓ | ✓ | |
| docx | Inhaltsverzeichnis (TOC-Feld `w:dirty` plus vorbefüllte Einträge) ⁵, Felder, Lesezeichen, Querverweise | ✓ | ✓ | |
| docx | Fußnoten, Endnoten, Kommentare, Änderungen nachverfolgen (einfügen, löschen, ersetzen, annehmen, ablehnen) | ✓ | ✓ | |
| docx | Natives Diagramm `chart.add` / Block `chart` (Säule, Balken, Linie, Fläche, Kreis, Ring; Werte als Literale, **ohne eingebettete Arbeitsmappe**, „Daten bearbeiten“ in Word nicht möglich) ¹⁴ | ✓ | ✓ | |
| docx | Seitenbild (`image.add` mit `page`), Absatzrahmen (`frame`, `w:framePr`), Falz- und Lochmarken (`section.update` `marks`), Tabellen `total`/`source`, Informationsblock `kt:info` (Brief Form A/B) ¹⁴ | ✓ | ✓ | |
| docx | 9 Vorlagen (memo, report, letter nach DIN 5008, proposal/offer, invoice, meeting-notes, cv; neu: one-pager, briefing) mit Seed-Varianten ⁶ ¹⁷ | ✓ | ✓ | |
| xlsx | Mappe erzeugen/öffnen (.xlsx/.xlsm), Blätter add/rename/move/remove/Tab-Farbe/Sichtbarkeit/Ansicht; Round-Trip (unberührte Parts bytegleich, Pivot/VBA/Slicer/fremde Styles bleiben) | ✓ | ✓ | |
| xlsx | Zellen: Zahl, Text (Shared Strings), Datum, Bool, Fehler, Formeln (`<f>`, en-US-Syntax, `_xlfn.`), Array-Formeln, Füllen; Cache-Werte per Evaluator, sonst ohne Cache; `fullCalcOnLoad` ⁷ | ✓ | ✓ | |
| xlsx | Formate: Zahlenformate (Presets je Locale), Font, Füllung, Rahmen, Ausrichtung; dedupliziertes styles.xml; benannte Formatvorlagen Input, Calculation, Output, Header, Total, Note, Title | ✓ | ✓ | |
| xlsx | Layout: verbinden, Zeilenhöhe, Spaltenbreite, Autofit (Font-Metriken), Zeilen/Spalten einfügen/löschen mit Bezugs-Verschiebung ⁸ | ✓ | ✓ | |
| xlsx | Tabellen (ListObject, Stil, Ergebniszeile, `[@Spalte]`), Namen, Fixieren, AutoFilter, Datenüberprüfung (Liste, Zahl, Datum, Text, Formel) | ✓ | ✓ | |
| xlsx | Bedingte Formatierung: Farbskala, Datenbalken mit x14-`extLst`, Symbolsätze, Formel, Zellwert, Top/Bottom, Duplikate | ✓ | ✓ | |
| xlsx | Live-Charts (Säule, Balken, Linie, Fläche, Kreis, Donut, Streu, Kombi mit 2. Achse) über `@kontor/core` `chartSpaceXml` | ✓ | ✓ | |
| xlsx | Notizen (Kommentar + VML), Threaded Comments ⁹, Druck (Ausrichtung, Papier, Anpassen, Druckbereich, Drucktitel, Kopf-/Fußzeile, Ränder) | ✓ | ✓ ⁹ | |
| xlsx | 8 Archetypen (budget, financial-model, project-tracker mit Gantt, invoice, kpi-dashboard, data-table; neu: comparison-matrix mit Gewichten, SUMPRODUCT und Rang, cashflow als 12-Monats-Plan mit Liniendiagramm) mit Seed-Varianten ¹⁸ | ✓ | ✓ | |
| lint | XLSX: hartcodierte Zahl in Formelspalte, kaputte Bezüge (#REF!, fehlende Blätter/Namen, leere Zellen), Fehlerwerte, gemischte Zahlenformate, Zahlen als Text, Kopfzeile/Fixierung, zu viele Füllfarben, verbundene Zellen in Daten | ✓ | n/a | |
| lint | PPTX: 42 Regeln. Technik (Overflow, Mindestgröße und Dichte je Modus, Kontrast auch auf Bildern, Off-Slide, Überlappung, Bildverzerrung, Font-Familien, leere Shapes) und Anti-Slop (Label über dem Titel, Zierlinien, Kartenraster, Kennzahl-Reihe ohne Quelle, Platzhalterbilder, Titel ohne Aussage, Schluss-Floskel, Layout-Monotonie, Rhythmus, Beleg-Anteil, Schriftskala, Animationen: Einheitsbrei, Klicks, Dauer, Übergangs-Mix, fehlende Bildnachweise, offene Geisterfolien u. a.); `deckMetrics` liefert die Kennzahlen der Messlatte | ✓ | n/a | |
| lint | DOCX: Pseudo-Überschriften/Direktformatierung, übersprungene Ebenen, leere Absätze, manuelle Nummerierung, Tabellen ohne Kopf, Bilder ohne Alt-Text, lange Absätze, KI-Floskeln, Kontrast, offene Platzhalter, veraltetes Inhaltsverzeichnis; neu (Design-Pass, Heuristiken): `kicker-overuse`, `decor-lines`, `bullet-ratio`, `heading-levels`, `line-length`, `table-borders` | ✓ | n/a | |
| lint | Raster-Abweichung, zu viele Farben | – | – | – |
| cli | `kontor apply / lint / inspect / describe / export --pdf`; `apply` lädt Bilder und Icons (`--offline`, `--cache`), liest Schlüssel aus Umgebung oder `.env`; `inspect --titles` | ✓ | n/a | |
| mcp | MCP-Server (stdio, SDK 1.32.2): `kontor_create/apply/inspect/lint/preview/export/describe`, `kontor_google_*` bei Zugangsdaten; Workspace-Root mit Pfadschutz (auch Bildpfade in Operationen); Tests mit In-Memory-Client, Google nur gegen Mocks | ✓ | n/a | |
| http | Dieselben Tools als JSON über `node:http`, Bearer-Token (Pflicht, ≥ 16 Zeichen), Body-Limit, Standard 127.0.0.1 | ✓ | n/a | |
| render | `@kontor/render`: Vorschau-PNG und PDF-Export über injizierbaren Konverter (LibreOffice lokal oder HTTP/Gotenberg über `KONTOR_CONVERTER_URL`); genutzt von `kontor export --pdf`, `kontor_preview`, `kontor_export` (auch HTTP). Tests mit Fake-Konverter und Fake-fetch, ein echter Lauf mit LibreOffice; Gotenberg selbst ungeprüft | ✓ | n/a | |
| google | Weg A: Drive-Upload mit Umwandlung (multipart, ab 5 MB resumable), Export pptx/docx/xlsx/pdf; Auth: Service-Account-JWT, OAuth-Desktop (Loopback + PKCE, Token-Datei 0600) ᴳ | ✓ | n/a | |
| google | Weg B: Slides (slide.add, shape.addText/addShape/addImage/setText/update/remove, text.replace), Docs (paragraph.add, heading.add, paragraph.setText, text.replace; Named Ranges `kt:<id>`), Sheets (cells.set mit Formeln, cells.format, name.add); `inspect` für alle drei ᴳ | ✓ | n/a | |
| google | `kt:`-IDs nach Umwandlung (`convertWithIds`: Slides → appProperties, Docs/Sheets → Named Ranges), Lint-Ziel `google/*` (15 Regeln), Kompatibilitätsmatrix `docs/google-compat.md` ᴳ | ✓ | n/a | |

Die Spalte **app** ist für alle PPTX-Zeilen leer: Bisher hat niemand eine Kontor-Datei in PowerPoint (Desktop
oder Web), Keynote oder Google Slides geöffnet. Nur der Nutzer setzt diese Spalte.

¹ **Ein bekannter XSD-Befund:** Themes mit verkleinertem Aufzählungszeichen (swiss) schreiben
`<a:buSzPct val="50000"/>`. Das Transitional-XSD verlangt dort `50%`, PowerPoint selbst schreibt aber Tausendstel
(in den echten Testdateien 100-fach belegt). `tools/validate` führt das seit Phase 3b als akzeptierte Abweichung
(Ganzzahl von 25000 bis 400000) und zählt sie in der Ausgabe mit.

² Struktur gegen PowerPoint-Dateien abgeglichen für: alle Eingänge, Ausgang appear/fade/zoom, pulse/grow/spin.
**Ohne echte Vorlage** (nur aus der Eingangs-Variante abgeleitet): Ausgang fly und Ausgang wipe. Ausgang zoom und
pulse stammen nur aus Zweitquellen.

³ Chart-Part und eingebettete `.xlsx` sind XSD-gültig; LibreOffice öffnet die Arbeitsmappe mit den richtigen
Werten. Ob „Daten bearbeiten“ in PowerPoint sie öffnet, ist ungeprüft.

**Geprüft womit:** `pnpm test` (339 Tests; ohne den Ordner `.tmp/research` werden 2 davon übersprungen), `tsc -b` nach kaltem Build, `tools/validate` über die vier Demo-Decks und über ein
Deck mit allen Operationen, Effekten, Übergängen und Chart-Typen (3 Themes: gültig), LibreOffice-Vorschau der
Demo-Decks (nur Layout; LibreOffice zeigt weder Animationen noch Morph).

⁴ **IDs in Word ungeprüft.** Word ist auf diesem Mac nicht installiert. LibreOffice (docx → docx) behielt 13 von 15
`kt:`-Tags; verloren gingen das Tag am Inhaltsverzeichnis (LibreOffice schreibt es als eigenen Index neu) und das
Tag am Block direkt danach. Das Inhaltsverzeichnis wird auch ohne Tag erkannt. In geänderten Parts normalisiert der
Serializer drei Dinge außerhalb des Inhalts: Zeilenumbruch nach der XML-Deklaration, Leerraum nach dem Wurzelelement,
`&#xA;` wird `&#10;`.

⁵ Die vorbefüllten Einträge haben **keine Seitenzahlen** (Kontor kennt den Umbruch nicht). Word aktualisiert das
Feld beim Öffnen (Rückfrage „Felder aktualisieren?“) – ob das so abläuft, ist ungeprüft. LibreOffice aktualisiert
nicht von selbst.

⁶ Layout nur in der LibreOffice-Vorschau geprüft. Die DIN-Maße des Briefs entstehen über Absatzabstände, die aus
Font-Metriken berechnet sind; ob das Anschriftfeld in Word exakt im Fenster sitzt, ist ungeprüft. Falz- und Lochmarken gibt es jetzt (siehe ¹⁴).

**DOCX geprüft womit:** `pnpm test` (104 DOCX-Tests in 6 Dateien, darunter Round-Trip mit zwei Word-Dateien),
`tools/validate` über ein Dokument mit allen Operationen (4 Themes), alle Vorlagen-Varianten, zwei ergänzte
Word-Dateien und die acht Demo-Dokumente in `out/` (alle gültig), LibreOffice-Vorschau der Demo-Dokumente.

⁷ **Cache-Werte:** LibreOffice zeigt gespeicherte `<v>`-Werte ungeprüft an, auch mit `fullCalcOnLoad`. Kontor schreibt
deshalb nur Werte, die sein Evaluator sicher berechnet (rund 80 Funktionen inkl. strukturierter Verweise, Namen,
SUMIFS, VLOOKUP/INDEX/MATCH/XLOOKUP, Datum, PMT/NPV/IRR); alle anderen Formeln stehen ohne Cache in der Datei.
Geprüft mit `packages/xlsx/scripts/lo-verify.mjs` über alle 7 Demo-Mappen: 135 Formeln, 133 stimmen mit LibreOffice
überein, 2 (`TEXT()`) stehen bewusst ohne Cache, 0 Abweichungen.

⁸ **Grenzen beim Einfügen/Löschen:** verschoben werden Zellen, Formeln aller Blätter, die auf das Blatt zeigen, Namen
(auch Druckbereich), verbundene Zellen, bedingte Formate, Datenüberprüfungen, Links, AutoFilter, Tabellen,
Kommentare, Diagramm-Anker und Chart-Bezüge. Nicht: strukturierte Verweise (bleiben gültig, weil Tabellennamen
bleiben), Formeln in anderen Mappen. Spalten einfügen oder löschen **innerhalb** einer Tabelle wird abgelehnt.

⁹ Threaded Comments (`threadedComments`, `persons`) und VML haben kein XSD im Validator; geprüft sind nur die
Legacy-Notiz und die Struktur. Ob Excel 365 die Threads zeigt, ist offen.

¹⁰ Nicht gebaut aus `docs/design/spec-slides.md`: A7, A8, C2, C4, D2. Text auf Vollbildern steht immer in der
unteren Zone (keine Wahl des ruhigsten Drittels). Bild- und Diagrammrahmen sind freie Formen, keine `pic`- oder
`chart`-Platzhalter. Einzelheiten und Selbstkritik: `docs/design/review-3b.md`.

¹¹ Tests laufen ohne Netz mit nachgebauten Providern. Gegen die echten Dienste geprüft sind nur Openverse und
Wikimedia Commons (beim Bau der Demo-Decks); Unsplash und Pexels sind **ohne Schlüssel ungeprüft**. Quellen, die
nur WebP liefern (rawpixel über Openverse), werden abgelehnt (`image_format_unsupported`).

¹² 20 Icons aus zwei Sets sind XSD-gültig gebaut; in der LibreOffice-Vorschau ist bisher nur eine Stichprobe
angesehen (Tabler `world` erschien dort gefüllt). Kein Demo-Deck nutzt Icons.

¹³ `animate` ist weiterhin nur auf Wunsch aktiv. LibreOffice zeigt Animationen und Bewegungspfade nicht; geprüft
ist die Struktur (XSD, Abgleich mit einer PowerPoint-Datei von Microsoft), nicht die Wiedergabe.

**PPTX Phase 3b geprüft womit:** `pnpm test` (alle Pakete grün), `tsc -b` ohne Fehler, `tools/validate` über die
fünf Demo-Decks in `out/` und über ein Probedeck mit Geisterfolien, allen acht Rezepten und einem Icon (alle
gültig), Lint der Demo-Decks ohne Fehler und Warnungen, LibreOffice-Vorschau aller Folien. Messwerte: `out/demo-metrics.json` und `docs/design/review-3b.md`.

¹⁵ Die Auswahl ist eine Heuristik über Schlagwörter, kein Verständnis des Themas. Ohne Treffer kommt `editorial`.
Die sechs neuen Themes sind nur in der LibreOffice-Vorschau angesehen (per `deck.setTheme` auf bestehende Demo-Decks;
dabei meldet der Lint Textüberlauf, weil `setTheme` nicht neu umbricht). Frisch gebaute Folien aller Archetypen
bestehen in allen zwölf Themes den Lint (`packages/pptx/test/archetypes.test.ts`).

¹⁶ Geprüft: Test über alle zwölf Themes, drei Looks, 2/4/6 Items, mit Bildern und langen Labels (Lint ohne Fehler und
Warnungen, Paare vollständig, gleiche Reihenfolge, Drehung unter 180°); `tools/validate` über alle acht `story-*`-Decks;
LibreOffice-Standbilder der Demo-Decks; eigene Tests je Op (`morph-accordion`, `morph-gallery`, `morph-timeline`) über alle Themes. Die Morph-Wiedergabe selbst ist ungeprüft. Der Lint zählt eine Morph-Kette
seither als eine Szene (`layout-monotony`, `rhythm`, `evidence-ratio`, `image-layout-monotony`), wenn mindestens zwei
`!!`-Formen und die Hälfte der kleineren Folie weiterlaufen.

¹⁷ `one-pager` und `briefing`: Tests in drei Themes, `tools/validate` und Lint über `out/docx-onepager.docx` und
`out/docx-briefing.docx` (fiktive Beispielzahlen), je eine Seite in der LibreOffice-Vorschau angesehen. Dass der
One-Pager auf eine Seite passt, prüft der Code nicht (nur höchstens 5 Punkte und 6 Tabellenzeilen).

¹⁸ `comparison-matrix` und `cashflow`: Tests mit von Hand nachgerechneten Werten, `tools/validate`, `lo-verify.mjs`
(Cashflow 72 von 72 Formeln wie LibreOffice, Matrix 9 von 9), Lint ohne Befund, LibreOffice-Vorschau angesehen. Der
Rang nutzt `COUNTIF` statt `RANK` (der Evaluator kennt `RANK` nicht). Bei Gleichstand sind mehrere Optionen markiert.
Nicht in Excel geprüft.

**Abschluss-Review geprüft womit (2026-11-21):** `pnpm test` 970 grün, 3 übersprungen (40 Dateien, 1 übersprungen);
`tsc -b` sauber; alle 21 Dateien in `out/` mit `tools/validate` gültig und `kontor lint` ohne Fehler und Warnungen;
`kontor export --pdf` einmal echt mit LibreOffice; LibreOffice-Vorschau der geänderten Folien (terra 7–9, swiss 2–3,
midnight 7 und 9, editorial 2/8/9, stage 7–8) und der Berichtsseiten 1–2.

**XLSX geprüft womit:** 99 Tests in 5 Dateien (Round-Trip mit echter Excel-Datei sowie Pivot/VBA/Slicer-Teilen),
`tools/validate` über alle 7 Demo-Mappen in `out/` (alle gültig; der Validator prüft auch die x14-Datenbalken, eine
absichtlich vertauschte Kindreihenfolge fällt durch), `lo-verify.mjs` (Fußnote 7), LibreOffice-Vorschau aller Demos.

ᴳ **Google: nur offline getestet.** Es gibt noch keine Zugangsdaten; kein Request ist je gegen die echte API gelaufen.
Getestet mit gemocktem `fetch` (41 Tests in 7 Dateien, Snapshots der batchUpdate-Requests, von Hand gerechnete
Docs-Indizes). Der Integrationstest `packages/google/test/integration.test.ts` wird ohne `KONTOR_GOOGLE_*` übersprungen.
Feldnamen und Request-Formen stammen aus der API-Referenz; Abweichungen zeigt erst der echte Lauf.

¹⁴ **DOCX-Design-Pass** (Details und Blindkritik: `docs/design/review-docx.md`). Nur in LibreOffice angesehen, **nicht in
Word, Word im Web oder Google Docs**. Rahmen und Falzmarken sind XSD-geprüft; ob Word den Bildnachweis-Rahmen exakt an
die Bildkante setzt, ist offen. Das Diagramm lässt die Punktmarker per Ersetzung im erzeugten XML weg (besser: Option im
Kern). Geänderte Standardwerte: Ränder A4 30 mm (vorher 25), Fließtext 11 pt (Calibri 11,5), Titel 26 pt,
`report.runningHeader` Standard `false`, Bericht mit Fußzeile (Kurztitel, Seitenzahl), Memo-Betreff als Titel,
Bildbezeichnungen halbfett in `accent1`, Briefe mit Dokumentart `letter` (einfacher Zeilenabstand). Neue Vorlagenfelder:
`shortTitle`, `cover`, `chapterBreaks`, `form`, `info`. Offen: Falz-/Lochmarken liegen in `headerFirst` und gehen bei
dessen Neusetzen verloren; `letter`-Art gilt nur bei `doc.create` mit Vorlage.

## Blocker / offen

- **Abnahme in echten Apps fehlt:** PowerPoint, Keynote und Microsoft 365 sind auf diesem Mac nicht installiert
  (nur LibreOffice, für die Vorschau). Ob die Decks ohne Reparaturdialog öffnen und ob Animationen und Morph
  laufen, kann nur der Nutzer prüfen. Prüfliste: `docs/HANDOFF.md`, Abschnitt „Offene Abnahme“.
- **PPTX-Redesign (Phase 3b) braucht die Abnahme des Nutzers:** Prüfliste für PowerPoint im Web und Google Slides
  in `docs/HANDOFF.md`, Abschnitt „Offene Abnahme“. Offen sind vor allem Wiedergabe der Bewegungspfade, Bildeffekte
  (Graustufen, Duotone) in Google Slides und die Gliederungsansicht.
- **DOCX-Abnahme in Word, Word Web und Google Docs fehlt** (Prüfliste: `docs/HANDOFF.md`, Abschnitt „Offene Abnahme“).
  Die wichtigsten offenen Fragen: Bleiben die `kt:`-Tags nach dem Speichern erhalten? Aktualisiert Word das
  Inhaltsverzeichnis? Zeigt Word Kommentare und nachverfolgte Änderungen ohne Reparaturdialog?
- **XLSX-Abnahme in Excel Web und Google Sheets fehlt** (Prüfliste: `docs/HANDOFF.md`, Abschnitt „Offene Abnahme“).
- **Google:** Zugangsdaten fehlen. Einrichtung: `docs/google-setup.md`; danach Integrationstest und Prüfliste in
  `docs/google-compat.md` (Spalte „verified“).
