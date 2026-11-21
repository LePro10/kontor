# Anti-Slop-Katalog: Woran man KI-Decks erkennt

Stand 2026-11-20. Belege und Messmethode: `corpus.md`. Die Folgerungen für den Code stehen in `plan.md`.

## Kurzfassung

Unsere Demo-Decks sehen nach KI aus, weil sie dieselbe Handschrift tragen wie die Ausgaben von Copilot, Gemini,
Gamma und Claude Design aus dem Jahr 2026 (Belegstärke siehe „Befundlage“). Die fünf stärksten Gründe:

1. **Schmuck statt Beleg.** Nur 6 von 45 Folien zeigen ein Diagramm oder eine Tabelle, keine ein echtes Bild. In vier
   Lesedecks des Korpus tragen 80 bis 93 % der Stichprobenseiten ein Foto, einen Screenshot oder ein Diagramm.
2. **Ein Label über fast jedem Titel.** 31 von 45 Folien haben ein gesperrtes Versal-Label in Akzentfarbe („THESIS“,
   „OUTCOME“, „PIPELINE“). Profis nutzen Labels nur als Kapitel-Tracker oder als Statusangabe.
3. **Titel sind Themen oder Slogans, keine Aussagen.** „The quarter in three figures“, „Four releases, one direction“.
   In den Lesedecks ist der Titel ein ganzer Satz mit 9 bis 12 Wörtern, der das Ergebnis nennt.
4. **Immer dieselben fünf Folientypen:** Kennzahlen-Dreier, Zeitstrahl mit vier Punkten, Zitat, Bild-neben-Text,
   „Questions?“. Jedes Deck nutzt sie alle.
5. **Animation ohne Aussage.** 64 von 68 Effekten (94 %) sind `fade`, keiner bremst ab oder beschleunigt, 30 (44 %)
   warten auf einen Klick. Die Microsoft-Markendecks blenden ein, schieben nach, bremsen ab und brauchen dafür
   fast nie einen Klick.

## Befundlage

- **Echte KI-Ausgaben:** nur Bildschirmfotos aus Vergleichsartikeln, keine Dateien. Das ist die schwächste Stelle
  dieser Untersuchung. Angesehen wurden:
  - 42 Bilder aus dem Vergleich von Plus AI (plusai.com/blog/best-ai-presentation-makers; derselbe Auftrag
    „Pitch-Deck für EducAIte“ an Copilot, Gemini, Gamma, Magic Slides, Canva, Tome, ChatGPT, Claude Design): alle als
    Übersicht, 8 davon vergrößert. Viele zeigen die Bedienoberfläche, nicht die fertige Folie.
  - 16 weitere Bilder als eine Übersicht: Zapier-Vergleich (Gamma, Beautiful.ai, Canva, Chronicle, Prezi), der
    Gamma-Artikel von Plus AI und der Copilot-Test von XDA. Brauchbar als Folienbild sind davon etwa zehn.
  - Je Werkzeug liegen also 1 bis 4 Folien vor, meist zu einem einzigen Auftrag. Das reicht, um eine Handschrift
    zu beschreiben, nicht um Häufigkeiten zu nennen.
  - Ablage: `.tmp/design-corpus/ai/`. Öffentliche Gamma-Links ließen sich nicht als Datei laden; der Abschnitt
    stützt sich deshalb auf Bilder, nicht auf XML. Von ChatGPT lag nur die Oberfläche mit Gliederungstext vor.
- **Eigene Decks:** alle 45 Folien der vier Demo-Decks (`out/demo-*.pptx`), als Bild und als XML (Shape-Namen,
  `p:timing`, `p:transition`, Layout-Bezug je Folie).
- **Vergleich:** 21 Korpus-Einträge mit Profi-Arbeiten und 731 gewöhnliche PowerPoint-Dateien (siehe `corpus.md`).

Was die KI-Ausgaben 2026 gemeinsam haben (jeweils auf den Bildschirmfotos zu sehen):

