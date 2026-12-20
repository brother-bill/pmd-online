# 72: Stadium rhythm charts, timing and the dance floor

_Provenance: written 2026-11-04 in a direct polish lane (owner request: better
UI, centered arrows, timing that matches the song, beat maps from real audio
analysis, a format for future songs, the song name on screen, friends who can
shake each other's screen). Supersedes the beatmap format in
[doc 26 §10.2](26-minigames.md); the rest of doc 26 §10 (scoring, payout,
sync, the lobby) stands._

## 1. Adding a song (the owner's part)

**Give the agent three things:**

1. The audio file: mp3, ogg or wav. The whole song, as players will hear it.
2. The title players should see (for example "Stadium Rave").
3. The credit line: artist, source and license, for example
   `"Stadium Rave A" by Mark Governor (APM Music)`.

That is all. Everything below is the agent's work, and the commands are here
so it is the same work every time.

**The agent then runs, from `apps/pmd-online/`:**

```bash
# Once per machine: the pinned analysis toolchain (Python 3.12, ffmpeg on PATH).
python3 -m venv ~/.venvs/pmd-rhythm
~/.venvs/pmd-rhythm/bin/pip install -r scripts/rhythm-chart/requirements.txt

# Build the chart. <slug> is kebab-case and becomes the file name, the chart id and the track id.
PYTHON=~/.venvs/pmd-rhythm/bin/python pnpm run rhythm:chart -- \
  ~/Downloads/<song>.mp3 public/beatmaps/<slug>.json \
  --id <slug> --title "<Title>" --credit "<credit line>" \
  --track custom/<slug> --title-key story.rhythm.chart.<camelSlug> \
  --playable-seconds 60 --audition /tmp/<slug>-audition

# Gate: the format, the registry and the files agree.
pnpm run rhythm:validate
```

Then, by hand:

1. Add a row to `RHYTHM_SONGS` in `src/app/features/rhythm/config/rhythm.config.ts`:
   `{ id: '<slug>', titleKey: 'story.rhythm.chart.<camelSlug>', difficulty: 'normal' }`.
2. Add `story.rhythm.chart.<camelSlug>` to `public/i18n/en.json`, `es.json`
   and `ja.json` (a song title is usually the same in all three), then run
   `pnpm run i18n:state`.
3. Have a maintainer upload the audio to the CDN as `sound/custom/<slug>.mp3`
   and add its row to `sound/manifest.json`; sound is managed by hand
   ([asset pipeline](../asset-pipeline.md)). This is the only CDN write.
4. Listen to the audition WAVs with headphones. `--audition` writes three
   20 s excerpts (the start, the middle and the end of the song) with a low
   click on every beat of the grid and a high click on every `normal` note.
   If the clicks sit on the kick at the end as well as the start, the chart
   is right. If the
   whole grid is off by a constant, re-run with `--grid-offset <seconds>`;
   if it drifts, with `--grid-bpm <bpm>`. Both are recorded in the chart's
   `generator` block.

**Re-running is safe.** The same audio, flags and requirements write the same
bytes (the unit test checks it), so a chart can be rebuilt at any time and a
diff shows only what changed.

## 2. The format (v2)

One JSON file per song in `public/beatmaps/<id>.json`, validated by
`validateRhythmChart` (`src/app/features/rhythm/lib/rhythm-chart.ts`),
which reports every problem with its path rather than the first one.

| Field | Meaning |
|---|---|
| `format`, `version` | `"pmd-rhythm-chart"`, `2`. A file without `format` is read as the old v1 shape. |
| `id` | kebab-case, equal to the file name. |
| `title`, `titleKey?` | What players see; `titleKey` (a `story.*` key) wins when present. |
| `credit` | Artist, source, license. Shown on the title card. Required. |
| `audio` | `track` (MusicService id, `<game>/<slug>`), `durationMs`, `sha256?` of the file the chart was cut from. |
| `timing` | `bpm`, `offsetMs` (beat 0), `beatsPerBar`, `downbeatBeat?`, `tempoChanges: [{ atMs, bpm }]` (empty for one tempo). `beatTimeMs(timing, beat)` reads it, piecewise. |
| `playableMs?` | How much of the song a run plays (the run cap still applies). |
| `preview` | `{ startMs, lengthMs }`, a loopable excerpt for a future song picker. |
| `sections` | `[{ name, startMs, endMs, bars?, energy? }]`, names `intro / verse / build / drop / break / outro`, tiling the song with no gap. |
| `difficulties` | `easy?`, `normal` (required), `hard?`, each `{ notes }`. |
| a note | `[timeMs, lane, "tap"]` or `[timeMs, lane, "hold", lengthMs]`; lanes `left / down / up / right`; in time order; a lane is busy until the previous note (or hold) ends plus the `good` window. |
| `generator?` | What built it and how: script, library versions, parameters, the measured grid and its error. Informational. |

Notes per difficulty are a time-ordered list, so a chart can also be written
or corrected by hand; the validator is the same gate either way.

**Not used yet, on purpose:** holds parse and validate but play as a tap on
their head (the generator writes none). `easy` and `hard` are in every chart,
but runs play `normal` (`RHYTHM_SONGS[].difficulty`); a picker is a later UI
change, not a format change.

## 3. How the chart is measured

`scripts/rhythm-chart/build_chart.py` (librosa 0.11, pinned in
`requirements.txt`, run with `python -I`; tests:
`python -I scripts/rhythm-chart/test_build_chart.py`):

1. **Onsets.** Mel spectrogram onset envelopes, the full band plus four bands
   (kick, low-mid, mid, high). Peaks are picked with a sub-frame
   (parabolic) estimate, then shifted by the detector's own latency,
   measured on synthetic drums (34.8 ms at the shipped settings).
2. **The grid.** librosa's `beat_track` gives a seed tempo; ×2, ½, 1.5 and
   2/3 of it are candidates too. Each candidate is grid-searched over
   period (±1.5%) and phase, refined by weighted least squares against the
   onsets it matches, and scored by evidence times a log-normal prior at
   120 BPM, so a half-time reading of a dance track loses to the real one.
3. **Drift.** The song is re-fitted in 30 s sections. A section that walks
   more than 12 ms from the global grid becomes a `tempoChanges` entry;
   otherwise the song keeps one tempo.
4. **Bars and sections.** The downbeat is the phase where chroma changes
   and the low band peak; sections come from `librosa.segment.agglomerative`,
   snapped to 4-bar boundaries, labeled by energy relative to the median
   piece.
5. **Notes.** Per difficulty, beat slots (every 1, 2 or 4 beats by section)
   keep a note when the onset strength there clears the difficulty's
   threshold (easy 0.12, normal 0.10, hard 0.08); in the sections that allow
   it (normal: drops; hard: everything but the intro and outro) a half beat
   also gets one when its onset is strong in itself and against the beats
   beside it. Notes closer than 100 ms are dropped. Lanes come from a Mulberry32 stream seeded by
   `fnv1a("<id>:<difficulty>")` (the same RNG as `@singularity/pmd-contracts`),
   weighted toward the band that hit, never the same lane within 150 ms and
   never three in a row.

### Stadium Rave, as shipped

| | |
|---|---|
| Tempo | **125.0267 BPM** (beat 479.90 ms), one tempo, `tempoChanges: []` |
| Beat 0 | **338.4 ms**, downbeat on beat 2 |
| Fit | 273 matched beats, residual median 0.49 ms, MAD 2.08 ms |
| Drift | 30 s section fits within ±1.12 ms of the global grid (worst walk 2.63 ms) |
| Cross-check | the old numpy script measured 125.0268 / 337 ms (1.4 ms apart); librosa's `beat_track` alone said 126.05, which would be ~0.5 s off by the end of a 60 s run |
| Sections | intro 0–9.0 s, build –16.7, drop –62.7, build –70.4, drop –147.2, outro –154.4 |
| Notes | easy 150, normal 308 (117 in the 60 s a run plays), hard 392 |

The club's light pulse (`CLUB_PULSE` in `rhythm.config.ts`) runs on the same
grid, and `club-stage.spec.ts` holds the two equal.

## 4. Timing at runtime

What used to make the song feel off, and what replaced it
(`src/app/features/rhythm/lib/rhythm-clock.ts`, `RhythmService`):

- **The clock is the audio, smoothed.** `HTMLMediaElement.currentTime` moves
  in steps (a few ms in Chrome, tens elsewhere). `AudioClockFilter` keeps a
  line through the readings at the playback rate, nudged 12% of each
  reading's error, snapped when a reading is more than 80 ms off (a seek, a
  stall), and never running backwards.
