# CODEMAP – Kontor

Von Hand gepflegt (Stand 2026-11-21, inkl. Morph-Story-Engine, Auto-Theme, Storylines). Per Grep durchsuchen, dann gezielt lesen. Abhängigkeiten: opc -> core -> images -> pptx -> cli; core -> render (cli, mcp); mcp (nutzt pptx/docx/xlsx/google/render) -> http. Jedes Paket hat `src/index.ts` (Re-Exports; pptx exportiert u. a. deck, ops, schema, shapes, text, color, image).

## packages/opc
OPC/ZIP-Schicht und XML-Helfer.

### packages/opc/src/ns.ts
Namespace- und Relationship-Typ-Konstanten.
- NS, type NsPrefix, REL

### packages/opc/src/xml.ts
XML parsen/serialisieren, namespace-bewusste Element-Helfer.
- parseXml, serializeXml, decodeXmlBytes, encodeXml, esc, escAttr, registerNamespace, qn(QName), isElement, is; Typen XmlDocument, XmlElement, XmlNode, QName
- (weitere Helfer u. a. child, children, fragmentOne, h, insertInOrder, remove, replaceChoice, setAttrs – per Grep in xml.ts)

### packages/opc/src/package.ts
OPC-Paket: Parts, Content-Types, Relationships, Snapshot/Restore.
- CONTENT_TYPES_PART, relsPartName, resolveTarget, relativeTarget, xmlPart; Typen Relationship, PackageSnapshot
- class OpcPackage: static create(), open(data); partNames, hasPart, isDirty, getBytes, getXml, setXml, editXml, setBytes, addPart, removePart, nextPartName, contentTypeOf, setContentType, partsByContentType, getRels, getRel, relsByType, relTarget, addRel, removeRel, inboundRels, save, snapshot, restore

## packages/core
Format-neutral: Ops-Registry, Themes, Lint, Farben, Textmessung.

### packages/core/src/color.ts
Hex-Farben, Mischen, Luminanz, Kontrast.
- normalizeHex, parseHex, toHex, mix, relativeLuminance, contrastRatio, bestOn; Rgb

### packages/core/src/errors.ts
Fehlerklasse mit Code.
- class KontorError, listSome

### packages/core/src/lint.ts
Lint-Gerüst, Findings/Report, Stock-Phrasen.
- runLint, findStockPhrases, startsWithEmoji, countWords; Typen Severity, Finding, Report, LintRule, RuleOptions, LintOptions
- Titel-Helfer: hasStaccatoTriple, isCommaTriple, hasUnspacedDash, startsWithNumberWord, isParallelPair, isSlideTypeWord, titleHasVerb(title, lang); CLOSING_CLICHE, SLIDE_TYPE_WORDS

### packages/core/src/ops.ts
Operations-Registry und transaktionales execute (Snapshot/Restore bei Fehler).
- defineOp, execute (synchron, atomar); Typen OpContext, OpDef, OpWarning, OpResult, OpFailure, ExecuteResult, ExecuteOptions, Transactional
- class OpRegistry: register, get, names, list, describe, operationSchema

### packages/core/src/themes.ts
Theme-Registry, Farbrollen, Textstile, Raster.
- COLOR_ROLES, TEXT_STYLES (display/title/heading/lead/body/small/note), LEGACY_TEXT_STYLES (h1, h2 ... -> neue Namen), MOTION (Bewegungs-Tokens), themeForMode(theme, DeckMode), listThemes, getTheme, registerTheme, deriveTheme, (Themes: editorial, editorial-paper, swiss, midnight, terra, stage, neu pop, noir, atelier, campus), fontFitsTarget, MICROSOFT_CLOUD_FONTS, PORTABLE_FONTS, gridColumns, gridRows, seededRandom, hashSeed
- Typen ColorRole, ThemeColors, TextStyleName, LegacyTextStyleName, AnyTextStyleName, DeckMode ("present"|"read"), TextStyle, ThemeGrid, ThemeStyle, MotionTokens, ImageTreatment ("natural"|"mono"|"duotone"|"muted"), FontTarget, ThemeMode, Theme, ThemeOverrides, GridBox

### packages/core/src/theme-suggest.ts
Theme-Empfehlung aus Thema, Ton und Zweck (Test: core/test/theme-suggest.test.ts).
- suggestTheme(input): ThemeSuggestion[]; Typen ThemeTone ("bold"|"calm"|"formal"|"playful"|"cinematic"), DeckPurpose ("talk"|"handout"|"pitch"|"lesson"|"report"), ThemeSuggestInput, ThemeSuggestion

### packages/core/src/chart.ts
Gemeinsamer DrawingML-Diagramm-Writer (c:chartSpace) für pptx, xlsx, docx.
- chartColor, chartSpaceXml; Typen ChartKind, ChartRef, ChartSeriesSpec, ChartSpaceSpec

