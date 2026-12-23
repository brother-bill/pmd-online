/**
 * The sound a thrown item makes as it leaves the thrower's hand (owner
 * 2026-12-19, epic #85: "add a throw sound"). Before this a throw had the
 * thrower's whirl and the flight, and nothing to hear until a hit landed.
 *
 * Both are PMD's own, from the CDN's PMDO sound rip under `sound/battle/`:
 * `DUN_Throw_Arc` for an item that sails in an arc (a Gravelerock, a seed,
 * an Apple) and `DUN_Throw_Spike` for one that flies straight (an Iron
 * Thorn). Which one follows the flight's own shape (`itemThrowArcs`), so
 * the sound and the tween never disagree. Encoded to MP3 from the rip's Ogg
 * on 2026-12-20 (`scripts/audio/encode-mp3.ts --from-cdn`).
 *
 * `key` is the file's name and its key in Phaser's audio cache, the way
 * `BattleSfxService.play` loads it. Volumes are matched to a hit at
 * `BattleSfxService`'s 0.4 on the loudest 50 ms of each file (ffmpeg
 * `astats`, the same reading for all three): DUN_Hit_Neutral -11.6 dB,
 * DUN_Throw_Spike -9.9 dB, DUN_Throw_Arc -12.8 dB. So the spike gets
 * 0.4 - 1.7 dB (0.33) and the arc 0.4 + 1.2 dB (0.46), and both are then
 * halved (-6 dB), so a throw sits under the hit it leads to (owner
 * 2026-12-22: "make sure the sounds aren't as loud"). The player's master × sfx still
 * multiplies on top.
 */
export const THROW_SFX = {
    /** An item thrown in an arc. */
    arc: { key: 'DUN_Throw_Arc', volume: 0.23 },
    /** An item thrown straight. */
    straight: { key: 'DUN_Throw_Spike', volume: 0.165 },
} as const satisfies Record<string, { key: string; volume: number }>;

export type ThrowSfx = (typeof THROW_SFX)[keyof typeof THROW_SFX];

/** The launch sound of a throw whose flight arcs (`arcs`) or flies straight. */
export function throwSfxFor(arcs: boolean): ThrowSfx {
    return arcs ? THROW_SFX.arc : THROW_SFX.straight;
}
