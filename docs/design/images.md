# Bilder und Icons

Stand 2026-11-20. Belege für den Bildeinsatz: `corpus.md`. Slop-Merkmale V4 und V5: `anti-slop.md`.

## Ausgangslage

Die Demo-Decks enthalten kein einziges echtes Bild. `examples/png.ts` (`abstractImage`) erzeugt unscharfe
Farbverläufe; 8 von 45 Folien zeigen so einen Verlauf. Kontor kann Bilder einbetten und beschneiden
(`shape.addImage` mit `fit` und `focus`), hat aber keine Quelle für Bilder, keine Bildbearbeitung und keine Icons.

## Wie Profis Bilder einsetzen

Beobachtet im Korpus, nach Häufigkeit:

1. **Bild als Beleg.** Produkt-Screenshot im Fensterrahmen (Microsoft, auf fast jeder Inhaltsfolie), Ausrisse echter
   Artikel (Evans 2026), Produktaufnahme (NVIDIA), Diagramm aus einer Studie (State of AI). Das ist die häufigste
   Bildart in Lesedecks.
2. **Vollflächiges Foto mit Text** auf Titel, Kapitel und Schluss (IPCC, Novo Nordisk, NASA, OECD, Accenture). Der
   Text steht im ruhigen, dunklen Teil des Bildes oder auf einer Farbfläche, die ins Bild ragt (Novo: blaues Feld
   unten links).
3. **Anschnitt.** Das Motiv läuft über die Folienkante: Screenshots bei Apple, das Porträt bei Duarte, die
   Makroaufnahme oben in der Microsoft-Vorlage „Scientific Discovery“.
4. **Bildreihe mit gleichem Ausschnitt.** Fünf Projekte als fünf gleich große Hochformate (Siemens), fünf Porträts
   mit gleicher Kopfgröße (Microsoft-Vorlage „Annual Review“).
5. **Bildspalte.** Ein Hochformat über die volle Höhe, 20 bis 25 % der Breite (Siemens), oder die halbe Folie (OECD-Titel).
6. **Einheitliche Bildsprache.** Accenture färbt 93 Seiten lang alle Fotos violett-magenta und nutzt durchgehend
   Bewegungsunschärfe. Die Microsoft-Vorlage hält alle Fotos in Salbei und Sand. Apple stellt alles auf Schwarz frei.

Zahlen aus dem Korpus:

| Deck-Art | Foto-Anteil der Fläche (Mittel) | Seiten mit Bild |
|---|---|---|
| Vortrag, reduziert (Evans, IPCC) | 3 bis 7 % | wenige; Diagramme tragen |
| Lesedeck Konzern (Novo, Siemens, NASA) | 22 bis 24 % | 77 bis 93 % |
| Magazin-Deck (Accenture) | 18 % | 73 % |
| Produkt-Deck (Microsoft) | – | 32 von 34 und 48 von 50 Folien |

Rangfolge der Bildarten für Kontor, beste zuerst:

1. Material des Nutzers: Screenshots, Produktfotos, Diagramme, Logos.
2. Dokumentarisches Foto mit konkretem Motiv (Ort, Gerät, Tätigkeit).
3. Textur oder Detailaufnahme, einheitlich eingefärbt, als Fläche hinter Text.
4. Icons als Katalog gleichrangiger Dinge.
5. Symbolfoto für einen abstrakten Begriff. Das ist Stockfoto-Slop und zu vermeiden.
6. KI-generiertes Bild. Nur für Texturen und nur gekennzeichnet (siehe unten).

Folgerung: Der wichtigste Bild-„Provider“ ist der Nutzer. Operationen und Archetypen müssen zuerst gut mit
gelieferten Dateien umgehen (Screenshot-Rahmen, Beschnitt, Bildreihe). Die Suche im Netz ist der Rückfall.

## Bildquellen

