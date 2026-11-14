# Colosseum crowd: half the seats, smooth hops, shinies and legends (2026-10-28)

Owner, 2026-10-27: "we don't need so many rows of a crowd. It's lagging or
they aren't animated that well (very choppy). Maybe halve the amount of
audience members. Maybe add some more variance too like legendaries or
shinies …". The design is in doc 64 §8.2 ("As built"). This folder holds the
1440p screenshots and the frame times.

## Screenshots (2560 × 1440, DPR 1)

| | Before | After |
|---|---|---|
| 2D, the Finale (30v30) mid-bout | `before-2d-finale-bout.jpg` (1,270 bodies) | `after-2d-finale-bout.jpg` (632 bodies, 18 shiny, 3 legends in the north stand) |
| 3D, the Finale bowl at rest | `before-3d-finale.jpg` | `after-3d-finale.jpg` (Latios in the north stand's front tier) |
| 2D, the opener's bowl | | `after-2d-opener.jpg` (377 of 756 seats) |

## Frame times

Taken with `scripts/probe-colosseum-crowd.cjs` (a one-off probe, deleted
2026-11-14; git history has it) against the e2e build of
`main` (3d454c81) and of this branch. The Finale is bout 8, card seed 7, an
exhibition at 1× with the presenter's tier pinned `high`, so the crowd
stays live the whole bout.

**Read these as relative, not absolute.** The box that took them (the fleet
box: WSL2, no GPU device, a 4-CPU cgroup) draws through SwiftShader, Chrome's
software rasterizer. A full 2560 × 1440 frame costs it about 100 ms whatever
is on screen, so neither build gets near 60 fps here, and run-to-run noise
is ±10 ms. A 60 fps measurement needs a machine with a GPU. The probe takes
a base URL, so it runs there unchanged.

The Finale, 2D only. The presenter's own report covers the whole bout, in ms
a frame:

| Run | Before p50 | Before p95 | After p50 | After p95 |
|---|---|---|---|---|
| 1 | 80.0 | 201.7 | 58.3 | 173.3 |
| 2 | 63.3 | 203.3 | 55.0 | 196.7 |
| 3 | 68.3 | 240.0 | 56.7 | 221.7 |
| 4 | | | 65.0 | 220.0 |
| **median** | **68.3** | **203.3** | **57.5** | **208.4** |

So the median frame is about 16% cheaper, and the slow tail is unchanged
within noise.

The Finale bowl at rest after the bout, 2D, rAF interval mean over 10 s
windows: before 109.7, 114.9, 111.2 and 108.5 ms; after 108.8, 102.0, 100.9,
99.1, 98.2 and 101.1 ms.

**Why the motion is smoother regardless of frame rate.** Before, each
stand's bodies were drawn into that stand's texture, one stand a frame, at
most every 100 ms. So a body moved at 10 Hz at best: at 60 fps a stand was
redrawn every sixth frame, and on this box every fourth frame, about 2.5 Hz.
Now every body is drawn every frame on an eased GPU curve. The presenter's
`low` tier, and reduced motion, still fall back to the baked stand textures.

**The trim mattered.** The first cut drew every body every frame with its
UNTRIMMED frame, and a PMD frame is mostly empty margin. It was slower than
before: the presenter's p50 was 80 and 85 ms against before's 62–72 ms in
the same probe, which then also switched to 3D mid-bout. Packing each frame
cut to its opaque pixels (`ColosseumCrowd.pack`, `trimToOpaque`) is what
took it under.
