/**
 * Giratina's world, drawn over its fight (doc 70 §14 item 11, the inverted
 * graypatch): a palette inversion over the arena, the view turned 90° and
 * then 180° as the fight goes on, and props hanging on nothing.
 * `InvertedArena` (`lib/boss/inverted-arena.ts`) reads these rows; one per
 * boss arena that has it, keyed by registry dungeon id. Every other arena
 * mounts nothing.
 *
 * All five props the doc names (a kite, a teapot, a swing, a lantern, the
 * door) hang. The lantern, the kite and the teapot come from the furniture
 * pack's objects sheet (`Lantern_Paper.None`, furniture row
 * `lantern_paper`, the festival lanterns' stand-in in
 * `story-lantern-art.ts`; `Toys_Kite.None`, row `toys_kite`;
 * `Extra_Teapot.None`, row `extra_teapot`), the swing is
 * `Swing_Rope.None` (painted for this arena,
 * `docs/art/orders/2026-12-16-inverted-arena-swing.md`), and the door is
 * `Door_Dusk.None` (`STORY_PROPS.doorDusk`).
 *
 * Timings (one quarter turn, the inversion's fade, the props' sway) are
 * `BALANCE.invertedArena`.
 */

/** A prop the arena hangs: the art it is drawn with. */
export type InvertedArenaPropArt = 'door' | 'lantern' | 'kite' | 'teapot' | 'swing';

export interface InvertedArenaProp {
    art: InvertedArenaPropArt;
    /**
     * The tile it hangs from (`buildBossArena`'s 21x17 grid; the room is
     * columns 4 to 16, rows 3 to 13): the prop's top edge sits on the
     * tile's center, and it hangs down from there. Every prop here hangs in
     * the walls' dark, off the room the fight is on and its one-tile wall
     * (columns 3 to 17, rows 2 to 14): its whole drawn extent, not just its
     * tile.
     */
    tile: { x: number; y: number };
    /** Drawn at this scale of its art. */
    scale: number;
    /** Where in its swing it starts, 0 to 1 of a period, so no two swing together. */
    swayPhase: number;
}

export interface InvertedArenaRow {
    /**
     * The boss's remaining HP share at or below which the view has taken
     * one more quarter turn, highest first: `[0.66, 0.33]` turns it 90° at
     * two thirds and 180° at one third. The turn only ever goes forward
     * while the boss stands, and back to 0° when it falls.
     */
    quarterTurnAt: readonly number[];
    props: readonly InvertedArenaProp[];
}

export const INVERTED_ARENAS: Readonly<Record<string, InvertedArenaRow>> = {
    'world-abyss': {
        quarterTurnAt: [0.66, 0.33],
        props: [
            { art: 'door', tile: { x: 1, y: 6 }, scale: 1, swayPhase: 0 },
            { art: 'lantern', tile: { x: 19, y: 4 }, scale: 1.5, swayPhase: 0.3 },
            { art: 'lantern', tile: { x: 7, y: 0 }, scale: 1, swayPhase: 0.55 },
            { art: 'lantern', tile: { x: 14, y: 15 }, scale: 1, swayPhase: 0.8 },
            { art: 'kite', tile: { x: 1, y: 11 }, scale: 1.5, swayPhase: 0.15 },
            { art: 'teapot', tile: { x: 19, y: 12 }, scale: 1.5, swayPhase: 0.42 },
            { art: 'swing', tile: { x: 19, y: 8 }, scale: 1.5, swayPhase: 0.67 },
        ],
    },
};

/** The arena's row, or null: this boss's arena is an ordinary room. */
export function invertedArenaFor(dungeonId: string | null | undefined): InvertedArenaRow | null {
    if (!dungeonId) return null;
    return Object.hasOwn(INVERTED_ARENAS, dungeonId) ? INVERTED_ARENAS[dungeonId] : null;
}
