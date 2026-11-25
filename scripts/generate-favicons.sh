#!/usr/bin/env bash
# Run with bash scripts/generate-favicons.sh; requires ImageMagick 6 (convert).
#
# Two steps, both nearest-neighbor (no smoothing anywhere):
#  1. Compose the 32x32 master tile, scripts/assets/favicon-tile.png: the
#     Psyduck face from scripts/assets/favicon-source.png on a teal rounded
#     tile with a 1 px gold rim. Outside the rounded corners is transparent.
#  2. Cut every shipped size from that tile. docs/favicon/README.md says which
#     scaling each size uses and why.
set -euo pipefail
cd "$(dirname "$0")/.."

SOURCE=scripts/assets/favicon-source.png
TILE=scripts/assets/favicon-tile.png
RIM='#E8B84A'
TEAL='#26545C'
TILE_SIZE=32

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# --- 1. The master tile -------------------------------------------------------

# The face: the 28x28 square at (10, 10) of the 48px artwork (eyes and bill,
# no feet), trimmed to its opaque bounding box. The transparent border makes
# -trim key on transparency rather than on whatever color the crop's corner is.
convert "$SOURCE" -crop 28x28+10+10 +repage \
    -background none -alpha background \
    -bordercolor none -border 1 -trim +repage "PNG32:$work/face.png"
read -r face_w face_h < <(identify -format '%w %h\n' "$work/face.png")
face_x=$(( (TILE_SIZE - face_w) / 2 ))
face_y=$(( (TILE_SIZE - face_h) / 2 ))

# The tile: an aliased rounded rectangle filling the canvas (radius 6, gold),
# and one inset 1 px inside it (radius 5, teal), so the gold shows as a 1 px
# rim. +antialias keeps every edge pixel either in or out.
convert -size "${TILE_SIZE}x${TILE_SIZE}" xc:none +antialias \
    -fill "$RIM" -draw "roundrectangle 0,0 $((TILE_SIZE - 1)),$((TILE_SIZE - 1)) 6,6" \
    -fill "$TEAL" -draw "roundrectangle 1,1 $((TILE_SIZE - 2)),$((TILE_SIZE - 2)) 5,5" \
    "$work/face.png" -geometry "+${face_x}+${face_y}" -composite \
    -strip "PNG32:$TILE"

# --- 2. The shipped sizes -----------------------------------------------------

# Whole multiples of 32 (32, 192, 512): every art pixel becomes an exact
# square of 1, 6 or 16 px.
scale_exact() { # <size> <output>
    convert "$TILE" -filter point -resize "${1}x${1}" -strip "PNG32:$2"
}
scale_exact 32 public/favicon-32x32.png
scale_exact 192 public/android-chrome-192x192.png
scale_exact 512 public/android-chrome-512x512.png

# 16, 48 and 180 (0.5x, 1.5x and 5.625x) cannot map the tile onto whole
# pixels, and nearest-neighbor then sizes the 1 px rim unevenly (48: 1 px on
# the left, 2 on the right; 16: kept on two sides, dropped on the other two).
# So each takes its face and teal from a nearest-neighbor sample of the tile,
# and has its rim and corners drawn again at its own size: an even rim
# (1, 2 or 6 px, the nearest whole number to 1 art pixel; 1 at 16, since half
# a pixel rounds to nothing), corner radii scaled from 6 and 5 and rounded
# down, and transparent outside.
retile() { # <size> <rim px> <outer radius> <inner radius> <sampled tile> <output>
    local size=$1 rim=$2 outer=$3 inner=$4 sampled=$5 output=$6
    local last=$((size - 1))
    convert -size "${size}x${size}" xc:none +antialias -fill "$RIM" \
        -draw "roundrectangle 0,0 $last,$last $outer,$outer" "$work/rim-$size.png"
    convert -size "${size}x${size}" xc:black +antialias -fill white \
        -draw "roundrectangle $rim,$rim $((last - rim)),$((last - rim)) $inner,$inner" \
        "$work/inner-$size.png"
    convert "$sampled" "$work/inner-$size.png" -alpha off -compose CopyOpacity -composite \
        "$work/inside-$size.png"
    convert "$work/rim-$size.png" "$work/inside-$size.png" -compose over -composite \
        -strip "PNG32:$output"
}

# 48 and 180: art pixels come out 1 or 2 px (48) and 5 or 6 px (180) wide.
# At 48 that unevenness is the price of a tile filling the icon; at 180 it is
# a sixth of an art pixel and cannot be seen.
convert "$TILE" -filter point -resize 48x48 "$work/sampled-48.png"
retile 48 2 9 7 "$work/sampled-48.png" public/favicon-48x48.png
convert "$TILE" -filter point -resize 180x180 "$work/sampled-180.png"
retile 180 6 33 28 "$work/sampled-180.png" public/apple-touch-icon.png

# 16: keep one art pixel of every 2x2 block, the top-left one (sample:offset
# 25). Of the two phases this one keeps the eyes white with their pupils and
# both nostrils of the bill; the other turns the eyes tan.
convert "$TILE" -define sample:offset=25 -sample 16x16 "$work/sampled-16.png"
retile 16 1 3 2 "$work/sampled-16.png" public/favicon-16x16.png

convert public/favicon-16x16.png public/favicon-32x32.png \
    public/favicon-48x48.png public/favicon.ico
