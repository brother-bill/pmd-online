# Music loop seams

What every music track did at its loop point when the game looped the whole
file, and where it loops now. Written by `pnpm run measure:music-loops`
(`scripts/audio/measure-music-loops.ts`); how the seam is played is in
[the music catalog](../design/music-catalog.md), "Loops".

Measured: 303 files. 194 hold two passes and a fade,
81 hold one pass and the start of the next, 19 are pieces with an ending
that sinks into quiet, 4 start over on a hard cut, and 5 are left as they are. 297 of the 303 have no
LAME header, so a player cannot trim the encoder's padding from them and a
whole-file loop has that gap as well.

Columns: the last second's level against the track's usual one; the silence
across the old seam; where the playing pass is left and the next one joined;
and how well the waveforms agree there (1 is identical; a console's sequencer
and a long reverb both bring it down without the ear hearing a seam).

| Track | Length | Looped whole | End level | Silence | Leaves at | Joins at | Agreement |
|---|---:|---|---:|---:|---:|---:|---:|
| `blue_rescue_team/1-1-intro` | 19.0 s | sinks into 0.9 s of quiet, then starts over | -23 dB | 9 ms | 18.091 | 0.000 | quiet end |
| `blue_rescue_team/1-10-rescue-team-base` | 69.0 s | fades out (-17 dB), then the intro again | -17 dB | 9 ms | 31.545 | 2.000 | 0.97 |
| `blue_rescue_team/1-11-insert-title` | 13.0 s | sinks into 3.5 s of quiet, then starts over | -48 dB | 3096 ms | 9.483 | 0.000 | quiet end |
| `blue_rescue_team/1-12-thunderwave-cave` | 182.0 s | fades out (-23 dB), then the intro again | -23 dB | 8 ms | 85.667 | 4.800 | 0.97 |
| `blue_rescue_team/1-13-dream` | 59.0 s | fades out (-21 dB), then the intro again | -21 dB | 26 ms | 27.309 | 3.000 | 0.97 |
| `blue_rescue_team/1-14-pokemon-square` | 173.0 s | fades out (-25 dB), then the intro again | -25 dB | 12 ms | 93.725 | 19.860 | 0.97 |
| `blue_rescue_team/1-15-friend-area-field` | 79.0 s | fades out (-11 dB), then the intro again | -11 dB | 8 ms | 66.880 | 31.723 | 0.21 |
| `blue_rescue_team/1-16-friend-area-steppe` | 133.0 s | fades out (-24 dB), then the intro again | -24 dB | 17 ms | 63.831 | 2.100 | 0.97 |
| `blue_rescue_team/1-17-friend-area-forest` | 119.0 s | fades out (-29 dB), then the intro again | -29 dB | 18 ms | 107.497 | 51.681 | 0.80 |
| `blue_rescue_team/1-18-friend-area-wilds` | 87.0 s | fades out (-24 dB), then the intro again | -24 dB | 9 ms | 40.612 | 2.200 | 0.97 |
| `blue_rescue_team/1-19-friend-area-swamp` | 97.0 s | fades out (-11 dB), then the intro again | -11 dB | 15 ms | 48.852 | 10.440 | 0.99 |
| `blue_rescue_team/1-2-title-screen` | 31.0 s | sinks into 1.5 s of quiet, then starts over | -55 dB | 1018 ms | 29.481 | 0.000 | quiet end |
| `blue_rescue_team/1-20-friend-area-pond` | 107.0 s | fades out (-23 dB), then the intro again | -23 dB | 18 ms | 56.133 | 14.980 | 0.95 |
| `blue_rescue_team/1-21-mt-steel` | 185.0 s | fades out (-13 dB), then the intro again | -13 dB | 11 ms | 90.784 | 3.900 | 0.89 |
| `blue_rescue_team/1-22-versus-boss` | 96.0 s | fades out (-23 dB), then the intro again | -23 dB | 25 ms | 47.972 | 5.100 | 0.87 |
| `blue_rescue_team/1-23-friend-area-lab` | 95.0 s | fades out (-15 dB), then the intro again | -15 dB | 7 ms | 44.679 | 2.000 | 0.99 |
| `blue_rescue_team/1-24-makuhita-dojo` | 110.0 s | fades out (-26 dB), then the intro again | -26 dB | 24 ms | 51.708 | 2.600 | 0.99 |
| `blue_rescue_team/1-25-sinister-woods` | 121.0 s | fades out (-20 dB), then the intro again | -20 dB | 25 ms | 57.594 | 2.000 | 0.98 |
| `blue_rescue_team/1-26-danger` | 60.0 s | fades out (-9 dB), then the intro again | -9 dB | 24 ms | 28.573 | 3.300 | 0.96 |
| `blue_rescue_team/1-27-silent-chasm` | 153.0 s | fades out (-25 dB), then the intro again | -25 dB | 10 ms | 141.746 | 70.819 | 0.81 |
| `blue_rescue_team/1-28-mt-thunder` | 175.0 s | fades out (-10 dB), then the intro again | -10 dB | 9 ms | 91.302 | 8.700 | 0.93 |
| `blue_rescue_team/1-29-mt-thunder-peak` | 198.0 s | jumps back into the intro mid-phrase | -8 dB | 14 ms | 189.445 | 2.000 | 0.99 |
| `blue_rescue_team/1-3-file-select` | 79.0 s | fades out (-26 dB), then the intro again | -26 dB | 26 ms | 36.296 | 2.000 | 1.00 |
| `blue_rescue_team/1-30-great-canyon` | 148.0 s | fades out (-10 dB), then the intro again | -10 dB | 21 ms | 68.756 | 11.140 | 1.00 |
| `blue_rescue_team/1-31-the-legend-of-ninetales` | 169.0 s | fades out (-25 dB), then the intro again | -25 dB | 25 ms | 70.585 | 2.800 | 0.99 |
| `blue_rescue_team/1-32-run-away` | 208.0 s | fades out (-19 dB), then the intro again | -19 dB | 25 ms | 119.627 | 53.400 | 0.96 |
| `blue_rescue_team/1-33-lapis-cave` | 111.0 s | fades out (-26 dB), then the intro again | -26 dB | 27 ms | 51.974 | 2.460 | 0.96 |
| `blue_rescue_team/1-34-mt-blaze` | 237.0 s | fades out (-22 dB), then the intro again | -22 dB | 20 ms | 111.357 | 21.920 | 0.95 |
| `blue_rescue_team/1-35-kecleon-shop` | 125.0 s | fades out (-23 dB), then the intro again | -23 dB | 11 ms | 59.496 | 9.560 | 0.96 |
| `blue_rescue_team/1-36-stop-thief` | 120.0 s | fades out (-23 dB), then the intro again | -23 dB | 25 ms | 57.575 | 2.700 | 0.82 |
| `blue_rescue_team/1-37-mt-blaze-peak` | 163.0 s | fades out (-28 dB), then the intro again | -28 dB | 13 ms | 72.265 | 2.000 | 0.99 |
| `blue_rescue_team/1-38-escape-through-the-snow` | 104.0 s | fades out (-19 dB), then the intro again | -19 dB | 19 ms | 49.442 | 2.600 | 0.98 |
| `blue_rescue_team/1-39-frosty-forest` | 331.0 s | fades out (-14 dB), then the intro again | -14 dB | 11 ms | 162.453 | 2.000 | 0.99 |
| `blue_rescue_team/1-4-personality-test` | 157.0 s | fades out (-25 dB), then the intro again | -25 dB | 25 ms | 76.225 | 5.960 | 1.00 |
| `blue_rescue_team/1-40-frosty-grotto` | 225.0 s | fades out (-28 dB), then the intro again | -28 dB | 25 ms | 101.900 | 11.520 | 1.00 |
| `blue_rescue_team/1-41-benevolent-spirit` | 146.0 s | fades out (-22 dB), then the intro again | -22 dB | 25 ms | 90.970 | 45.780 | 0.99 |
| `blue_rescue_team/1-42-mt-freeze` | 179.0 s | fades out (-26 dB), then the intro again | -26 dB | 25 ms | 87.079 | 3.680 | 0.97 |
| `blue_rescue_team/1-43-mt-freeze-peak` | 178.0 s | fades out (-21 dB), then the intro again | -21 dB | 11 ms | 84.654 | 3.480 | 0.94 |
| `blue_rescue_team/1-44-magma-cavern` | 225.0 s | fades out (-26 dB), then the intro again | -26 dB | 8 ms | 210.347 | 5.600 | 0.98 |
| `blue_rescue_team/1-45-monster-house` | 112.0 s | fades out (-23 dB), then the intro again | -23 dB | 14 ms | 58.065 | 10.780 | 0.97 |
| `blue_rescue_team/1-46-magma-cavern-pit` | 275.0 s | fades out (-29 dB), then the intro again | -29 dB | 25 ms | 143.919 | 22.420 | 0.97 |
| `blue_rescue_team/1-47-world-calamity` | 105.0 s | fades out (-21 dB), then the intro again | -21 dB | 14 ms | 33.583 | 2.100 | 0.95 |
| `blue_rescue_team/1-48-sky-tower` | 429.0 s | fades out (-25 dB), then the intro again | -25 dB | 24 ms | 222.513 | 33.740 | 0.97 |
| `blue_rescue_team/1-49-sky-tower-summit` | 238.0 s | fades out (-24 dB), then the intro again | -24 dB | 18 ms | 102.288 | 6.260 | 0.96 |
| `blue_rescue_team/1-5-awakening` | 133.0 s | fades out (-23 dB), then the intro again | -23 dB | 24 ms | 64.014 | 3.200 | 0.96 |
| `blue_rescue_team/1-50-defy-the-legends-versus-legendary` | 270.0 s | fades out (-24 dB), then the intro again | -24 dB | 25 ms | 121.066 | 21.480 | 0.78 |
| `blue_rescue_team/1-51-aftermath` | 134.0 s | fades out (-20 dB), then the intro again | -20 dB | 25 ms | 56.875 | 2.000 | 0.99 |
| `blue_rescue_team/1-52-farewell` | 230.0 s | fades out (-24 dB), then the intro again | -24 dB | 25 ms | 104.518 | 5.498 | 0.94 |
| `blue_rescue_team/1-53-staff-roll` | 284.0 s | fades out (-17 dB), then the intro again | -17 dB | 25 ms | 178.404 | 101.580 | 0.97 |
| `blue_rescue_team/1-54-time-of-reunion` | 63.0 s | sinks into 0.9 s of quiet, then starts over | -30 dB | 507 ms | 62.031 | 0.000 | quiet end |
| `blue_rescue_team/1-55-friend-area-oceanic` | 123.0 s | fades out (-16 dB), then the intro again | -16 dB | 19 ms | 58.985 | 2.500 | 0.97 |
| `blue_rescue_team/1-56-friend-area-caves` | 124.0 s | fades out (-10 dB), then the intro again | -10 dB | 16 ms | 59.017 | 2.000 | 0.99 |
| `blue_rescue_team/1-57-stormy-sea` | 121.0 s | fades out (-23 dB), then the intro again | -23 dB | 24 ms | 53.614 | 2.000 | 0.98 |
| `blue_rescue_team/1-58-buried-relic` | 131.0 s | fades out (-24 dB), then the intro again | -24 dB | 16 ms | 61.207 | 4.300 | 0.98 |
| `blue_rescue_team/1-6-there-s-trouble` | 87.0 s | fades out (-13 dB), then the intro again | -13 dB | 17 ms | 39.033 | 2.100 | 0.97 |
| `blue_rescue_team/1-7-tiny-woods` | 99.0 s | fades out (-27 dB), then the intro again | -27 dB | 25 ms | 46.399 | 3.720 | 0.99 |
| `blue_rescue_team/1-8-at-the-end-of-the-road` | 50.0 s | fades out (-24 dB), then the intro again | -24 dB | 13 ms | 26.519 | 6.300 | 0.97 |
| `blue_rescue_team/1-9-happiness` | 68.0 s | fades out (-10 dB), then the intro again | -10 dB | 14 ms | 37.651 | 9.200 | 0.97 |
| `blue_rescue_team/2-1-goofy-unused-1` | 36.0 s | fades out (-12 dB), then the intro again | -12 dB | 8 ms | 21.654 | 5.160 | 0.96 |
| `blue_rescue_team/2-2-training-unused-2` | 85.0 s | fades out (-14 dB), then the intro again | -14 dB | 8 ms | 38.868 | 3.300 | 0.74 |
| `explorers_of_sky/1-1-pokemon-exploration-team-theme` | 80.0 s | sinks into 1.7 s of quiet, then starts over | -46 dB | 1532 ms | 78.287 | 0.000 | quiet end |
| `explorers_of_sky/1-10-goodnight` | 123.0 s | fades out (-23 dB), then the intro again | -23 dB | 10 ms | 59.869 | 3.400 | 0.99 |
| `explorers_of_sky/1-100-random-dungeon-theme-3` | 151.0 s | fades out (-26 dB), then the intro again | -26 dB | 15 ms | 78.108 | 9.020 | 0.96 |
| `explorers_of_sky/1-101-marowak-dojo` | 170.0 s | fades out (-23 dB), then the intro again | -23 dB | 9 ms | 87.395 | 9.300 | 0.97 |
| `explorers_of_sky/1-102-pelipper-island` | 62.0 s | fades out (-22 dB), then the intro again | -22 dB | 203 ms | 28.179 | 2.000 | 0.97 |
| `explorers_of_sky/1-103-sympathy` | 205.0 s | fades out (-28 dB), then the intro again | -28 dB | 25 ms | 104.094 | 6.800 | 0.97 |
| `explorers_of_sky/1-104-beyond-the-dream` | 173.0 s | fades out (-24 dB), then the intro again | -24 dB | 15 ms | 88.457 | 7.100 | 0.78 |
| `explorers_of_sky/1-105-air-of-unease` | 46.0 s | fades out (-22 dB), then the intro again | -22 dB | 40 ms | 28.239 | 2.060 | 0.97 |
| `explorers_of_sky/1-106-star-cave` | 154.0 s | fades out (-25 dB), then the intro again | -25 dB | 25 ms | 74.495 | 2.500 | 0.99 |
| `explorers_of_sky/1-107-deep-star-cave` | 213.0 s | fades out (-25 dB), then the intro again | -25 dB | 24 ms | 108.796 | 7.100 | 0.92 |
| `explorers_of_sky/1-108-one-for-all-all-for-one` | 104.0 s | fades out (-20 dB), then the intro again | -20 dB | 16 ms | 65.359 | 29.000 | 0.97 |
| `explorers_of_sky/1-109-murky-forest` | 98.0 s | fades out (-40 dB), then the intro again | -40 dB | 14 ms | 48.149 | 5.480 | 0.99 |
| `explorers_of_sky/1-11-wigglytuff-s-guild-remix` | 112.0 s | fades out (-26 dB), then the intro again | -26 dB | 88 ms | 58.538 | 14.900 | 0.95 |
| `explorers_of_sky/1-110-a-fun-exploration` | 116.0 s | fades out (-24 dB), then the intro again | -24 dB | 10 ms | 53.404 | 7.380 | 0.85 |
| `explorers_of_sky/1-111-fortune-ravine` | 181.0 s | fades out (-24 dB), then the intro again | -24 dB | 25 ms | 97.027 | 22.360 | 0.95 |
| `explorers_of_sky/1-112-fortune-ravine-depths` | 202.0 s | fades out (-24 dB), then the intro again | -24 dB | 18 ms | 99.296 | 3.300 | 0.98 |
| `explorers_of_sky/1-113-it-can-t-be` | 82.0 s | fades out (-10 dB), then the intro again | -10 dB | 21 ms | 45.347 | 9.800 | 0.98 |
| `explorers_of_sky/1-114-defend-globe` | 300.0 s | fades out (-26 dB), then the intro again | -26 dB | 8 ms | 147.934 | 5.440 | 0.97 |
| `explorers_of_sky/1-115-defend-globe-ending` | 312.0 s | fades out (-21 dB), then the intro again | -21 dB | 25 ms | 173.886 | 41.280 | 0.87 |
| `explorers_of_sky/1-116-spring-cave` | 215.0 s | fades out (-23 dB), then the intro again | -23 dB | 9 ms | 110.637 | 8.300 | 0.98 |
| `explorers_of_sky/1-117-lower-spring-cave` | 275.0 s | fades out (-33 dB), then the intro again | -33 dB | 34 ms | 139.550 | 7.100 | 0.81 |
| `explorers_of_sky/1-118-spring-cave-depths` | 342.0 s | fades out (-16 dB), then the intro again | -16 dB | 20 ms | 170.282 | 4.000 | 0.94 |
| `explorers_of_sky/1-12-drenched-bluff` | 173.0 s | fades out (-20 dB), then the intro again | -20 dB | 9 ms | 84.884 | 3.600 | 0.98 |
| `explorers_of_sky/1-120-southern-jungle` | 87.0 s | fades out (-23 dB), then the intro again | -23 dB | 8 ms | 40.397 | 2.000 | 0.97 |
| `explorers_of_sky/1-121-boulder-quarry` | 185.0 s | fades out (-21 dB), then the intro again | -21 dB | 8 ms | 89.558 | 2.700 | 0.92 |
| `explorers_of_sky/1-122-illusion-stone-chamber` | 155.0 s | fades out (-22 dB), then the intro again | -22 dB | 14 ms | 74.748 | 2.300 | 0.98 |
| `explorers_of_sky/1-123-limestone-cavern` | 202.0 s | fades out (-25 dB), then the intro again | -25 dB | 9 ms | 101.996 | 6.000 | 0.92 |
| `explorers_of_sky/1-124-deep-limestone-cavern` | 166.0 s | fades out (-26 dB), then the intro again | -26 dB | 27 ms | 80.237 | 2.100 | 0.96 |
| `explorers_of_sky/1-125-team-charm-s-theme` | 194.0 s | fades out (-24 dB), then the intro again | -24 dB | 10 ms | 103.777 | 20.300 | 0.97 |
| `explorers_of_sky/1-126-for-a-new-life` | 209.0 s | fades out (-25 dB), then the intro again | -25 dB | 25 ms | 123.098 | 46.300 | 0.92 |
| `explorers_of_sky/1-127-barren-valley` | 224.0 s | fades out (-19 dB), then the intro again | -19 dB | 12 ms | 110.066 | 3.400 | 0.54 |
| `explorers_of_sky/1-128-dark-wasteland` | 228.0 s | fades out (-20 dB), then the intro again | -20 dB | 18 ms | 120.804 | 19.160 | 0.94 |
| `explorers_of_sky/1-129-spacial-cliffs` | 194.0 s | fades out (-22 dB), then the intro again | -22 dB | 13 ms | 93.935 | 3.940 | 0.98 |
| `explorers_of_sky/1-13-job-clear` | 75.0 s | fades out (-18 dB), then the intro again | -18 dB | 25 ms | 34.099 | 2.100 | 0.97 |
| `explorers_of_sky/1-130-dark-ice-mountain` | 263.0 s | fades out (-30 dB), then the intro again | -30 dB | 9 ms | 128.366 | 3.460 | 0.98 |
| `explorers_of_sky/1-131-living-spirit` | 208.0 s | fades out (-23 dB), then the intro again | -23 dB | 25 ms | 143.327 | 84.560 | 0.80 |
| `explorers_of_sky/1-132-icicle-forest` | 259.0 s | fades out (-17 dB), then the intro again | -17 dB | 25 ms | 128.532 | 4.099 | 0.87 |
| `explorers_of_sky/1-133-proud-accomplishment` | 358.0 s | fades out (-25 dB), then the intro again | -25 dB | 27 ms | 204.574 | 61.600 | 0.98 |
| `explorers_of_sky/1-134-vast-ice-mountain` | 242.0 s | fades out (-20 dB), then the intro again | -20 dB | 8 ms | 120.335 | 10.340 | 0.99 |
| `explorers_of_sky/1-135-vast-ice-mountain-peak` | 236.0 s | fades out (-19 dB), then the intro again | -19 dB | 9 ms | 119.754 | 4.200 | 0.59 |
| `explorers_of_sky/1-136-in-the-morning-sun` | 244.0 s | fades out (-26 dB), then the intro again | -26 dB | 25 ms | 142.316 | 31.800 | 0.98 |
| `explorers_of_sky/1-137-a-new-world` | 224.0 s | fades out (-25 dB), then the intro again | -25 dB | 25 ms | 109.605 | 8.560 | 0.98 |
| `explorers_of_sky/1-138-it-s-not-a-miracle` | 87.0 s | fades out (-24 dB), then the intro again | -24 dB | 25 ms | 50.518 | 24.120 | 0.97 |
| `explorers_of_sky/1-139-thoughts-for-friends` | 66.0 s | fades out (-27 dB), then the intro again | -27 dB | 25 ms | 42.138 | 24.680 | 0.77 |
| `explorers_of_sky/1-14-treasure-town` | 110.0 s | fades out (-28 dB), then the intro again | -28 dB | 18 ms | 61.089 | 22.020 | 0.99 |
| `explorers_of_sky/1-140-a-message-on-the-wind` | 51.0 s | sinks into 3.3 s of quiet, then starts over | -71 dB | 1925 ms | 47.741 | 0.000 | quiet end |
| `explorers_of_sky/1-141-life-goes-on-ending` | 233.0 s | fades out (-27 dB), then the intro again | -27 dB | 24 ms | 136.072 | 45.640 | 0.78 |
| `explorers_of_sky/1-15-heartwarming` | 132.0 s | fades out (-28 dB), then the intro again | -28 dB | 20 ms | 63.719 | 2.800 | 0.96 |
| `explorers_of_sky/1-16-growing-anxiety` | 96.0 s | fades out (-23 dB), then the intro again | -23 dB | 10 ms | 46.518 | 3.500 | 0.98 |
| `explorers_of_sky/1-17-oh-no` | 112.0 s | fades out (-19 dB), then the intro again | -19 dB | 8 ms | 54.699 | 3.700 | 0.95 |
| `explorers_of_sky/1-18-mt-bristle` | 128.0 s | fades out (-15 dB), then the intro again | -15 dB | 10 ms | 62.898 | 4.199 | 0.85 |
| `explorers_of_sky/1-19-boss-battle` | 101.0 s | fades out (-20 dB), then the intro again | -20 dB | 10 ms | 50.179 | 4.900 | 0.98 |
| `explorers_of_sky/1-2-top-menu-theme` | 65.0 s | fades out (-29 dB), then the intro again | -29 dB | 26 ms | 29.690 | 2.000 | 0.99 |
| `explorers_of_sky/1-20-time-gear-remix` | 127.0 s | fades out (-26 dB), then the intro again | -26 dB | 16 ms | 67.596 | 9.100 | 0.89 |
| `explorers_of_sky/1-21-the-gatekeepers` | 96.0 s | fades out (-23 dB), then the intro again | -23 dB | 16 ms | 44.751 | 2.400 | 0.98 |
| `explorers_of_sky/1-22-outlaw` | 146.0 s | fades out (-22 dB), then the intro again | -22 dB | 10 ms | 70.399 | 2.400 | 0.92 |
| `explorers_of_sky/1-23-i-saw-something-again` | 127.0 s | fades out (-25 dB), then the intro again | -25 dB | 17 ms | 64.899 | 6.703 | 0.93 |
| `explorers_of_sky/1-24-waterfall-cave` | 185.0 s | fades out (-27 dB), then the intro again | -27 dB | 30 ms | 95.155 | 8.003 | 0.94 |
| `explorers_of_sky/1-25-kecleon-s-shop` | 166.0 s | fades out (-22 dB), then the intro again | -22 dB | 19 ms | 79.996 | 2.000 | 1.00 |
| `explorers_of_sky/1-26-team-skull` | 101.0 s | fades out (-21 dB), then the intro again | -21 dB | 25 ms | 52.806 | 7.100 | 0.96 |
| `explorers_of_sky/1-27-spinda-s-cafe` | 178.0 s | fades out (-20 dB), then the intro again | -20 dB | 25 ms | 86.798 | 2.800 | 0.99 |
| `explorers_of_sky/1-28-ludicolo-dance` | 17.0 s | sinks into 2.2 s of quiet, then starts over | -32 dB | 13 ms | 14.780 | 0.000 | quiet end |
| `explorers_of_sky/1-29-apple-woods` | 177.0 s | fades out (-13 dB), then the intro again | -13 dB | 23 ms | 87.994 | 2.000 | 0.97 |
| `explorers_of_sky/1-3-welcome-to-the-world-of-pokemon` | 193.0 s | fades out (-23 dB), then the intro again | -23 dB | 25 ms | 97.222 | 5.802 | 0.78 |
| `explorers_of_sky/1-30-craggy-coast` | 197.0 s | fades out (-19 dB), then the intro again | -19 dB | 12 ms | 101.224 | 7.900 | 0.98 |
| `explorers_of_sky/1-31-cave-and-side-path` | 125.0 s | fades out (-17 dB), then the intro again | -17 dB | 17 ms | 59.267 | 2.000 | 0.96 |
| `explorers_of_sky/1-32-mt-horn` | 234.0 s | fades out (-20 dB), then the intro again | -20 dB | 15 ms | 118.496 | 6.500 | 0.98 |
| `explorers_of_sky/1-33-foggy-forest` | 183.0 s | fades out (-28 dB), then the intro again | -28 dB | 22 ms | 85.496 | 3.900 | 0.97 |
| `explorers_of_sky/1-34-steam-cave` | 225.0 s | fades out (-25 dB), then the intro again | -25 dB | 25 ms | 110.424 | 3.200 | 0.98 |
| `explorers_of_sky/1-35-upper-steam-cave` | 245.0 s | fades out (-26 dB), then the intro again | -26 dB | 27 ms | 123.406 | 6.200 | 0.88 |
| `explorers_of_sky/1-36-amp-plains` | 141.0 s | fades out (-16 dB), then the intro again | -16 dB | 25 ms | 67.445 | 2.400 | 0.88 |
| `explorers_of_sky/1-37-far-amp-plains` | 167.0 s | fades out (-14 dB), then the intro again | -14 dB | 8 ms | 83.324 | 2.400 | 0.97 |
| `explorers_of_sky/1-38-monster-house` | 112.0 s | fades out (-21 dB), then the intro again | -21 dB | 9 ms | 61.049 | 13.780 | 0.95 |
| `explorers_of_sky/1-39-rising-fear` | 60.0 s | fades out (-25 dB), then the intro again | -25 dB | 8 ms | 28.357 | 3.100 | 0.98 |
| `explorers_of_sky/1-4-on-the-beach-at-dusk` | 148.0 s | fades out (-23 dB), then the intro again | -23 dB | 25 ms | 73.156 | 7.700 | 0.97 |
| `explorers_of_sky/1-40-northern-desert` | 205.0 s | fades out (-13 dB), then the intro again | -13 dB | 9 ms | 99.304 | 2.000 | 0.97 |
| `explorers_of_sky/1-41-quicksand-cave` | 143.0 s | fades out (-16 dB), then the intro again | -16 dB | 14 ms | 68.607 | 2.400 | 0.99 |
| `explorers_of_sky/1-42-quicksand-pit` | 133.0 s | fades out (-19 dB), then the intro again | -19 dB | 9 ms | 66.479 | 5.300 | 0.95 |
| `explorers_of_sky/1-43-crystal-cave` | 192.0 s | fades out (-22 dB), then the intro again | -22 dB | 11 ms | 95.424 | 2.100 | 0.96 |
| `explorers_of_sky/1-44-crystal-crossing` | 150.0 s | fades out (-25 dB), then the intro again | -25 dB | 8 ms | 74.694 | 4.700 | 0.98 |
| `explorers_of_sky/1-45-at-the-end-of-the-day` | 125.0 s | fades out (-15 dB), then the intro again | -15 dB | 11 ms | 59.595 | 2.000 | 0.98 |
| `explorers_of_sky/1-46-in-the-future` | 173.0 s | fades out (-23 dB), then the intro again | -23 dB | 26 ms | 110.415 | 31.220 | 0.97 |
| `explorers_of_sky/1-47-planet-s-paralysis` | 227.0 s | fades out (-25 dB), then the intro again | -25 dB | 27 ms | 112.617 | 13.002 | 0.97 |
| `explorers_of_sky/1-48-chasm-cave` | 145.0 s | fades out (-14 dB), then the intro again | -14 dB | 9 ms | 76.799 | 9.300 | 0.97 |
| `explorers_of_sky/1-49-dark-hill` | 136.0 s | fades out (-20 dB), then the intro again | -20 dB | 8 ms | 65.107 | 2.500 | 0.99 |
| `explorers_of_sky/1-5-beach-cave` | 116.0 s | fades out (-23 dB), then the intro again | -23 dB | 16 ms | 58.855 | 6.100 | 0.98 |
| `explorers_of_sky/1-50-sealed-ruin` | 138.0 s | fades out (-18 dB), then the intro again | -18 dB | 22 ms | 65.748 | 2.000 | 0.99 |
| `explorers_of_sky/1-51-deep-sealed-ruin` | 145.0 s | fades out (-13 dB), then the intro again | -13 dB | 13 ms | 74.099 | 6.600 | 0.96 |
| `explorers_of_sky/1-52-dusk-forest` | 148.0 s | fades out (-25 dB), then the intro again | -25 dB | 20 ms | 70.567 | 2.000 | 0.99 |
| `explorers_of_sky/1-53-deep-dusk-forest` | 128.0 s | fades out (-23 dB), then the intro again | -23 dB | 21 ms | 60.777 | 2.000 | 0.97 |
| `explorers_of_sky/1-54-the-power-of-darkness` | 117.0 s | fades out (-14 dB), then the intro again | -14 dB | 14 ms | 59.128 | 5.800 | 0.96 |
| `explorers_of_sky/1-55-treeshroud-forest` | 190.0 s | fades out (-24 dB), then the intro again | -24 dB | 12 ms | 92.098 | 2.400 | 0.87 |
| `explorers_of_sky/1-56-brine-cave` | 179.0 s | fades out (-20 dB), then the intro again | -20 dB | 9 ms | 86.646 | 2.200 | 0.98 |
| `explorers_of_sky/1-57-lower-brine-cave` | 188.0 s | fades out (-19 dB), then the intro again | -19 dB | 25 ms | 95.197 | 5.900 | 1.00 |
| `explorers_of_sky/1-58-hidden-land` | 216.0 s | fades out (-24 dB), then the intro again | -24 dB | 25 ms | 163.475 | 59.500 | 0.87 |
| `explorers_of_sky/1-59-hidden-highland` | 167.0 s | fades out (-24 dB), then the intro again | -24 dB | 21 ms | 83.850 | 4.900 | 0.86 |
| `explorers_of_sky/1-6-in-the-depths-of-the-pit` | 50.0 s | fades out (-27 dB), then the intro again | -27 dB | 8 ms | 22.001 | 2.000 | 1.00 |
| `explorers_of_sky/1-60-battle-against-dusknoir` | 210.0 s | fades out (-24 dB), then the intro again | -24 dB | 25 ms | 104.098 | 4.100 | 0.99 |
| `explorers_of_sky/1-61-time-gear` | 220.0 s | fades out (-30 dB), then the intro again | -30 dB | 86 ms | 109.456 | 9.001 | 0.80 |
| `explorers_of_sky/1-62-through-the-sea-of-time` | 108.0 s | fades out (-15 dB), then the intro again | -15 dB | 9 ms | 52.497 | 7.500 | 0.97 |
| `explorers_of_sky/1-63-in-the-hands-of-fate` | 83.0 s | fades out (-24 dB), then the intro again | -24 dB | 25 ms | 40.017 | 3.098 | 0.98 |
| `explorers_of_sky/1-64-temporal-tower` | 290.0 s | fades out (-25 dB), then the intro again | -25 dB | 8 ms | 139.863 | 4.600 | 0.86 |
| `explorers_of_sky/1-65-temporal-spire` | 260.0 s | fades out (-25 dB), then the intro again | -25 dB | 26 ms | 168.166 | 44.737 | 0.49 |
| `explorers_of_sky/1-66-temporal-pinnacle` | 62.0 s | fades out (-38 dB), then the intro again | -38 dB | 26 ms | 25.999 | 2.000 | 0.98 |
| `explorers_of_sky/1-67-down-a-dark-path` | 49.0 s | fades out (-20 dB), then the intro again | -20 dB | 25 ms | 22.379 | 6.380 | 0.98 |
| `explorers_of_sky/1-68-dialga-s-fight-to-the-finish` | 257.0 s | fades out (-24 dB), then the intro again | -24 dB | 25 ms | 121.094 | 20.560 | 0.89 |
| `explorers_of_sky/1-69-time-restored` | 162.0 s | fades out (-30 dB), then the intro again | -30 dB | 12 ms | 82.707 | 6.800 | 0.93 |
| `explorers_of_sky/1-7-title-theme` | 16.0 s | sinks into 1.7 s of quiet, then starts over | -32 dB | 25 ms | 14.287 | 0.000 | quiet end |
| `explorers_of_sky/1-70-don-t-ever-forget` | 125.0 s | fades out (-21 dB), then the intro again | -21 dB | 25 ms | 91.338 | 43.340 | 0.97 |
| `explorers_of_sky/1-71-have-to-get-home` | 92.0 s | fades out (-23 dB), then the intro again | -23 dB | 26 ms | 62.408 | 9.080 | 0.98 |
| `explorers_of_sky/1-72-farther-away` | 74.0 s | sinks into 0.9 s of quiet, then starts over | -27 dB | 25 ms | 73.079 | 0.000 | quiet end |
| `explorers_of_sky/1-73-a-wish-for-peace` | 186.0 s | fades out (-22 dB), then the intro again | -22 dB | 12 ms | 112.739 | 49.579 | 0.98 |
| `explorers_of_sky/1-74-memories-returned` | 266.0 s | fades out (-25 dB), then the intro again | -25 dB | 25 ms | 158.615 | 75.201 | 0.33 |
| `explorers_of_sky/1-75-ending-theme-intro` | 35.0 s | sinks into 1.1 s of quiet, then starts over | -31 dB | 390 ms | 33.878 | 0.000 | quiet end |
| `explorers_of_sky/1-76-ending-theme` | 229.0 s | fades out (-24 dB), then the intro again | -24 dB | 18 ms | 128.643 | 34.102 | 0.61 |
| `explorers_of_sky/1-77-epilogue-theme` | 32.0 s | sinks into 1.1 s of quiet, then starts over | -36 dB | 25 ms | 30.874 | 0.000 | quiet end |
| `explorers_of_sky/1-78-mystifying-forest` | 125.0 s | fades out (-25 dB), then the intro again | -25 dB | 12 ms | 64.555 | 6.700 | 0.98 |
| `explorers_of_sky/1-79-do-your-best-as-always` | 111.0 s | fades out (-24 dB), then the intro again | -24 dB | 13 ms | 52.317 | 2.000 | 0.99 |
| `explorers_of_sky/1-8-wigglytuff-s-guild` | 105.0 s | fades out (-23 dB), then the intro again | -23 dB | 25 ms | 60.019 | 23.660 | 0.98 |
| `explorers_of_sky/1-80-shaymin-village` | 215.0 s | fades out (-16 dB), then the intro again | -16 dB | 9 ms | 104.564 | 2.300 | 0.98 |
| `explorers_of_sky/1-81-sky-peak-forest` | 157.0 s | fades out (-22 dB), then the intro again | -22 dB | 22 ms | 76.647 | 3.100 | 0.97 |
| `explorers_of_sky/1-82-sky-peak-cave` | 128.0 s | fades out (-25 dB), then the intro again | -25 dB | 9 ms | 59.686 | 2.800 | 0.98 |
| `explorers_of_sky/1-83-sky-peak-prairie` | 162.0 s | fades out (-24 dB), then the intro again | -24 dB | 18 ms | 80.335 | 8.340 | 0.96 |
| `explorers_of_sky/1-84-sky-peak-coast` | 113.0 s | fades out (-24 dB), then the intro again | -24 dB | 9 ms | 55.098 | 3.500 | 0.97 |
| `explorers_of_sky/1-85-sky-peak-snowfield` | 190.0 s | fades out (-25 dB), then the intro again | -25 dB | 12 ms | 91.995 | 2.000 | 1.00 |
| `explorers_of_sky/1-86-sky-peak-final-pass` | 163.0 s | fades out (-25 dB), then the intro again | -25 dB | 8 ms | 79.155 | 2.800 | 0.96 |
| `explorers_of_sky/1-87-blizzard-island-rescue-team-medley` | 483.0 s | fades out (-24 dB), then the intro again | -24 dB | 25 ms | 237.970 | 2.600 | 0.85 |
| `explorers_of_sky/1-88-surrounded-sea` | 156.0 s | fades out (-24 dB), then the intro again | -24 dB | 26 ms | 79.728 | 6.400 | 0.97 |
| `explorers_of_sky/1-89-miracle-sea` | 161.0 s | fades out (-24 dB), then the intro again | -24 dB | 13 ms | 77.246 | 2.000 | 0.88 |
| `explorers_of_sky/1-9-guildmaster-wigglytuff` | 97.0 s | fades out (-27 dB), then the intro again | -27 dB | 37 ms | 47.900 | 4.700 | 0.99 |
| `explorers_of_sky/1-90-aegis-cave` | 170.0 s | fades out (-22 dB), then the intro again | -22 dB | 8 ms | 81.997 | 2.000 | 1.00 |
| `explorers_of_sky/1-91-defy-the-legends-versus-legendary` | 243.0 s | fades out (-21 dB), then the intro again | -21 dB | 10 ms | 122.027 | 7.400 | 0.97 |
| `explorers_of_sky/1-92-concealed-ruins` | 188.0 s | fades out (-21 dB), then the intro again | -21 dB | 10 ms | 90.885 | 2.000 | 1.00 |
| `explorers_of_sky/1-93-mt-travail` | 191.0 s | fades out (-24 dB), then the intro again | -24 dB | 10 ms | 95.604 | 5.000 | 0.98 |
| `explorers_of_sky/1-94-in-the-nightmare` | 161.0 s | fades out (-20 dB), then the intro again | -20 dB | 25 ms | 81.645 | 6.300 | 0.98 |
| `explorers_of_sky/1-95-palkia-s-onslaught` | 121.0 s | fades out (-18 dB), then the intro again | -18 dB | 14 ms | 71.940 | 17.940 | 0.61 |
| `explorers_of_sky/1-96-dark-crater` | 158.0 s | fades out (-21 dB), then the intro again | -21 dB | 11 ms | 78.349 | 4.500 | 0.98 |
| `explorers_of_sky/1-97-deep-dark-crater` | 122.0 s | fades out (-12 dB), then the intro again | -12 dB | 24 ms | 59.995 | 4.000 | 0.97 |
| `explorers_of_sky/1-98-random-dungeon-theme-1` | 179.0 s | fades out (-24 dB), then the intro again | -24 dB | 25 ms | 88.354 | 4.098 | 0.75 |
| `explorers_of_sky/1-99-random-dungeon-theme-2` | 184.0 s | fades out (-24 dB), then the intro again | -24 dB | 25 ms | 88.507 | 2.800 | 0.91 |
| `explorers_of_sky/2-1-a-grand-tale-of-time-and-darkness` | 88.0 s | sinks into 1.9 s of quiet, then starts over | -21 dB | 25 ms | 86.080 | 0.000 | quiet end |
| `explorers_of_sky/2-2-on-the-beach-at-dusk-alternate-arrangement-unused` | 55.0 s | fades out (-24 dB), then the intro again | -24 dB | 25 ms | 29.619 | 7.800 | 0.98 |
| `explorers_of_sky/2-3-title-theme-alternate-arrangement-1-unused` | 16.0 s | sinks into 1.5 s of quiet, then starts over | -32 dB | 25 ms | 14.487 | 0.000 | quiet end |
| `explorers_of_sky/2-4-title-theme-alternate-arrangement-2-unused` | 15.0 s | sinks into 1.6 s of quiet, then starts over | -31 dB | 25 ms | 13.444 | 0.000 | quiet end |
| `explorers_of_sky/2-5-goodnight-alternate-arrangement-unused` | 112.0 s | fades out (-12 dB), then the intro again | -12 dB | 11 ms | 53.197 | 2.000 | 1.00 |
| `explorers_of_sky/2-7-team-charm-s-theme-alternate-arrangement-unused` | 168.0 s | fades out (-24 dB), then the intro again | -24 dB | 27 ms | 95.507 | 25.940 | 0.96 |
| `explorers_of_sky/2-8-team-charm-s-theme-intro-unused` | 24.0 s | fades out (-24 dB), then the intro again | -24 dB | 8 ms | 9.760 | 2.800 | 0.99 |
| `explorers_of_sky/2-9-team-charm-s-theme-loop-unused` | 163.0 s | fades out (-23 dB), then the intro again | -23 dB | 8 ms | 99.767 | 30.200 | 0.93 |
| `rescue_team_dx/1-1-intro` | 21.1 s | sinks into 3.4 s of quiet, then starts over | -63 dB | 1599 ms | 17.733 | 0.000 | quiet end |
| `rescue_team_dx/1-10-rescue-team-base` | 30.7 s | jumps back into the intro mid-phrase | 1 dB | 23 ms | 30.554 | 1.019 | 0.31 |
| `rescue_team_dx/1-11-thunderwave-cave` | 91.3 s | jumps back into the intro mid-phrase | 1 dB | 24 ms | 88.722 | 7.880 | 0.78 |
| `rescue_team_dx/1-12-dream` | 27.4 s | jumps back into the intro mid-phrase | -4 dB | 25 ms | 26.404 | 2.100 | 0.82 |
| `rescue_team_dx/1-13-pokemon-square` | 90.0 s | jumps back into the intro mid-phrase | 1 dB | 25 ms | 89.122 | 15.280 | 0.61 |
| `rescue_team_dx/1-14-pokemon-square-short-intro` | 76.1 s | jumps back into the intro mid-phrase | 1 dB | 24 ms | 75.842 | 2.001 | 0.42 |
| `rescue_team_dx/1-15-monster-house` | 58.3 s | jumps back into the intro mid-phrase | -0 dB | 9 ms | 55.633 | 8.360 | 0.87 |
| `rescue_team_dx/1-16-kecleon-shop` | 65.8 s | jumps back into the intro mid-phrase | 2 dB | 25 ms | 64.584 | 14.660 | 0.66 |
| `rescue_team_dx/1-17-stop-thief` | 56.8 s | jumps back into the intro mid-phrase | -0 dB | 24 ms | 56.676 | 1.819 | 0.50 |
| `rescue_team_dx/1-18-makuhita-dojo` | 51.5 s | jumps back into the intro mid-phrase | -0 dB | 25 ms | 51.193 | 2.100 | -0.22 |
| `rescue_team_dx/1-19-during-an-adventure` | 16.2 s | jumps back into the intro mid-phrase | -1 dB | 25 ms | 16.056 | 1.656 | 1.00 |
| `rescue_team_dx/1-20-friend-area-field` | 35.0 s | jumps back into the intro mid-phrase | -0 dB | 7 ms | 34.864 | 0.847 | 0.62 |
| `rescue_team_dx/1-21-friend-area-steppe` | 63.0 s | jumps back into the intro mid-phrase | -3 dB | 19 ms | 62.867 | 1.154 | 0.55 |
| `rescue_team_dx/1-22-friend-area-forest` | 58.8 s | jumps back into the intro mid-phrase | -6 dB | 11 ms | 55.379 | 2.000 | 1.00 |
| `rescue_team_dx/1-23-friend-area-wilds` | 40.5 s | jumps back into the intro mid-phrase | -1 dB | 24 ms | 40.400 | 2.000 | 1.00 |
| `rescue_team_dx/1-24-friend-area-swamp` | 50.4 s | jumps back into the intro mid-phrase | -1 dB | 24 ms | 48.160 | 9.760 | 0.85 |
| `rescue_team_dx/1-25-friend-area-pond` | 61.7 s | jumps back into the intro mid-phrase | 0 dB | 8 ms | 55.063 | 13.917 | 0.59 |
| `rescue_team_dx/1-26-mt-steel` | 91.2 s | jumps back into the intro mid-phrase | -0 dB | 12 ms | 89.657 | 2.800 | 0.85 |
| `rescue_team_dx/1-27-boss-battle` | 44.9 s | jumps back into the intro mid-phrase | 1 dB | 24 ms | 44.712 | 1.855 | 0.66 |
| `rescue_team_dx/1-28-friend-area-lab` | 43.7 s | jumps back into the intro mid-phrase | 3 dB | 15 ms | 43.511 | 0.841 | 0.74 |
| `rescue_team_dx/1-29-sinister-woods` | 60.3 s | jumps back into the intro mid-phrase | -2 dB | 27 ms | 58.779 | 3.200 | 0.90 |
| `rescue_team_dx/1-3-file-select` | 38.0 s | jumps back into the intro mid-phrase | -1 dB | 26 ms | 36.286 | 2.000 | 0.91 |
| `rescue_team_dx/1-30-danger-there-s-trouble` | 30.1 s | jumps back into the intro mid-phrase | -1 dB | 27 ms | 28.463 | 3.200 | 0.62 |
| `rescue_team_dx/1-31-silent-chasm` | 71.9 s | starts over on a hard cut | -1 dB | 24 ms | 71.639 | 0.000 | crossfade |
| `rescue_team_dx/1-32-mt-thunder` | 90.3 s | jumps back into the intro mid-phrase | -0 dB | 24 ms | 87.381 | 4.803 | 0.57 |
| `rescue_team_dx/1-33-mt-thunder-peak` | 95.9 s | jumps back into the intro mid-phrase | -3 dB | 10 ms | 95.695 | 2.000 | 1.00 |
| `rescue_team_dx/1-34-great-canyon` | 82.8 s | jumps back into the intro mid-phrase | -0 dB | 25 ms | 69.120 | 11.520 | 0.60 |
| `rescue_team_dx/1-35-the-legend-of-ninetales` | 102.3 s | jumps back into the intro mid-phrase | 3 dB | 25 ms | 72.865 | 5.100 | 0.96 |
| `rescue_team_dx/1-36-over-the-mountains` | 34.0 s | jumps back into the intro mid-phrase | 1 dB | 26 ms | 33.845 | 1.845 | 1.00 |
| `rescue_team_dx/1-37-run-away-fugitives` | 187.1 s | jumps back into the intro mid-phrase | -6 dB | 56 ms | 122.507 | 56.303 | 0.70 |
| `rescue_team_dx/1-38-lapis-cave` | 52.1 s | jumps back into the intro mid-phrase | 0 dB | 26 ms | 51.900 | 2.400 | 0.97 |
| `rescue_team_dx/1-39-the-mountain-of-fire-1` | 121.7 s | jumps back into the intro mid-phrase | -1 dB | 25 ms | 117.926 | 2.700 | 0.99 |
| `rescue_team_dx/1-4-personality-quiz` | 81.7 s | jumps back into the intro mid-phrase | -2 dB | 30 ms | 76.644 | 6.400 | 0.97 |
| `rescue_team_dx/1-40-the-mountain-of-fire-2` | 26.9 s | jumps back into the intro mid-phrase | 1 dB | 25 ms | 23.400 | 4.200 | 0.98 |
| `rescue_team_dx/1-41-mt-blaze` | 147.0 s | jumps back into the intro mid-phrase | 4 dB | 30 ms | 113.232 | 23.820 | 0.77 |
| `rescue_team_dx/1-42-mt-blaze-peak` | 83.4 s | jumps back into the intro mid-phrase | -1 dB | 20 ms | 72.244 | 2.000 | 1.00 |
| `rescue_team_dx/1-43-escape-through-the-snow` | 58.4 s | jumps back into the intro mid-phrase | -2 dB | 27 ms | 50.152 | 3.300 | 0.53 |
| `rescue_team_dx/1-44-frosty-forest` | 162.6 s | jumps back into the intro mid-phrase | -1 dB | 23 ms | 162.408 | 2.000 | 0.58 |
| `rescue_team_dx/1-45-frosty-grotto` | 124.2 s | jumps back into the intro mid-phrase | -6 dB | 26 ms | 101.673 | 11.321 | 0.94 |
| `rescue_team_dx/1-46-benevolent-spirit` | 93.9 s | jumps back into the intro mid-phrase | -0 dB | 26 ms | 86.997 | 41.820 | 0.76 |
| `rescue_team_dx/1-47-mt-freeze` | 91.0 s | jumps back into the intro mid-phrase | -0 dB | 29 ms | 86.289 | 2.900 | 0.80 |
| `rescue_team_dx/1-48-mt-freeze-peak` | 94.3 s | jumps back into the intro mid-phrase | -3 dB | 26 ms | 84.051 | 2.900 | 0.86 |
| `rescue_team_dx/1-49-magma-cavern` | 112.6 s | jumps back into the intro mid-phrase | 1 dB | 11 ms | 107.643 | 5.300 | 0.72 |
| `rescue_team_dx/1-5-awakening` | 65.8 s | jumps back into the intro mid-phrase | -1 dB | 25 ms | 64.500 | 3.698 | 0.81 |
| `rescue_team_dx/1-50-magma-cavern-pit` | 152.2 s | jumps back into the intro mid-phrase | -4 dB | 25 ms | 146.344 | 24.880 | 0.79 |
| `rescue_team_dx/1-51-world-calamity` | 68.9 s | jumps back into the intro mid-phrase | 3 dB | 8 ms | 33.975 | 2.500 | 0.78 |
| `rescue_team_dx/1-52-dream-eater` | 61.8 s | jumps back into the intro mid-phrase | 9 dB | 91 ms | 48.829 | 2.000 | 1.00 |
| `rescue_team_dx/1-53-sky-tower` | 231.3 s | jumps back into the intro mid-phrase | 1 dB | 24 ms | 221.718 | 33.002 | 0.51 |
| `rescue_team_dx/1-54-sky-tower-summit` | 135.5 s | jumps back into the intro mid-phrase | -1 dB | 25 ms | 102.900 | 6.903 | 0.70 |
| `rescue_team_dx/1-55-rayquaza-s-domain` | 62.1 s | jumps back into the intro mid-phrase | 0 dB | 25 ms | 53.819 | 12.080 | 0.32 |
| `rescue_team_dx/1-56-defy-the-legends-versus-legendary` | 163.6 s | jumps back into the intro mid-phrase | 0 dB | 24 ms | 134.075 | 34.523 | 0.45 |
| `rescue_team_dx/1-57-rayquaza-defeated` | 60.0 s | starts over on a hard cut | -7 dB | 25 ms | 59.753 | 0.000 | crossfade |
| `rescue_team_dx/1-58-the-other-side` | 84.9 s | jumps back into the intro mid-phrase | 6 dB | 25 ms | 72.244 | 2.000 | 0.97 |
| `rescue_team_dx/1-59-aftermath` | 72.1 s | jumps back into the intro mid-phrase | 1 dB | 26 ms | 63.247 | 8.400 | 0.75 |
| `rescue_team_dx/1-6-there-s-trouble` | 44.3 s | jumps back into the intro mid-phrase | -4 dB | 26 ms | 41.923 | 5.000 | 0.79 |
| `rescue_team_dx/1-60-parting-farewell` | 139.8 s | jumps back into the intro mid-phrase | -6 dB | 29 ms | 104.792 | 5.797 | 0.82 |
| `rescue_team_dx/1-61-ending-1` | 35.4 s | sinks into 5.6 s of quiet, then starts over | -59 dB | 1083 ms | 29.746 | 0.000 | quiet end |
| `rescue_team_dx/1-62-ending-2` | 210.8 s | jumps back into the intro mid-phrase | -2 dB | 25 ms | 151.720 | 74.920 | 0.57 |
| `rescue_team_dx/1-63-time-of-reunion-1` | 29.1 s | sinks into 3.6 s of quiet, then starts over | -67 dB | 1302 ms | 25.474 | 0.000 | quiet end |
| `rescue_team_dx/1-64-time-of-reunion-2` | 38.9 s | sinks into 3.4 s of quiet, then starts over | -76 dB | 1733 ms | 35.572 | 0.000 | quiet end |
| `rescue_team_dx/1-65-friend-area-oceanic` | 59.0 s | jumps back into the intro mid-phrase | -0 dB | 25 ms | 58.471 | 2.000 | 1.00 |
| `rescue_team_dx/1-66-friend-area-rainbow-peak` | 51.6 s | jumps back into the intro mid-phrase | -1 dB | 41 ms | 50.323 | 4.100 | 0.65 |
| `rescue_team_dx/1-67-friend-area-caves` | 59.8 s | jumps back into the intro mid-phrase | -6 dB | 23 ms | 59.000 | 2.000 | 0.95 |
| `rescue_team_dx/1-68-friend-area-cryptic-cave` | 24.9 s | jumps back into the intro mid-phrase | 2 dB | 25 ms | 21.160 | 5.800 | 0.98 |
| `rescue_team_dx/1-69-friend-area-southern-island` | 71.9 s | jumps back into the intro mid-phrase | -8 dB | 139 ms | 71.226 | 36.940 | 0.97 |
| `rescue_team_dx/1-7-tiny-woods` | 48.0 s | jumps back into the intro mid-phrase | -0 dB | 23 ms | 47.526 | 4.860 | 0.55 |
| `rescue_team_dx/1-70-friend-area-final-island` | 85.7 s | jumps back into the intro mid-phrase | -1 dB | 25 ms | 41.529 | 2.100 | 0.68 |
| `rescue_team_dx/1-71-stormy-sea` | 58.8 s | jumps back into the intro mid-phrase | -1 dB | 16 ms | 55.100 | 3.500 | 0.54 |
| `rescue_team_dx/1-72-buried-relic` | 65.2 s | jumps back into the intro mid-phrase | -2 dB | 274 ms | 63.049 | 6.160 | 0.86 |
| `rescue_team_dx/1-73-friend-area-legendary-island` | 75.4 s | jumps back into the intro mid-phrase | -0 dB | 220 ms | 74.000 | 2.000 | 1.00 |
| `rescue_team_dx/1-74-friend-area-deep-sea-current` | 39.3 s | jumps back into the intro mid-phrase | 2 dB | 74 ms | 29.228 | 4.400 | 0.49 |
| `rescue_team_dx/1-75-friend-area-healing-forest` | 44.6 s | jumps back into the intro mid-phrase | 9 dB | 56 ms | 44.043 | 2.900 | 0.93 |
| `rescue_team_dx/1-76-friend-area-seafloor-cave` | 35.1 s | jumps back into the intro mid-phrase | -0 dB | 25 ms | 34.239 | 4.700 | 0.77 |
| `rescue_team_dx/1-77-friend-area-volcanic-pit` | 84.5 s | jumps back into the intro mid-phrase | 2 dB | 46 ms | 83.300 | 6.500 | 0.68 |
| `rescue_team_dx/1-78-friend-area-stratos-lookout` | 134.6 s | jumps back into the intro mid-phrase | -1 dB | 27 ms | 132.178 | 7.300 | 0.71 |
| `rescue_team_dx/1-79-friend-area-enclosed-island` | 90.0 s | jumps back into the intro mid-phrase | 0 dB | 52 ms | 88.333 | 3.000 | 0.97 |
| `rescue_team_dx/1-8-at-the-end-of-the-road` | 25.3 s | jumps back into the intro mid-phrase | -3 dB | 16 ms | 22.211 | 2.000 | 0.95 |
| `rescue_team_dx/1-80-at-just-such-a-moment` | 58.7 s | jumps back into the intro mid-phrase | -1 dB | 27 ms | 55.333 | 2.000 | 0.99 |
| `rescue_team_dx/1-81-puzzling` | 24.1 s | starts over on a hard cut | -7 dB | 25 ms | 24.005 | 0.000 | crossfade |
| `rescue_team_dx/1-82-oddity-cave-gates-to-infinity-medley` | 408.5 s | jumps back into the intro mid-phrase | -4 dB | 24 ms | 408.145 | 2.000 | 0.66 |
| `rescue_team_dx/1-9-mission-clear` | 29.8 s | starts over on a hard cut | 1 dB | 24 ms | 29.582 | 0.000 | crossfade |
| `rescue_team_dx/2-1-run-away-fugitives-variation` | 30.8 s | jumps back into the intro mid-phrase | 0 dB | 26 ms | 28.667 | 2.000 | 1.00 |
| `rescue_team_dx/2-2-at-the-end-of-the-road-alternate-arrangement-1` | 24.0 s | jumps back into the intro mid-phrase | -2 dB | 19 ms | 18.941 | 2.000 | 0.99 |
| `rescue_team_dx/2-3-at-the-end-of-the-road-alternate-arrangement-2` | 28.8 s | jumps back into the intro mid-phrase | 2 dB | 15 ms | 27.600 | 2.000 | 0.99 |
| `rescue_team_dx/2-4-at-the-end-of-the-road-alternate-arrangement-3` | 34.1 s | jumps back into the intro mid-phrase | 2 dB | 16 ms | 31.538 | 2.000 | 0.96 |
| `rescue_team_dx/2-5-danger-there-s-trouble-alternate-arrangement-1` | 31.8 s | jumps back into the intro mid-phrase | 0 dB | 32 ms | 30.435 | 2.197 | 0.55 |
| `rescue_team_dx/2-6-danger-there-s-trouble-alternate-arrangement-2` | 40.0 s | jumps back into the intro mid-phrase | -1 dB | 26 ms | 37.400 | 5.400 | 0.77 |
| `rescue_team_dx/2-7-danger-there-s-trouble-alternate-arrangement-3` | 46.2 s | jumps back into the intro mid-phrase | -0 dB | 27 ms | 39.323 | 2.400 | 0.81 |
| `custom/stadium-rave` | 154.4 s | sinks into 4.6 s of quiet, then starts over | -89 dB | 4043 ms | 149.760 | 0.000 | quiet end |
| `feature/personality-quiz/quiz-music.mp3` | 195.3 s | fades out (-38 dB), then the intro again | -38 dB | 1054 ms | 97.717 | 6.302 | 0.77 |

## Left as they are

- `rescue_team_dx/1-2-title-screen` (34.5 s): the title film is cut to this file's length.
- `custom/wayfarers-rest` (217.2 s): starts over under its own fade (`BALANCE.musicLoop.wayfarersRest`).
- `custom/realm-of-sovereign-grimoire` (192.0 s): cut to loop, at its own points (`BALANCE.musicLoop.sovereignGrimoire`).
- `original/night-town` (75.0 s): its own seam already (`BALANCE.musicLoop.nightTown`).
- `original/sacred-shrine` (75.0 s): its own seam already (`BALANCE.musicLoop.sacredShrine`).

## Open items

- none (nothing left undone here: every track of the library is in the table
  or in the list above with its reason)
- none (no Safari on the box that measured this) The join was recorded and
  measured in Chromium only; on an iPhone the fallback is the whole-file loop.