Die technischen Angaben stammen von den Dokumentationsseiten der Anbieter bzw. aus eigenen Testabrufen am
2026-11-20. Lizenz und Kosten stehen in der zweiten Tabelle; sie beruhen auf den Kurzfassungen der Anbieter,
nicht auf einer juristischen Prüfung der vollen Lizenztexte.

| Quelle | Schlüssel | Limits | Suche | Pflichten laut API-Doku | Eignung |
|---|---|---|---|---|---|
| **Unsplash** | ja, `Authorization: Client-ID …` | Demo 50 Anfragen/h, Produktion 1000/h; Bilddateien zählen nicht | `query`, `orientation` (landscape, portrait, squarish), `color` (11 Werte), `content_filter`, höchstens 30 pro Seite | Fotograf und Unsplash nennen; bei Verwendung `GET /photos/:id/download` auslösen; Bild-URLs der API direkt verwenden | beste Bildqualität; liefert `width`, `height`, `color`, `blur_hash`, `alt_description` |
| **Pexels** | ja, `Authorization: …` | 200/h und 20 000/Monat, auf Antrag kostenlos unbegrenzt | `query`, `orientation`, `size`, `color` (Name oder Hex), `locale` (auch `de-DE`), höchstens 80 pro Seite | gut sichtbarer Verweis auf Pexels; Fotograf nennen, wenn möglich | gute Qualität; liefert `avg_color`, `alt`, feste Zuschnitte |
| **Pixabay** | ja, Parameter `key` | 100 Anfragen/60 s; Ergebnisse 24 h zwischenspeichern | `q`, `image_type` (photo, illustration, vector), `orientation`, `category`, `colors`, `min_width`, `editors_choice`, 3 bis 200 pro Seite | Herkunft zeigen, wenn Suchergebnisse angezeigt werden; **kein** dauerhaftes Hotlinking, Bilder also herunterladen | mittlere Qualität, viel Symbolbild; volle Auflösung nur nach Freigabe, sonst höchstens 1280 px |
| **Openverse** | nein (anonym möglich) | anonym 20/min und 200/Tag (Antwort-Header `x-ratelimit-limit-anon_*`) | `q`, `license_type=commercial,modification`, `aspect_ratio`, `size`, `category=photograph` | je nach Lizenz; fertiger Text im Feld `attribution` | gemischte Qualität; Sammlung aus vielen Quellen; Lizenzfilter nötig |
| **Wikimedia Commons** | nein | Limit nicht recherchiert; aussagekräftiger User-Agent nötig | `action=query&generator=search&gsrnamespace=6`, Metadaten über `prop=imageinfo&iiprop=extmetadata` | meist CC BY-SA: Urheber, Lizenz und Link nennen (`Artist`, `LicenseShortName`, `LicenseUrl`, `AttributionRequired`) | stark bei Orten, Technik, Geschichte, Personen des öffentlichen Lebens; schwach bei Stimmungsbildern |
| **KI-Generator** | ja | je Anbieter | Prompt | je Anbieter | siehe unten; nur für Texturen |

### Lizenz und Kosten

Abgerufen am 2026-11-20: unsplash.com/license, pexels.com/license, pixabay.com/service/license-summary,
commons.wikimedia.org/wiki/Commons:Licensing und die Preisseiten von Google und OpenAI. Von Unsplash, Pexels und
Pixabay wurden nur die Kurzfassungen gelesen, nicht die verbindlichen Volltexte. Zu Openverse wurde keine
Lizenzseite abgerufen; die Zeile stützt sich auf die Felder der API-Antwort aus dem eigenen Testabruf. „Lizenz“ meint die Bilder, „Pflichten laut
API-Doku“ in der Tabelle oben meint die Nutzung der Schnittstelle. Beides gilt gleichzeitig: Die Unsplash-Lizenz
verlangt keine Nennung, die Unsplash-API-Richtlinie schon.