| Werkzeug | Erkennungsbild |
|---|---|
| Copilot (PowerPoint) | cremefarbener Grund, Serifen-Titel, kleines Versal-Label in Terrakotta, Titel als Satz mit Gedankenstrich („…—but it is not yet classroom-ready.“), große Zahl „1 in 4“ in Akzentfarbe |
| Claude Design | cremefarbener Grund, Serifen-Titel, Label „05 — PRODUCT“, drei fette Zwischenzeilen mit je einem Satz, graue Platzhalterfläche statt Bild |
| Gemini (Google Slides) | Titel, dessen zweite Hälfte blau gefärbt ist; große „40%“; drei Kästen mit farbigem Strich links |
| Gamma | drei gleich breite Pastellkarten; nummerierter senkrechter Zeitstrahl; ein Einleitungsabsatz unter jedem Titel. Im Zapier-Test: cremefarbener Grund, Serifen-Titel „Roads connected a vast empire“, große Zahlen „80,000“ und „372“ neben einem Foto |
| Beautiful.ai | dunkles Petrol, Titel „The Infrastructure Paradox“, Stichpunkte links, Stockfoto rechts |
| Copilot (XDA-Test, ältere Fassung) | „Agenda Items“ mit Stichpunkten und Stockfoto; Titelfolie als vollflächiges Stockfoto mit Textband |
| ChatGPT | keine fertige Folie im Material, nur Gliederung als Text; ohne Befund |
| Magic Slides, Canva | auf jeder Folie links Stichpunkte, rechts ein beliebiges Stockfoto (Absolvent, Flaggen, Bauklötze) |

Die ersten zwei Zeilen beschreiben unser Theme `editorial` fast wörtlich. `terra` (Creme, Terrakotta, Serife,
runde Karten) trifft dieselbe Mode.

**Einschränkung zu diesem Vergleich:** Die Zeilen zu Copilot und Claude Design beruhen auf je einem Bildschirmfoto
aus demselben Artikel und demselben Auftrag. Im Copilot-Bild zeigt die Seitenleiste eine gewählte Stilrichtung
„Warm Editorial Classroom“; Creme und Serife sind dort also eine Auswahl, nicht zwingend der Standard. Das dritte
Bild mit derselben Anmutung ist die Gamma-Folie aus dem Zapier-Test. Drei Bilder aus zwei Artikeln belegen, dass
diese Anmutung 2026 bei KI-Werkzeugen vorkommt, nicht, wie häufig sie ist. Gesichert ist dagegen alles, was in
unseren eigenen Dateien gezählt wurde.

## Katalog

Jedes Merkmal hat eine Kennung. „Lint“ sagt, ob und wie eine automatische Regel es erkennt. Schwellenwerte sind
Startwerte aus dem Korpus und in `plan.md` als Optionen der Regel vorgesehen.

### Visuell

**V1 – Label über dem Titel („Kicker“) auf fast jeder Folie**

- *Warum KI:* Das Label wiederholt den Folientyp („TIMELINE“ über einem Zeitstrahl) oder ein Etikett aus dem
  Argumentationsschema („THESIS“). Es trägt keine Information und steht überall.
- *Profis:* Label nur mit Funktion. Als Tracker bleibt es über einen ganzen Abschnitt gleich (McKinsey „Base Case:
  Volume decline“, State of AI mit Kapitelzeile). Als Status sagt es etwas Neues (Microsoft „General availability“).
  Apple, Evans, IPCC, OECD und Novo Nordisk haben gar keins.
- *Lint:* ja. Regel `kicker-overuse`: Textfeld mit Versalien, Laufweite über 0,5 pt, höchstens 14 pt, oberhalb des
  Titels. Warnung, wenn mehr als 25 % der Folien eines haben und die Texte nicht über mindestens drei
  aufeinanderfolgende Folien gleich bleiben. Fehler, wenn der Text ein Wort aus der Liste der Folientyp-Namen ist
  (timeline, overview, agenda, thesis, outcome, method, pipeline, detail, summary, next, thank you, …).

**V2 – Halber Titel in Akzentfarbe**

- *Warum KI:* Gemini und unsere `statement`-Folie färben mechanisch das Satzende.
- *Profis:* selten und gezielt. Siemens färbt das Ergebnis in einem vollständigen Aussagesatz („… to drive
  profitability“). IPCC hinterlegt genau ein Wort.
- *Lint:* ja. Regel `accent-phrase-overuse`: Titel mit zwei Farben. Warnung ab der zweiten Folie pro Deck oder wenn
  der gefärbte Teil mehr als 40 % der Zeichen umfasst.

**V3 – Kennzahlen-Reihe mit riesigen Zahlen**

- *Warum KI:* Drei Zahlen in 76–92 pt mit je einer Zeile darunter füllen eine Folie ohne Arbeit. Copilot („1 in 4“),
  Gemini („40%“) und alle vier Demo-Decks tun es.