### packages/core/src/images.ts
Nur Typen: Vertrag für Bildquellen (kein Netz, keine Codecs; Provider in packages/images).
- Typen ImageQuery, ImageLicense, ImageAttribution, ImageCandidate, ImageProvider, ImageCredit, ImageStats, ImageAnalyzer, ImageRef

### packages/core/src/units.ts
EMU-Umrechnung.
- EMU_PER_PT, EMU_PER_INCH, EMU_PER_CM, ptToEmu, emuToPt, inToEmu, cmToEmu, round2

### packages/core/src/metrics/index.ts
Textmessung aus Advance-Width-Tabellen, Zeilenumbruch-Layout.
- metricsQuality, naturalLineHeight, capHeightRatio, textWidthPt, layoutRuns, measureText; Typen FontStyle, MeasureRun, LayoutLine, LayoutOptions, MeasureOptions, TextMeasure; FamilyEntry-Option `bold` (Bold-Tabelle je Familie), Einträge u. a. für "arial black" und "impact"
- Daten: `metrics/data/*.json` (caladea, carlito, gelasio, liberation-sans, liberation-serif), generiert, nicht lesen.

### packages/core/scripts/gen-font-metrics.mjs
Erzeugt die JSON-Breitentabellen aus TTF-Fonts (eigener TrueType-Reader). Aufruf: `node packages/core/scripts/gen-font-metrics.mjs <fontsDir> <outDir>`.

## packages/images
Bildquellen, Cache und Pixelarbeit (Netz nur hier). Abhängig von core; Provider werden in `executeAsync` (pptx) injiziert. `src/index.ts` re-exportiert alles.

### packages/images/src/http.ts
HTTP-Client mit Timeout/Retry, Lizenz-Filter, Hilfen für Provider.
- DEFAULT_USER_AGENT, licenseTokens, licenseAllowed, clampCount, stripHtml; Typ ProviderOptions; class Http: getBytes, getJson

### packages/images/src/cache.ts
Plattencache (nur öffentliche Metadaten und Bytes, nie Schlüssel).
- safeId; class ImageCache: searchKey, getSearch/setSearch, getMeta/setMeta, getFile/setFile, getIcon/setIcon

### packages/images/src/env.ts
Schlüssel aus Umgebung und `.env`.
- loadDotEnv(dir), providersFromEnv(env, options)

### packages/images/src/search.ts
Suche, Kuratierung (konkrete Suchbegriffe, Klischee-Filter), Abruf.
- ABSTRACT_WORDS, CLICHE_PHRASES, assertConcreteQuery, isCliche, curate, searchImages, creditOf, fetchImage, isEmbeddable; Typ CuratedQuery

### packages/images/src/pixels.ts
Dekodieren, Skalieren, Zuschneiden, Farbbehandlung, Analyse, Einbett-Vorbereitung (reine JS-Codecs).
- hexToRgb, rgbToHex, rgbToHsv, decodeImage, imageSize, encodeJpeg, encodePng, resizeRaster, cropRaster, applyTreatment, analyzeImage, prepareForEmbed; Typen Raster, Treatment, DuotoneColors, PrepareOptions, PreparedImage

### packages/images/src/svg.ts
SVG zu PNG (resvg-wasm, lazy geladen).
- rasterizeSvg(svg, widthPx)

### packages/images/src/icons.ts
Icon-SVG von Lucide/Tabler, mit Cache.
- fetchIcon(set, name, ...)

### packages/images/src/providers/*.ts
Je ein `ImageProvider`.
- openverse.ts: openverse, OpenverseOptions (ohne Key); commons.ts: commons, commonsLicense, CommonsOptions (Wikimedia, ohne Key); unsplash.ts: unsplash, unsplashColor, UnsplashOptions (Key); pexels.ts: pexels, PexelsOptions (Key); local.ts: localProvider(dir)

## packages/pptx
PPTX-Operationen auf Basis von opc + core + images. 36 Ops in ops.ts (Liste per `grep 'name: "' ops.ts`): deck.create/setTheme/setSections/outline/addCredits/morphStory, slide.add (inkl. replace, animate)/remove/move/duplicate/setBackground/setNotes/setTransition, shape.addText/addShape/addImage/addIcon/setText/update/remove/group/ungroup/align/distribute, table.add/setCell, chart.add, anim.add/clear/preset, image.search.