- **Output latency.** The element's position is what was handed to the
  device, not what is heard. `heardMs` takes away the AudioContext's
  `baseLatency + outputLatency` (capped at 300 ms) and the player's
  calibration.
- **Presses are judged when they happened.** A key or touch is judged at
  its `Event.timeStamp` on the smoothed clock, not on the next frame's
  reading; the pad is polled each frame.
- **A solo start waits for the music, but never freezes for it.** The run
  reuses the club's audio element and holds the notes until the seek to 0 has
  landed and playback reports `playing`. If the browser refuses, or the
  element says it is playing but its position does not move for 1.5 s (no
  audio device, a fetch that never lands, a stall mid-song), the run carries
  on by the wall clock from where it stood. If the music then starts moving,
  it is seeked to where the run is and the audio clock takes over again.
- **Calibration, per device.** Settings, Audio, Rhythm timing:
  −250..+250 ms in 5 ms steps, stored in this browser's localStorage
  (`RhythmCalibrationService`), never in the save, because the delay
  belongs to the headphones or TV, not the player. Positive means "the
  music reaches me late" and holds the notes back to match.
- **Judge windows** stay in `RHYTHM.windows` (`rhythm.config.ts`): perfect
  45, great 90, good 140, miss 185 ms. They were not the problem; the clock
  was.