- *Profis:* Zahlen stehen im Zusammenhang: Siemens zeigt Zielwerte als Tabelle mit drei Jahren, OECD als Diagramm,
  McKinsey als Diagramm mit Kommentar. Eine einzelne große Zahl kommt vor, dann aber allein auf der Folie.
- *Lint:* ja. Regel `kpi-row`: drei oder mehr Textfelder ab 48 pt auf gleicher Höhe, deren Text mit einer Ziffer
  beginnt. Hinweis bei der ersten, Warnung ab der zweiten Folie pro Deck. Warnung auch, wenn keine Quelle auf der Folie steht.

**V4 – Platzhalterbilder: Farbverlauf, Unschärfe, graue Fläche**

- *Warum KI:* Ein Verlauf sieht aus wie „hier käme ein Bild“. Unsere 8 Bildfolien zeigen alle einen unscharfen
  Verlauf. Das Foto-Maß aus `corpus.md` erkennt sie nicht einmal als Bild.
- *Profis:* echte Motive mit Bezug zum Inhalt: Produkt-Screenshots (Microsoft), Anlagenfotos (Siemens), Reportage
  (OECD, Novo), Belegausrisse (Evans).
- *Lint:* ja. Regel `placeholder-image`: Bild dekodieren, auf 64 × 64 verkleinern, Kantenenergie messen (mittlerer
  Betrag der Differenz benachbarter Pixel). Unter einem Schwellenwert (Start: 2 % des Wertebereichs) Fehler
  „Bild ohne Inhalt“. Braucht die Bildbibliothek aus `images.md`.

**V5 – Stockfoto ohne Bezug, auf jeder Folie an derselben Stelle**

- *Warum KI:* Magic Slides und Canva setzen rechts ein Foto zum Stichwort des Titels: Absolvent, Flaggen, Handschlag.
- *Profis:* Bildfolgen in einem Stil (Accenture: durchgehend violett eingefärbt). Bilder wechseln Größe und Platz.
- *Lint:* teilweise. Regel `image-layout-monotony`: Warnung, wenn mehr als 3 Folien ein Bild im selben Rechteck
  (±2 % der Folie) tragen. Der Motivbezug ist nicht prüfbar; dafür gibt es die Suchregeln in `images.md`.

**V6 – Dünne Zierlinien überall**

- *Warum KI:* Haarlinie über dem Label, unter dem Titel, zwischen Spalten, über der Fußzeile. `Builder.kicker()`
  zieht sie bei `decor: "rule"` auf jeder Folie.
- *Profis:* Linien trennen Tabellenzeilen oder Kopf und Inhalt. Bei Apple, Evans und Accenture gibt es keine Zierlinie.
- *Lint:* ja. Regel `decor-lines`: Linien oder Rechtecke unter 2 pt Stärke, die nicht in einer Tabelle oder einem
  Diagramm liegen. Warnung ab 2 pro Folie oder wenn mehr als 50 % der Folien eine haben.

**V7 – Gleich breite Karten in Pastell, meist drei**

- *Warum KI:* Gamma baut jede Aufzählung zu drei Karten um. Unsere `kpi`- und `two-column`-Folien in `midnight` und
  `terra` ebenso.
- *Profis:* Karten nur, wenn die Dinge wirklich getrennte Einheiten sind (Microsoft: fünf Produktbausteine mit Icon).
  Sonst freie Spalten ohne Fläche (Novo, Siemens).
- *Lint:* ja. Regel `card-grid`: drei oder mehr gleich große gefüllte Rechtecke in einer Reihe. Hinweis bei der
  ersten, Warnung ab der dritten Folie pro Deck.

**V8 – Zu viele Schriftgrößen, zu kleine Nebentexte**

- *Warum KI:* Jeder Baustein bringt seine eigene Größe mit. `demo-editorial` nutzt 12 Größen mit je über 2 %
  Textanteil; die Themes definieren 11 Textstile.
- *Profis:* Vortragsdecks 4 bis 6 Größen (Apple 4 tragende, Evans 6), Lesedecks 5 bis 7. Kleinster Text im
  Vortragsdeck 13,5 pt (Evans 2018), bei uns 10 pt.
- *Lint:* ja. Regel `type-scale`: Warnung bei mehr als 7 Größen im Deck (auf 0,5 pt gerundet, Fußnoten
  ausgenommen). Die vorhandene Regel `min-font-size` bekommt je Deck-Art einen eigenen Wert (siehe `spec-slides.md`).

