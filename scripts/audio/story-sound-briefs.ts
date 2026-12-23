/**
 * The generation run for the story's sounds (ticket #6495, doc 70 §14 item
 * 18, doc 71 §15 items 10 and 18) and the café kitchen's (ticket #6477, doc
 * 45 §5.4): one row per file `generate-story-sound.ts` makes, mastered and
 * encoded into `cdn-upload/` for the owner's upload.
 *
 * The BRIEF of each sound (what it is, where it plays, what it must never
 * be) stays where it was written, beside its row: `ambience-registry.ts` for
 * the loops, `story-sound.config.ts` for the story's one-shots,
 * `kitchen-sfx.config.ts` for the kitchen's. This table carries only what a
 * run needs: the CDN key, the prompt (word for word the brief's, which
 * `generate-story-sound.spec.ts` checks), the length and the loudness. The
 * spec also fails when a row in any of the three is unshipped and has no
 * line here, so a new wanted sound cannot be left out of the run.
 */

import type { KitchenSfx } from '../../src/app/features/restaurant/config/kitchen-sfx.config.ts';

/** How a sound is mastered before its encode. */
export type StorySoundMaster =
    /** A seamless bed: one constant gain to about -25 LUFS (the sea's), nothing trimmed, so the seam stays where ElevenLabs put it. */
    | 'loop'
    /** A cue on a line: the head trimmed to the first audible sample, one constant gain to about -12 LUFS, peaks under -3 dBTP. */
    | 'one-shot';

export interface StorySoundBrief {
    /** The row's id: an `AmbienceId`, a `StorySfxId` or a `KitchenSfx`. */
    readonly id: string;
    /** The CDN key the MP3 goes up under. */
    readonly key: string;
    readonly master: StorySoundMaster;
    /** ElevenLabs' `text`: the brief's prompt, word for word. */
    readonly prompt: string;
    /** ElevenLabs' `duration_seconds` (0.5 to 30). */
    readonly seconds: number;
    /**
     * The longest the finished one-shot may be, when that is shorter than
     * what ElevenLabs makes (its minimum is 0.5 s): the master cuts there,
     * after the head trim, with a short fade-out. None: the take's own length.
     */
    readonly maxSeconds?: number;
    /**
     * A sound the brief wants SOURCED (a licensed or CC0 recording): the run
     * masters `recording` (or the file given with `--source <id>=<file>`), and
     * generates one only when asked to with `--generate-sourced`.
     */
    readonly sourced?: boolean;
    /** The recording a sourced row is cut from, fetched and checked by the run itself. */
    readonly recording?: StorySoundRecording;
}

