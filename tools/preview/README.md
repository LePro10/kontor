# tools/preview

Vorschau-Bilder für `.pptx/.docx/.xlsx` zur **Layout-Kontrolle**.

```
tools/preview/preview.sh datei.pptx [outdir]   # Standard-outdir: tools/preview/out/<name>/
```
Ergebnis: `<name>.pdf`, `page-N.png` (50 dpi) und `contact.png` (Kontaktbogen, max. 1600 px breit, höchstens 48 Seiten;
`PREVIEW_MAX_PAGES` ändert das). Pipeline: `soffice --headless --convert-to pdf` -> `pdftoppm -r 50 -png` -> Pillow
(venv in `tools/preview/.venv`, wird beim ersten Lauf angelegt).

Voraussetzungen: `brew install --cask libreoffice poppler`, Python 3. LibreOffice läuft mit eigenem Temp-Profil.

Hinweis: LibreOffice zeigt **keine Animationen und keinen Morph** und rendert Schriften/Effekte anders als PowerPoint. Das Werkzeug taugt
nur zur Layout-Kontrolle, nicht als Abnahme (`app` in docs/STATUS.md setzt nur der Nutzer).