**V9 – Mode-Palette: Creme, Serife, Terrakotta oder Petrol**

- *Warum KI:* Copilot, Claude Design und Gamma zeigen 2026 in den vorliegenden Bildern genau das (drei Bilder,
  siehe Einschränkung unter „Befundlage“). `editorial` und `terra` sehen ihnen sehr ähnlich.
- *Profis:* Markenfarbe statt Modefarbe; Text oft in der dunklen Markenfarbe statt Schwarz (Novo `#00008F`, Siemens
  `#500978`). Hintergrund Weiß, Schwarz oder eine kräftige Fläche.
- *Lint:* nein, das ist eine Theme-Entscheidung des Nutzers (`plan.md`, Punkt 9).

**V10 – Alle Folien am selben Platz gebaut**

- *Warum KI:* Label, Titel und Inhalt sitzen immer links oben auf derselben Linie.
- *Profis:* fester Rahmen, aber wechselnde Komposition: vollflächiges Bild, zentrierte Zeile, Diagramm über die ganze
  Breite, Farbfläche als Trenner. Bei Evans wechselt auf 106 Seiten der Grund zwischen Grau, Orange und Weiß.
- *Lint:* ja. Regel `layout-monotony`: Jede Folie bekommt eine Signatur (Titelposition, Zahl der Spalten, Bildanteil
  in Stufen, Hintergrundrolle). Warnung ab der vierten Folie in Folge mit derselben Signatur oder wenn mehr als 50 %
  aller Folien dieselbe Signatur haben (Grenzen je Modus: `spec-slides.md`, Abschnitt 10).

### Textlich

**T1 – Titel als Thema oder Slogan**

- *Warum KI:* „Stage times, before and after“, „What ships today“. Das Thema steht da, die Aussage fehlt.
- *Profis:* Aussage-Titel (Action Title). OECD: „Real wages are growing, but have not yet caught up with inflation in
  half of countries“. Median 9 bis 12 Wörter in Lesedecks, 5 bis 6 in Vortragsdecks, dort oft als Frage oder Behauptung.
- *Lint:* teilweise. Regel `title-claim`: Warnung für Inhaltsfolien, deren Titel im Modus `present` weniger als 3 Wörter
  hat, im Modus `read` weniger als 6 Wörter oder kein Verb (`spec-slides.md`, Abschnitt 10). Im Modus `present`
  gibt ein Titel ohne Verb und ohne Fragezeichen zusätzlich einen Hinweis; so fallen „What ships today“ nicht,
  „Stage times, before and after“ aber schon auf. Ob ein Titel eine Aussage ist, kann der Lint nicht sicher
  entscheiden; das bleibt Aufgabe des Agenten und der Abnahme. Die Verb-Prüfung braucht eine Wortliste je Sprache und bleibt eine Heuristik; deshalb nur Warnung.

**T2 – Zahlwort-Titel und Gegensatz-Slogans**

- *Warum KI:* „Three rules for removing things“, „Four decisions that shape the library“, „Five phases“ (8 von 45 Titeln
  enthalten ein Zahlwort). Dazu das Muster „X, Y“: „Faster deploys, quieter nights“, „Less surface, more use“, „Four releases,
  one direction“.
- *Profis:* Der Titel nennt das Ergebnis, die Zahl steht im Inhalt.
- *Lint:* ja. Regel `title-pattern`: Titel beginnt mit einem Zahlwort (two … twelve, zwei … zwölf) gefolgt von einem
  Substantiv, oder besteht aus zwei Teilen gleicher Bauart um ein Komma. Hinweis ab dem zweiten Treffer pro Deck.

**T3 – Dreierreihen und Stakkato**

- *Warum KI:* „Questions, objections, things we should not remove?“, „Open a deck. Change one thing. Diff the file.“
- *Profis:* schreiben, was sie meinen, auch wenn es zwei oder fünf Punkte sind.
- *Lint:* ja, als Erweiterung von `stock-phrases`: drei Sätze mit je höchstens vier Wörtern hintereinander, oder
  drei kommagetrennte Glieder als Titel. Hinweis.

**T4 – Schlussfolie „Questions?“ oder „Thank you“**

- *Warum KI:* Standardabschluss jedes Generators. Drei unserer vier Decks enden so.
- *Profis:* Die letzte Folie wiederholt die Aussage oder nennt den nächsten Schritt (Europäische Kommission:
  „Downside risks prevail“ mit vier Punkten). „Thank you“ kommt vor (Evans, Microsoft), dann mit Kontakt und sonst nichts.
