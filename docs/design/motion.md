# Animation: wie Profis sie einsetzen, und Rezepte für Kontor

Stand 2026-11-20. Belege: `corpus.md`, Einträge 17 bis 20 und die Gegenprobe. Slop-Merkmale A1 bis A7: `anti-slop.md`.

## Was gemessen ist und was nicht

| Aussage | Grundlage | Belastbarkeit |
|---|---|---|
| Auftritt = Einblenden plus kurzer Pfad mit Abbremsen | 4 Microsoft-Decks, 2 Autorengruppen, 562 Effekte | gemessen |
| Staffelung in Schritten von 100 ms, Gruppen bei 0 und 400 ms | 2 Decks (Azure AI Studio, .NET) | gemessen |
| Start ohne Klick (`withEffect`) | 4 Decks: 93 von 96, 216 von 221, 89 von 107, 121 von 138 | gemessen |
| Morph mit `option="byObject"`, 2000 ms | 2 Decks desselben Autors, 74 Folien | gemessen, aber eine Quelle. 2000 ms ist nach unserer Kenntnis der Standardwert von PowerPoint, also keine bewusste Wahl |
| Vorlagen enthalten keine Animation | 17 Microsoft-Vorlagen | gemessen |
| Laien: Hereinfliegen per Klick, 500 ms | 731 Dateien, 497 Effekte | gemessen |
| Empfohlene Dauern für Morph-Zoom, Diagramm-Aufbau, Vergleich | abgeleitet aus den Messwerten | Empfehlung |
| Verhalten in PowerPoint Web, Keynote, Google Slides | nicht geprüft (`docs/STATUS.md`: Spalte **app** leer) | offen |

Apple, Stripe und Linear veröffentlichen keine Präsentationsdateien. Das WWDC-PDF zeigt nur, dass dort Bewegung
als Folge von Einzelzuständen gebaut ist (281 Seiten für einen Vortrag).

## Grundsätze

1. **Die Folie stimmt auch ohne Animation.** Jede Form steht in der Datei an ihrem Endplatz. Wird die Animation
   ignoriert (PDF, Druck, LibreOffice, möglicherweise Google Slides), fehlt nichts. Deshalb enden alle Pfade bei
   `0 0` und kein Rezept versteckt Inhalt dauerhaft.
2. **Bewegung zeigt Reihenfolge oder Zusammenhang.** Zuerst die Frage, dann die Antwort. Zuerst die Achse, dann die
   Daten. Was gleichzeitig gilt, kommt gleichzeitig.
3. **Ein Auftritt, ein Tempo, ein Abbremsen.** Die Microsoft-Decks kommen mit einem Effektpaar und zwei Dauern aus.
4. **Wenige Klicks.** Ein Klick steht für eine Sprechpause des Redners. Alles andere startet mit der Folie oder mit
   dem vorigen Effekt.
5. **Lesedecks bleiben ohne Auftritts-Animation.** Die IR-Decks von Microsoft sind sogar reine Bilder. Für Decks, die
   verschickt werden, setzt Kontor höchstens Übergänge.

## Das Vorbild im Wortlaut

Aus „What's new in Microsoft Agent 365“, Folie 1 (gekürzt um die äußere Hülle). So sieht ein Auftritt aus:

```xml
<p:par>
  <p:cTn id="5" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="withEffect">
    <p:stCondLst><p:cond delay="100"/></p:stCondLst>
    <p:childTnLst>
      <p:set>…style.visibility = visible…</p:set>
      <p:animEffect transition="in" filter="fade">
        <p:cBhvr><p:cTn id="7" dur="200"/><p:tgtEl><p:spTgt spid="7"/></p:tgtEl></p:cBhvr>
      </p:animEffect>
    </p:childTnLst>
  </p:cTn>
</p:par>
<p:par>
  <p:cTn id="8" presetID="42" presetClass="path" presetSubtype="0" decel="100000" fill="hold" grpId="1" nodeType="withEffect">
    <p:stCondLst><p:cond delay="100"/></p:stCondLst>
    <p:childTnLst>
      <p:animMotion origin="layout" path="M -1.25E-6 0.03889 L -1.25E-6 -3.7037E-6 " pathEditMode="relative" rAng="0" ptsTypes="AA">
        <p:cBhvr>
          <p:cTn id="9" dur="500" fill="hold"/>
          <p:tgtEl><p:spTgt spid="7"/></p:tgtEl>
          <p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst>
        </p:cBhvr>
        <p:rCtr x="0" y="-1944"/>
      </p:animMotion>
    </p:childTnLst>
  </p:cTn>
</p:par>
```