### packages/pptx/src/deck.ts
Deck- und Slide-Klassen: öffnen/erzeugen/speichern, Slides, Shapes, Theme, Meta.
- normalizeId, parseName, makeName, toShapeRef, resolveThemeOption(option, hint) (kennt `"auto"` -> suggestTheme; Typ ThemeHint); Typen SlideRef, ShapeKind, ShapeRef, DeckTheme, DeckCreateOptions (u. a. mode, seed, topic, tone, purpose, dark für theme "auto"; Test theme-auto.test.ts), ShapeTarget
- class Slide: edit, shapes, nextShapeId, findById, label
- class Deck: static empty, create, open; init, save, snapshot, restore, invalidateTheme, presRoot, slideSize, meta, setMeta, metaJson<T>, setMetaJson (Rezept, Sections, Credits in Dokumenteigenschaften), title, seed, mode (DeckMode), credits, setCredit, masterParts, theme, schemeColor, slides, slide, nextSlideKey, layoutPart, addSlide, registerSlide, collectGarbage, allIds, resolveShape

### packages/pptx/src/ops.ts
Operationskatalog (zod-Schema rein, JSON raus). 36 Ops, neu: deck.morphStory, deck.storyline (Storyline-Vorlage -> Geisterdeck) (Morph-Story-Engine, siehe morph/), anim.preset, deck.setSections, deck.outline, deck.addCredits, image.search, shape.addIcon; slide.add kennt replace und animate (Archetyp-Folien). Bildnachweis: pictureChanges/creditLine/slideCredits/withCredits hängen je Verwendung den CC-BY-Änderungshinweis an ("; modified: cropped, greyscale").
- EVIDENCE (jetzt exportiert), pptxOps, execute (synchron; mit Bild-/Icon-Ops siehe executeAsync in async.ts); intern: inkOn (lesbare Textfarbe auf Füllung), boxesOf

### packages/pptx/src/schema.ts
Gemeinsame zod-Schemas.
- TEXT_STYLE_NAMES, Color, Fill, Line, Shadow, Align, VAlign, TextStyleName, Run, Paragraph, Text, textDefaults, SlideRefSchema, target, box

### packages/pptx/src/shapes.ts
Box-Auflösung, xfrm lesen/schreiben, Namen, Insets.
- resolveBox, requireBox, nameForNewShape, readXfrm, placeholderOf, effectiveXfrm, writeXfrm, GEOMETRIES, insetToArray, setPictureFrame(slide, shape, {zoom, focus, opacity, recrop}) (Bildausschnitt/Zoom/Deckkraft nachträglich ändern); Typen Box, BoxInput, NameOptions, Xfrm, Inset, BodyOptions; PictureOptions kennt `zoom`

### packages/pptx/src/text.ts
Inline-Markup und Absätze bauen/lesen.
- tokenToProps, parseInline, toSpec, buildParagraphs, readParagraphs; Typen RunProps, ParaProps, SpecRun, SpecPara, TextDefaults, TextEnv, ParaTemplate, ReadRun, ReadPara, ReadDefaults

### packages/pptx/src/color.ts
DrawingML-Farben, Füllungen, Linien, Schatten.
- ROLE_TO_SCHEME, isColor, colorEl, solidFill, fillEl, lineEl, shadowEl, readColorEl, readFill; Typen GradientInput, FillInput, LineInput, ShadowInput, ReadColor, ReadFill

### packages/pptx/src/image.ts
Bild-Erkennung, Media-Parts, Crop.
- sniffImage, loadImage, ensureMediaPart, coverCrop, containBox; Typen ImageInfo, Crop

### packages/pptx/src/slides.ts
Slide-Verwaltung, Hintergrund, Notizen.
- removeSlide, moveSlide, duplicateSlide, setBackground, readNotes, setNotes; Typen DuplicateOptions, BackgroundInput

### packages/pptx/src/table.ts
Tabellen.
- TABLE_URI, addTable (Option highlightColumn), tableOf, setCell, readTable; Typen TableOptions, CellPatch

### packages/pptx/src/chart.ts
Diagramme inkl. eingebettetem Workbook.
- CHART_URI, ChartSchema, columnLetter, chartTones, chartXml, chartWorkbook, addChart; Typen ChartOptions, ChartTones

### packages/pptx/src/anim.ts
Animationen.
- ENTRANCE_EXIT_EFFECTS, EMPHASIS_EFFECTS, PATH_EFFECTS (Pfad-Effekt "path"), ANIM_PRESETS (enter, stagger, diagram-steps, focus, reveal, compare, data-build, morph-zoom), addEffect, removeEffects, syncParagraphBuild, listEffects, addEntrance, applyPreset
- Typen EffectClass (entrance/exit/emphasis/path), Trigger, Direction, EffectName, EffectSpec, AddEffectOptions, EffectInfo, MotionValues, EnterMove, AnimPreset, PresetOptions

### packages/pptx/src/transition.ts
Folienübergänge.
- TRANSITION_TYPES, clearTransition, setTransition, readTransition; Typen TransitionType, TransitionSpec, TransitionInfo

### packages/pptx/src/view.ts
Lesende Shape-Sicht.
- viewShapes, slideBackground, layoutName; Typ ShapeView