- *Lint:* ja. Regel `closing-cliche`: letzte Folie, Titel passt auf `^(questions|thank you|thanks|fragen|danke|vielen dank)\b`.
  Hinweis mit dem Vorschlag, Kernaussage oder nächsten Schritt zu nennen.

**T5 – Gedankenstrich-Sätze und Floskeln**

- *Warum KI:* Copilot-Titel „AI is in the planning room—but it is not yet classroom-ready.“ Dazu die bekannten
  Wörter (seamless, leverage, unlock, revolutionize; nahtlos, ganzheitlich, maßgeschneidert).
- *Lint:* vorhanden (`stock-phrases`). Ergänzen: Gedankenstrich ohne Leerzeichen in Titeln; deutsche Liste.

**T6 – Keine Quelle, keine Einheit, kein Datum**

- *Warum KI:* Zahlen stehen ohne Herkunft da.
- *Profis:* BOND, McKinsey, OECD, State of AI: jede Datenfolie hat eine Quellenzeile in 6,5 bis 10 pt und bei
  Diagrammen eine Einheitenzeile.
- *Lint:* ja. Regel `missing-source`: Folie mit Diagramm, Tabelle oder Kennzahlen-Reihe ohne Textfeld, das mit
  „Source“, „Quelle“, „Sources“ oder „Note“ beginnt. Warnung. Unsere `kpi`-Folie in `editorial` hat eine Quellenzeile; das ist richtig so.

### Strukturell

**S1 – Alle Folien auf dem Layout „Blank“**

- *Warum KI (und warum es stört):* Alle 45 Demo-Folien hängen am Layout „Blank“; Titel sind freie Textfelder. In
  PowerPoint bleibt dadurch die Gliederungsansicht leer, die Folien haben für Screenreader keinen Titel, und der
  Wechsel des Layouts oder des Designs ändert nichts.
- *Profis:* Alle untersuchten Microsoft-Decks nutzen benannte Layouts mit Platzhaltern: 6 von 6, 5 von 5, 17 von 27,
  8 von 8. Die 17 Microsoft-Vorlagen bringen im Median 13 Layouts mit.
- *Lint:* ja. Regel `title-placeholder`: Folie ohne `p:ph type="title"` oder `ctrTitle`. Warnung; für fremde Decks Hinweis.

**S2 – Das Baukasten-Deck**

- *Warum KI:* Titel, Kennzahlen, Aussage, Zeitstrahl, Zitat, Bild-Text, Schluss: Die Reihenfolge wechselt, das
  Repertoire nicht. Drei von vier Demo-Decks enthalten Zeitstrahl und Zitat, alle vier die Kennzahlen.
- *Profis:* Die Folie folgt dem Inhalt. Das OECD-Deck besteht fast nur aus Diagrammfolien, getrennt durch
  einzeilige Kapitelfolien. Evans zeigt auf 106 Seiten fast immer Titel plus ein Objekt.
- *Lint:* ja. Regel `archetype-bingo`: Hinweis, wenn ein Deck unter 15 Folien mindestens vier der fünf Typen
  Kennzahlen-Reihe, Zeitstrahl, Zitat, Bild-neben-Text, Schlussfloskel enthält.

**S3 – Kein roter Faden in den Titeln**

- *Warum KI:* Die Titel hintereinander gelesen ergeben keine Argumentation.
- *Profis:* Die Titelfolge ist die Zusammenfassung (Evans, OECD, McKinsey). Lange Decks haben Kapitel und eine Navigation.
- *Lint:* nein. Hilfe für den Agenten: `kontor inspect --titles` gibt nur die Titelfolge aus (`plan.md`, Punkt 5).

**S4 – Beleg-Armut**

- *Warum KI:* Text und Formen statt Daten und Bilder. 6 von 45 Demo-Folien tragen Diagramm oder Tabelle.
- *Profis:* Vier Lesedecks zeigen auf 80 bis 93 % der Stichprobenseiten einen Beleg (State of AI 28 von 30, NASA 26
  von 28, Siemens 18 von 21, McKinsey 24 von 30). Das Maß zählt Fotos, Screenshots und gerasterte Diagramme;
  flächige Vektordiagramme unterschätzt es, der wahre Anteil liegt also eher höher.
- *Lint:* ja. Regel `evidence-ratio`: Anteil der Inhaltsfolien mit Bild (das `placeholder-image` besteht), Diagramm
  oder Tabelle. Warnung unter 30 % bei Lesedecks und unter 20 % bei Vortragsdecks.

