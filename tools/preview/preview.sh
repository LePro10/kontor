#!/usr/bin/env bash
# preview.sh <file.pptx|docx|xlsx> [outdir]
# LibreOffice -> PDF -> PNG per page (50 dpi) + contact sheet (contact.png, max 1600 px wide).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
in="${1:?usage: preview.sh <file> [outdir]}"
[ -f "$in" ] || { echo "no such file: $in" >&2; exit 2; }
base="$(basename "${in%.*}")"
out="${2:-$here/out/$base}"
mkdir -p "$out"; rm -f "$out"/page-*.png "$out/contact.png"
SOFFICE="$(command -v soffice || true)"
[ -n "$SOFFICE" ] || SOFFICE="/Applications/LibreOffice.app/Contents/MacOS/soffice"
[ -x "$SOFFICE" ] || { echo "LibreOffice not found (brew install --cask libreoffice)" >&2; exit 2; }
command -v pdftoppm >/dev/null || { echo "pdftoppm not found (brew install poppler)" >&2; exit 2; }
PY="$here/.venv/bin/python"
if [ ! -x "$PY" ]; then
  py3="$(command -v python3.15 || command -v python3)"
  "$py3" -m venv "$here/.venv" && "$here/.venv/bin/pip" -q install pillow
fi
# own profile dir: avoids lock/first-start problems and does not touch the user's LibreOffice profile
profile="$(mktemp -d)"; trap 'rm -rf "$profile"' EXIT
"$SOFFICE" -env:UserInstallation="file://$profile" --headless --convert-to pdf --outdir "$out" "$in" >/dev/null 2>&1 || true
pdf="$out/$base.pdf"
[ -f "$pdf" ] || { echo "conversion failed: no PDF produced for $in" >&2; exit 1; }
pdftoppm -r 50 -png "$pdf" "$out/page"
pages=("$out"/page-*.png)
"$PY" "$here/montage.py" "$out/contact.png" "${pages[@]}"
echo "pages: ${#pages[@]}  dir: $out"