So ist es zu lesen:

- Zwei Effekte auf dieselbe Form, beide `withEffect`, beide mit 100 ms Verzögerung. In `p:bldLst` stehen dafür zwei
  Einträge mit `grpId="0"` und `grpId="1"`.
- Der Pfad ist relativ zur Lage im Layout und in Bruchteilen der Folie angegeben: Start 3,889 % der Folienhöhe unter
  dem Platz, Ende am Platz. `decel="100000"` bremst über die ganze Dauer ab.
- `p:rCtr` trägt die halbe Strecke in Hunderttausendstel (0,03889 / 2 = 0,01944, also `-1944`).
- Die äußere Hülle startet die Kette mit `evt="onBegin"`, also beim Erscheinen der Folie.

Gemessene Varianten des Pfads:

| Pfad | Bedeutung | Häufigkeit |
|---|---|---|
| `M 0 0.03889 L 0 0` | steigt 3,9 % auf den Platz | 16 + 9 (Agent 365, Copilot) |
| `M 0 0 L 0 0.035` | sinkt um 3,5 % (Form ist höher gesetzt) | 27 + 45 + 46 + 19 (alle vier Decks) |
| `M -0.0303 0 L 0 0` | schiebt 3,0 % von links auf den Platz | 23 (Azure AI Studio) |
| `M 0 -0.0449 L 0 0` | sinkt 4,5 % auf den Platz | 5 |

Kontor erzeugt nur Formen, die bei `0 0` enden (Grundsatz 1).

## Tokens

Neue Theme-Sektion `motion`. Werte in Millisekunden bzw. Bruchteilen der Folie.

| Token | Wert | Herkunft |
|---|---|---|
| `duration.fade` | 500 | 254 von 282 `fade`-Effekten in den vier Decks haben 500 ms, 25 haben 200 ms, 3 haben 1000 ms |
| `duration.move` | 600 | Pfade 500 bis 700 ms |
| `duration.draw` | 700 | `wipe` für Linien 500 bis 1000 ms |
| `duration.morph` | 1500 | Empfehlung; gemessen 2000 ms (Standardwert) |
| `duration.transition` | 700 | `p14:dur="700"` auf 27 und 28 Folien, 16-mal in der Gegenprobe |
| `distance.rise` | 0,035 der Höhe | 3,5 bis 3,9 % gemessen |
| `distance.slide` | 0,03 der Breite | 3,0 % gemessen |
| `stagger.step` | 100 | Folie 11 Azure: 0 bis 600 ms in 100er-Schritten |
| `stagger.group` | 400 | Gruppen bei 0 und 400 ms |
| `stagger.max` | 600 | größte gemessene Verzögerung einer Reihe |
| `ease.decel` | 100000 | auf jedem gemessenen Pfad |
| `ease.accel` | 0 | bei Auftritten nie gesetzt |

Obergrenzen, die der Lint prüft (maßgebliche Tabelle: `spec-slides.md`, Abschnitt 10): höchstens 2 Klicks pro
Folie, im Rezept `diagram-steps` höchstens 4, im Schnitt höchstens 1,5 pro animierter Folie; kein Auftritt über
1000 ms; höchstens 3 verschiedene Dauern im Deck; eine Folie ist nach spätestens 1600 ms fertig aufgebaut (600 ms
Staffel plus 1000 ms); eine Übergangsart pro Deck neben Morph.

## Rezepte

Jedes Rezept ist ein Name für `anim.preset` (neue Operation, siehe `plan.md`). „Auftritt“ meint immer das Paar aus
`fade` und Pfad. Trigger „Folie“ heißt: erste Wirkung startet mit `onBegin`, ohne Klick.

### `enter` – Standardauftritt einer Folie

Zweck: Die Folie baut sich in Leserichtung auf, ohne dass der Redner etwas tut.

| Schritt | Ziel | Effekt | Dauer | Verzögerung | Abbremsen | Trigger |
|---|---|---|---|---|---|---|
| 1 | Titel | keiner (steht sofort) | – | – | – | – |
| 2 | Hauptobjekt (Bild, Diagramm, Textblock) | `fade` + Pfad `M 0 0.035 L 0 0` | 500 + 600 | 100 | 100 % | Folie |
| 3 | Nebenobjekte (Legende, Randnotiz) | `fade` | 500 | 400 | – | mit vorigem |

