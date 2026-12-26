/**
 * The sound of a shiny. It plays as soon as a wild one is on the floor, with
 * a line that does not say who or where (owner 2026-12-25), and at a shiny's
 * first sight (owner 2026-12-06: "a sparkle effect and sound when a shiny
 * comes into view") with the sparkle and the "A shiny X appeared!" log line,
 * each once per shiny per floor (`shiny-sighting.ts`), and again with the sparkle when a shiny
 * says yes and joins (`DungeonScene.cueShinyRecruit`).
 *
 * A STAND-IN until a bespoke cue is made, like the graypatch reveal's: PMD's
 * own Moonlight one-shot from the CDN's PMDO rip under `sound/battle/`, a
 * 0.78 s bright twinkle, byte-identical to the pinned DumpAsset file
 * (checked 2026-12-06); attribution in `public/asset-attribution/audio.json`.
 * Swapping in the bespoke file is this one key.
 *
 * Volume sits beside the battle one-shots it plays among, matched on the
 * loudest 50 ms (ffmpeg `astats`, 2026-12-06): DUN_Hit_Neutral -11.6 dB,
 * DUN_Moonlight -14.9 dB. At a hit's 0.4 the twinkle came out 3.3 dB under
 * a hit, so it is raised to 0.58 and lands at a hit's level: loud enough to
 * turn a head mid-fight, no louder. The player's master × sfx still
 * multiplies on top.
 *
 * `lengthMs`: a cue that comes while the last one still rings adds no
 * second sound (`DungeonScene.chimeShiny`).
 */
export const SHINY_SIGHTING_SFX = {
    key: 'DUN_Moonlight',
    volume: 0.58,
    lengthMs: 780,
} as const satisfies { key: string; volume: number; lengthMs: number };
