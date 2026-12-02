/**
 * The graypatch's reveal cue: the one sound for every moment the gray lifts
 * and a place gets its color back (owner R10, 2026-11-28: "should add a sound
 * effect like a reveal sound effect when this happens so players connect that
 * something happened there"). Played as the color STARTS coming back, never
 * when it has landed. The heals that use it: the A1-1b memory room
 * (Smeargle's child), the A1-5 first-graypatch room, Lugia's and Latios's
 * arenas (the dungeon scene's `healGraypatch`), and the Landing's pond
 * (`pond-cutscene.ts`).
 *
 * A STAND-IN until the bespoke cue lands, like the café kitchen's
 * (`kitchen-sfx.config.ts`): PMD's own Healing Wish one-shot from the CDN's
 * PMDO rip under `sound/battle/`, byte-identical to the pinned DumpAsset
 * file (checked 2026-11-28); attribution in
 * `public/asset-attribution/audio.json`. It is a 1.85 s soft swell (it
 * starts near silence, peaks around 0.6 s and rings out), which rides the
 * 2–3 s color tween rather than punching it. Swapping in the bespoke file is
 * this one key.
 *
 * Volume sits beside the battle one-shots, matched on the loudest 50 ms
 * (ffmpeg `astats`): DUN_Hit_Neutral -11.8 dB, DUN_Healing_Wish -18.0 dB.
 * At the 0.4 a hit plays at, the swell came out 6 dB under a hit and 7 dB
 * under the cutscene cues around it (EVT_CH01_Transition -11.1 dB), so it is
 * raised to 0.7, about 1 dB under a hit's level.
 * The player's master × sfx still multiplies on top.
 *
 * ART BRIEF (not made yet; the stand-in plays until it is). One ElevenLabs
 * sound-effect generation, a one-shot:
 *
 * - **The gray lifting** (`sound/battle/EVT_Graypatch_Reveal.mp3`, key
 *   `EVT_Graypatch_Reveal`): color flooding back into a place that had
 *   forgotten itself. Warm, wondering, a little tender, never triumphant:
 *   it plays under grief scenes (Lugia, Latios) as often as a child's
 *   rescue. Starts from near silence (the graypatch's own hush), swells for
 *   about a second as soft shimmering chimes and a rising airy pad bloom
 *   open, then rings out on a gentle sparkle. No percussion, no whoosh hit,
 *   no voice, no melody a player could hum (the scene's music is starting
 *   under it). 2.0-2.5 s in all, the swell's top around 0.8-1.0 s, so it
 *   rides the 2-3 s color tween. Prompt to start from: "magical reveal,
 *   color returning to a faded world, soft shimmering chimes swelling from
 *   silence, warm airy pad, gentle sparkle tail, calm and wondrous, no
 *   percussion, no music".
 *
 * Stereo, 44.1 kHz, mastered to the stand-in's loudness (-12 LUFS
 * integrated, peaks under -3 dBTP) so the 0.7 above carries over unchanged.
 * Trim the head to the first audible sample: the cue fires on the heal's
 * first frame. Encode it to MP3 like the rest of `sound/battle/`
 * (`pnpm run encode:mp3 -- <file> <the key above>`), upload it,
 * swap `key` below, and replace this row's attribution in
 * `public/asset-attribution/audio.json` with the generated file's.
 */
export const GRAYPATCH_REVEAL_SFX = {
    key: 'DUN_Healing_Wish',
    volume: 0.7,
} as const satisfies { key: string; volume: number };