Der Titel bleibt stehen, damit der Übergang zwischen zwei Folien desselben Abschnitts ruhig wirkt.

### `stagger` – Reihe gleichrangiger Elemente

Zweck: drei bis sieben Spalten, Karten oder Icons erscheinen nacheinander von links nach rechts.

| Schritt | Ziel | Effekt | Dauer | Verzögerung | Abbremsen | Trigger |
|---|---|---|---|---|---|---|
| n | Element n (n ab 0) | `fade` + Pfad `M 0 0.035 L 0 0` | 500 + 600 | n × 100, höchstens 600 | 100 % | Folie, alle `withEffect` |

Bei mehr als 7 Elementen wird nicht gestaffelt: Alle erscheinen zusammen mit `enter`.

### `diagram-steps` – Prozess oder Schema Schritt für Schritt

Zweck: Der Redner erklärt einen Ablauf. Pro Schritt ein Klick, höchstens 4 Klicks; darüber wird auf mehrere Folien
verteilt (wie NVIDIA mit drei Folien gleichen Titels).

| Schritt | Ziel | Effekt | Dauer | Verzögerung | Abbremsen | Trigger |
|---|---|---|---|---|---|---|
| 0 | erster Knoten | `enter` | 500 + 600 | 100 | 100 % | Folie |
| k | Verbinder k | `wipe` in Flussrichtung | 500 | 0 | – | Klick |
| k | Knoten k | `fade` + Pfad `M -0.03 0 L 0 0` (bei senkrechtem Fluss `M 0 0.035 L 0 0`) | 500 + 600 | 200 | 100 % | mit vorigem |
| k | Beschriftung k | `fade` | 500 | 400 | – | mit vorigem |

### `focus` – Fokuswechsel

Zweck: Dieselbe Darstellung bleibt stehen, die Aufmerksamkeit wandert (Folien 4 und 5 in `demo-midnight`).

Bevorzugt als zwei Folien mit Morph:

| Teil | Wert |
|---|---|
| Folie B | Kopie von A; nur Füllung, Rahmen und Schriftfarbe der betroffenen Formen ändern sich, höchstens eine Form ändert die Größe um bis zu 8 % |
| Übergang auf B | `p159:morph option="byObject"`, `p14:dur="1000"`, Rückfall `p:fade` |
| Begleittext | neuer Text mit `fade` 500 ms, Verzögerung 400 ms, Trigger Folie |

Als Animation auf einer Folie nur dann, wenn Morph nicht gewünscht ist: Hervorhebung als eigene Form über dem Ziel,
`fade` 500 ms per Klick; die vorige Hervorhebung geht mit `fade` (Ausgang) 300 ms zeitgleich.

### `reveal` – Frage, dann Antwort

Zweck: Die Folie stellt eine Frage oder zeigt eine Lücke; die Auflösung kommt auf Klick.

| Schritt | Ziel | Effekt | Dauer | Verzögerung | Abbremsen | Trigger |
|---|---|---|---|---|---|---|
| 1 | Frage, Titel | keiner | – | – | – | – |
| 2 | Antwort (Zahl, Bild, Satz) | `fade` + Pfad `M 0 0.035 L 0 0` | 500 + 600 | 0 | 100 % | Klick |
| 3 | Einordnung, Quelle | `fade` | 500 | 400 | – | mit vorigem |

Genau ein Klick pro Folie.

### `compare` – Vergleich

Zweck: Zwei Seiten stehen gegeneinander; erst der Ausgangszustand, dann die Alternative.

| Schritt | Ziel | Effekt | Dauer | Verzögerung | Abbremsen | Trigger |
|---|---|---|---|---|---|---|
| 1 | linke Seite (alle Formen als eine Gruppe) | `fade` + Pfad `M -0.03 0 L 0 0` | 500 + 600 | 100 | 100 % | Folie |
| 2 | rechte Seite | `fade` + Pfad `M 0.03 0 L 0 0` | 500 + 600 | 0 | 100 % | Klick |
| 3 | Fazitzeile unter beiden | `fade` | 500 | 400 | – | mit vorigem |

Für Lesedecks entfällt der Klick: Schritt 2 startet mit 400 ms Verzögerung nach Schritt 1.