### Animation

**A1 – Alles blendet ein**

- *Befund:* 64 von 68 Effekten in den vier Decks sind `fade` (Preset 10): `demo-editorial` 16 von 17,
  `demo-midnight` 18 von 19, `demo-swiss` 21 von 23, `demo-terra` 9 von 9. Die übrigen 4 sind `wipe`.
- *Profis:* Einblenden ist auch dort der häufigste Effekt, aber gekoppelt mit einem kurzen Bewegungspfad
  (Microsoft: 46 Pfade auf 46 Einblendungen) und ergänzt durch `wipe` für Linien und Pfeile.
- *Lint:* ja. Regel `anim-uniform`: Warnung, wenn über 80 % der Effekte denselben Typ ohne Bewegung haben und das
  Deck mehr als 8 Effekte hat.

**A2 – Kein Abbremsen**

- *Befund:* kein einziges `accel` oder `decel` in den vier Dateien; `anim.add` kennt die Attribute nicht.
- *Profis:* `decel="100000"` auf jedem Bewegungspfad der Microsoft-Decks (47, 103, 23 und 61 Fälle).
- *Lint:* ja. Regel `anim-easing`: Hinweis, wenn Bewegungseffekte (`fly`, Pfad, `zoom`) ohne `decel` vorkommen.

**A3 – Klick für jeden Schritt**

- *Befund:* 30 von 68 Effekten (44 %) warten auf einen Klick: `demo-editorial` 8 von 17, `demo-midnight` 9 von 19,
  `demo-swiss` 11 von 23, `demo-terra` 2 von 9.
- *Profis:* Microsoft 2 von 96, 3 von 221, 10 von 138. Klicks gibt es dort, wo der Redner eine Pause braucht.
  Laien klicken (67 % in der Gegenprobe).
- *Lint:* ja. Regel `anim-clicks`: Warnung bei mehr als 2 Klicks pro Folie (Rezept `diagram-steps`: bis 4) oder im
  Schnitt mehr als 1,5 pro animierter Folie. Dieselben Grenzen stehen in `motion.md` und `spec-slides.md`.

**A4 – Keine Staffelung, zufällige Dauern**

- *Befund:* Verzögerung überall 0; Dauern 400, 450, 500, 600 und 700 ms ohne erkennbares System.
- *Profis:* zwei Dauern (500 und 600–700 ms), Staffelung in Schritten von 100 oder 200 ms.
- *Lint:* ja. Regel `anim-timing`: Hinweis bei mehr als 3 verschiedenen Dauern im Deck oder bei Dauern über 1000 ms
  für Auftritte.

**A5 – Morph als Kunststück**

- *Befund:* je ein Morph pro Deck (Übergang auf `editorial` 10, `midnight` 5, `swiss` 7, `terra` 8). In
  `demo-swiss` zeigt Folie 6 den Startzustand eines Diagramms mit vier Balken bei 2 % (Shapes `!!kt:bar1` …). Als PDF, im Ausdruck und in LibreOffice ist das eine fast leere Folie.
- *Profis:* Morph hält den Rahmen ruhig; im Median bewegen sich 2 von 6–7 gemeinsamen Shapes. Jede Folie ist für
  sich lesbar.
- *Lint:* ja. Regel `morph-start-state`: Folie vor einem Morph, deren Inhalt die Dichte-Untergrenze unterschreitet
  oder deren Diagrammwerte alle unter 5 % des Achsenmaximums liegen. Warnung „Startzustand ist allein nicht lesbar“.

**A6 – Effekte aus der Trickkiste**

- *Befund:* bei uns nicht vorhanden, aber `anim.add` bietet `spin`, `pulse` und `zoom` an.
- *Profis:* kein Hüpfen, Drehen oder Zoomen in den Microsoft-Decks. In der Gegenprobe der Laien steht „Box“ auf Platz 3.
- *Lint:* ja. Regel `anim-gimmick`: Hinweis bei `spin`, `bounce`, `pulse` mit Wiederholung und bei Übergängen außer
  `fade`, `morph`, `push`, `wipe` und `cut`.

**A7 – Gemischte Übergänge**

- *Befund:* `demo-editorial` nutzt vier Arten (`fade` 8, `push` 1, `wipe` 1, `morph` 1), `demo-swiss` ebenfalls
  (`push` 5, `fade` 4, `wipe` 1, `morph` 1). `midnight` und `terra` bleiben bei `fade` plus einem Morph.
