#!/usr/bin/env bash
# Renders the slide screenshots that demo-midnight shows (examples/assets/*.png).
# Needs LibreOffice and pdftoppm (see tools/preview/README.md). Run from the repository root
# after `pnpm --filter @kontor/examples demo` has built the other four decks:
#   bash examples/make-screenshots.sh && pnpm --filter @kontor/examples demo
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$root/.tmp/preview/shots"
out="$root/examples/assets"
mkdir -p "$tmp" "$out"

# shot <deck.pptx> <page> <name> [dpi=110]: one page of a deck as PNG (110 dpi = about 1470 px wide)
shot() {
  local name; name="$(basename "$1" .pptx)"
  bash "$root/tools/preview/preview.sh" "$1" "$tmp/$name" >/dev/null 2>&1
  pdftoppm -png -r "${4:-110}" -f "$2" -l "$2" -singlefile "$tmp/$name/$name.pdf" "$out/$3"
}

# "Before": a slide of the first release, kept as a test fixture.
# The two slides shown large are rendered at twice the resolution; they are flat graphics and stay small.
shot "$root/packages/pptx/test/fixtures/phase1/demo-editorial.pptx" 3 before-kpi 220
shot "$root/out/demo-terra.pptx" 2 after-chart 220
for t in terra swiss stage; do shot "$root/out/demo-$t.pptx" 1 "after-$t"; done
ls "$out"
