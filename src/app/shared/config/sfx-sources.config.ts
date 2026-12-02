import type { AudioSources } from '../lib/audio/playable-source';

/**
 * Where the one-shot sounds outside the UI blips live, each as an Ogg and
 * then an MP3 of the same sound (PMD-ONLINE-11, 2026-12-02).
 *
 * The CDN's rip is Ogg Vorbis, and Safari on iOS before 18.4 decodes no Ogg,
 * so an iPhone on iOS 17 or 18.1 heard no move, hit, pickup or fanfare.
 * Phaser's loader fetches the first source the device can play
 * (`playable-source.ts`), so every browser that plays Ogg keeps fetching
 * exactly the file it fetched before, and only a device without Ogg asks for
 * the MP3.
 *
 * The MP3s went up on 2026-12-02 (#2125), and `audit:asset-refs` HEADs each
 * battle twin (`BATTLE_SFX_TWIN_KEYS`), so one that goes missing fails the
 * audit. A key with no twin on the CDN is a 404 that `BattleSfxService`
 * negative-caches like any other missing key (one request per key, no
 * retry): that sound stays quiet on the iPhone and nothing else changes.
 */

/** A `sound/battle` key's sources: `DUN_Ember` → its Ogg, then its MP3 twin. */
export function battleSfxSources(key: string): AudioSources {
    return [`sound/battle/${key}.ogg`, `sound/battle/${key}.mp3`];
}

/**
 * The PMDO fanfares the game plays, by what they mark. Written out in full
 * (not built from the Ogg) so the asset reference check sees each key.
 */
export const FANFARE_SOURCES = {
    /** An item picked up or handed over (0.6 s). */
    item: ['sound/fanfare/Item.ogg', 'sound/fanfare/Item.mp3'],
    /** A new floor reached. */
    newArea: ['sound/fanfare/NewArea.ogg', 'sound/fanfare/NewArea.mp3'],
    /** A level gained (1.76 s). */
    levelUp: ['sound/fanfare/LevelUp.ogg', 'sound/fanfare/LevelUp.mp3'],
} as const satisfies Record<string, AudioSources>;