- *Profis:* Belegt nur für Microsoft-Decks: fast nur `fade` plus Morph. Agent 365: 31 Morph, 3 `fade`. Copilot
  Ignite: 43 Morph, 5 `fade`. Azure AI Studio: 36 `fade`. Teams: 39 `fade`, 1 Morph. Einzige Ausnahme: 2 `push` auf
  34 Folien im Deck „Generative AI for .NET“.
- *Lint:* ja. Regel `transition-mix`: Warnung bei mehr als einer Übergangsart neben `morph` und `cut`.

## Die Demo-Decks, Folie für Folie

Kennungen wie oben. „–“ heißt: kein Befund. Für alle 45 Folien gilt zusätzlich **S1** (Layout „Blank“, kein
Titel-Platzhalter); das steht nicht in jeder Zeile.

### demo-editorial (12 Folien)

| Folie | Inhalt | Befunde |
|---|---|---|
| 1 | Titel „The Quiet Interface“ | V1 (Label), V6 (zwei Haarlinien), V9 |
| 2 | Aussage „… easier to trust.“ | V1 („THESIS“), V2, V6 |
| 3 | drei Kennzahlen | V1 („OUTCOME“), V3, V6, T1 („Less surface, more use“), T2. Gut: Quellenzeile vorhanden |
| 4 | Text links, Bild rechts | V1 („BEFORE“), V4 (Verlauf statt Bild), V6 (Linie läuft durch das Bild) |
| 5 | drei Regeln | V1 („METHOD“), V6, T2 („Three rules …“), A3 (Klick je Absatz) |
| 6 | Kapitel „02“ | V6 (kurze Linie). Sonst in Ordnung; große Kapitelziffern nutzen auch Duarte und Microsoft |
| 7 | Zeitstrahl, vier Punkte | V1 („TIMELINE“ über einem Zeitstrahl), T2 („Four releases, one direction“), A3 (drei Klicks) |
| 8 | Zitat | Anführungszeichen als Zierde, V6. Zitat ohne Bezug zu einer Zahl oder Quelle |
| 9 | große Zahl „41“ | V3, V6. Wiederholt die Zahl von Folie 3 |
| 10 | Zahl klein plus Tabelle | – (echte Tabelle, Morph mit Sinn: Zahl wandert in die Ecke) |
| 11 | vollflächiges „Bild“ | V4, V1 („2027“) |
| 12 | Schluss | V1 („THANK YOU“), T3, T4 |

Animation: A1 (16 von 17 `fade`), A2, A3 (8 Klicks), A4, A7 (Übergänge `fade` 8, `push` 1, `wipe` 1, Morph 1).

### demo-midnight (12 Folien)

| Folie | Inhalt | Befunde |
|---|---|---|
| 1 | Titel auf Verlauf | V4, V1, T2 („Faster deploys, quieter nights“) |
| 2 | drei Kennzahlen in Karten | V1 („HEADLINE NUMBERS“), V3, V7, T1 („The quarter in three figures“). Gut: Messhinweis unten |
| 3 | Aussage | V1 („WHY“), V2 |
| 4 | Prozess, vier Kästen, einer hervorgehoben | V1 („PIPELINE“), T1 („Where the time went: build“) |
| 5 | wie 4, nächster Kasten | V1. Morph mit Sinn: der Fokus wandert |
| 6 | Vergleich, zwei Karten | V1 („DECISION“), V7 |
| 7 | Zeitstrahl, vier Punkte | V1 („ROLLOUT“), T2 („Twelve weeks …“), A3 |
| 8 | Tabelle | V1 („DETAIL“), T1 („Stage times, before and after“). Gut: echte Tabelle |
| 9 | Zitat | Anführungszeichen als Zierde |
| 10 | drei nächste Schritte | V1 („Q4“), V6 (senkrechte Linie), A3 |
| 11 | Text links, Bild rechts | V4, V1 („ASK“), T2 („Two engineers for one more quarter“) |
| 12 | „Questions?“ | T4 |

Animation: A1 (18 von 19 `fade`), A2, A3 (9 Klicks), A4. Dazu V8: mindestens 10 Größen zwischen 12,5 und 50 pt.

### demo-swiss (12 Folien)