| Quelle | Lizenz der Bilder | Erlaubt | Verboten bzw. Grenzen | Kosten |
|---|---|---|---|---|
| **Unsplash** | eigene Unsplash-Lizenz (kein CC) | kommerziell und nicht kommerziell, ohne Erlaubnis; Nennung „nicht erforderlich“ | Verkauf ohne wesentliche Bearbeitung; Bilder sammeln, um einen ähnlichen Dienst nachzubauen. Unsplash+ hat eine eigene Lizenz und ist nicht gemeint. | API kostenlos (Demo 50/h, Produktion 1000/h nach Prüfung) |
| **Pexels** | eigene Pexels-Lizenz (kein CC) | kostenlos nutzen und verändern; Nennung „nicht erforderlich“ | erkennbare Personen nicht in schlechtem Licht; keine unveränderten Kopien verkaufen; keine Empfehlung durch abgebildete Personen oder Marken andeuten; nicht auf anderen Stock-Plattformen weitergeben | API kostenlos (200/h, 20 000/Monat) |
| **Pixabay** | eigene Pixabay Content License (kein CC) | kostenlos nutzen, verändern; ohne Nennung. Die Kurzfassung nennt kommerzielle Nutzung nicht ausdrücklich als erlaubt, sie schränkt sie nur für Inhalte mit Marken ein. | nicht unverändert verkaufen oder weitergeben; Inhalte mit Marken oder Logos nicht kommerziell für Waren und Dienste; nicht als eigene Marke nutzen; keine irreführende oder anstößige Nutzung, besonders bei erkennbaren Personen. Nur der Volltext ist verbindlich; er wurde nicht gelesen. | API kostenlos (100 Anfragen/60 s) |
| **Openverse** | je Bild verschieden (Creative-Commons-Lizenzen und Public Domain; Feld `license` je Treffer) | hängt vom Bild ab; mit `license_type=commercial,modification` bleiben nur Bilder, die kommerziell genutzt und verändert werden dürfen | CC BY verlangt Nennung, CC BY-SA zusätzlich Weitergabe unter gleicher Lizenz. Openverse reicht die Angabe der Ursprungsquelle weiter; ob es dafür haftet, wurde nicht nachgelesen. | kostenlos, ohne Schlüssel 20/min und 200/Tag |
| **Wikimedia Commons** | je Bild verschieden: CC BY-SA, CC BY, CC0 oder gemeinfrei. Laut Commons:Licensing werden Inhalte, die nur unter NC- oder ND-Lizenzen stehen, nicht angenommen. | kommerziell und verändert, sofern die Lizenzpflichten erfüllt sind | Nennung von Urheber, Lizenz und Link bei CC BY und CC BY-SA. Die Seite weist darauf hin, dass die Nutzung durch Rechte außerhalb des Urheberrechts beschränkt sein kann (etwa Marken); Commons prüft nur das Urheberrecht. | kostenlos |
| **KI-Generator: Google** | Bedingungen des Anbieters | – | – | laut Preisseite je Bild: `gemini-3.1-flash-lite-image` 0,0336 USD (1K); `gemini-3.1-flash-image` 0,067 USD (1K), 0,101 USD (2K); `gemini-3-pro-image` 0,134 USD (1K/2K), 0,24 USD (4K). Kein kostenloses Kontingent für Bildmodelle. |
| **KI-Generator: OpenAI** | Bedingungen des Anbieters | – | – | Abrechnung nach Tokens, kein Festpreis je Bild: Bildausgabe 30 USD je 1 Mio. Tokens (`gpt-image-2`), 8 USD (`gpt-image-1-mini`); Texteingabe 5 bzw. 2 USD. Die Kosten je Bild hängen von Größe und Qualität ab und stehen nur im Rechner des Anbieters. |

Was daraus folgt:

- **Alle drei Stock-Anbieter sind kostenlos.** Unsplash erlaubt kommerzielle Nutzung ausdrücklich, Pexels nennt
  Werbung und Marketing als erlaubte Beispiele, die Pixabay-Kurzfassung sagt dazu nichts Ausdrückliches. Reihenfolge
  der Provider deshalb: Unsplash, Pexels, dann Pixabay erst nach Lektüre des Volltexts. Die Kosten liegen nicht im
  Geld, sondern in den Pflichten: Schlüssel beantragen, Limits einhalten, Nennung nach API-Richtlinie.
- **Nennung immer mitschreiben**, auch wo die Lizenz sie nicht verlangt. Das erfüllt die API-Richtlinien von
  Unsplash und Pexels, kostet nichts und macht die Herkunft später prüfbar.
- **Erkennbare Personen und Marken sind das eigentliche Risiko.** Die Lizenzen räumen keine Persönlichkeits- und
  Markenrechte ein. Das stützt die Regel aus dem nächsten Abschnitt, Fotos mit Gesichtern in die Kamera
  abzuwerten.
- **Openverse und Commons brauchen den Lizenztyp je Bild.** `ImageCandidate` trägt deshalb Lizenzkürzel,
  Lizenz-URL und ein Feld, ob Nennung Pflicht ist. Die Abfrage nutzt `license_type=commercial,modification`; das
  lässt CC BY-SA durch. Bilder mit `SA` sind für Kundendecks heikel, weil die Weitergabepflicht auf das bearbeitete
  Bild wirkt. Festlegung: Der Provider sortiert Treffer mit `SA` nach dem Abruf aus, solange die Option
  `allowShareAlike` nicht gesetzt ist. Folge: Von Commons bleibt im Standard nur der kleinere Teil (CC BY, CC0,
  gemeinfrei) übrig. Wer Commons voll nutzen will, setzt die Option und bekommt die Nennung samt Lizenzhinweis auf
  der Bildnachweis-Folie.
- **KI-Bilder kosten etwa 3 bis 13 US-Cent je Bild** (Google, 1K bis 2K). Der Preis ist nicht der Grund für die
  Zurückhaltung, sondern die Anmutung.
- Nicht geprüft: die vollen Lizenztexte, die Bedingungen für automatisierte Massenabrufe und die Nutzungsrechte an
  KI-Bildern je Anbieter. Das gehört vor die Freigabe eines Providers.

Hinweise:

- **Unsplash und Einbetten:** Die API-Richtlinie verlangt, die gelieferten URLs direkt zu verwenden. Ein Deck braucht
  aber die Bilddatei. Kontor lädt deshalb das Bild von der gelieferten URL, löst den Download-Endpunkt aus und
  schreibt die Nennung in die Datei. Ob das der Richtlinie genügt, ist vor der Freigabe des Providers mit den
  Unsplash-Bedingungen abzugleichen.
- **Lucide ist ISC-lizenziert**, nicht MIT (laut npm, `lucide-static` 1.77.0). Phosphor und Tabler sind MIT.
- **KI-Bilder:** Der Nutzer will ausdrücklich weniger KI-Anmutung. Generierte Menschen, Produkte, Büros und
  Schrift im Bild sind deshalb ausgeschlossen. Erlaubt sind Texturen und abstrakte Flächen, wenn kein passendes
  Foto zu finden ist, und nur mit Vermerk in den Notizen der Folie.

## Provider-Architektur

Ziele: Der Kern bleibt ohne Netz und ohne native Abhängigkeiten nutzbar. Provider sind austauschbar. Ohne
Schlüssel funktioniert die Suche trotzdem.

```
@kontor/core      Typen ImageProvider, ImageQuery, ImageCandidate; keine Netzlogik
@kontor/images    Provider (Openverse, Commons, Unsplash, Pexels, Pixabay, lokal), Auswahl, Cache, Bildbearbeitung
@kontor/pptx      shape.addImage nimmt Bytes oder eine Kandidaten-Referenz; Lint-Regeln für Bilder
cli / mcp         lesen .env, bauen die Provider-Liste und reichen sie an execute() weiter
```

