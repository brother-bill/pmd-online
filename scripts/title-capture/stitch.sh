#!/usr/bin/env bash
# Stitch the captured beats into the title intro, per edit.json.
#
#   scripts/title-capture/stitch.sh [out-dir]
#
# out-dir defaults to local-assets/video in the TOP-LEVEL checkout (the same
# place capture.mjs writes `capture/`). Produces there:
#   title-intro.mp4   H.264 High, yuv420p, faststart, CRF 20 (rate-capped so
#                     a ~40 s film stays around 12 MB), AAC
#   title-intro.webm  VP9 + Opus, same picture
#   title-intro.jpg   poster: the frame at edit.json `poster` seconds (not the
#                     first frame — that one is inside the fade-in)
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
SONG_URL="$(edit e.song.url)"
SONG_OFFSET="$(edit 'e.song.offset ?? 0')"
SONG_IN="$(edit 'e.song.fadeIn ?? 0')"
SONG_LUFS="$(edit 'e.song.loudness ?? -16')"

rm -rf "$WORK"
mkdir -p "$WORK"
node "$HERE/stitch-plan.mjs" "$CAPTURE" "$WORK"
plan() { node -e "const e=require('$WORK/plan.json'); console.log($1)"; }
DUR="$(plan e.duration)"
END_ST="$(plan e.endingStart)"
END_D="$(edit e.ending.seconds)"
POSTER_AT="$(plan e.poster)"

SONG="$TOP_APP/local-assets/${SONG_URL#https://assets.tahatime.com/}"
if [ ! -f "$SONG" ]; then
    SONG="$WORK/song.mp3"
    curl -fsSL "$SONG_URL" -o "$SONG"
fi

# ── 1. the picture: every clip trimmed, cropped, joined, titled, faded ───
args=()
while IFS= read -r input; do
    args+=(-i "$input")
done < "$WORK/inputs.txt"

"$FF" -hide_banner -loglevel error -y "${args[@]}" \
    -filter_complex_script "$WORK/graph.txt" -map '[out]' \
    -r "$FPS" -t "$DUR" -c:v libx264 -preset slow -crf 10 -pix_fmt yuv420p \
    "$WORK/master.mp4"

# ── 2. the sound ─────────────────────────────────────────────────────────
# The song is cut from `offset`, faded in, brought to one loudness (so the
# film is not louder than the title theme that follows it — the app also
# caps the film's gain, but the file itself should be sane), and faded out
# over the same seconds as the picture fades to white.
AUDIO="atrim=start=$SONG_OFFSET,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=$SONG_IN,"
AUDIO+="loudnorm=I=$SONG_LUFS:TP=-1.5:LRA=11,"
AUDIO+="afade=t=out:st=$END_ST:d=$END_D,atrim=0:$DUR"

# ── 3. the deliverables ──────────────────────────────────────────────────
"$FF" -hide_banner -loglevel error -y -i "$WORK/master.mp4" -i "$SONG" \
    -map 0:v -map 1:a -af "$AUDIO" -t "$DUR" \
    -c:v libx264 -profile:v high -preset slow -crf 20 -maxrate 2600k -bufsize 5200k \
    -pix_fmt yuv420p -r "$FPS" -movflags +faststart \
    -c:a aac -b:a 160k \
    "$OUT/title-intro.mp4"

"$FF" -hide_banner -loglevel error -y -i "$WORK/master.mp4" -i "$SONG" \
    -map 0:v -map 1:a -af "$AUDIO" -t "$DUR" \
    -c:v libvpx-vp9 -crf 32 -b:v 2200k -row-mt 1 -deadline good -cpu-used 2 \
    -pix_fmt yuv420p -r "$FPS" \
    -c:a libopus -b:a 128k \
    "$OUT/title-intro.webm"

"$FF" -hide_banner -loglevel error -y -ss "$POSTER_AT" -i "$WORK/master.mp4" -frames:v 1 -q:v 3 "$OUT/title-intro.jpg"

for f in title-intro.mp4 title-intro.webm title-intro.jpg; do
    printf '%-18s %8s bytes\n' "$f" "$(stat -c %s "$OUT/$f")"
done
"$FP" -hide_banner -v error -show_entries format=duration,size,bit_rate:stream=codec_name,profile,width,height,pix_fmt,r_frame_rate \
    -of compact "$OUT/title-intro.mp4"
