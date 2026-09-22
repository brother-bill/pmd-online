#!/usr/bin/env bash
# Stitch the captured beats into the title intro, per edit.json.
#
#   scripts/title-capture/stitch.sh [out-dir]
#
# out-dir defaults to local-assets/video in the TOP-LEVEL checkout (the same
# place capture.mjs writes `capture/`). Produces there:
#   title-intro.mp4   H.264 High, yuv420p, faststart, CRF 20 (capped so the
#                     19 s film stays under ~8 MB), AAC
#   title-intro.webm  VP9 + Opus, same picture
#   title-intro.jpg   poster: the film's first frame (the sky over the square)
#
# ffmpeg: $FFMPEG, else local-assets/tools/ffmpeg (see README), else PATH.
# The song: local-assets/sound/... if it is there, else the CDN.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP="$(cd "$HERE/../.." && pwd)"
# A fleet worktree lives under .claude/worktrees/<job>/ and is deleted after
# the job; outputs belong to the checkout it hangs off.
TOP_APP="$(echo "$APP" | sed -E 's#/\.claude/worktrees/[^/]+/#/#')"
OUT="${1:-$TOP_APP/local-assets/video}"
CAPTURE="$OUT/capture"
WORK="$OUT/.stitch"

pick() {
    local var="$1" name="$2"
    if [ -n "${!var:-}" ]; then echo "${!var}"
    elif [ -x "$TOP_APP/local-assets/tools/$name" ]; then echo "$TOP_APP/local-assets/tools/$name"
    else command -v "$name" || { echo "no $name — see README" >&2; exit 1; }
    fi
}
FF="$(pick FFMPEG ffmpeg)"
FP="$(pick FFPROBE ffprobe)"

edit() { node -e "const e=require('$HERE/edit.json'); console.log($1)"; }
FPS="$(edit e.fps)"
DUR="$(edit e.duration)"
FADE_ST="$(edit e.fade.start)"
FADE_D="$(edit e.fade.duration)"
SONG_URL="$(edit e.song)"

rm -rf "$WORK"
mkdir -p "$WORK"
node "$HERE/stitch-plan.mjs" "$CAPTURE" "$WORK"

SONG="$TOP_APP/local-assets/${SONG_URL#https://assets.tahatime.com/}"
if [ ! -f "$SONG" ]; then
    SONG="$WORK/song.mp3"
    curl -fsSL "$SONG_URL" -o "$SONG"
fi

# ── 1. the picture: every clip trimmed, cropped, cut together, subtitled ──
args=()
while IFS= read -r input; do
    if [[ "$input" == concat:* ]]; then
        args+=(-f concat -safe 0 -i "${input#concat:}")
    else
        args+=(-i "$input")
    fi
done < "$WORK/inputs.txt"

"$FF" -hide_banner -loglevel error -y "${args[@]}" \
    -filter_complex_script "$WORK/graph.txt" -map '[out]' \
    -r "$FPS" -t "$DUR" -c:v libx264 -preset slow -crf 10 -pix_fmt yuv420p \
    "$WORK/master.mp4"

AUDIO="afade=t=out:st=$FADE_ST:d=$FADE_D,atrim=0:$DUR"

# ── 2. the deliverables ──────────────────────────────────────────────────
"$FF" -hide_banner -loglevel error -y -i "$WORK/master.mp4" -i "$SONG" \
    -map 0:v -map 1:a -af "$AUDIO" -t "$DUR" \
    -c:v libx264 -profile:v high -preset slow -crf 20 -maxrate 3000k -bufsize 6000k \
    -pix_fmt yuv420p -r "$FPS" -movflags +faststart \
    -c:a aac -b:a 192k \
    "$OUT/title-intro.mp4"

"$FF" -hide_banner -loglevel error -y -i "$WORK/master.mp4" -i "$SONG" \
    -map 0:v -map 1:a -af "$AUDIO" -t "$DUR" \
    -c:v libvpx-vp9 -crf 32 -b:v 3000k -row-mt 1 -deadline good -cpu-used 2 \
    -pix_fmt yuv420p -r "$FPS" \
    -c:a libopus -b:a 160k \
    "$OUT/title-intro.webm"

"$FF" -hide_banner -loglevel error -y -i "$WORK/master.mp4" -frames:v 1 -q:v 2 "$OUT/title-intro.jpg"

for f in title-intro.mp4 title-intro.webm title-intro.jpg; do
    printf '%-18s %8s bytes\n' "$f" "$(stat -c %s "$OUT/$f")"
done
"$FP" -hide_banner -v error -show_entries format=duration,size,bit_rate:stream=codec_name,profile,width,height,pix_fmt,r_frame_rate \
    -of compact "$OUT/title-intro.mp4"