- **Drift log.** Every 16 beats a dev or e2e build prints
  `[rhythm-drift]` (the beat's grid time against the smoothed clock, the
  raw element and the AudioContext's own clock), and
  `__pmdTestApi.rhythmDrift()` returns the samples and a summary (median,
  worst, trend in ms per minute). Tuning lives in `BALANCE.stadiumClock`.

## 5. The highway

`RhythmHighwayComponent` and `RhythmArrowComponent` (overlays/rhythm/):

- **Arrows are vector art**: one chunky arrow in a 100×100 box (ink outline,
  lane-colored body, light and shade halves, a glint), turned per lane. The
  same arrow is the note, the receptor (a dark socket ringed in the lane
  color, filled in while pressed), the legend and the friends' previews.
- **Exact centering.** Each lane holds its receptor and its notes; both are
  placed at `left: 50%` and at their fraction of the lane's height
  (`RHYTHM_HIT_FRACTION`, 0.794), translated by half their own size, and the
  arrow's size is a share of the lane (`min(72cqw, 22cqh, 104px)`). A note at
  progress 1 is on the receptor's center to the pixel at any size. The hit
  band sits behind the sockets instead of a line drawn through them.
- **Feedback**: a burst ring per hit (two rings for a perfect), a red wash
  down the lane for a miss, the judgment word and combo in the middle of
  the highway, the receptors breathing on the beat, and a title card (the
  song name and credit) over the count-in. The song name is also in the top
  bar for the whole run.
- **Reduced motion** (`prefersReducedMotion()`, which honors the in-game
  setting): nothing scales, pulses or shakes; feedback is opacity only.
- The receptors are `libGameBtn` buttons (one per lane, named, `pointerdown`),
  so the overlay's raw-control allowlist entry is gone.

## 6. The dance floor: shakes and cheers

In a shared run, each friend's preview (up to three) shows their name, score,
combo, recent judgment pips and their latest judgment as a word, and is a
button:

| Input | Shake a friend | Cheer everyone |
|---|---|---|
| Mouse / touch | click or tap their preview | the Cheer button |
| Keyboard | 1, 2, 3 (preview order) | C |
| Pad | LB / RB pick (gold frame), RT shakes | LT |

The friend's stage jolts for 420 ms with a banner ("Azurill shook your
screen!"); a cheer shows a banner only. Under reduced motion a shake is a gold
frame that fades instead. Both are said once in their own polite live region.

**Wire.** `{ kind: 'nudge', runId, act: 'shake' | 'cheer' }` on the existing
rhythm channel (`RHYTHM_VERSION` unchanged: a build without it drops it at
`parseRhythmMessage`), a shake sent to its target only. It rides the world
relay's generic `rhythm` action too.

**Limits** (`BALANCE.stadiumNudge`): our sends cool down 4 s per friend
shaken, 3 s per cheer and 1.2 s across both; every sender is held to 3
played nudges per 5 s on arrival whatever its own client says, and only a
dancer with a live row in the run we are dancing in is heard. Nudges are
cosmetic: nothing reads them for scoring.

## 7. Open items

- none (not approved: §2 calls each a later UI change, with no owner
  request) A difficulty picker (runs play `normal`), a song picker for the
  charts' `preview` excerpts, and holds that play as holds rather than as a
  tap on their head.
