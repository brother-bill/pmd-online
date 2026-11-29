import { InjectionToken } from '@angular/core';
import type { AmbienceKind } from '../../../shared/config/music-catalog';
import { AMBIENCE_BGM } from '../../../shared/config/music-registry';

/**
 * The ambient beds of the game's places (owner R21 point 33: "We should be
 * able to hear ambient sea noises in this room south district. And fishing
 * should also add the subtle ambient noise that also follows our sound
 * system/master settings volume.").
 *
 * A place's sound has two layers, and a row names either or both (owner
 * 2026-11-28: "Having just ambience is fine for the most part, but having
 * it be quiet/subtle underneath a sudden theme/cutscene music would be fine
 * as a transition. your generated loops are still useful to have"):
 *
 * - `file`: a pure noise loop, the place's BASE bed. `AmbienceService`
 *   streams it at `level` × master × SFX, and ducks it to
 *   `BALANCE.ambience.duckLevel` under any other music (a theme, a
 *   cutscene) until that music ends.
 * - `music`: a library track the owner's listening pass named as ambience
 *   (`ambienceTracks(kind)` in `music-catalog.ts`). It is the PLACE'S MUSIC
 *   while the bed is claimed: `MusicService` crossfades to it, at master ×
 *   music like every other track, in place of the place's own track, and
 *   hands that track back when the last claim goes.
 *
 * Generated assets are wanted (owner 2026-11-28): a row's own loop is never
 * swapped for a library file. A row's loop plays only once it says
 * `shipped: true`: an unshipped key is named and never fetched, so nothing
 * 404s and `asset-refs.ts` leaves it off the CDN key list until the row
 * flips (the same rule as `exit-marker-art.config.ts`). Never put an
 * ambience key on `PENDING_UPLOAD`. The library tracks are on the CDN
 * already (`music-catalog.spec.ts` checks every one).
 *
 * `level` is the loop's own loudness before the player's master × SFX
 * gain, against a file mastered to -20 LUFS. Music sits at
 * `MUSIC_BASE_VOLUME` (0.35) × master × music, so at the shipped defaults
 * the sea's wash sits a few dB under its track and the lake well under.
 *
 * THE LOOPS (generated with ElevenLabs by the operator, auditioned and
 * uploaded by the owner, 2026-11-28): 26.8 s, seamless, stereo 44.1 kHz,
 * 160 kbps LAME mp3 with the gapless header, -20 LUFS integrated, peaks
 * under -3 dBTP.
 *
 * - **The sea at the Landing** (`sound/ambience/landing-sea.mp3`): a calm
 *   beach at dusk heard from a little way up the sand, soft waves breaking
 *   and washing back over a low steady wash.
 * - **The lake at Whiscash Pond** (`sound/ambience/pond-lake.mp3`): still
 *   fresh water by a wooden pier, small ripples against the posts, a reed
 *   rustle, very quiet and close.
 *
 * WANTED (not generated yet, so its row says `shipped: false`):
 *
 * - **The wind on the summit** (`sound/ambience/summit-wind.mp3`): a gray
 *   blizzard high on a mountain, a steady roar with gusts rising and
 *   falling, snow hissing past, no voices, no music.
 *
 * A new loop: upload it, add its row with `shipped: true`, and run
 * `pnpm run audit:asset-refs -- --base https://assets.tahatime.com --write`,
 * which records each key once it answers 200.
 */
export interface AmbienceTrack {
    readonly id: AmbienceId;
    /** What the place sounds of; a `music` track is one of `ambienceTracks(kind)`. */
    readonly kind: AmbienceKind;
    /** The pure loop's CDN key, if the place has one. */
    readonly file?: string;
    /** False until `file` is on the CDN: the loop is silent and its key is never asked for. */
    readonly shipped: boolean;
    /** The loop's level before master × SFX, 0..1. */
    readonly level: number;
    /** The library track that is the place's music while the bed is claimed, if any. */
    readonly music?: string;
}

export type AmbienceId = 'landing-sea' | 'pond-lake' | 'summit-wind';

export const AMBIENCE_TRACKS: readonly AmbienceTrack[] = [
    {
        id: 'landing-sea',
        kind: 'sea',
        file: 'sound/ambience/landing-sea.mp3',
        shipped: true,
        level: 0.35,
        music: AMBIENCE_BGM.landingSea,
    },
    {
        id: 'pond-lake',
        kind: 'river',
        file: 'sound/ambience/pond-lake.mp3',
        shipped: true,
        level: 0.2,
        music: AMBIENCE_BGM.pondLake,
    },
    {
        // A3-7e, the Vast Ice Mountain summit (owner R20; doc 70 A3-7e: "no
        // music; wind only, ducked under the dialogue"). Claimed for the
        // scene by the story score (`story-score.config.ts`), not by a map.
        // No loop is generated yet, so the owner's windy ambience track is
        // the whole bed until one is uploaded and this row says shipped.
        id: 'summit-wind',
        kind: 'wind',
        file: 'sound/ambience/summit-wind.mp3',
        shipped: false,
        level: 0.3,
        music: AMBIENCE_BGM.summitWind,
    },
];

/** The table `AmbienceService` reads; a spec swaps in its own rows. */
export const AMBIENCE_REGISTRY = new InjectionToken<readonly AmbienceTrack[]>('AMBIENCE_REGISTRY', {
    providedIn: 'root',
    factory: () => AMBIENCE_TRACKS,
});
