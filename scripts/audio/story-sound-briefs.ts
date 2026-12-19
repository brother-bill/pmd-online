/**
 * The generation run for the story's sounds (ticket #6495, doc 70 §14 item
 * 18, doc 71 §15 items 10 and 18): one row per file `generate-story-sound.ts`
 * makes, mastered and encoded into `cdn-upload/` for the owner's upload.
 *
 * The BRIEF of each sound (what it is, where it plays, what it must never
 * be) stays where it was written, beside its row: `ambience-registry.ts` for
 * the loops, `story-sound.config.ts` for the one-shots. This table carries
 * only what a run needs: the CDN key, the prompt (word for word the brief's,
 * which `generate-story-sound.spec.ts` checks), the length and the loudness.
 * The spec also fails when a row in either config is unshipped and has no
 * line here, so a new wanted sound cannot be left out of the run.
 */

/** How a sound is mastered before its encode. */
export type StorySoundMaster =
    /** A seamless bed: one constant gain to about -25 LUFS (the sea's), nothing trimmed, so the seam stays where ElevenLabs put it. */
    | 'loop'
    /** A cue on a line: the head trimmed to the first audible sample, one constant gain to about -12 LUFS, peaks under -3 dBTP. */
    | 'one-shot';

export interface StorySoundBrief {
    /** The row's id: an `AmbienceId`, or a `StorySfxId`. */
    readonly id: string;
    /** The CDN key the MP3 goes up under. */
    readonly key: string;
    readonly master: StorySoundMaster;
    /** ElevenLabs' `text`: the brief's prompt, word for word. */
    readonly prompt: string;
    /** ElevenLabs' `duration_seconds` (0.5 to 30). */
    readonly seconds: number;
    /**
     * A sound the brief wants SOURCED (a licensed or CC0 recording): the run
     * masters the recording given with `--source <id>=<file>`, and generates
     * one only when asked to with `--generate-sourced`.
     */
    readonly sourced?: boolean;
}

/** The loop's length: the brief's 25-30 s, the sea's and the lake's 26.8 s. */
const LOOP_SECONDS = 28;

const loop = (id: string, prompt: string): StorySoundBrief => ({
    id,
    key: `sound/ambience/${id}.mp3`,
    master: 'loop',
    prompt,
    seconds: LOOP_SECONDS,
});

const cue = (id: string, battleKey: string, seconds: number, prompt: string, sourced?: boolean): StorySoundBrief => ({
    id,
    key: `sound/battle/${battleKey}.mp3`,
    master: 'one-shot',
    prompt,
    seconds,
    ...(sourced ? { sourced } : {}),
});

export const STORY_SOUND_BRIEFS: readonly StorySoundBrief[] = [
    // ambience-registry.ts: the summit (doc 70's blizzard), then Acts 3 and 4.
    loop(
        'summit-wind',
        'a gray blizzard high on a mountain, a steady roar with gusts rising and falling, snow hissing past, no voices, no music',
    ),
    loop('clocks-out-of-step', 'dozens of old clocks ticking out of sync, irregular ticks, occasional gear catching, dry room, no music'),
    loop(
        'halfturn-river',
        'gentle river flowing, second stream flowing the opposite way, wide stereo, distant small ferry bell once, daytime',
    ),
    loop('spacial-rift', 'hollow empty room tone slowly stretching, low airy drone, distant fabric tearing slowly, eerie, sparse'),
    loop('abyss-backwards-wind', 'reversed wind, gusts swelling backwards and stopping abruptly, hollow void, unsettling'),
    loop(
        'nightmare-sleepers',
        'many people sleeping, slow deep breathing out of sync from several rooms, soft wordless dream murmur, night, quiet',
    ),
    loop('crater-rumble', 'deep volcanic crater rumble, slow heavy heartbeat-like thud of heat, faint ember crackle, night'),
    loop('plateau-wind', 'very quiet high plateau wind at night, thin steady air, rare soft gust, vast and empty'),
    loop('observatory-snow', 'light snow falling on a canvas tent, kettle simmering on a small stove, cozy, quiet dawn'),
    loop(
        'evensong-evening',
        'small town street at dusk, swifts calling overhead, a shop shutter rolled down, distant indistinct voices, warm evening',
    ),
    loop('barley-wind', 'wind through a barley field, dry rustling stalks, distant cart creaking, faraway cows lowing, sunny day'),
    loop(
        'orchard-hooves',
        "apple orchard leaves rustling in a light breeze, heavy hooves stepping softly on moss, a horse's gentle snort",
    ),
    loop('lastlight-cliff', 'cliff top wind at dusk, distant waves far below, gentle lantern flame flutter'),
    loop('loyal-chains', 'heavy chain links shifting and clinking slowly, old wooden toll gate creaking open once, still air, ominous'),
    loop('hiding-forest', 'dense forest, rustling undergrowth, things scurrying and hiding, twig snaps, playful and tense, daytime'),
    loop('crowd-cobbles', 'crowd of many people walking slowly on cobblestones, footsteps only, no talking, morning'),
    loop('silent-chimes', 'chains swaying and creaking softly, wind chimes swaying without ringing, string creaks, empty cavern air'),
    loop(
        'well-voices',
        'many faint distant voices murmuring deep inside a stone well, unintelligible, echoing, single water drip far below',
    ),

    // story-sound.config.ts: the one-shots.
    cue(
        'bell',
        'EVT_Story_Bell',
        4,
        'single strike of a small brass hand bell, held still, clear warm ring decaying naturally, close and intimate, no reverb, no music',
        true,
    ),
    cue('nameReturned', 'EVT_Name_Returned', 1.2, 'small bright UI chime, two rising glassy notes, soft sparkle tail, gentle and warm, short'),
    cue(
        'crossingKitchen',
        'EVT_Crossing_Kitchen',
        6,
        'cozy kitchen, kettle starting to whistle softly, wooden chair creaks, a short warm laugh in the next room, then sudden silence',
    ),
    cue('lampCatch', 'EVT_Lamp_Catch', 2, 'old oil lamp wick catching fire, soft whoomp, faint glass ring, gentle flame flutter'),
    cue('maskClack', 'EVT_Mask_Clack', 1, 'hollow carved wooden mask clacks onto stone, dry wooden knock, one small bounce'),
    cue(
        'risingRush',
        'EVT_Rising_Rush',
        4,
        'soft rising rush of wind sweeping upward, rustling cloth and paper lifting, gentle shimmer, swelling then fading, calm and airy',
    ),
];