Vertrag (TypeScript, Bezeichner englisch):

```ts
interface ImageQuery {
  query: string;                       // konkrete Begriffe, siehe Suchstrategie
  orientation?: "landscape" | "portrait" | "square";
  minWidth?: number;                   // px
  color?: string;                      // hex; wird auf den Farbfilter des Providers abgebildet
  count?: number;                      // default 8
  locale?: string;
}
interface ImageCandidate {
  provider: string; id: string;
  width: number; height: number;
  thumbUrl: string; fullUrl: string;
  description?: string; tags?: string[];
  avgColor?: string;
  license: { id: string; url?: string; attributionRequired: boolean };
  attribution: { text: string; creator?: string; sourceUrl: string };
  score?: number;                      // Kurations-Wertung, siehe unten
}
interface ImageProvider {
  readonly name: string;
  readonly requiresKey: boolean;
  search(q: ImageQuery, signal?: AbortSignal): Promise<ImageCandidate[]>;
  download(c: ImageCandidate, maxWidth: number, signal?: AbortSignal): Promise<Uint8Array>;
}
```

Regeln:

- **Reihenfolge:** lokale Dateien des Nutzers, dann Provider mit Schlüssel (Unsplash, Pexels, Pixabay), dann
  schlüssellos Openverse und zuletzt Wikimedia Commons. Die Reihenfolge ist konfigurierbar.
- **Schlüssel:** `UNSPLASH_ACCESS_KEY`, `PEXELS_API_KEY`, `PIXABAY_API_KEY` aus der Umgebung. CLI und MCP-Adapter
  laden `.env`; der Kern liest keine Umgebungsvariablen. Schlüssel erscheinen nie in Logs, Fehlertexten oder Dateien.
- **Injektion:** `execute(doc, ops, { images: ImageProvider[] })`. Ohne Provider schlägt `image.search` mit dem
  Fehlercode `no_image_provider` und einem Hinweis fehl; alles andere läuft weiter.
- **Zwei Schritte:** `image.search` liefert Kandidaten mit Vorschaubild, Maßen, Lizenz und Wertung. Der Agent wählt
  und ruft `shape.addImage` mit `src: { provider, id }`. So kann ein Agent mit Bildverständnis die Vorschau ansehen.
- **Cache:** Suchergebnisse 24 h (Pixabay verlangt das), Bilddateien nach Inhalts-Hash unter `.kontor/cache/images/`.
- **Limits:** Zähler je Provider; bei Erschöpfung nächster Provider. Openverse anonym reicht für etwa 200 Suchen am Tag.
- **Nachweis in der Datei:** Urheber, Quelle und Lizenz stehen in den Notizen der Folie und im Alternativtext des
  Bildes. Die neue Operation `deck.addCredits` baut daraus eine Bildnachweis-Folie. Bei Lizenzen mit
  Nennungspflicht meldet der Lint `image-attribution`, wenn der Nachweis fehlt.
- **Pflichtaufrufe:** Der Unsplash-Provider löst beim Einbetten den Download-Endpunkt aus.
- **Netz:** nur `fetch` mit Zeitlimit und Größenbegrenzung (Start: 15 s, 25 MB). Geladene Bytes werden nur dekodiert.

## Suchstrategie gegen Stockfoto-Slop

Stockfoto-Slop ist ein Symbolbild für einen abstrakten Begriff: Handschlag für „Partnerschaft“, Glühbirne für
„Idee“, Roboterhand für „KI“, Puzzleteile, Schachfigur, Zielscheibe, Zahnräder, Menschen, die lächelnd auf einen
Bildschirm zeigen. In den KI-Decks des Vergleichs steht so ein Bild rechts auf jeder Folie.

