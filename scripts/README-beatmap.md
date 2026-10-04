# `beatmap.py` — beat maps from the waveform

Generates a rhythm-minigame chart (`public/beatmaps/<id>.json`, doc 26 §10.2)
from the song's own audio, on a **measured beat grid**: spectral-flux onsets →
tempo and phase fitted in continuous time over the whole song → a note on
every grid beat the audio supports, with the **lane chosen from which
frequency band carries that beat's onset** (kick → `down`, low-mid → `left`,
high-mid → `right`, highs → `up`). Lane-from-band rather than lane-at-random
is what makes a chart feel like the song.

The grid method is the title film's (`scripts/title-film/README.md`,
`page/cuts.js`): a beat is `offset + n × period`, two measured floating-point
numbers, computed for every `n` — never a rounded step added to itself. Its
BPM values are those songs'; nothing here borrows them.

It is the only thing that should ever write a chart. **Hand-editing the JSON is
the wrong fix for a chart that plays badly** — the generator is the thing that
should change, so that the next song is not wrong in the same way. A grid the
measurement gets wrong is overridden with a generator INPUT (below), never by
editing notes.

## Running it

It needs **numpy** and **ffmpeg** (ffmpeg decodes the mp3; numpy does
everything else). The venv is deliberately NOT committed. On a box without
pip, `python3 -m venv --without-pip` plus `get-pip.py` works.

```bash
python3 -m venv /tmp/beatenv && /tmp/beatenv/bin/pip install numpy
curl -o /tmp/stadium-rave.mp3 https://assets.tahatime.com/sound/custom/stadium-rave.mp3
/tmp/beatenv/bin/python scripts/beatmap.py \
    /tmp/stadium-rave.mp3 public/beatmaps/stadium-rave.json \
    --track custom/stadium-rave \
    --title "Stadium Rave" \
    --title-key story.rhythm.chart.stadiumRave \
    --playable-seconds 60 \
    --compare <previous chart, optional> \
    --audition /tmp/stadium-rave-audition
```

ffmpeg is `$FFMPEG`, `--ffmpeg`, or `ffmpeg` on `PATH` (the title film's
static build in `local-assets/tools/ffmpeg` is fine). Or, from the app root,
`pnpm run generate:beatmap -- <mp3> <out> …` with `PYTHON=/tmp/beatenv/bin/python`.

The **output file name is the chart id** — the game addresses a chart as
`beatmaps/<id>.json` and nothing else names it.

Its tests drive every step with synthetic audio of a known grid (phase
accuracy, 3:2 / 4:3 / octave harmonic selection, no drift over 150 s at a
non-integer frame lag, refusal on a real tempo change, byte-identical
re-runs, lane guards):

```bash
/tmp/beatenv/bin/python -m unittest discover -s scripts -p beatmap_test.py
```

## What is load-bearing in the output

Only `track`, `durationSec` and `notes[]` (`t` in seconds from the start of the
audio file, `lane`). Everything else — `version`, `id`, `title`, `titleKey`,
`bpm`, `beatSec`, `offsetSec`, `lanes`, `noteCount`, `generator`,
`playableSec` and the `analysis` block — is metadata the parser treats as
optional, and `strength` is used only to draw a louder note brighter. The game
must play correctly with all of it absent, and `beatmap.spec.ts` holds it to
that. **If this script ever needs the game to learn a new field, the field is
wrong**: regenerating a chart has to stay a data change.

`analysis` is what makes the chart reproducible and its grid checkable: the
source mp3's SHA-256, the decoded PCM's SHA-256 (a different ffmpeg that
decodes differently shows up here first), every analysis parameter, the
measured onset latency, every tempo candidate with its score, and the onset
residuals overall and per 30 s section. A re-run with identical input and
settings writes identical bytes: `beatmap_test.py` checks it, and the shipped
chart (sha256 `c0fa08af4777ed17…`) came out byte-identical from two more runs.

## How the grid is measured

1. **Onsets.** Hann STFT (1024 / hop 256 at 22 050 Hz), log-compressed,
   half-wave-rectified spectral flux, detrended over 0.4 s. A full-band
   envelope and a kick-band (0–150 Hz) one.
2. **Timestamps.** A flux peak does not mark the frame's start or centre: it
   lands when the onset is ~70% of the way into the window, the first frame
   that weighs it appreciably. `detector_latency` MEASURES that for the
   current window and hop, on a deterministic train of synthetic kicks,
   snares and hats swept across sub-hop positions: **31.3 ms** at 1024/256.
   Every onset time is `frame × hop / sr + latency`, refined to sub-frame by a
   parabola. The old script stamped frame starts at hop 512, which is why its
   notes were ~21 ms early.
