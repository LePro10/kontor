# Morph-Techniken, zweite Recherche (2026-11-21)

**Achtung, ungeprüft:** Diese Liste stammt nur aus Suchergebnissen, Titeln und Beschreibungen. Kein Video wurde
angesehen, kein Schritt ist nachgebaut. Vor einer Umsetzung die Quelle ansehen. Die erste Recherche
(`research-morph-youtube.md`, T1–T16) bleibt die Grundlage der Engine; hier stehen nur Techniken, die dort fehlen.

## Kandidaten für neue Szenenarten in `deck.morphStory`

| Nr. | Technik | Was man sieht | Bau zwischen Folie A und B | Quelle (nicht angesehen) |
|---|---|---|---|---|
| 1 | Akkordeon | Mehrere Leisten; die aktive klappt auf, die anderen werden schmal | Gleiche Namen; nur Höhe und Position ändern sich | youtube.com/watch?v=kSDEvoHZPts, youtube.com/watch?v=J9lDOEEqah4 |
| 2 | Navigationsleiste | Feste Leiste am Rand; die Markierung wandert zum aktiven Punkt | Leiste gleich, Markierung verschiebt sich; Menüpunkte mit Folien-Link | youtube.com/watch?v=F_TKEAToy1E, youtube.com/watch?v=igU6q77kvj0 |
| 3 | Ziffern-Zähler | Eine Zahl rollt auf die nächste | Ziffernspalte als Text; ein Rechteck in Folienfarbe dient als Fenster; Spalte rückt je Folie eine Zeile weiter (Fenster-Lösung ist Annahme) | youtube.com/watch?v=On_4FrqxibQ, youtube.com/watch?v=XSbwlEiOWSg |
| 4 | Endlos-Karussell | Karten laufen im Kreis bis zum Ausgangszustand | Je Folie eine Verschiebung; letzte Folie gleicht der ersten. Bekannte Grenze: kleine Pause beim Wiederholen | learn.microsoft.com/en-us/answers/questions/5240002 |
| 5 | Karten-Flip (2D) | Karte dreht sich und zeigt die Rückseite | Zwischenfolie mit schmaler Breite, danach Rückseite (Annahme) | youtube.com/watch?v=RqNlOD3-qjA |
| 6 | Wanderndes Spotlight | Heller Ausschnitt zieht über die Folie, der Rest ist abgedunkelt | Abdeckebene mit Loch, teiltransparent; das Loch wandert | youtube.com/watch?v=xjCDFOtatvI, youtube.com/watch?v=VxZlH0t5ofA |
| 7 | Kurvenform | Organische Form ändert ihre Kontur | Freiform mit gleicher Knotenzahl auf beiden Folien (Annahme) | indezine.com (Morph mit Kurvenformen) |

Schon abgedeckt und deshalb nur Variante: Foto-Reveal über doppelten Zuschnitt (T1, bei uns `zoom`/`focus`),
Zeiger-Drehung (T3).

## Reihenfolge nach Wirkung pro Aufwand

1. **Akkordeon:** nur Rechtecke, Bilder und Text; passt genau zum Zustandsmodell der Engine.
2. **Ziffern-Zähler:** nur Text und ein Fenster; gut für `spotlight` mit großer Zahl.
3. **Navigationsleiste:** braucht Folien-Links an Formen (hat Kontor noch nicht als Op).
4. **Wanderndes Spotlight:** braucht eine Form mit Loch (Formen kombinieren, hat Kontor noch nicht).
5. **Karten-Flip (2D)** und **Endlos-Karussell:** machbar, aber mit bekannten Schwächen.

## Offen

- Kanäle, Dauer und Schritte sind nicht überprüft.
- Morph bewegt nur Formen mit gleichem Namen auf beiden Folien; alles andere blendet über. Das gilt für jede Technik oben.