1. **Konkretes suchen, nicht Abstraktes.** Der Agent liefert Motiv, Ort und Perspektive: „container port aerial“
   statt „logistics“, „apple orchard autumn rows“ statt „harvest success“. Die Operation lehnt Suchen ab, die nur
   aus Wörtern der Abstrakt-Liste bestehen (success, innovation, teamwork, strategy, growth, synergy, future,
   digital, solution; Erfolg, Innovation, Zusammenarbeit, Strategie, Wachstum, Zukunft, Lösung).
2. **Klischee-Filter.** Kandidaten fallen heraus, wenn Beschreibung oder Tags eines dieser Wörter enthalten:
   handshake, light bulb, lightbulb, robot hand, puzzle, chess, dartboard, target, gears, cogwheel, thumbs up,
   piggy bank, businessman, business people, pointing at, concept, 3d render, isolated on white, word cloud.
3. **Technische Filter.** Ausrichtung passend zum Rahmen. Mindestbreite: Rahmenbreite in Punkt × 2 (vollflächig
   also 1920 px). Seitenverhältnis höchstens Faktor 2 vom Rahmen entfernt, sonst geht beim Beschnitt zu viel verloren.
4. **Wertung** (höher ist besser), Summe aus:
   - Auflösung über dem Bedarf: +1
   - Tags treffen mindestens zwei Suchwörter: +2
   - ruhige Fläche für Text vorhanden, falls Text aufs Bild soll (Kantenenergie in einem Drittel unter Schwelle): +2
   - Durchschnittsfarbe passt zum Theme (Abstand im Farbton unter 60° oder Bild ist fast unbunt): +1
   - Tags enthalten smiling, posing, looking at camera, studio: −2
   - gleicher Urheber wie ein bereits gewähltes Bild im Deck: +1 (einheitliche Handschrift)
5. **Serie statt Einzelbild.** Ein Deck holt alle Bilder in einem Zug mit demselben Farbfilter und derselben
   Behandlung. Sonst sieht jede Folie aus wie aus einer anderen Quelle.
6. **Menge begrenzen.** Vortragsdecks: Titel, Kapitel, Schluss und höchstens jede dritte Inhaltsfolie. Kein Bild,
   das nur eine Fläche füllt; dafür gibt es Typografie und Farbflächen.

## Bildbehandlung

### Einheitliche Bildsprache

Vier Behandlungen als Theme-Token `imageTreatment`. Jedes Deck nutzt genau eine.

| Name | Wirkung | Vorbild | Umsetzung in der Datei |
|---|---|---|---|
| `natural` | unverändert | OECD, Siemens, NASA | – |
| `mono` | Graustufen | Duarte-Porträt | `<a:grayscl/>` im `a:blip` |
| `duotone` | zwei Farben, dunkle Themefarbe bis helle Themefarbe | Accenture | `<a:duotone>` mit zwei Farben im `a:blip` |
| `muted` | entsättigt und leicht abgedunkelt, für Text auf Bild | IPCC | `<a:lum bright="-10000" contrast="-10000"/>` plus Verlaufsfläche |

Alle drei Effekte kommen im Korpus in echten Microsoft-Dateien vor, sind also kein Sonderweg:

```xml
<!-- ms-genai-dotnet, ppt/slideLayouts/slideLayout33.xml: Duoton im Layout, 9 Stellen in der Datei -->
<a:blip r:embed="rId2"><a:duotone>
  <a:schemeClr val="accent5"><a:shade val="45000"/><a:satMod val="135000"/></a:schemeClr>
  <a:prstClr val="white"/>
</a:duotone></a:blip>

<!-- Microsoft-Vorlage tf44868783, Folie 98: Graustufen -->
<a:blip r:embed="rId2" cstate="email"><a:grayscl/></a:blip>

<!-- ms-azure-ai-studio, Folie 21: Helligkeit; 12 Stellen in den drei Microsoft-Decks -->
<a:blip r:embed="rId3" cstate="screen"><a:lum bright="100000"/></a:blip>
```

