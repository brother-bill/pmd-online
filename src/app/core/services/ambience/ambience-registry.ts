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
 *   streams it at `MUSIC_BASE_VOLUME` × `level` × master × music, and ducks it to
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
 * `level` scales the loop against a TRACK: its gain is `MUSIC_BASE_VOLUME`
 * (0.35, every track's) × `level` × master × music, so the music slider
 * governs it and 1 is a track's own gain. No row goes above 1
 * (`ambience.service.spec.ts`): the loops are mastered well under the
 * library, and that is what puts them under the music. Measured with
 * ffmpeg's `ebur128` on 2026-11-29: the sea -25.3 LUFS and the lake -27.4,
 * against the library's -14.6 (the place tracks: the sea's -13.9, the
 * pond's -19.2, the summit's -13.2, the square's -12.8). At 1 the sea's
 * wash is ~11 dB under its own track and the lake ~8 dB under its quieter
 * one. Until 2026-11-29 a loop rode master × SFX at 0.35 and 0.2, so with
 * SFX at its default 100% and music at 70% it got MORE gain than the
 * music; the owner heard it as loud at master 10%.
 *
 * THE LOOPS (generated with ElevenLabs by the operator, auditioned and
 * uploaded by the owner, 2026-11-28): 26.8 s, seamless, stereo 44.1 kHz,
 * 160 kbps LAME mp3 with the gapless header. The brief asked for -20 LUFS;
 * the files measure -25.3 (sea, peak -6.6 dBFS) and -27.4 (lake, peak
 * -10.5 dBFS).
 *
 * - **The sea at the Landing** (`sound/ambience/landing-sea.mp3`): a calm
 *   beach at dusk heard from a little way up the sand, soft waves breaking
 *   and washing back over a low steady wash.
 * - **The lake at Whiscash Pond** (`sound/ambience/pond-lake.mp3`): still
 *   fresh water by a wooden pier, small ripples against the posts, a reed
 *   rustle, very quiet and close.
 *
 * THE STORY'S LOOPS (generated with ElevenLabs by the owner from the
 * briefs below, uploaded 2026-12-20, ticket #6495; every row ships):
 *
 * - **The wind on the summit** (`sound/ambience/summit-wind.mp3`): doc
 *   70's blizzard, a steady roar with gusts rising and falling and snow
 *   hissing past. "a gray blizzard high on a mountain, a steady roar with
 *   gusts rising and falling, snow hissing past, no voices, no music".
 *
 * - **Acts 3 and 4** (doc 70 §11 and §14 item 18, doc 71 §12 and §15 item
 *   18, ticket #6495): the rows below `summit-wind`, each a PURE loop (no
 *   `music`), so a story beat can hold one under its own track
 *   (`story-score.config.ts`) or a Keeper's talk (`KeeperSceneSpec.ambience`)
 *   and the bed ducks under that music instead of replacing it. The same
 *   format as the sea and the lake: 25-30 s, seamless, stereo 44.1 kHz,
 *   160 kbps LAME mp3 with the gapless header, mastered near -25 LUFS (the
 *   sea's), no music, no words anyone could make out. The prompt each
 *   starts from is the brief's last sentence, and
 *   `pnpm run generate:story-sound` (`scripts/audio/story-sound-briefs.ts`)
 *   sends it word for word, with ElevenLabs' `loop`, and masters the take
 *   to that format in `cdn-upload/`. Doc 70's blizzard loop is
 *   `summit-wind` above.
 *   - `clocks-out-of-step` (`sound/ambience/clocks-out-of-step.mp3`): the
 *     square skipping (A3-0b) and Temporal Tower (A3-1b). Many clocks
 *     ticking, none in time with another, one of them ticking out of step
 *     with itself, and now and then a gear catching. "dozens of old clocks
 *     ticking out of sync, irregular ticks, occasional gear catching, dry
 *     room, no music".
 *   - `halfturn-river` (`sound/ambience/halfturn-river.mp3`): Halfturn
 *     (A3-1a). A river running both ways: two water loops panned against
 *     each other, one flowing left to right and one right to left, and a
 *     small ferry bell far off once in the loop. "gentle river flowing,
 *     second stream flowing the opposite way, wide stereo, distant small
 *     ferry bell once, daytime".
 *   - `spacial-rift` (`sound/ambience/spacial-rift.mp3`): Palkia's Spacial
 *     Rift (A3-1c). A hollow room tone that stretches, as if the room were
 *     getting longer, and far away now and then a long slow tear of fabric.
 *     "hollow empty room tone slowly stretching, low airy drone, distant
 *     fabric tearing slowly, eerie, sparse".
 *   - `abyss-backwards-wind` (`sound/ambience/abyss-backwards-wind.mp3`):
 *     Giratina's World Abyss (A3-4d). A wind blowing backwards: a reversed
 *     wind loop, gusts that swell in and cut off. "reversed wind, gusts
 *     swelling backwards and stopping abruptly, hollow void, unsettling".
 *   - `nightmare-sleepers` (`sound/ambience/nightmare-sleepers.mp3`):
 *     Cresselia in The Nightmare (A3-5a). Slow sleeping breath in many
 *     rooms: a dozen sleepers breathing out of time, near and far, one
 *     murmuring wordlessly in a dream. "many people sleeping, slow deep
 *     breathing out of sync from several rooms, soft wordless dream murmur,
 *     night, quiet".
 *   - `crater-rumble` (`sound/ambience/crater-rumble.mp3`): Darkrai's Dark
 *     Crater (A3-5b). A deep crater rumble under a heartbeat-slow drum of
 *     heat, embers ticking. "deep volcanic crater rumble, slow heavy
 *     heartbeat-like thud of heat, faint ember crackle, night".
 *   - `plateau-wind` (`sound/ambience/plateau-wind.mp3`): Arceus's Hidden
 *     Land (A3-6a). Wind over a high plateau at night, almost nothing: a
 *     thin steady air with a rare soft gust. "very quiet high plateau wind
 *     at night, thin steady air, rare soft gust, vast and empty".
 *   - `observatory-snow` (`sound/ambience/observatory-snow.mp3`): the
 *     Observatory at dawn (A3-7a, A3-7c). Snow ticking on a canvas roof, a
 *     kettle on a small stove coming up to a low simmer (never a whistle),
 *     a stove's tick. "light snow falling on a canvas tent, kettle simmering
 *     on a small stove, cozy, quiet dawn".
 *   - `evensong-evening` (`sound/ambience/evensong-evening.mp3`): the
 *     Partner's town at dusk (A4-7c; the same town heard through the door of
 *     dusk in A3-2a). Swifts screaming high overhead, a bakery shutter
 *     rolled down once, distant voices calling good night (no words), a
 *     door closing. "small town street at dusk, swifts calling overhead,
 *     a shop shutter rolled down, distant indistinct voices, warm evening".
 *   - `barley-wind` (`sound/ambience/barley-wind.mp3`): Harrowfield
 *     (A4-1a). Wind through ripe barley, a wooden cart creaking by far off,
 *     cows in the distance. "wind through a barley field, dry rustling
 *     stalks, distant cart creaking, faraway cows lowing, sunny day".
 *   - `orchard-hooves` (`sound/ambience/orchard-hooves.mp3`): Calyrex's
 *     Apple Woods (A4-1b, the steeds). Apple leaves in a light wind, two big
 *     horses' hooves stepping on moss, a soft snort. "apple orchard leaves
 *     rustling in a light breeze, heavy hooves stepping softly on moss,
 *     a horse's gentle snort".
 *   - `lastlight-cliff` (`sound/ambience/lastlight-cliff.mp3`): Lastlight
 *     (A4-2a). Cliff-top wind at dusk, the sea far below, a lamp's flame
 *     fluttering in its glass (the lamp catching is a one-shot,
 *     `STORY_SFX.lampCatch`). "cliff top wind at dusk, distant waves far
 *     below, gentle lantern flame flutter".
 *   - `loyal-chains` (`sound/ambience/loyal-chains.mp3`): the Loyal Three's
 *     Paths (A4-2b to A4-2d). Heavy chain links shifting and dragging a
 *     little, a toll gate's slow wooden creak once in the loop. "heavy
 *     chain links shifting and clinking slowly, old wooden toll gate
 *     creaking open once, still air, ominous".
 *   - `hiding-forest` (`sound/ambience/hiding-forest.mp3`): Ogerpon's
 *     Uproar Forest (A4-3a). A forest full of hiding things: leaves
 *     rustling where there is no wind, a twig snapping, something
 *     scurrying, a stifled giggle-like chirp. "dense forest, rustling
 *     undergrowth, things scurrying and hiding, twig snaps, playful and
 *     tense, daytime".
 *   - `crowd-cobbles` (`sound/ambience/crowd-cobbles.mp3`): the whole town
 *     walking to the Chasm's gate (A4-5a). Many feet on cobbles, unhurried,
 *     close and far, no talking. "crowd of many people walking slowly on
 *     cobblestones, footsteps only, no talking, morning".
 *   - `silent-chimes` (`sound/ambience/silent-chimes.mp3`): Pecharunt's
 *     hoard (A4-5c). Chains swaying, and wind chimes swaying that do NOT
 *     ring: the creak of their strings and the air moving through them,
 *     the absence of their ring. "chains swaying and creaking softly, wind
 *     chimes swaying without ringing, string creaks, empty cavern air".
 *   - `well-voices` (`sound/ambience/well-voices.mp3`): the Old Well at
 *     the Return (A4-6c). Many faint voices far down a well, a murmur bed
 *     under the subtitles (never words), a drip far below. "many faint
 *     distant voices murmuring deep inside a stone well, unintelligible,
 *     echoing, single water drip far below".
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
    /** The loop's level against a track's (`MUSIC_BASE_VOLUME`), before master × music, 0..1. */
    readonly level: number;
    /** The library track that is the place's music while the bed is claimed, if any. */
    readonly music?: string;
}

