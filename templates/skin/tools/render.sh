#!/bin/sh
# Render every image listed in assets.tsv from its SVG source.
# Row: live path, width, height (the stock size from `revised-sdk baseline png-size`), screens, role.
# Source: src/<control>_<file name without .png>.svg when present (for file names that several
# controls share), else src/<file name without .png>.svg. Output: skin/<live path under /jci/gui/>.
# Run in the SDK image (it has rsvg-convert), from the project directory.
set -e
tail -n +2 assets.tsv | while IFS='	' read -r live w h screens role; do
  out=skin/${live#/jci/gui/}
  name=$(basename "$live" .png)
  src=src/$(basename "$(dirname "$(dirname "$live")")")_$name.svg
  [ -f "$src" ] || src=src/$name.svg
  mkdir -p "$(dirname "$out")"
  rsvg-convert -w "$w" -h "$h" -o "$out" "$src"
  echo "$out: $w $h"
done
