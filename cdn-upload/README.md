# Files waiting on the owner's CDN upload

This folder mirrors keys of the asset CDN (`assets.tahatime.com`). Nothing
here ships with the site, and nothing reads it at run time: each file goes
up to the same key on the R2 bucket, and is then deleted from here.

## The UI blips' MP3 twins (PMD-ONLINE-11, 2026-12-02)

Safari on iOS before 18.4 decodes no Ogg, so an iPhone on iOS 17 or 18.1
loaded none of the UI blips. Each blip now names its Ogg first and an MP3
second (`UI_SFX_ASSETS` in `src/app/shared/config/ui-sfx.config.ts`), and
Phaser loads the first one the device can play.

| Upload to key | Encoded from |
|---|---|
| `sound/menu/Select.mp3` | `sound/menu/Select.ogg` |
| `sound/menu/Confirm.mp3` | `sound/menu/Confirm.ogg` |
| `sound/menu/Cancel.mp3` | `sound/menu/Cancel.ogg` |
| `sound/menu/Speak.mp3` | `sound/menu/Speak.ogg` |

Upload with `Content-Type: audio/mpeg`. Until they are up, an iPhone's
request for one answers 404, the boot does not wait on it, and the iPhone
stays as quiet as before; every other browser keeps fetching the Ogg.

## The battle sounds', fanfares' and quiz music's MP3 twins (2026-12-02)

The same fix for every other Ogg the game plays. 311 files, 9,132,317 bytes
(8.7 MiB), each encoded from the Ogg of the same key:

| Upload to keys | Files | Bytes | Played by |
|---|---|---|---|
| `sound/battle/<key>.mp3` | 307 | 5,178,965 | `BattleSfxService` and the café kitchen (`battleSfxSources`); the keys are `BATTLE_SFX_TWIN_KEYS` in `scripts/audio/battle-sfx-twins.ts` |
| `sound/fanfare/Item.mp3`, `NewArea.mp3`, `LevelUp.mp3` | 3 | 72,452 | `FANFARE_SOURCES` (`src/app/shared/config/sfx-sources.config.ts`) |
| `feature/personality-quiz/quiz-music.mp3` | 1 | 3,880,900 | `MusicService`, picked by the element's `canPlayType` (`musicTrackSources`) |

Same `Content-Type`, same behavior until they are up: a battle key's 404 is
negative-cached by `BattleSfxService` (one request per key, no retry), a
fanfare's is one failed file in its scene's load, and the quiz's element
fails to play exactly as it did on the Ogg.

After the upload:

1. `pnpm run audit:asset-refs` fails with "answers 200 now; take it off
   PENDING_UPLOAD": remove the uploaded keys from `PENDING_UPLOAD`
   (`scripts/assets/asset-refs.ts`; the battle twins are the one spread of
   `BATTLE_SFX_TWIN_KEYS`, and the audit's `battle` group stays) and run
   `pnpm run audit:asset-refs -- --write`.
2. Delete the files from this folder.

To encode them again (ffmpeg with LAME on the PATH; with no arguments it
encodes every `.mp3` on `PENDING_UPLOAD`, all of the above):

```bash
node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs scripts/audio/encode-mp3-twins.ts
```
