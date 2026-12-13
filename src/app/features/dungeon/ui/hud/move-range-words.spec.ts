import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';
import {
    MOVE_RANGE_SHORT_KEYS,
    MOVE_RANGE_TILES,
    type MeasuredMoveRange,
    type PMDMoveRange,
} from '../../../../shared/lib/pokemon-data';
import { moveRangeKey } from '../../../../shared/components/move-details/move-details.component';
import { RangeResolver } from '../../lib/turn-system/range-resolver';

/**
 * A move's reach in tiles, as a player reads it (Discord 2026-12-09, "hope
 * they show the line moves tile range"): the move cards' short word ("Line
 * 10 tiles"), the Moves page's "Range:" line, which prints the same word,
 * and the details panel's sentence ("A straight line up to 10 tiles…").
 *
 * The numbers are `MOVE_RANGE_TILES`. This holds the resolver to that
 * table, so the table is the engine's reach, and holds every pack's words to
 * it, so a reach changed in one place and not the other fails here.
 */

const PACKS = ['en', 'es', 'ja'] as const;

interface Tree {
    [key: string]: Tree | string;
}

function pack(lang: string): Tree {
    const file = ['public/i18n', 'apps/pmd-online/public/i18n']
        .map(base => join(process.cwd(), base, `${lang}.json`))
        .find(existsSync)!;
    return JSON.parse(readFileSync(file, 'utf8')) as Tree;
}

function row(tree: Tree, key: string): string {
    const value = key.split('.').reduce<Tree | string | undefined>(
        (node, part) => (typeof node === 'object' ? node[part] : undefined),
        tree,
    );
    if (typeof value !== 'string') throw new Error(`no row ${key}`);
    return value;
}

/** The tiles a range lays out on open ground, from the middle of a big floor. */
function reachOnOpenGround(range: PMDMoveRange, direction: Direction8): number {
    const origin: GridPosition = { x: 30, y: 30 };
    const tiles = RangeResolver.getTargetTiles(origin, direction, range, () => true);
    expect(tiles.length).toBeGreaterThan(0);
    return Math.max(...tiles.map(t => Math.max(Math.abs(t.x - origin.x), Math.abs(t.y - origin.y))));
}

const MEASURED = Object.keys(MOVE_RANGE_TILES) as MeasuredMoveRange[];

/** The ranges whose words name a count of tiles (the rest say "front", "around", "fan"). */
const COUNTED: readonly MeasuredMoveRange[] = ['front-2', 'front-10', 'front-10-piercing', 'around-2'];

describe('a move range’s reach in tiles', () => {
    it.each(MEASURED)('%s reaches exactly its table distance on open ground', range => {
        for (const direction of ['down', 'up-left'] as const) {
            expect(reachOnOpenGround(range, direction)).toBe(MOVE_RANGE_TILES[range]);
        }
    });

    it.each(PACKS)('every short range word in %s is a row, and the counted ones carry the count', lang => {
        const tree = pack(lang);
        for (const key of Object.values(MOVE_RANGE_SHORT_KEYS)) expect(row(tree, key).trim()).not.toBe('');
        for (const range of COUNTED) {
            expect(row(tree, MOVE_RANGE_SHORT_KEYS[range])).toContain(String(MOVE_RANGE_TILES[range]));
            expect(row(tree, moveRangeKey(range))).toContain(String(MOVE_RANGE_TILES[range]));
        }
    });

    it('reads in English as the card prints it', () => {
        const en = pack('en');
        expect(row(en, MOVE_RANGE_SHORT_KEYS['front-10'])).toBe('Line 10 tiles');
        expect(row(en, MOVE_RANGE_SHORT_KEYS['front-10-piercing'])).toBe('Pierce 10 tiles');
        expect(row(en, MOVE_RANGE_SHORT_KEYS['front-2'])).toBe('2 tiles ahead');
        expect(row(en, MOVE_RANGE_SHORT_KEYS['around-1'])).toBe('Around user');
        expect(row(en, MOVE_RANGE_SHORT_KEYS['around-2'])).toBe('Within 2 tiles');
        expect(row(en, MOVE_RANGE_SHORT_KEYS.room)).toBe('Room');
        expect(row(en, 'story.moveDetails.rangeLine')).toBe('Range: {{range}}');
    });
});
