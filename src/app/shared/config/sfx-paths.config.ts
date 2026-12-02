/**
 * Where the one-shot sounds outside the UI blips live on the CDN: one MP3
 * each (2026-12-02).
 *
 * The CDN's PMDO rip is Ogg Vorbis, and Safari on iOS before 18.4 decodes no
 * Ogg, so an iPhone on iOS 17 or 18.1 heard no move, hit, pickup or fanfare
 * (PMD-ONLINE-11). Each sound was given an MP3 of itself, encoded from that
 * Ogg, and the game now loads the MP3 alone on every browser: one file per
 * sound, which every browser the game supports decodes. The Oggs stay on the
 * CDN for builds that still ask for them.
 *
 * A new sound is encoded with `scripts/audio/encode-mp3.ts`. Its LAME header
 * carries the encoder delay and padding, which Web Audio trims, so the MP3
 * starts on the same sample as its source (`cdn-upload/README.md`).
 */

/** A `sound/battle` key's file: `DUN_Ember` → `sound/battle/DUN_Ember.mp3`. */
export function battleSfxPath(key: string): string {
    return `sound/battle/${key}.mp3`;
}

/**
 * The PMDO fanfares the game plays, by what they mark. Written out in full
 * so the asset reference check sees each key.
 */
export const FANFARE_PATHS = {
    /** An item picked up or handed over (0.6 s). */
    item: 'sound/fanfare/Item.mp3',
    /** A new floor reached. */
    newArea: 'sound/fanfare/NewArea.mp3',
    /** A level gained (1.76 s). */
    levelUp: 'sound/fanfare/LevelUp.mp3',
} as const satisfies Record<string, string>;
