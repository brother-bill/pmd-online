#!/usr/bin/env bash
# Run with bash scripts/generate-favicons.sh; requires ImageMagick 6 (convert).
set -euo pipefail
cd "$(dirname "$0")/.."

# Original 48px ICO artwork. Focus on the eyes and bill, cropping out the feet
# and surrounding space. Nearest-neighbour scaling preserves the pixel art and
# keeps both eyes distinct even in the 16px tab icon.
for size in 16 32 48 180 192 512; do
    case "$size" in
        180) output=public/apple-touch-icon.png ;;
        192|512) output="public/android-chrome-${size}x${size}.png" ;;
        *) output="public/favicon-${size}x${size}.png" ;;
    esac
    convert scripts/assets/favicon-source.png -crop 28x28+10+10 +repage \
        -filter point -resize "${size}x${size}" -strip "PNG32:$output"
done

convert public/favicon-16x16.png public/favicon-32x32.png \
    public/favicon-48x48.png public/favicon.ico