3. **Candidates.** Autocorrelation peaks between 30 and 400 BPM, each with its
   ×2, ÷2, ×3/2 and ×2/3 relatives, kept inside 60–200 BPM.
4. **Search.** Each candidate's period (±1.5%, 121 steps) and phase (64 steps)
   against the beat envelope (full + kick band), in continuous time.
5. **Fit.** Weighted least squares of onset time on beat number over the
   whole song (strongest onset within min(60 ms, beat/8) of each beat,
   window shrinking to 4 × MAD over four passes). Hundreds of beats vote, so
   nothing accumulates.
6. **Choice.** `beat_evidence × tempo_prior`. Evidence is, per envelope (full
   and kick band), the mean and lower quartile of each beat's onset strength:
   the kick band and the quartile are what make a grid whose every other beat
   is empty lose (a 3:2 alias), and the log-normal prior (120 BPM, one octave)
   is what separates a tempo from its own octaves. Then the beat-or-off-beat
   phase is whichever half carries more of that evidence.
7. **One grid, or refuse.** Every 30 s section is searched and fitted ON ITS
   OWN; if those local grids spread more than 12 ms against the global one, or
   a local tempo would walk 12 ms off it across its section, the script
   refuses and exits 2. Residuals against the global grid alone cannot catch
   that — the beats that disagree just fail to match. A song that genuinely
   changes tempo needs a piecewise grid, which this script does not build
   until one does.

### Grid override

`--grid-bpm B` replaces the measured tempo (the phase is still measured, at
exactly that tempo); `--grid-offset S` also pins the first beat. The chart
records `analysis.grid.source: "override"`, so the override is part of the
reproducible command, never a hand edit. Stadium Rave uses NO override. Every
`Params` field (thresholds, window, hop, …) is also a `--flag`; whatever is
passed is written into `analysis.params`.

## Stadium Rave, measured (2026-10-04)

Source: `https://assets.tahatime.com/sound/custom/stadium-rave.mp3`, not
replaced or re-uploaded.

| | |
|---|---|
| source sha256 | `cf11c999953f8be29ff2a524a6bb01ad76592ed8ed3e047244ff3c422026ce0d` (3 706 029 bytes) |
| decoded PCM sha256 | `ad8e9fad6690962a64873b45754dfb67a69a461286eca8b22d51c920af0f76fd` (ffmpeg 7.0.2-static, mono s16le 22 050 Hz) |
| toolchain | Python 3.11.2, numpy 2.4.6 |
| params | defaults (`analysis.params` in the chart): win 1024, hop 256, beat threshold 0.10, accent 0.35 × 1.2 |
| onset latency | 31.30 ms |
| **tempo** | **125.0268 BPM — beat 479.897 ms** |
| **first beat** | **0.3370 s** |

Candidates (evidence → score): **125.03 BPM 0.319 → 0.318**, 62.51 0.417 →
0.268, 83.35 0.268 → 0.233, 93.77 0.165 → 0.155, 166.70 0.154 → 0.138,
187.49 0.149 → 0.121.

**The old README's guess was wrong twice.** 83.35 BPM is neither the tempo nor
its sub-harmonic, and the "real tempo ~166" was not either. Stadium Rave is
four-on-the-floor at 125: a kick on every beat (folded over the bar, the kick
band is strong on all four beats), a hat on every off-beat (the top band
peaks between the kicks), and enough syncopated accent that autocorrelation
peaks hardest at 1.5 beats (0.72 of lag 0, against 0.65 at the beat). 83.35 is
that **1.5 beats** — a 3:2 alias, not a sub-harmonic. So the
old chart put a note every 1.5 beats: of its 245 notes, 103 sat on beats, 104
on off-beats and 38 on sixteenths in between.

Onset residuals against the grid (313 matched beats): median **+0.28 ms**,
MAD 1.89 ms, drift −0.036 ms/min. Each 30 s section's own grid:

| section | local tempo | local beat vs global | walk across section | residual median |
|---|---|---|---|---|
| 0–30 s | 125.020 | −0.17 ms | 1.67 ms | +0.13 ms |
| 30–60 s | 125.034 | +0.43 ms | 1.75 ms | +0.88 ms |
| 60–90 s | 125.029 | −0.57 ms | 0.45 ms | −0.15 ms |
| 90–120 s | 125.024 | −0.26 ms | 0.65 ms | +0.28 ms |
| 120–150 s | 125.028 | +0.38 ms | 0.38 ms | +0.57 ms |

