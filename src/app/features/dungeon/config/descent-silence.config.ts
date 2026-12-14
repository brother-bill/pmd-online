/**
 * The graypatch grammar on a story descent's deep floors (doc 71 §8): "the
 * deeper floors lose color, then music, then footsteps (A1-5's treatment,
 * floors 25, 30, 35)". One row per descent that has it; `descentSilence`
 * (`lib/descent-silence.ts`) reads them.
 *
 * Only the color and the music are built. The dungeon plays no footstep
 * sounds at all, so the footsteps stage (B35F) has nothing to silence.
 *
 * §8's floors are followed. §12's sound table says the Chasm's track is "cut
 * at B25F"; §8 has color go at B25F and the music at B30F, and §8 is the
 * movement's own text.
 */
export interface DescentSilenceRow {
    /** Registry dungeon id of the descent. */
    dungeonId: string;
    /** The first floor the color starts going. */
    washFrom: number;
    /** The wash on `washFrom`, so the first gray floor reads as gray. */
    washAtFrom: number;
    /** The floor the wash reaches 1 (all gray), and the last floor it shows on. */
    washFull: number;
    /** The first floor with no floor music. */
    musicOffFrom: number;
    /**
     * The Keeper's floor (the descent's `floors`): its own scene and music,
     * never washed or silenced here.
     */
    keeperFloor: number;
}

export const DESCENT_SILENCE: readonly DescentSilenceRow[] = [
    { dungeonId: 'silent-chasm', washFrom: 25, washAtFrom: 0.3, washFull: 39, musicOffFrom: 30, keeperFloor: 40 },
];
