# Morph: was PowerPoint interpoliert (Recherche 2026-11-21)

Kennzeichnung: **Quelle** = in einer Quelle belegt, **vermutet** = nicht belegt.

## Was sich bewegt

- Position, Größe, Drehung, Spiegelung, Farbe und Formatierung, Text, Bilder, WordArt, Tabellen (**Quelle**: MS Tips, MS Training).
- Bild-Zuschnitt (`a:srcRect`): Morph animiert ihn. Damit funktionieren Zoom und Schwenk im Bild (**Quelle**: MS, pptcrafter).
- 3D-Drehung (`a:scene3d`) zwischen zwei Zuständen (**Quelle**: MS Tips).
- Bild-Transparenz (**Quelle**, aber nur ein Blog).
- Diagramme werden überblendet, nicht gemorpht (**Quelle**).
- Freiformen nur bei gleicher Punktzahl und Umlaufrichtung, nicht mit mehr als einem Loch (**Quelle**).
- Verläufe, Leuchten, Schatten, weiche Kanten, Ecken-Radius, Bogenwinkel: **vermutet**, nicht belegt.

## Zuordnung

- Gleicher Name mit `!!` auf zwei aufeinanderfolgenden Folien erzwingt das Paar. Ein `!!`-Objekt wird nie mit einem Objekt ohne `!!` gepaart. Namen müssen pro Folie eindeutig sein (**Quelle**).
- Ohne `!!` paart PowerPoint nach Name und Typ (**Quelle**).
- Verschiedene Formtypen morphen ineinander (Kreis → Quadrat), ebenso ein Bild in ein anderes Bild (**Quelle**).
- Ändert sich der Text im selben Textfeld, morpht der Text mit (`option="byWord"` bzw. `option="byChar"` im Element `p159:morph`).
- Gruppen: laut Blogs unzuverlässig (**vermutet**). Kontor nutzt deshalb keine Gruppen in Morph-Paaren.

## Plattformen

- Windows M365 und PowerPoint 2019/2021; Mac M365 ab 15.19; Web nur mit Dateien in OneDrive for Business oder SharePoint; mobil nur Abspielen (**Quelle**: MS Training).
- Ältere Versionen zeigen den Fallback `p:fade`.
- Google Slides: nichts gefunden. Vermutlich gibt es dort nur den Fallback oder einen harten Schnitt.

## Fallstricke

1. Ohne `!!` entstehen bei doppelten oder mehrdeutigen Namen falsche Paare.
2. Gruppen und Diagramme morphen nicht sauber.
3. Freiformen brauchen dieselbe Punktzahl.
4. 3D-Modelle im Web laden laut einem Blog nur grau.
5. Der Fallback lässt sich nur auf dem Präsentationsrechner prüfen.

## Quellen

- https://support.microsoft.com/en-us/office/morph-transition-tips-and-tricks-bc7f48ff-f152-4ee8-9081-d3121788024f
- https://support.microsoft.com/en-us/powerpoint/training/use-the-morph-transition-in-powerpoint
- https://learn.microsoft.com/en-us/openspecs/office_standards/ms-pptx/68d26d78-f7f5-47ab-835d-4e6c82ff39f0
- https://pptcrafter.wordpress.com/2020/05/07/powerpoint-secrets-animation-with-crop-and-morph/
- https://www.brightcarbon.com/blog/powerpoints-new-morph-transition-a-beginners-guide/