One grid, no tempo change: no piecewise grid.

**Notes against the nearest onset, before and after** (same detector for
both; ms, + = note late):

| window | old chart (83.35 BPM, frame starts) | new chart |
|---|---|---|
| start, 0–20 s | median −20.7, MAD 1.0, 28% within ±20 ms | median −0.2, MAD 2.2, 100% |
| middle, 67–87 s | median −21.0, MAD 0.8, 10% | median +0.3, MAD 1.5, 100% |
| end, 134–154 s | median −27.5, MAD 3.0, 0% | median −0.3, MAD 1.9, 100% |
| playable end, 40–60 s | median −21.4, MAD 0.8, 13% | median −0.9, MAD 1.5, 98% |

The old chart was ~21 ms early from the first note (frame-start stamping)
and slid another ~7 ms by the end. The new one is on the onset at both ends.

## Density and lanes

- **A note on every grid beat whose onset evidence** (envelope max within
  ±35 ms) **reaches 0.10.** 19 beats fall under it, all in the two
  breakdowns: 12 in 54–67 s and 7 in 139–145 s.
- **A half-beat note only as an ACCENT**: evidence ≥ 0.35 and ≥ 1.2 × both
  beats beside it. 30 of them: 13 in the 54–67 s break, where the kick thins
  and the off-beats carry the bar, 7 in the intro (6–14 s), the rest single. The
  off-beat hats are on every half-beat, so an unconditional half-beat note
  would be a second grid at 4 notes/s; this keeps the off-beats that stand
  OUT.
- **Lane from band onset, not band loudness.** Each band's own log flux,
  z-scored over the song, at the hit's flux-peak frame and the next.
  Loudness was the old measure, and on a grid that sits on the kicks it put
  77% of the notes on `left`: the bass under every beat is loud whether or
  not anything new hits there.
- **Guards**: no three identical arrows in a row, no same arrow within
  0.15 s (the `good` window is 140 ms), no two notes within 0.10 s.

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

## The shipped chart

`public/beatmaps/stadium-rave.json` — **323 notes over 0.337 s … 149.585 s**
of a 154.36 s track (2.09 notes/s), min gap 0.240 s (an accent), median
0.480 s (one beat), longest same-arrow run 2, min same-arrow gap 0.240 s.
Lanes: down 110, left 65, right 50, up 98. Per 15 s: 38 32 33 32 30 33 33 33
32 27.

A **run** is its first **135 notes** (down 39, left 36, right 23, up 37) and
ends at ~61.5 s (last note 59.844 s + miss window + tail); a flawless one pays
**135 × 3 + 150 = 555** Poké, between a pearl (140) and a big pearl (700) — the
same rate as ever, more notes. (Before: 245 notes, 98 in the minute, 444.)

`CLUB_PULSE` (`rhythm.config.ts`) is this grid in ms — `beatMs: 479.897`,
`offsetMs: 337` — so the room swells on the kick; `club-stage.spec.ts` fails
if a regenerated chart moves the grid and the pulse is not moved with it.

The audio is live at
`https://assets.tahatime.com/sound/custom/stadium-rave.mp3` and the `custom`
namespace is already in `sound/manifest.json` — **do not re-upload it.**

## Audition (click over audio)

`--audition DIR` writes five 20 s stereo WAVs: the song at −4.4 dB with a
**high click (2.2 kHz) on every note** and a quieter **low click (900 Hz) on
every grid beat**:

| file | span | what it covers |
|---|---|---|
| `stadium-rave-start.wav` | 0–20 s | the first notes |
| `stadium-rave-playable-mid.wav` | 20–40 s | the middle of the playable minute |
| `stadium-rave-playable-end.wav` | 45–65 s | the end of the minute, the 54–67 s accent break |
| `stadium-rave-later-mid.wav` | 90–110 s | after the minute |
| `stadium-rave-later-end.wav` | 134.4–154.4 s | the last notes and the fade |

Listen for a click that **flams** against the kick (two hits where there
should be one — a timing error of ~10 ms or more), for clicks that **drift**
off the kick from one end of a file to the other, and for accents that do not
land on something you can hear.

**Ear check status: NOT done.** These five files were generated for this
chart (2026-10-04), but the fleet box that generated them has no audio
playback, so nobody has listened to them. Everything above is numerical. A
human with headphones should run the command above and listen to all five
before treating the chart as auditioned.
