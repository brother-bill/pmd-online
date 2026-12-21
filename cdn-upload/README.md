# Files waiting on the owner's CDN upload

This folder mirrors keys of the asset CDN (`assets.tahatime.com`). Nothing
here ships with the site, and nothing reads it at run time: each file goes
up to the same key on the R2 bucket, and is then deleted from here.

Waiting (2026-12-20), each for the same key on the bucket:

- `sound/battle/DUN_Throw_Arc.mp3` and `sound/battle/DUN_Throw_Spike.mp3`:
  the sound a thrown item makes as it leaves the hand
  (`src/app/shared/config/throw-sfx.config.ts`), encoded with
  `pnpm run encode:mp3 -- --from-cdn` from the rip's own Ogg of each key.
  Both are on `PENDING_UPLOAD` (`scripts/assets/asset-refs.ts`), which comes
  back off once they answer 200. Until then a throw is silent, as it was.
- `sound/menu/VowPen.mp3` (3,384 bytes, sha256
  `1f67087523e724fe41034ef04b8c535d88b1b2e5dd9e221048b332aa1ef7a1bc`,
  waiting since 2026-12-21): the Vow page's pen, one nib stroke per written
  letter (doc 68 §3.4). It is an original ElevenLabs take, cut, mastered and
  encoded as `VOW_PEN_SOUND` in `src/app/shared/config/ui-sfx.config.ts`
  records. The key answered 404 on 2026-12-21: it is new and needs no purge.
  The game never asks for it before the flip. After the upload, set
  `VOW_PEN_SOUND.shipped` to `true`, run
  `pnpm run audit:asset-refs -- --write`, and add the file's row to
  `public/asset-attribution/audio.json`. Until then the pen plays the text
  crawl's blip.
- `feature/district/guild-hall-stair-foot.png` (54×154, sha256
  `4c542736dd8f51b668a15512c023c11776341063c60bdb4670f5c149996f755c`): the
  stairs' foot in the guild hall (doc 87 §3.5.4, #6236). It is NOT in this
  folder: it is cut from Explorers of Sky's pixels (the hall's painting and
  the earth stairs), and third-party art stays out of this tree (epic 74), so
  it waits in the records folder,
  `records/review/guild-hall-stair-foot/feature/district/` on the box that
  cut it (2026-12-19), with the run's README. Anywhere else,
  `scripts/guild-entrance/tile_concepts.py hall` cuts it again from the two
  CDN inputs that README pins by sha256. A re-cut's pixels are the same, and
  its PNG bytes can differ with the zlib that wrote them, so check its
  `publish.json`'s `pixels_sha256`
  (`7f5e044827fd52a5f41611a82e1e2fc7afa841216503046f150a352c44b11e13`). The
  key answered 404 on 2026-12-19: it is new and needs no purge. The game
  never asks for it before the flip: after the upload, set
  `GUILD_HALL_STAIR_FOOT.shipped` to `true`
  (`src/app/features/town/scenes/district/guild-hall-stair-foot.ts`) and run
  `pnpm run audit:asset-refs -- --write`.

## Sounds are MP3, one file each

Every sound the game plays is one MP3 (owner, 2026-12-02): the music
library, the jingles and the ambience always were, and the UI blips, the
battle sounds, the three PMDO fanfares and the quiz theme followed. They
were Ogg Vorbis, which Safari on iOS before 18.4 cannot decode. For a day
each named its Ogg and then an MP3 of it, and the game now names the MP3
alone. Every browser the game supports decodes MP3, so there is no format
picker anywhere.

A new sound goes in as whatever it was made as and comes out as its MP3
here, ready for the upload:

```bash
pnpm run encode:mp3 -- ~/sfx/EVT_Graypatch_Reveal.wav sound/battle/EVT_Graypatch_Reveal.mp3
pnpm run encode:mp3 -- --from-cdn sound/battle/DUN_Ember.mp3   # from the rip's own Ogg of that key
```

`scripts/audio/encode-mp3.ts` encodes with LAME (VBR quality 2), writes the
Xing/LAME header and checks every file it writes: the header must carry the
encoder delay and padding, and the decoded MP3 must have its source's sample
count and line up with it at a lag of 0. A new `sound/battle` key also goes
into `src/app/shared/config/battle-sfx-keys.ts` (`list-battle-sfx-keys.ts` finds
them), so the audit asks the CDN for it.

### What the switch was measured against (2026-12-02)

All 315 sounds (4 blips, 3 fanfares, 307 battle sounds, the quiz theme),
both encodings, downloaded from the CDN:

- **Start delay.** LAME starts every MP3 1,105 samples late (576 encoder +
  529 decoder delay: 25.1 ms at 44.1 kHz) and pads the end. The header
  records both, and a decoder that reads it trims them. Chromium's
  `decodeAudioData` (the path Phaser's Web Audio loader takes) does: every
  one of the 315 MP3s lines up with its Ogg at a lag of 0 samples by
  cross-correlation, and decodes to the source's exact sample count (ffmpeg
  agrees). So the added delay is 0, and nothing was re-encoded. Safari and
  Firefox could not be run on the box that measured this. Where a decoder
  ignores the header, a sound starts 25 ms late, a constant offset no
  larger than a browser's own output latency, and the text crawl's rhythm
  is unchanged. No source has silence at its head to trim instead (the
  blips are audible from sample 35-86).
- **The quiz loop.** The file is a fade-out rip: it fades from about -17 dB
  to silence over its last ten seconds, ends in 0.665 s of silence, and
  starts with 0.515 s of exact zeros. That 1.18 s breath across the seam is
  the music's own and is identical in both encodings (silence boundaries
  within one sample). Played through `<audio loop>` in Chromium from three
  seconds before the end, the quiet run at the wrap measured 1,089 ms for
  the Ogg and 1,061-1,064 ms for the MP3 (two runs each, under -60 dBFS),
  with the same largest sample step either side of it (0.022, the music's
  own attack). No gap added, no click.
- **Bytes.**

  | Set | Ogg | MP3 | Change |
  |---|---:|---:|---:|
  | UI blips (4 files, every boot) | 23,724 | 13,432 | -10,292 (-43%) |
  | Fanfares (3) | 71,603 | 72,452 | +849 (+1%) |
  | Battle sounds (307, on demand) | 4,540,205 | 5,178,965 | +638,760 (+14%) |
  | Quiz theme (1, streamed in the quiz) | 1,332,707 | 3,880,900 | +2,548,193 (2.9x) |

  The boot gets smaller. The quiz theme is the cost: its Ogg is 64 kbps
  Vorbis and its MP3 VBR quality 2 (159 kbps). MP3 needs more bits than
  Vorbis at low rates. Re-encoded from the Ogg, quality 5 is 2,778,923
  bytes and quality 7 is 2,123,397, so even a thin MP3 is 1.6x the Ogg.
  Re-encoding to a lower quality and uploading it over the same key would
  need no code change.

## Retiring the Ogg files

The Oggs stay on the CDN while the build before this one is live and old
tabs are open, since those still ask for them. At least two weeks after
the MP3-only build ships, the owner deletes the 315 Oggs the game no longer
names: `sound/menu/{Select,Confirm,Cancel,Speak}.ogg`,
`sound/fanfare/{Item,NewArea,LevelUp}.ogg`,
`feature/personality-quiz/quiz-music.ogg`, and `sound/battle/<key>.ogg` for
every key in `src/app/shared/config/battle-sfx-keys.ts`. The rip's other
`sound/battle` Oggs, which the game has never asked for, are not part of
this. The pull request that made the switch carries the exact command.
