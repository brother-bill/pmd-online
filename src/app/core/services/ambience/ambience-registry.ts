import { InjectionToken } from '@angular/core';

/**
 * The ambient beds the game can lay under its music (owner R21 point 33:
 * "We should be able to hear ambient sea noises in this room south district.
 * And fishing should also add the subtle ambient noise that also follows our
 * sound system/master settings volume.").
 *
 * One row per bed. `AmbienceService` plays a row only once it says
 * `shipped: true`: an unshipped row is named and never fetched, so nothing
 * 404s and `asset-refs.ts` leaves its key off the CDN key list until the row
 * flips (that is the same rule as `exit-marker-art.config.ts`). Never put an
 * ambience key on `PENDING_UPLOAD`.
 *
 * `level` is the bed's own loudness before the player's master × SFX gain,
 * against a file mastered to the brief's target. Music sits at
 * `MUSIC_BASE_VOLUME` (0.35) × master × music, so at the shipped defaults a
 * bed at these levels lands a few dB under the music (the sea) or well
 * under it (the lake).
 *
 * No existing key stands in: the CDN's water sounds (`DUN_Surf`,
 * `_UNK_DUN_Splash`, `DUN_Water_Sport`) are one-second battle one-shots, and
 * a one-second splash on a loop is a stutter, not a sea.
 *
 * ART BRIEF (not made yet; the beds are silent until it is). Two ElevenLabs
 * sound-effect generations, each a seamless loop:
 *
 * - **The sea at the Landing** (`sound/ambience/landing-sea.mp3`): a calm
 *   beach at dusk heard from a little way up the sand. Slow, soft waves
 *   breaking and washing back every six to nine seconds, a low steady wash
 *   under them, the odd distant gull at most once a loop. No wind roar, no
 *   music, no voices, no single crash louder than the rest. 45-60 s.
 *   Prompt to start from: "gentle ocean waves lapping on a sandy beach at
 *   dusk, calm, distant, soft wash, seamless loop, no music".
 * - **The lake at Whiscash Pond** (`sound/ambience/pond-lake.mp3`): still
 *   fresh water by a wooden pier. Small ripples against the posts, a reed
 *   rustle, a frog or a far bird now and then, very quiet and close. No
 *   waves, no wind, no splash that sounds like a bite (the catch has its own
 *   sounds). 30-45 s. Prompt to start from: "quiet lake shore ambience,
 *   small water ripples against a wooden pier, light reeds, occasional
 *   distant frog, calm, seamless loop".
 *
 * Both: stereo, 44.1 kHz, mp3 at 128-160 kbps through LAME (it writes the
 * gapless header), mastered to -20 LUFS integrated with peaks under -3 dBTP.
 * Start and end the loop inside the steady wash, never on a wave's crest or
 * a call, so the element's loop seam (an mp3 frame of padding at most) falls
 * in noise and cannot be heard. Upload to the keys above, then flip the row
 * to `shipped: true` and run `pnpm run audit:asset-refs -- --write`, which
 * records each key once it answers 200.
 */
export interface AmbienceTrack {
    readonly id: AmbienceId;
    /** The CDN key. */
    readonly file: string;
    /** False until the file is on the CDN: the bed is silent and its key is never asked for. */
    readonly shipped: boolean;
    /** The bed's level before master × SFX, 0..1. */
    readonly level: number;
}

export type AmbienceId = 'landing-sea' | 'pond-lake';

export const AMBIENCE_TRACKS: readonly AmbienceTrack[] = [
    { id: 'landing-sea', file: 'sound/ambience/landing-sea.mp3', shipped: false, level: 0.35 },
    { id: 'pond-lake', file: 'sound/ambience/pond-lake.mp3', shipped: false, level: 0.2 },
];

/** The table `AmbienceService` reads; a spec swaps in shipped rows. */
export const AMBIENCE_REGISTRY = new InjectionToken<readonly AmbienceTrack[]>('AMBIENCE_REGISTRY', {
    providedIn: 'root',
    factory: () => AMBIENCE_TRACKS,
});
