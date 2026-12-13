import type { PMDMoveRange } from './pmd-types';

/**
 * How far each move range reaches, in tiles (Chebyshev distance from the
 * user), for the ranges a player reads a number on: "Line 10 tiles" on a
 * move card, "Up to 2 tiles ahead" in a move's details, the wiki's Range
 * topic. The dungeon's `RangeResolver` reads these same numbers when it lays
 * the tiles out, so what a card says is what the move does.
 *
 * Left out on purpose: `front-endlessly` (it flies until a wall, and its cap
 * is a safety bound, not a reach), `room`, `floor` and `self`.
 *
 * `move-range-words.spec.ts` (features/dungeon/ui/hud) holds the three
 * packs' range words to these numbers and these numbers to the resolver.
 */
export const MOVE_RANGE_TILES = {
    'front-1': 1,
    'front-1-wide': 1,
    'front-2': 2,
    'front-area': 2,
    'front-10': 10,
    'front-10-piercing': 10,
    'around-1': 1,
    'around-2': 2,
} as const satisfies Partial<Record<PMDMoveRange, number>>;

/** The ranges with a reach in tiles (`MOVE_RANGE_TILES`'s keys). */
export type MeasuredMoveRange = keyof typeof MOVE_RANGE_TILES;

/**
 * The card's short range word, by range (`dungeon.hud.moves.range.*`): the
 * move cards print it, and the Moves page's info line names it after
 * "Range:" (`describeMove`). The long sentence is `story.moveDetails.range.*`,
 * which the move details panel prints.
 */
export const MOVE_RANGE_SHORT_KEYS: Readonly<Record<PMDMoveRange, string>> = {
    'front-1': 'dungeon.hud.moves.range.front-1',
    'front-1-wide': 'dungeon.hud.moves.range.front-1-wide',
    'front-2': 'dungeon.hud.moves.range.front-2',
    'front-area': 'dungeon.hud.moves.range.front-area',
    'front-10': 'dungeon.hud.moves.range.front-10',
    'front-10-piercing': 'dungeon.hud.moves.range.front-10-piercing',
    'front-endlessly': 'dungeon.hud.moves.range.front-endlessly',
    'around-1': 'dungeon.hud.moves.range.around-1',
    'around-2': 'dungeon.hud.moves.range.around-2',
    room: 'dungeon.hud.moves.range.room',
    floor: 'dungeon.hud.moves.range.floor',
    self: 'dungeon.hud.moves.range.self',
};

/** A range's short word key, with an unknown range read as the tile in front. */
export function moveRangeShortKey(range: PMDMoveRange): string {
    return MOVE_RANGE_SHORT_KEYS[range] ?? MOVE_RANGE_SHORT_KEYS['front-1'];
}