`a:duotone` steht außerdem in 4 der 17 Microsoft-Vorlagen, `a:alphaModFix` (Deckkraft) 32-mal im Deck zu
Agent 365. Bemerkenswert am Duoton: Er nutzt Themefarben (`schemeClr`), das Bild folgt also einem Farbwechsel
des Themes.

Bevorzugt werden die DrawingML-Effekte im `a:blip`: Sie verändern keine Pixel, bleiben in PowerPoint unter
„Farbe“ änderbar und passen zum Grundsatz „Die Datei ist die Wahrheit“. Offen ist, wie Google Slides und
PowerPoint Web diese Effekte darstellen; das gehört in die App-Abnahme. Für Ziele, die sie nicht darstellen,
rechnet `@kontor/images` dieselbe Behandlung in die Pixel ein.

### Text auf Bild

- Text steht in dem Drittel des Bildes mit der geringsten Kantenenergie.
- Darunter liegt eine Fläche: Verlauf von 0 % auf 70 % Deckkraft der Hintergrundfarbe über die unteren 45 % des
  Bildes, oder eine deckende Farbfläche, die 35 bis 45 % der Breite einnimmt.
- Der Lint misst die mittlere Helligkeit des Bildbereichs unter dem Text und verlangt Kontrast 4,5:1 (bestehende
  Regel `contrast`, erweitert um Bilder).

### Beschnitt und Fokus

- `coverCrop` mit `focus` bleibt. Neu: Fehlt `focus`, schätzt `@kontor/images` den Fokuspunkt als Schwerpunkt der
  Kantenenergie auf einem 32 × 32-Raster. Das ist eine Heuristik; der Agent kann sie überschreiben.
- Bildreihen bekommen denselben Rahmen und dieselbe Fokushöhe (Köpfe auf einer Linie).
- Anschnitt: Der Bildrahmen darf über die Folienkante hinausragen; die Regel `off-slide` nimmt Bilder davon aus,
  solange mindestens 60 % des Rahmens auf der Folie liegen.

### Bibliotheken ohne native Abhängigkeiten

Geprüft über `npm view` am 2026-11-20:

| Paket | Version | Lizenz | Art | Urteil |
|---|---|---|---|---|
| `jimp` | 1.6.1 | MIT | reines JS, 3,3 MB | **Empfehlung** für Dekodieren, Skalieren, Beschneiden, Graustufen, Einfärben, JPEG/PNG schreiben, Messungen für den Lint |
| `@silvia-odwyer/photon-node` | 0.3.4 | Apache-2.0 | WASM, 2,3 MB | schneller; Alternative, falls `jimp` bei großen Bildern zu langsam ist |
| `@jsquash/jpeg` + `@jsquash/resize` | 1.6.0 / 2.1.1 | Apache-2.0 | WASM | gute JPEG-Kompression; nur nötig, wenn Dateigröße kritisch wird |
| `jpeg-js`, `pngjs`, `fast-png` | 0.4.4 / 7.0.0 / 8.0.0 | BSD-3 / MIT / MIT | reines JS | nur Codecs, ohne Bildoperationen |
| `sharp` | 0.35.5 | Apache-2.0 | 25 native Zusatzpakete | **nicht** im Kern; höchstens als optionaler Adapter |
| `@resvg/resvg-js` | 2.6.2 | MPL-2.0 | 12 native Zusatzpakete | nicht im Kern |
| `@resvg/resvg-wasm` | 2.6.2 | MPL-2.0 | WASM, 2,5 MB | **Empfehlung** für SVG nach PNG |
| `blurhash` | 2.0.5 | MIT | reines JS | optional für Vorschauen |

Einbettgröße: Bilder werden vor dem Einbetten auf höchstens die doppelte Rahmenbreite in Punkt skaliert
(vollflächig 1920 × 1080 px) und als JPEG mit Qualität 82 gespeichert; PNG nur bei Transparenz oder Screenshots mit
Schrift. Ziel: unter 400 kB je vollflächigem Bild.

