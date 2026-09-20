# `beatmap.py` — beat maps from the waveform

Generates a rhythm-minigame chart (`public/beatmaps/<id>.json`, doc 26 §10.2)
from the song's own audio. Spectral-flux onsets → tempo by autocorrelation →
beat phase by comb filter → one note per beat, with the **lane chosen from
which frequency band carries that beat's energy** (kick → `down`, low-mid →
`left`, high-mid → `right`, highs → `up`). Lane-from-band rather than
lane-at-random is what makes a chart feel like the song.

It is the only thing that should ever write a chart. **Hand-editing the JSON is
the wrong fix for a chart that plays badly** — the generator is the thing that
should change, so that the next song is not wrong in the same way.

## Running it

It needs **numpy** and **ffmpeg on `PATH`** (ffmpeg decodes the mp3; numpy does
everything else — librosa would be four lines and a 60 MB dependency). The venv
is deliberately NOT committed:

```bash
python3 -m venv /tmp/beatenv && /tmp/beatenv/bin/pip install numpy
/tmp/beatenv/bin/python scripts/beatmap.py \
    /path/to/stadium-rave.mp3 public/beatmaps/stadium-rave.json \
    --track custom/stadium-rave \
    --title "Stadium Rave" \
    --title-key story.rhythm.chart.stadiumRave
```

The **output file name is the chart id** — the game addresses a chart as
`beatmaps/<id>.json` and nothing else names it.

Or, from the app root, `pnpm run generate:beatmap -- <mp3> <out> …` with a
python on `PATH` that has numpy (`PYTHON=/tmp/beatenv/bin/python` to point it
at the venv).

## What is load-bearing in the output

Only `track`, `durationSec` and `notes[]` (`t` in seconds from the start of the
audio file, `lane`). Everything else — `version`, `id`, `title`, `titleKey`,
`bpm`, `beatSec`, `offsetSec`, `lanes`, `noteCount`, `generator`, and
`playableSec` — is metadata the parser treats as optional, and `strength` is
used only to draw a louder note brighter. The game must play correctly with all
of it absent, and `beatmap.spec.ts` holds it to that. **If this script ever
needs the game to learn a new field, the field is wrong**: regenerating a chart
has to stay a data change.

## `playableSec` — how long the GAME is, as opposed to the song

`--playable-seconds 60` writes `"playableSec": 60`, which is how much of the
chart a run plays. Stadium Rave is a 154 s track and a **60 s game**: the owner
asked for "only 1 minute for now" after the first playtest, and the run had
been ending two and a half minutes in, which reads as never.

The cut happens in the game (`clipBeatmap`), not here — **every note is still
written**. That is deliberate: the run is capped at `RHYTHM.runCapMs`
regardless, `playableSec` can only ask for *less* than that cap, and keeping
the tail in the file means lengthening the game later is one config number
rather than a regeneration you need the mp3 for. Clipping the notes out of the
tally (rather than stopping a machine that is still holding them) is what keeps
the accuracy, the full-combo bonus and the payout talking about the same
minute — see `beatmap.ts`.

## Two things to know before you re-tune it

1. **The tempo estimate is the sub-harmonic.** On Stadium Rave, autocorrelation
   scores 83.35 BPM about 7× better than 161.5 — which is what four-on-the-floor
   does to a tempo estimator. The real musical tempo is very likely ~166. The
   doubling is deliberately *not* forced: a wrong forced double puts every
   off-beat note on silence. Instead a note goes on every beat **plus** the
   half-beat between them wherever the onset strength supports it (threshold
   `0.14`), so density follows the music — dense through the busy sections,
   sparse through the breakdowns. **If a chart feels sluggish, lower that
   off-beat threshold; do not trust a doubled tempo.**

2. **Lane spread is not uniform, by design.** The band is z-scored per band
   (raw sums put ~70% of a chart on one lane, because the top band has far more
   FFT bins), and there is a guard against three identical arrows in a row.
   Stadium Rave still comes out up-heavy: up 98, left 69, down 48, right 30 of
   245. That is the song. If it plays badly, change the band edges or the
   z-scoring here — not the JSON.

## The shipped chart

`public/beatmaps/stadium-rave.json` — 245 notes over 0.56 s … 149.56 s of a
154.36 s track (~1.59 notes/s), min gap 0.348 s, median 0.720 s, no same-lane
repeat under 0.2 s, ~25 notes per 15 s bucket. It declares
`"playableSec": 60`, so a **run** is its first 98 notes and ends at ~61.6 s
(last note + miss window + tail); a flawless one pays 444 Poké. The audio is already live at
`https://assets.tahatime.com/sound/custom/stadium-rave.mp3` and the `custom`
namespace is already in `sound/manifest.json` — **do not re-upload it.**