### `data-build` – Diagramm aufbauen

Zweck: erst das Gerüst, dann die Daten, dann die Aussage.

| Schritt | Ziel | Effekt | Dauer | Verzögerung | Abbremsen | Trigger |
|---|---|---|---|---|---|---|
| 1 | Titel, Einheitenzeile | keiner | – | – | – | – |
| 2 | Diagramm als Ganzes | `wipe` von links (Linien, Zeitreihen) oder von unten (Säulen) | 700 | 100 | – | Folie |
| 3 | Hervorhebung (Kommentarkasten, Pfeil, markierter Wert) | `fade` + Pfad `M 0 0.035 L 0 0` | 500 + 600 | 0 | 100 % | Klick |
| 4 | Quelle | steht sofort | – | – | – | – |

Der Aufbau Reihe für Reihe innerhalb eines nativen Diagramms (`p:bldGraphic` mit `p:bldSub` und `a:bldChart`)
ist **nicht** Teil dieses Rezepts: Dafür fehlt eine echte PowerPoint-Vorlage in `.tmp/research`. Bis sie vorliegt,
wird eine zweite Datenreihe über eine Folgefolie mit Morph oder `fade` gezeigt.

### `morph-zoom` – Kamerafahrt ins Detail

Zweck: vom Überblick (ganzes Schema, ganze Seite, ganzer Screenshot) zum Ausschnitt.

| Teil | Wert |
|---|---|
| Folie A | Überblick; das Objekt ist ein Bild oder eine Gruppe mit `kt:`-Namen |
| Folie B | dasselbe Objekt mit demselben Namen, vergrößert auf 180 bis 300 %, sodass der Ausschnitt die Folie füllt; Teile außerhalb der Folie bleiben erhalten (Bildbeschnitt über die Folienkante, nicht über `a:srcRect`) |
| Übergang auf B | `p159:morph option="byObject"`, `p14:dur="1500"`, Rückfall `p:fade` mit `p14:dur="700"` |
| Beschriftung auf B | `fade` 500 ms, Verzögerung 1000 ms, Trigger Folie (erscheint, wenn die Fahrt fast steht) |
| Rückweg | Folie C als Kopie von A, Morph 1000 ms |

Regeln: Morph-Paare benennt Kontor weiter mit `!!kt:…`, damit die Zuordnung sicher ist. Die Microsoft-Decks kommen
ohne `!!` aus, weil PowerPoint dort gleichnamige Formen selbst paart. Folie A muss für sich lesbar sein (Lint
`morph-start-state`).

### `morph-stage` – Szene mit Auftritten (Showcase-Stil)

Herkunft: virale Morph-Folien (Recherche: `research-morph-youtube.md`, `research-morph-tech.md`).
Das Vorbild ist `examples/build-morph-deck.ts`.

| Schritt | Op |
| --- | --- |
| Folie A fertig bauen. Was auf B neu erscheint, schon auf A anlegen und parken | `shape.add* { id, morphKey }`, danach `shape.update { park: "right" }` |
| B als Morph-Kopie anlegen | `slide.duplicate { morph: true, morphDuration: 1200–1600 }` |
| Auf B: hereinholen, wegparken, umfärben, drehen (unter 180°) | `shape.update { x, y, w, h, rotation, fill }` bzw. `{ park }` |
| Bildausschnitt fahren (Kamera im Rahmen) | `shape.update { zoom: 1–4, focus: { x, y } }` |
| Bild ein- oder ausblenden | `shape.update { opacity }` |
| Text ersetzen; die Box bleibt, ihr Inhalt morpht mit | `shape.setText` |

Regeln:
- Partner tragen auf jeder Folie dieselbe `id`. Der Name ist dann `!!kt:<id>`.
- Die Reihenfolge der Ebenen bleibt gleich.
- Keine Gruppen und keine Diagramme in Morph-Paaren: Gruppen sind unzuverlässig, Diagramme blenden nur über.
- Jede Folie muss als Standbild lesbar sein. Druck, PDF und LibreOffice zeigen nur die Standbilder.
- Geparkte Formen akzeptiert der Lint `off-slide`, wenn die Nachbarfolie sie zeigt.
- Strukturcheck: `python3 -I tools/validate/morph-pairs.py <deck>`.