export type AmbienceId =
    | 'landing-sea'
    | 'pond-lake'
    | 'summit-wind'
    | 'clocks-out-of-step'
    | 'halfturn-river'
    | 'spacial-rift'
    | 'abyss-backwards-wind'
    | 'nightmare-sleepers'
    | 'crater-rumble'
    | 'plateau-wind'
    | 'observatory-snow'
    | 'evensong-evening'
    | 'barley-wind'
    | 'orchard-hooves'
    | 'lastlight-cliff'
    | 'loyal-chains'
    | 'hiding-forest'
    | 'crowd-cobbles'
    | 'silent-chimes'
    | 'well-voices';

export const AMBIENCE_TRACKS: readonly AmbienceTrack[] = [
    {
        id: 'landing-sea',
        kind: 'sea',
        file: 'sound/ambience/landing-sea.mp3',
        shipped: true,
        level: 1,
        music: AMBIENCE_BGM.landingSea,
    },
    {
        id: 'pond-lake',
        kind: 'river',
        file: 'sound/ambience/pond-lake.mp3',
        shipped: true,
        level: 1,
        music: AMBIENCE_BGM.pondLake,
    },
    {
        // The Vast Ice Mountain summit (owner R20; doc 70 A3-7e: "no music;
        // wind only, ducked under the dialogue"). Nothing claims it since
        // 2026-11-29: the owner wanted music under A3-7e from its first line
        // ("just before that part is not good"), so the story score plays a
        // track there and the wind is drawn (`summit-blizzard.ts`). Claiming
        // a bed plays its `music`, the owner's windy ambience track, so the
        // pure loop, once it ships, is what could go under that track.
        id: 'summit-wind',
        kind: 'wind',
        file: 'sound/ambience/summit-wind.mp3',
        shipped: true,
        level: 1,
        music: AMBIENCE_BGM.summitWind,
    },
    // Acts 3 and 4 (ticket #6495): pure loops, briefed above, held under a
    // beat's own track or a Keeper's talk; on the CDN since 2026-12-20.
    { id: 'clocks-out-of-step', kind: 'plain', file: 'sound/ambience/clocks-out-of-step.mp3', shipped: true, level: 1 },
    { id: 'halfturn-river', kind: 'river', file: 'sound/ambience/halfturn-river.mp3', shipped: true, level: 1 },
    { id: 'spacial-rift', kind: 'plain', file: 'sound/ambience/spacial-rift.mp3', shipped: true, level: 1 },
    { id: 'abyss-backwards-wind', kind: 'wind', file: 'sound/ambience/abyss-backwards-wind.mp3', shipped: true, level: 1 },
    { id: 'nightmare-sleepers', kind: 'plain', file: 'sound/ambience/nightmare-sleepers.mp3', shipped: true, level: 1 },
    { id: 'crater-rumble', kind: 'fire', file: 'sound/ambience/crater-rumble.mp3', shipped: true, level: 1 },
    { id: 'plateau-wind', kind: 'wind', file: 'sound/ambience/plateau-wind.mp3', shipped: true, level: 1 },
    { id: 'observatory-snow', kind: 'wind', file: 'sound/ambience/observatory-snow.mp3', shipped: true, level: 1 },
    { id: 'evensong-evening', kind: 'plain', file: 'sound/ambience/evensong-evening.mp3', shipped: true, level: 1 },
    { id: 'barley-wind', kind: 'wind', file: 'sound/ambience/barley-wind.mp3', shipped: true, level: 1 },
    { id: 'orchard-hooves', kind: 'plain', file: 'sound/ambience/orchard-hooves.mp3', shipped: true, level: 1 },
    { id: 'lastlight-cliff', kind: 'wind', file: 'sound/ambience/lastlight-cliff.mp3', shipped: true, level: 1 },
    { id: 'loyal-chains', kind: 'plain', file: 'sound/ambience/loyal-chains.mp3', shipped: true, level: 1 },
    { id: 'hiding-forest', kind: 'plain', file: 'sound/ambience/hiding-forest.mp3', shipped: true, level: 1 },
    { id: 'crowd-cobbles', kind: 'plain', file: 'sound/ambience/crowd-cobbles.mp3', shipped: true, level: 1 },
    { id: 'silent-chimes', kind: 'wind', file: 'sound/ambience/silent-chimes.mp3', shipped: true, level: 1 },
    { id: 'well-voices', kind: 'plain', file: 'sound/ambience/well-voices.mp3', shipped: true, level: 1 },
];

/** The table `AmbienceService` reads; a spec swaps in its own rows. */
export const AMBIENCE_REGISTRY = new InjectionToken<readonly AmbienceTrack[]>('AMBIENCE_REGISTRY', {
    providedIn: 'root',
    factory: () => AMBIENCE_TRACKS,
});