## Icons

### Wann sie passen

- **Katalog gleichrangiger Dinge:** drei Ziele bei Novo Nordisk, fünf Produktbausteine bei Microsoft, 15 Auswirkungen
  beim IPCC. Jedes Icon steht für genau einen Eintrag einer Reihe.
- **Wegweiser:** Kontaktzeilen, Legenden, Statusangaben.

### Wann sie Slop sind

- ein Icon vor jedem Stichpunkt oder über jeder Karte, ohne dass es etwas unterscheidet
- Icons für abstrakte Begriffe (Rakete für „Wachstum“, Glühbirne für „Idee“)
- gemischte Stile, Emoji, farbige Clipart
- Icon statt Beleg auf einer Folie, die eine Zahl oder ein Bild bräuchte

### Regeln

- eine Familie pro Deck, eine Strichstärke. Lucide und Tabler: 24er-Raster, Strich 2. Phosphor bietet sechs Gewichte;
  `regular` oder `light` wählen und dabei bleiben.
- Größe 24 bis 40 pt, frei stehend oder in einem Kreis von 48 bis 72 pt. Farbe: Textfarbe oder eine Akzentfarbe.
- höchstens eine Icon-Reihe pro Folie und Icons auf höchstens 30 % der Folien (Lint `icon-overuse`).
- Paketgrößen: `lucide-static` 57,7 MB entpackt, `@tabler/icons` 12,1 MB, `@phosphor-icons/core` 6,5 MB. Kontor
  liefert deshalb keine ganze Bibliothek mit, sondern lädt Icons einzeln (optionales Paket oder Abruf per Name) und
  legt sie im Cache ab.

### SVG in PPTX

So schreibt PowerPoint ein SVG-Bild (wörtlich aus einem der Microsoft-Decks des Korpus):

```xml
<a:blip r:embed="rId3">
  <a:extLst>
    <a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}">
      <asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rId4"/>
    </a:ext>
  </a:extLst>
</a:blip>
```

- `rId3` zeigt auf ein PNG (Rückfall), `rId4` auf das SVG (`image/svg+xml`).
- In den Microsoft-Decks des Korpus haben 23 von 30 SVG-Bildern den PNG-Rückfall, 7 nicht. Kontor schreibt ihn immer,
  weil Programme ohne SVG-Unterstützung sonst nichts zeigen.
- **Rasterisierung:** `@resvg/resvg-wasm` erzeugt das PNG in vierfacher Größe (Icon mit 32 pt: 128 px, mindestens
  256 px). Das Paket ist WASM ohne native Teile; die Initialisierung ist asynchron und gehört in `@kontor/images`.
  MPL-2.0 ist als Abhängigkeit eines Apache-2.0-Projekts üblich, sollte aber in die Lizenzprüfung.
- **Machbarkeit:** hoch. Zwei Parts, zwei Relationships, ein Content-Type-Eintrag.

### Bessere Alternative für Icons: native Form

Ein Icon aus einer Strich-Bibliothek lässt sich als `a:custGeom` schreiben: Pfadbefehle `M`, `L`, `C`, `Z` werden zu
`a:moveTo`, `a:lnTo`, `a:cubicBezTo`, `a:close`; Bögen (`A`) werden vorher in Bézierkurven umgerechnet; der Strich
wird zu `a:ln` mit runden Enden.

- Vorteile: Farbe folgt dem Theme, das Icon ist in PowerPoint bearbeitbar, braucht kein PNG, funktioniert mit Morph
  und übersteht voraussichtlich den Import in Google Slides als Form.
- Aufwand: mittel. Nötig sind ein SVG-Pfad-Parser, die Umrechnung von Bögen und `viewBox`, Tests gegen den XSD-Validator.
- Empfehlung: Icons als native Form, beliebige andere SVGs über `asvg:svgBlip` mit PNG.
