# tools/validate

XSD- und Struktur-Validierung von OOXML (.pptx/.docx/.xlsx). Keine npm-Abhängigkeiten, nur Node >= 20, `xmllint` (libxml2) und `unzip`.

```
tools/validate/fetch-schemas.sh                      # einmalig: lädt Schemas nach schemas/ (git-ignoriert)
node tools/validate/validate.mjs datei.pptx          # OK/FAIL pro Part, Exit 1 bei Fehlern
node tools/validate/validate.mjs datei.pptx --json   # Maschinen-Ausgabe;  -q = nur Fehler;  --max-errors N;  --keep
node tools/validate/test/selftest.mjs                # Selbsttest (Real-Fixtures + gezielt kaputte Kopien)
```

## Schemas
- `schemas/ecma/`: ECMA-376 5th ed. Part 4 (Transitional): pml, sml, wml, dml-*, vml-*, shared-*.
- `schemas/ext/`: Microsoft-Erweiterungen (p14, p15, p159, p16*, a14, w14, w15, w16cid, x14, x15, c14-17, cx, ...) aus dem
  docx4j-Repo (Tag fest verdrahtet; dort liegen die [MS-ODRAWXML]/[MS-PPTX]/[MS-XLSX]-XSDs). `build-schemas.mjs` passt sie an
  (Typ-Aliase 2nd -> 5th edition, Importe auf ECMA umbiegen) und erzeugt `schemas/all.xsd`; was libxml2 nicht kompiliert, steht in
  `schemas/skipped.txt`. Ein xmllint-Lauf validiert alle Parts gegen `all.xsd`.

## Was geprüft wird
- Schema je XML-Part (Root über `[Content_Types].xml`/Namespace; Rels und Content-Types eingeschlossen).
- **Markup Compatibility vorab** (`lib/mc.mjs`): `mc:AlternateContent` -> Fallback-Variante **und** zusätzlich Choice-Variante
  (Fehler dort sind mit `[mc:Choice]` markiert); `mc:Ignorable` entfernt; Attribute in Erweiterungs-Namespaces entfernt (ECMA deklariert
  sie nicht); Erweiterungs-Elemente bleiben nur in `ext`/`graphicData` oder unter anderen Erweiterungs-Elementen und werden dort gegen die
  MS-Schemas geprüft; `xml:space` wird überall zugelassen (Office schreibt es auch auf `x:t`).
- Struktur (`lib/structure.mjs`): Relationship-Ziele existieren, doppelte Rel-Ids, jeder Part hat einen Content-Type, Overrides zeigen auf
  existierende Parts, XML-Part mit OOXML-Root aber generischem Content-Type, `r:*`-Referenzen haben eine Relationship (leer = unset),
  keine doppelten Shape-IDs pro Folie/Layout/Master (auf der Fallback-Sicht), `spid` in `p:timing` zeigt auf existierende Shapes.

## Grenzen
- Übersprungen: Nicht-XML, VML-Legacy, customXml-Daten, Parts mit fremdem Root-Namespace.
- Attribute in Erweiterungs-Namespaces (z. B. `w14:paraId`) und Erweiterungs-Elemente außerhalb von Wildcard-Slots werden nicht geprüft.
- Die ECMA-XSDs sind strenger als Office: bekannte Abweichungen (z. B. `w:zoom` ohne `w:percent` im python-docx-Template,
  `mergeCell` in Excel-Styles) werden gemeldet; "Fehler" heißt nicht automatisch "Office öffnet es nicht".
- Keine Semantik-Checks (Formeln, Zahlenformate, Layout-Vererbung), keine Strict-Variante.
- Fixtures: siehe `test/fixtures/NOTICE.md` (MIT-Quellen).