/** A published recording, and the excerpt of it that becomes the sound. */
export interface StorySoundRecording {
    /** The file itself. */
    readonly url: string;
    /** Its page, where the license is stated. */
    readonly page: string;
    readonly title: string;
    readonly author: string;
    readonly license: string;
    /** sha256 of `url`'s bytes: the run refuses a file that differs. */
    readonly sha256: string;
    /** Where the excerpt starts, a little before the strike. */
    readonly startSeconds: number;
    readonly seconds: number;
    /** A fade over the excerpt's last seconds, from the ring's tail to silence. */
    readonly fadeOutSeconds: number;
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

const cue = (
    id: string,
    battleKey: string,
    seconds: number,
    prompt: string,
    recording?: StorySoundRecording,
): StorySoundBrief => ({
    id,
    key: `sound/battle/${battleKey}.mp3`,
    master: 'one-shot',
    prompt,
    seconds,
    ...(recording ? { sourced: true, recording } : {}),
});

/** A kitchen one-shot: a cue, with the most of it the café keeps. */
const kitchen = (
    id: KitchenSfx,
    battleKey: string,
    seconds: number,
    prompt: string,
    maxSeconds?: number,
): StorySoundBrief => ({
    ...cue(id, battleKey, seconds, prompt),
    ...(maxSeconds === undefined ? {} : { maxSeconds }),
});

/**
 * THE bell's recording (picked 2026-12-19): a 15 cm bell struck four ways on
 * one minute of tape, public domain (PDSounds record 517, on Wikimedia
 * Commons). The fourth strike, at 46.3 s, is the only single clean one: one
 * hit, held still, ringing out from about -14 to -60 dB RMS over five
 * seconds with no second touch; its strongest partial is 2.2 kHz, a small
 * bright bell, never a church bell. The first three are rattled or struck
 * again inside a second. Unclipped (peak 0.91). The excerpt keeps 3.4 s of
 * the natural ring and fades its last 1.2 s, about -45 dB down, to silence.
 */
const HAND_BELL: StorySoundRecording = {
    url: 'https://upload.wikimedia.org/wikipedia/commons/2/2c/Striking_a_bell_15cm_large.ogg',
    page: 'https://commons.wikimedia.org/wiki/File:Striking_a_bell_15cm_large.ogg',
    title: 'striking a Bell (15cm large)',
    author: 'stephan (PDSounds)',
    license: 'Public domain',
    sha256: '0a6dbc25677ed02c36024945386c9006172bb870572ec54f25a3197989056163',
    startSeconds: 46.28,
    seconds: 4.6,
    fadeOutSeconds: 1.2,
};

export const STORY_SOUND_BRIEFS: readonly StorySoundBrief[] = [
    // ambience-registry.ts: the summit (doc 70's blizzard), then Acts 3 and 4.
    loop(
        'summit-wind',
        'a gray blizzard high on a mountain, a steady roar with gusts rising and falling, snow hissing past, no voices, no music',
    ),
    loop(
        'clocks-out-of-step',
        'dozens of old clocks ticking out of sync, irregular ticks, occasional gear catching, dry room, no music',
    ),
    loop(
        'halfturn-river',
        'gentle river flowing, second stream flowing the opposite way, wide stereo, distant small ferry bell once, daytime',
    ),
    loop(
        'spacial-rift',
        'hollow empty room tone slowly stretching, low airy drone, distant fabric tearing slowly, eerie, sparse',
    ),
    loop(
        'abyss-backwards-wind',
        'reversed wind, gusts swelling backwards and stopping abruptly, hollow void, unsettling',
    ),
    loop(
        'nightmare-sleepers',
        'many people sleeping, slow deep breathing out of sync from several rooms, soft wordless dream murmur, night, quiet',
    ),
    loop(
        'crater-rumble',
        'deep volcanic crater rumble, slow heavy heartbeat-like thud of heat, faint ember crackle, night',
    ),
    loop(
        'plateau-wind',
        'very quiet high plateau wind at night, thin steady air, rare soft gust, vast and empty',
    ),
    loop(
        'observatory-snow',
        'light snow falling on a canvas tent, kettle simmering on a small stove, cozy, quiet dawn',
    ),
    loop(
        'evensong-evening',
        'small town street at dusk, swifts calling overhead, a shop shutter rolled down, distant indistinct voices, warm evening',
    ),
    loop(
        'barley-wind',
        'wind through a barley field, dry rustling stalks, distant cart creaking, faraway cows lowing, sunny day',
    ),
    loop(
        'orchard-hooves',
        "apple orchard leaves rustling in a light breeze, heavy hooves stepping softly on moss, a horse's gentle snort",
    ),
    loop(
        'lastlight-cliff',
        'cliff top wind at dusk, distant waves far below, gentle lantern flame flutter',
    ),
    loop(
        'loyal-chains',
        'heavy chain links shifting and clinking slowly, old wooden toll gate creaking open once, still air, ominous',
    ),
    loop(
        'hiding-forest',
        'dense forest, rustling undergrowth, things scurrying and hiding, twig snaps, playful and tense, daytime',
    ),
    loop(
        'crowd-cobbles',
        'crowd of many people walking slowly on cobblestones, footsteps only, no talking, morning',
    ),
    loop(
        'silent-chimes',
        'chains swaying and creaking softly, wind chimes swaying without ringing, string creaks, empty cavern air',
    ),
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
        HAND_BELL,
    ),
    cue(
        'nameReturned',
        'EVT_Name_Returned',
        1.2,
        'small bright UI chime, two rising glassy notes, soft sparkle tail, gentle and warm, short',
    ),
    cue(
        'crossingKitchen',
        'EVT_Crossing_Kitchen',
        6,
        'cozy kitchen, kettle starting to whistle softly, wooden chair creaks, a short warm laugh in the next room, then sudden silence',
    ),
    cue(
        'lampCatch',
        'EVT_Lamp_Catch',
        2,
        'old oil lamp wick catching fire, soft whoomp, faint glass ring, gentle flame flutter',
    ),
    cue(
        'maskClack',
        'EVT_Mask_Clack',
        1,
        'hollow carved wooden mask clacks onto stone, dry wooden knock, one small bounce',
    ),
    cue(
        'risingRush',
        'EVT_Rising_Rush',
        4,
        'soft rising rush of wind sweeping upward, rustling cloth and paper lifting, gentle shimmer, swelling then fading, calm and airy',
    ),

    // kitchen-sfx.config.ts: the café's one-shots.
    kitchen(
        'chop',
        'EVT_Kitchen_Chop',
        0.5,
        'single quick knife chop through a crisp vegetable onto a wooden cutting board, short dry knock, close, no reverb, no music',
        0.25,
    ),
    kitchen(
        'sizzle',
        'EVT_Kitchen_Sizzle',
        1.5,
        'food dropped into a hot oiled pan, sharp sizzle that settles quickly and fades, close, no voices, no music',
    ),
    kitchen(
        'boilBubble',
        'EVT_Kitchen_Boil',
        1.5,
        'small pot coming to a gentle boil, a few round low bubbles, soft, fading out, no music',
    ),
    kitchen(
        'pour',
        'EVT_Kitchen_Pour',
        1.2,
        'short pour of liquid into a dish, smooth and wet, ending in a soft plop, close, no music',
    ),
    kitchen(
        'plateClink',
        'EVT_Kitchen_Plate_Clink',
        0.5,
        'one ceramic plate set down on another, single light clink, close, no reverb, no music',
        0.4,
    ),
    kitchen(
        'wash',
        'EVT_Kitchen_Wash',
        0.8,
        'hands swishing a plate through soapy water in a sink, one short soft splash, close, no music',
    ),
    kitchen(
        'orderBell',
        'EVT_Kitchen_Order_Bell',
        1.2,
        'single tap on a small counter service bell, one bright ding, quick decay, no reverb, no music',
    ),
];