Effekte aus dem Katalog:
- **Farbband:** ein Rechteck, das sich dreht und die Farbe wechselt.
- **Karussell:** Objekte, die geparkt warten und dann herein- oder hinausfliegen.
- **Leinwand-Scroll:** eine hohe Fläche, die nach oben fährt.
- **Parallax:** Vordergrund-Ebenen bewegen sich weiter als der Hintergrund.
- **Fokusrahmen:** ein Rahmen, der zum aktiven Element wandert.
- **Balken wächst:** Startwert real, nicht 0, damit der Startzustand lesbar bleibt.

### `deck.morphStory` – dieselbe Bühne für jedes Thema

Die Op baut das Rezept `morph-stage` aus einer Beschreibung, statt aus Koordinaten. Das Schema steht in
`packages/pptx/src/morph/schema.ts`, Beispiele in `examples/build-morph-story.ts`.

- **Items (2 bis 6):** die wiederkehrenden Objekte der Geschichte. Jedes hat `id`, `label`, auf Wunsch `text`, `value`,
  `image`. Ohne Bild zeichnet die Engine eine farbige Form.
- **Szenen:** `cover`, `lineup`, `spotlight`, `bars`, `cards`, `statement`, `closing`. Jede Szene ist ein Zustand der
  Bühne; zwischen den Szenen läuft Morph.
- **Look:** `bold` (kräftiges Farbband, schwere Titel), `minimal` (eine ruhige Form, viel Weißraum), `cinematic`
  (dunkle Bühne, große Bilder).
- **Theme:** Farben und Schriften kommen aus dem Deck-Theme. Dieselbe Story läuft in jedem Theme.

Regeln für den Inhalt:
- `bars` braucht `value` an den Items und eine `source`. Die Quelle steht auf der Folie.
- Titel sind Aussagen, keine Etiketten.
- Fakten vor dem Bauen gegen die Quelle prüfen. Die Engine prüft keine Inhalte.

## Übergänge

| Fall | Übergang | Dauer |
|---|---|---|
| Standard zwischen Inhaltsfolien | `p:fade` | 700 ms (`p14:dur="700"`) |
| Folie setzt die vorige fort (gleicher Titel, gleiches Objekt) | Morph `byObject` | 1000 bis 1500 ms |
| Kapitelwechsel | `p:fade` | 700 ms; kein eigener Effekt |
| Lesedeck | keiner oder `p:fade` | 700 ms |

`push`, `wipe` und `cut` bleiben verfügbar, aber kein Rezept setzt sie von sich aus. Pro Deck gilt eine Übergangsart neben Morph
(Regel `transition-mix`, Merkmal A7): `demo-editorial` und `demo-swiss` mischen heute `fade`, `push` und `wipe`.

## Animations-Slop (Kurzliste)

- alles `fade` ohne Bewegung und ohne Staffelung (A1, A4)
- Bewegung ohne Abbremsen (A2)
- Klick für jeden Stichpunkt (A3); die Gegenprobe zeigt, dass genau das den Laien ausmacht
- Hereinfliegen über die halbe Folie statt 3 bis 4 % Weg
- Dauern über 1 s für Auftritte, wechselnde Dauern ohne System
- Hüpfen, Drehen, Pulsieren, „Box“, „Blinds“ (A6); wechselnde Übergangsarten im selben Deck (A7)
- Morph mit unlesbarem Startzustand (A5)
- Animation in einem Deck, das verschickt und gelesen wird

## Was vor der Umsetzung zu klären ist

1. **Bewegungspfad schreiben:** `packages/pptx/src/anim.ts` erhält Pfade bisher nur, erzeugt aber keine. Die Vorlage
   oben reicht als Muster; in der Gegenprobe kommt `path:42` weitere 13-mal vor.
2. **`accel` und `decel`:** als Attribute am Effekt-`p:cTn` (Wertebereich 0 bis 100000).
3. **Zwei Effekte auf einer Form:** `p:bldLst` braucht je Effekt einen `p:bldP`-Eintrag mit eigener `grpId`.
4. **App-Abnahme durch den Nutzer:** Laufen `enter` und `stagger` in PowerPoint Web und Desktop? Was macht Google
   Slides beim Import mit dem Pfad? Fällt der Pfad weg, bleibt wegen Grundsatz 1 ein reines Einblenden.
5. **Diagramm-Aufbau je Reihe:** echte Vorlage aus PowerPoint besorgen, erst dann anbieten.