| Folie | Inhalt | Befunde |
|---|---|---|
| 1 | Titel mit roter Fläche | V1, V6 (Balken) |
| 2 | Aussage | V1 („PROBLEM“), V2 (ganzer Schlusssatz rot) |
| 3 | vier Punkte plus Randspalte | zwei Labels auf einer Folie (V1), T2 („Four decisions …“) |
| 4 | zwei Spalten | V1 („HOW IT WORKS“), V6 |
| 5 | Kapitel „02“ auf Rot | – |
| 6 | Diagramm im Startzustand | V1 (Label am Diagramm), A5: vier Balken bei 2 %, Folie wirkt leer; Titel zu klein für die Fläche |
| 7 | Diagramm im Endzustand | T1 (Titel nennt die Messgröße, nicht das Ergebnis „96 %“) |
| 8 | natives Diagramm | Gut: Titel ist eine Aussage. Legende und Achsentext unter 10 pt |
| 9 | vier Kennzahlen | V1, V3, V6, T1 („What ships today“) |
| 10 | Bild links, Text rechts | V4, V1 („CRAFT“). Der Text behauptet „Pictures are cropped, never stretched“ neben einem Verlauf |
| 11 | Zeitstrahl, fünf Punkte | V1 („ROADMAP“), T2 („Five phases“), fünf weitere Labels („PHASE 1“ …) |
| 12 | Schluss | V1 („NEXT“), T3 |

Animation: A1 (21 von 23 `fade`, 2 `wipe`), A2, A3 (11 Klicks), A4, A5 (Folie 6), A7 (Übergänge `push` 5, `fade` 4,
`wipe` 1, Morph 1).

### demo-terra (9 Folien)

| Folie | Inhalt | Befunde |
|---|---|---|
| 1 | Titel, zentriert | V1, V9 |
| 2 | drei Kennzahlen in Karten | V1 („HARVEST“), V3, V7 |
| 3 | Ringdiagramm | Gut: echtes Diagramm. Beschriftung im Diagramm unter 10 pt, Legende winzig |
| 4 | Bild links, Text rechts | V4, V1 („THE MEADOW“) |
| 5 | Zitat | Anführungszeichen als Zierde |
| 6 | zwei Karten | V1 („WINTER PLAN“), V7, T2 („Two jobs before the frost“) |
| 7 | Text links, Bild rechts | V4 |
| 8 | vollflächiges „Bild“ mit Frage | V4 |
| 9 | „Thank you …“ | T4 |

Animation: A1 (9 von 9 `fade`), A2, A4; nur 2 Klicks. Übergänge einheitlich `fade` (7) plus ein Morph.

### Summen

| Merkmal | Anzahl (Folien von 45, sonst wie angegeben) |
|---|---|
| V1 Label über dem Titel (Shape-Name endet auf `.kicker`) | 31: `editorial` 8, `midnight` 10, `swiss` 9, `terra` 4 |
| V4 Platzhalterbild | 8 (von 8 Bildfolien) |
| V3 Kennzahlen groß | 5, in 4 von 4 Decks |
| V2 Titelhälfte gefärbt | 3, in 3 von 4 Decks |
| Zeitstrahl | 3, in 3 von 4 Decks |
| Zitat | 3, in 3 von 4 Decks |
| T2 Zahlwort- oder Gegensatz-Titel | 9 |
| T4 Schlussfloskel | 3 von 4 Decks |
| S1 Layout „Blank“ (`slideLayout1`, kein `p:ph`) | 45 |
| A1 Effekte `fade` | 64 von 68 Effekten |
| A2 Effekte mit `accel` oder `decel` | 0 von 68 |
| A3 Effekte per Klick | 30 von 68 |
| A7 Decks mit mehr als einer Übergangsart neben Morph | 2 von 4 |
| Diagramm oder Tabelle (gut) | 6 |
| echtes Bild (gut) | 0 |

## Was bleibt, weil es bei Profis genauso vorkommt

- Große Kapitelziffer auf Trennfolien (Duarte, Microsoft-Vorlage „Annual Review“).
- Viel freie Fläche auf Vortragsfolien (Apple 90 % leer, Evans 71 %). Leer ist nicht das Problem, leer ohne Inhalt ist es.
- Ein einzelner Akzent im Titel, wenn er das Ergebnis trifft und selten bleibt.
- Dunkle Decks mit einer Leuchtfarbe (NVIDIA, Azure). `midnight` braucht dafür echte Screenshots statt Karten.
- Morph für Fokuswechsel (Folien 4 und 5 in `midnight`, 9 und 10 in `editorial`).