### packages/pptx/src/inspect.ts
Kompakte Deck-Inspektion.
- inspectDeck, inspectTitles (Folientitel in Reihenfolge, für Gliederung/Titel-Lint); Typ InspectOptions

### packages/pptx/src/lint.ts
PPTX-Lint (42 Regeln, auch für fremde Decks) und Deck-Kennzahlen. Intern: morphStaging() (Morph-Bühnenshapes außerhalb der Folie, von Regel `off-slide` genutzt); sceneContinuations(): layout-monotony, rhythm, evidence-ratio zählen eine Morph-Kette (Morph-Übergang + gemeinsame `!!`-Form) als eine Szene; `overlap` ignoriert Texte komplett außerhalb der Folie (Test morph-scene-lint.test.ts).
- PPTX_LINT_RULES, lintDeck, deckMetrics; Typ DeckMetrics

### packages/pptx/src/order.ts
Schema-Reihenfolge von Kindelementen.
- FILLS, ORDER

### packages/pptx/src/template.ts
XML-Vorlagen für das leere Basis-Deck.
- CT, NSDECL, SLIDE_CX, SLIDE_CY, schemeColors, SCHEME_SLOTS, clrMapAttrs, clrSchemeXml, fontSchemeXml, themeXml, emptySlideXml, notesMasterXml, notesSlideXml, customPropsXml; Typ BaseDeckOptions

### packages/pptx/src/recipe.ts
Deck-Rezept: einmal pro Deck aus Theme + Seed entschieden (Titelbild-Nutzung, Kapitelstil, Akzent), liegt in den Dokumenteigenschaften.
- recipeFor(theme, seed); Typ DeckRecipe

### packages/pptx/src/signature.ts
Folien-Signatur („gleiche Art Folie“), gemeinsam für Variantenrotation und Lint.
- titleShape, slideSignature; Typen SlideKind, SlideSignature

### packages/pptx/src/async.ts
Netzschicht vor dem synchronen, atomaren execute: lädt Bilder/Icons/Suchtreffer zuerst, dann läuft der Batch.
- executeAsync(deck, ops, options); Typ AsyncExecuteOptions (u. a. Provider, Cache, offline)

### packages/pptx/src/icon.ts
Icons: kleiner SVG-zu-DrawingML-Konverter für Strich-Icons (Lucide/Tabler) und SVG-Bilder mit PNG-Fallback.
- parsePathData, parseSvgIcon, iconGeometry, addIcon, addSvgPicture; Typen Segment, SvgPath, SvgIcon, IconOptions, SvgPictureOptions

### packages/pptx/src/morph/schema.ts, morph/story.ts
Morph-Story-Engine: eine Geschichte (Szenen mit wandernden Formen) wird zu gewöhnlichen Ops mit Morph-Übergang und `!!`-Formen.
- schema.ts: MorphItemSchema, MorphSceneSchema (discriminatedUnion "kind"), MorphStorySchema; Typen MorphItem, MorphScene, MorphStory, MorphStoryInput
- story.ts: morphStoryOps(story, theme, slideSize): MorphOp[] (genutzt von Op deck.morphStory); Typ MorphOp
- Tests: pptx/test/morph-story.test.ts, morph-scene-lint.test.ts

### packages/pptx/src/morph/accordion.ts, gallery.ts, timeline.ts, carousel.ts
Weitere Morph-Ops im Muster der Story-Engine (reine Expansion in primitive Ops): `deck.morphAccordion`, `deck.morphGallery`, `deck.morphTimeline`, `deck.morphCarousel` (MorphCarouselSchema, morphCarouselOps; Test morph-carousel.test.ts). Alle Bausteine zusammen: examples/build-showcase.ts.
- MorphAccordionSchema, morphAccordionOps; MorphGallerySchema, morphGalleryOps; MorphTimelineSchema, morphTimelineOps. Tests: packages/pptx/test/morph-{accordion,gallery,timeline}.test.ts. Demos: examples/build-morph-{accordion,gallery,timeline}.ts.

### packages/pptx/src/storylines.ts
Fertige Storyline-Gerüste (Abschnitte + Folien-Skizzen) für typische Vorträge. Test: storylines.test.ts.
- STORYLINES, listStorylines, getStoryline(name), describeStorylines, storylineOutline; Typen StorylineSlide, StorylineSection, Storyline
- Abruf: CLI `describe storylines --type pptx`, MCP `kontor_describe` Topic `storylines`

### packages/pptx/src/archetypes/index.ts
23 Layout-Archetypen (je mehrere Varianten, rotiert nach Signatur): blank, title, section, statement, bullets, summary, steps, columns, two-column, image-left, image-right, full-bleed-image, image-row, screenshot, chart, chart-pair, table, kpi, quote, timeline, process, comparison, closing.
- ARCHETYPE_NAMES, getArchetype, describeArchetypes, applyArchetype(slide, name, content, options), slideRecords(deck), imageSpec(input, extra), ImageInput, ImageCreditSchema; Typen Archetype, ApplyOptions, SlideRecord, ImageInputT, Placed

