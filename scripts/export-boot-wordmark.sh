#!/usr/bin/env bash
# The boot wordmark (doc 40 §1.1): the PMD Online mark the loading screen and
# the pre-boot splash draw, cut from the title film's own logo render.
#
#   node scripts/title-film/render.mjs v-town-final --logo town-final --dpr 4
#   bash scripts/export-boot-wordmark.sh [master.png]
#
# Requires ImageMagick 6 (convert) with WebP. Writes:
#   local-assets/ui/wordmark.png      560 px wide, transparent → feature/ui/wordmark.png
#   local-assets/ui/wordmark@2x.png  1120 px wide, transparent → feature/ui/wordmark@2x.png
#   src/index.html                    the splash's inline WebP, rewritten in place
#
# 560 is BOOT_WORDMARK_WIDTH (title-registry.ts), the mark's width in design
# px; the 4x render (1370 px of mark) is what makes the 2x file a downscale.
# The inline copy is the 1x size as lossy WebP: PNG8 bands the face's
# gradient, and the data URI has to stay under 20 KB (app.component.spec.ts).
set -euo pipefail
cd "$(dirname "$0")/.."

master="${1:-local-assets/video/film/logo-town-final@4x.png}"
if [[ ! -f "$master" ]]; then
    echo "no master at $master — render it first:" >&2
    echo "  node scripts/title-film/render.mjs v-town-final --logo town-final --dpr 4" >&2
    exit 1
fi

out=local-assets/ui
mkdir -p "$out"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

convert "$master" -trim +repage "$tmp/mark.png"
for width in 560 1120; do
    name=wordmark.png
    [[ $width == 1120 ]] && name=wordmark@2x.png
    convert "$tmp/mark.png" -filter Lanczos -resize "${width}x" -strip \
        -define png:compression-level=9 "PNG32:$out/$name"
    identify -format "$out/$name  %wx%h  %b\n" "$out/$name"
done

convert "$tmp/mark.png" -filter Lanczos -resize 560x -strip -quality 70 \
    -define webp:alpha-quality=80 -define webp:method=6 "$tmp/inline.webp"

node -e '
const fs = require("fs");
const [file, webp] = process.argv.slice(1);
const uri = "data:image/webp;base64," + fs.readFileSync(webp).toString("base64");
const html = fs.readFileSync(file, "utf8");
const re = /(<img id="pmd-boot-wordmark"[^>]*?src=")[^"]*(")/;
if (!re.test(html)) throw new Error("no #pmd-boot-wordmark img in " + file);
fs.writeFileSync(file, html.replace(re, (_, a, b) => a + uri + b));
console.log(`${file}  inline wordmark ${uri.length} chars`);
' src/index.html "$tmp/inline.webp"