### packages/pptx/src/archetypes/builder.ts
Layout-Hilfen für Archetypen (Raster, Textfit, Grund, Möbel wie Titel/Status/Quelle/Footer, Bewegung).
- deckRecipe, emphasize; Typen Placed, TextOptions, Ground, ImageSpec, MotionStep, DeckRecipe
- class Builder: col, row, sp, size, lineH, radius, on, useLayout, setGround, measure, lines, step, fitBody, text, textAbove, shape, line, image, adopt, idFor, shapeFor, mark, shiftSince, balance (Option `centre` für Textfolien), motion, rule, title, header, furniture, section, status, tracker, footer, source


## packages/docx
`@kontor/docx`: Word-Dokumente (Document, `execute`, `docxOps`, Lint, Inspect, 7 Vorlagen). Alles ist eine Operation mit zod-Schema (`schema.ts`, `ops.ts`); Vorlagen sind Listen gewöhnlicher Operationen.
- document.ts (Document: Paket, Hauptteil, Lookups, `kt:`-Ids), ops.ts (`docxOps`, `execute`, `addContentBlock`), schema.ts, blocks.ts (eine Aufzählung des Inhalts für Ops, Inspect, Lint), content.ts (Überschrift, Absatz, Liste, Tabelle, Umbrüche), text.ts (Rich Runs, Ersetzen, Absatz-Eigenschaften inkl. `frame`), ranges.ts, format.ts (wirksame Formatierung)
- tokens.ts (Design-Tokens: Skala, Ränder, Tabellenlinien `table.ruleMid`/`rowRuleColor`, `layout.coverTitleTop|coverTitleSize|reportMargins`; Typ `DocKind` = normal|letter; `docTokens(theme, …, kind)`), styles.ts (komplette styles.xml, Stil `Lead`), theme.ts (`doc.setTheme`, behält `kontor.kind`), template.ts (Basisdokument)
- sections.ts (Format, Ränder, Spalten, Kopf-/Fußzeilen; `section.add|update` mit `marks` Falz-/Lochmarken, `margins.header|footer`), lists.ts, table.ts (`total`, `source`), notes.ts, comments.ts, revisions.ts, bookmarks.ts, fields.ts, toc.ts (TOC ohne Seitenzahlen), captions.ts (SEQ)
- image.ts, figures.ts (`image.add`, Option `page`: Bild hinter dem Text mit `a:srcRect`)
- charts.ts: `addChart(doc, ChartArgs)`, Operation `chart.add` und Inhaltsblock `{type:"chart", kind, …}`; natives DrawingML-Diagramm (`chartSpaceXml` aus core) mit Literalwerten, ohne eingebettete Arbeitsmappe; Typen column|bar|line|area|pie|donut, `highlight`, `labels`, `legend`, `stacked`, `axisTitles`, `caption`
- inspect.ts, lint.ts (u. a. `kicker-overuse`, `decor-lines`, `bullet-ratio`, `heading-levels`, `line-length`, `table-borders`, `stock-phrases`), order.ts (Kind-Reihenfolge nach XSD)
- templates/*.ts (memo, report, letter, proposal/offer, invoice, meeting, cv; letterhead.ts, shared.ts). Felder: report `shortTitle`, `cover`, `chapterBreaks`; letter/offer/invoice `form: "A"|"B"`, `info` (Id `kt:info`). `doc.create` mit letter/offer/invoice setzt `kontor.kind = letter`. `describeTemplates`, `templateOps`, `DIN`.

## packages/google
`@kontor/google`: Google Slides/Docs/Sheets. Weg A: Drive-Upload mit Umwandlung. Weg B: native batchUpdate-Sessions mit denselben Operationen. Nur Mocks getestet, nie gegen die echte API.

### packages/google/src/http.ts
- class GoogleClient (schlanker fetch-Client, Fehler als KontorError `google_http_<status>`); Typen FetchLike, GoogleClientOptions, RequestOptions; API

### packages/google/src/auth.ts
- serviceAccount, serviceAccountAssertion, installedApp, authorizeInstalledApp (Loopback + PKCE), authFromEnv, hasGoogleEnv, loadDotEnv, readTokenFile, writeTokenFile; DEFAULT_SCOPES (drive.file); Typen TokenProvider, ServiceAccountKey, OAuthClient

### packages/google/src/drive.ts
- uploadAndConvert (multipart, ab 5 MB resumable), exportFile, getFile, setAppProperties, createEmpty, deleteFile; GOOGLE_MIME, OOXML_MIME, EXPORT_MIME; Typen DriveFile, GoogleKind, ExportFormat

### packages/google/src/ids.ts
- objectIdFor, sheetsRangeName (`kt:a.b` -> `kt_a_b`), docsRangeName, encodeIdMap/decodeIdMap (appProperties kt0..kt29)

### packages/google/src/session.ts
- applyOps (execute auf Session, ein batchUpdate), hexToRgb, rgbToHex, round2, cut; Typ ApplyResult

### packages/google/src/slides.ts, docs.ts, sheets.ts
- SlidesSession/slidesOps/applySlides/inspectPresentation; DocsSession/docsOps/applyDocs/inspectGoogleDocument; SheetsSession/sheetsOps/applySheets/inspectSpreadsheet (async, Fenster 12 x 10); columnName, a1

### packages/google/src/match.ts
- convertWithIds, matchSlideIds/persistSlideIds, matchDocIds/persistDocIds, persistSheetIds, parseWorkbookInspect; Typen MatchReport, ConvertResult

### packages/google/src/lint.ts
- lintForGoogle (Art aus der inspect-Form), lintDeckForGoogle, lintDocumentForGoogle, lintWorkbookForGoogle, scanOoxmlFeatures(bytes), GOOGLE_RULES (Beleg documented/assumed); Typen GoogleRule, OoxmlFeatures, Evidence

## packages/render
`@kontor/render`: Vorschau-PNG und PDF-Export hinter einem injizierbaren Konverter (keine nativen Module; nur Kindprozesse und fetch). Genutzt von cli (`export`) und mcp (`kontor_preview`, `kontor_export`).

### packages/render/src/index.ts
- libreOfficeConverter(options) (soffice -> PDF mit eigenem Profil, pdftoppm je Seite, execFile mit Argument-Array, Temp-Ordner wird gelöscht; Fehler `preview_*`/`export_*` mit Installationshinweis), httpConverter(options) (Gotenberg-kompatibel: POST `/forms/libreoffice/convert`, Feld `files`, fetch injizierbar; PNG danach lokal per pdftoppm), converterFromEnv(env) (`KONTOR_CONVERTER_URL` -> HTTP, sonst LibreOffice), exportPdf(converter, input) -> { pdf, pageCount } (prüft `%PDF-`), pdfPageCount
- Typen PreviewConverter (render, optional pdf), PreviewInput, PreviewOptions, PreviewOutput, LibreOfficeOptions, HttpConverterOptions

## packages/cli
Binary `kontor` mit Befehlen apply, lint, inspect, describe, export (`export <file> --pdf [-o out.pdf]`, nur über mainAsync; Konverter über `CliIo.converter` injizierbar); Dateiendung (.pptx/.docx/.xlsx) wählt das Paket.

### packages/cli/src/index.ts
Argument-Parsing und Befehle (apply nutzt executeAsync).
- main(argv, io): number (synchron); mainAsync(argv, io): Promise<number> (nötig für apply mit Bildern); Typ CliIo
- apply: `--offline` (nur Cache), `--cache <dir>` (Default .kontor/cache/images); Schlüssel aus Umgebung und `.env` (loadDotEnv + providersFromEnv aus @kontor/images). inspect: `--titles` (nur Folientitel).
- Dispatch nach Endung: kindOf, openDoc, emptyDoc, lintAny (pptx/docx/xlsx); apply nutzt je Paket `execute`, Bilder-Netzwerk nur für pptx. `lint --target google` hängt `lintForGoogle(inspect, scanOoxmlFeatures(bytes))` an. inspect docx: `--from --to --outline --max-text`; xlsx: `--sheet --rows --cols` (Textausgabe). `describe --type pptx|docx|xlsx` (docx: ops, templates; xlsx: ops, archetypes; pptx zusätzlich `describe storylines`).
- Abhängigkeiten: @kontor/docx, @kontor/xlsx, @kontor/google.

### packages/cli/src/bin.ts
Shebang-Einstieg, ruft main auf.

## packages/mcp
`@kontor/mcp`: MCP-Server (stdio, `@modelcontextprotocol/sdk` 1.32.2) und die transportneutrale Tool-Oberfläche (Subpfad `@kontor/mcp/tools`, ohne SDK). Bin `kontor-mcp` (`--root`, `--offline`, `--no-preview`; sonst `KONTOR_ROOT`/cwd).

### packages/mcp/src/tools.ts
Tool-Liste mit zod-Schema und `run`; von MCP, HTTP und Bibliotheksnutzern geteilt.
- createKontorTools(options) -> KontorTool[] (kontor_create, kontor_apply, kontor_inspect, kontor_lint, kontor_preview, kontor_export (PDF, atomar, Pfadschutz), kontor_describe (Topic `storylines` neu); kontor_google_convert/export/apply nur mit Google-Client oder KONTOR_GOOGLE_*), callTool(tools, name, args) (validiert, wirft nie), errorBody, toolJsonSchema, KONTOR_INSTRUCTIONS (Workflow-Text für MCP `instructions`)
- Typen KontorToolsOptions (root, converter, google, env, images, maxFindings), KontorTool, ToolOutput, ToolImage, CallOutcome, ToolErrorBody

### packages/mcp/src/kinds.ts
Dispatch nach Dateiendung (Kopie der CLI-Logik, damit mcp nicht von der CLI abhängt).
- kindOf, emptyDoc, openDoc, lintAny, inspectDefault, executeAny (pptx über executeAsync), saveAtomic (tmp + rename, legt Ordner an), CREATE_OP; Typen Kind, AnyDoc, ImageSetup

### packages/mcp/src/workspace.ts
Pfadschutz.
- class Workspace: root (realpath), resolve(path) (wirft `path_outside_workspace` bei `..`, absoluten Pfaden außerhalb, Symlinks nach außen), rel(abs); checkOpPaths(ops, ws) (Schlüssel `src`/`image` in Operationen, data:/http(s) frei)

### packages/mcp/src/preview.ts
Nur Re-Export aus `@kontor/render` (alte Importpfade bleiben gültig).

### packages/mcp/src/server.ts, bin.ts
- createKontorMcpServer(options) -> McpServer (mit instructions), registerKontorTools(server, tools), toCallResult; SERVER_NAME, SERVER_VERSION. bin.ts: StdioServerTransport, Diagnose nur auf stderr.

## packages/http
`@kontor/http`: dieselben Tools als JSON über `node:http`. Bin `kontor-http` (KONTOR_HTTP_TOKEN Pflicht, KONTOR_HTTP_PORT 8787, KONTOR_HTTP_HOST 127.0.0.1, KONTOR_ROOT).

### packages/http/src/index.ts
- createKontorHttpServer(options) -> http.Server (nicht gestartet): GET /health, GET /tools (JSON Schema), POST /tools/<name>; Bearer-Token per timingSafeEqual (SHA-256), Body-Limit (Standard 25 MB, 413); Status 200/422/400/401/404/405/500. Typ KontorHttpOptions

## examples
Alle Beispiele importieren per Paketname (@kontor/*). Skripte in examples/package.json: `demo:pptx`, `demo:docx`, `demo:xlsx`, `demo:story` (nach `pnpm build`).

### examples/google-auth.ts, examples/google-convert.ts
google-auth: einmalige OAuth-Zustimmung (Refresh-Token nach KONTOR_GOOGLE_TOKEN_FILE). google-convert `<file>`: Google-Lint offline, bei gesetzten KONTOR_GOOGLE_*-Variablen Upload, kt:-Zuordnung und PDF-Export.

### examples/build-demo-workbooks.ts
Baut 7 Demo-Mappen nach ./out (budget, financial-model, kpi-dashboard, project-tracker, invoice, data-table, features) nur aus JSON-Ops. Aufruf: `npx tsc -b packages/xlsx examples && node examples/dist/build-demo-workbooks.js`.

### examples/build-demo-decks.ts
Baut fünf Demo-Decks (terra, swiss, editorial, stage, midnight) nach ./out nur aus JSON-Ops, mit echten Bildern (Openverse/Commons, per { provider, id } fixiert) über executeAsync; Cache `.tmp/images-cache` (KONTOR_OFFLINE=1 = nur Cache); schreibt Kennzahlen nach `out/demo-metrics.json`. Aufruf: `pnpm build && pnpm --filter @kontor/examples demo`.

### examples/build-morph-story.ts
Baut über `deck.morphStory` nach ./out: story-planeten-pop, story-planeten-noir, story-planeten-swiss, story-rams-atelier, story-abtauchen-noir (.pptx). Skript `demo:story`.

### examples/build-morph-deck.ts, examples/build-morph-minimal.ts, examples/build-morph-cinematic.ts
Beispiel-Deck-Builder für Morph-Übergänge (gemeinsame `!!`-Shapenamen je Folie). Schreiben `out/morph-planeten-v2.pptx`, `out/morph-rams.pptx` und `out/morph-abtauchen.pptx`.

### examples/make-screenshots.sh
Rendert die Folien-Screenshots für demo-midnight nach `examples/assets/*.png` (LibreOffice + pdftoppm; Funktion `shot <deck> <page> <name> [dpi]`). Danach Demo neu bauen.

### examples/assets/
Screenshots (before-kpi, after-chart, after-stage, after-swiss, after-terra .png), vom Midnight-Deck als Bilder genutzt.

### examples/build-demo-docs.ts
Baut acht Demo-Dokumente nach `out/docx-*.docx` (Bericht, Brief, Angebot, Rechnung, Memo, Protokoll, Lebenslauf, Entwurf mit Kommentaren und Änderungen), nur aus JSON-Operationen.

### examples/png.ts
Minimaler PNG-Encoder und Beispielbild.
- encodePng, abstractImage, dataUri

## Tests (vitest, je `packages/*/test`)
- packages/xlsx/test/{roundtrip,ops,formula,features,smoke}.test.ts – Round-Trip mit echter Excel-Datei (+ Pivot/VBA/Slicer), alle Ops, Formel-Helfer und Evaluator, Lint/Archetypen/Charts
- packages/opc/test/opc.test.ts – Paket-Roundtrip, Parts, Rels
- packages/core/test/core.test.ts – Farben, Einheiten, Ops-Registry, Themes, Lint, Metrics
- packages/cli/test/cli.test.ts – CLI-Befehle apply/lint/inspect/describe für pptx/docx/xlsx, `lint --target google`
- packages/mcp/test/mcp.test.ts – In-Memory-MCP-Client: Tool-Liste klein (< 8000 Zeichen), Ghost-Deck -> Füllen -> Inspect-Paging -> Lint, atomarer Fehlschlag, docx-Vorlage, xlsx-Archetyp, Pfadschutz (Dateien, out, Symlink, Bildpfade in vier Ops), describe, Preview mit Fake-Konverter und ohne LibreOffice, Google mit Mock-fetch
- packages/http/test/http.test.ts – Token-Pflicht, 401 ohne Token, Tool-Liste = MCP-Liste, Statuscodes, Body-Limit
- packages/pptx/test/helpers.ts – Testhelfer (run, fails, deckWith, reopen, slideXml, xml, png)
- packages/pptx/test/ops.test.ts – Operationskatalog (größte Suite)
- packages/pptx/test/anim.test.ts – Animationen
- packages/pptx/test/archetypes.test.ts – Layout-Archetypen
- packages/pptx/test/chart.test.ts – Diagramme
- packages/pptx/test/lint.test.ts – Lint-Regeln
- packages/pptx/test/picture-frame.test.ts – setPictureFrame (Zoom, Fokus, Deckkraft, Recrop)
- packages/pptx/test/roundtrip.test.ts – Abnahmetest: erzeugen, „von Hand“ ändern, per ID patchen, Rest bytegleich (plus echte PowerPoint-Dateien aus `.tmp/research`)
- packages/pptx/test/ergonomics.test.ts – Fehlermeldungen bei Union-Argumenten, `shadow: true`, automatische Textfarbe auf Füllungen, Overflow-Schwellen
- packages/docx/test/ops.test.ts – jede Operation gegen das erwartete XML, Word-Fallen (Zelle endet auf w:p, w:delText, eindeutige Ids, xml:space), atomarer Rollback
- packages/docx/test/addressing.test.ts – `kt:`-Ids, Index, Überschrift, Gliederungsnummer, Pfad, Gruppen
- packages/docx/test/roundtrip.test.ts – von Hand geändertes Dokument und zwei Word-Dateien: unberührte Parts bytegleich, fremdes Markup zeichengleich
- packages/docx/test/lint.test.ts – jede Lint-Regel, positiv und negativ
- packages/docx/test/templates.test.ts – sieben Vorlagen, Varianten, Ids, Summen, DIN-Maße (Form A/B, Falzmarken, `kt:info`)
- packages/docx/test/validate.test.ts – XSD-Validierung (tools/validate) für alle Operationen, Vorlagen und ergänzte Word-Dateien; ohne Schemas wird nur der XSD-Schritt ausgelassen

## tools
- tools/validate – OOXML-Validator (XSD via xmllint + Strukturprüfung): `validate.mjs`, `lib/`, `schemas/`. Akzeptierte Abweichung: `a:buSzPct` (Schema will "50%", PowerPoint schreibt Tausendstel, val 25000..400000).
- tools/preview – Vorschau-Bilder für pptx/docx/xlsx zur Layout-Kontrolle: `preview.sh`, `montage.py` (LibreOffice -> PDF -> PNG).
- tools/validate/morph-pairs.py – listet Morph-Übergänge und gemeinsame `!!`-Shapenamen je Folie.

## Nachtrag 2026-11-21 abends
- docx: neue Vorlagen `one-pager` (packages/docx/src/templates/onepager.ts) und `briefing` (templates/briefing.ts); `doc.create { theme: "auto", topic }`.
- xlsx: neue Archetypen `comparison-matrix` und `cashflow` in packages/xlsx/src/archetypes.ts.
- pptx: `deck.storyline` (Op zu storylines.ts), Tests packages/pptx/test/storyline-op.test.ts; examples/build-storyline-deck.ts.
- docs/design/research-morph-youtube-2.md: zweite, ungeprüfte Technik-Sammlung.
