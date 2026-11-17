import { BLUEPRINTS, getBlueprint } from '../../config/restaurant/blueprints';
import type { KitchenLayout } from './kitchen-layout';
import type { LayoutErrorCode } from './kitchen-layout-validator';
import { layoutHash, layoutOf } from './kitchen-layout';
import { LAYOUT_ERROR_KEYS, validateLayout } from './kitchen-layout-validator';
import { compileKitchenGrid } from './kitchen-grid';

/**
 * `validateLayout` (doc 45 §15.2, §16.9): every launch blueprint validates as
 * authored, and a table of breaking moves on the Diner — each refused with
 * its own reason, on the cell at fault where there is one.
 *
 * The Diner, for the coordinates below (x, y):
 *
 *      0         1         2
 *      012345678901234567890123
 *   0  ########################
 *   1  #CCCCCCSSZJPPBBYCCCCC.K#
 *   2  #.....................R#
 *   3  #.....................X#
 *   4  #.....................C#
 *   5  #PPPPPPPPP....PPPPPPPPP#
 *   6  #......................#
 *   7  #.sTs.sTs.sTs..........#
 *   8  #.,,,,,,,,,,,,,,,,,,,,,D
 *   9  #.sTs.sTs.sTs..........#
 *  10  #.....................M#
 *  11  ########################
 */

const DINER = getBlueprint('diner')!;
const MENU = DINER.defaultMenu;
const W = 24;
const at = (x: number, y: number) => y * W + x;

/** The Diner with each `[x, y, char]` written in. */
function edit(...cells: [number, number, string][]): KitchenLayout {
    const layout = layoutOf(DINER);
    for (const [x, y, ch] of cells) {
        const row = layout.rows[y];
        layout.rows[y] = row.slice(0, x) + ch + row.slice(x + 1);
    }
    return layout;
}

function codes(layout: KitchenLayout, upgrades: string[] = [], menu: readonly string[] = MENU): LayoutErrorCode[] {
    return validateLayout(DINER, layout, menu, upgrades).errors.map(e => e.code);
}

describe('validateLayout — the launch blueprints (doc 45 §15.2)', () => {
    it.each(BLUEPRINTS.map(b => [b.id, b] as const))('%s validates as authored, bare and fully upgraded', (_id, blueprint) => {
        const layout = layoutOf(blueprint);
        expect(validateLayout(blueprint, layout, blueprint.defaultMenu, []).errors).toEqual([]);
        expect(
            validateLayout(blueprint, layout, blueprint.defaultMenu, [
                'second_stove', 'second_board', 'serving_hatch', 'call_bell', 'mop',
                'extra_table', 'extra_table', 'extra_counter',
            ]).ok,
        ).toBe(true);
    });

    it('keys every reason in the i18n namespace the editor reads', () => {
        for (const [code, key] of Object.entries(LAYOUT_ERROR_KEYS)) {
            expect(key).toBe(`story.restaurant.layout.error.${code}`);
        }
    });
});

describe('validateLayout — moves that keep the café open', () => {
    it.each<[string, KitchenLayout, string[]]>([
        ['a counter moved into the gap', edit([1, 5, '.'], [10, 5, 'P']), []],
        ['the radio moved along the wall', edit([22, 10, '.'], [21, 10, 'M']), []],
        ['a bought call bell placed on the floor', edit([4, 4, 'Q']), ['call_bell']],
        ['a bought hatch on the dining edge', edit([14, 7, 'W']), ['serving_hatch']],
        ['a bought table with its seats, beside the path', edit([14, 7, 's'], [15, 7, 'T'], [16, 7, 's']), ['extra_table']],
        ['a bought counter placed, and one left in the palette', edit([4, 4, 'P']), ['extra_counter', 'extra_counter']],
        ['a bought mop left in the palette', layoutOf(DINER), ['mop']],
        // It used to cut the dining floor in two; chefs cross the aisle now (playtest 2026-09-27).
        ['the radio on the dining floor\'s only link past the aisle', edit([22, 10, '.'], [1, 8, 'M']), []],
    ])('%s', (_what, layout, upgrades) => {
        expect(codes(layout, upgrades)).toEqual([]);
    });
});

describe('validateLayout — breaking moves, each with its reason', () => {
    it.each<[string, KitchenLayout, string[], LayoutErrorCode, number | undefined]>([
        ['the room grows a row', { ...layoutOf(DINER), rows: [...DINER.rows, DINER.rows[0]] }, [], 'size', undefined],
        ['a character the legend lacks', edit([4, 4, '?']), [], 'legend', at(4, 4)],
        ['a counter on the customer path', edit([1, 5, '.'], [5, 8, 'P']), [], 'fixed', at(5, 8)],
        ['a counter on a chef spawn', edit([1, 5, '.'], [4, 3, 'P']), [], 'spawn', at(4, 3)],
        [
            'bought counters closing the kitchen off from the dining room',
            edit([10, 5, 'P'], [11, 5, 'P'], [12, 5, 'P'], [13, 5, 'P']),
            ['extra_counter', 'extra_counter', 'extra_counter', 'extra_counter'],
            'floor',
            undefined,
        ],
        [
            'a crate boxed in by counters',
            edit([20, 5, '.'], [21, 5, '.'], [1, 2, 'P'], [2, 2, 'P']),
            [],
            'reach',
            at(1, 1),
        ],
        ['a seat with no table', edit([2, 7, '.'], [13, 7, 's']), [], 'seat', at(13, 7)],
        [
            'a bought table nowhere near the path',
            edit([19, 3, 's'], [20, 3, 'T'], [21, 3, 's']),
            ['extra_table'],
            'route',
            at(19, 3),
        ],
        ['a crate thrown away', edit([6, 1, '.']), [], 'count', undefined],
        ['a call bell nobody bought', edit([4, 4, 'Q']), [], 'count', undefined],
        ['the drying rack walked away from the sink', edit([22, 2, 'P'], [22, 5, 'R']), [], 'sink', undefined],
        ['a pot left on the floor', { ...layoutOf(DINER), vessels: { '7,1': 'pot', '8,1': 'pan', '4,4': 'pot' } }, [], 'vessel', at(4, 4)],
        ['the hatch in the back of the kitchen', edit([4, 4, 'W']), ['serving_hatch'], 'hatch', at(4, 4)],
    ])('%s → %s', (_what, layout, upgrades, code, cell) => {
        const { ok, errors } = validateLayout(DINER, layout, MENU, upgrades);
        expect(ok).toBe(false);
        const error = errors.find(e => e.code === code);
        expect(error, JSON.stringify(errors)).toBeDefined();
        expect(error!.key).toBe(LAYOUT_ERROR_KEYS[code]);
        if (cell !== undefined) expect(errors.filter(e => e.code === code).map(e => e.cell)).toContain(cell);
    });

    it('a menu with more ingredients than the room has crates', () => {
        const split = getBlueprint('split')!;
        const menu = ['lum_soup', 'wonder_parfait', 'gummi_salad', 'aspear_sorbet', 'cheri_chili'];
        const { errors } = validateLayout(split, layoutOf(split), menu, []);
        expect(errors.map(e => e.code)).toContain('crates');
    });

    it('reports every fault, not just the first', () => {
        expect(codes(edit([22, 2, 'P'], [22, 5, 'R'], [4, 4, 'Q']))).toEqual(['count', 'sink']);
    });

    it('never throws on a peer\'s nonsense', () => {
        for (const layout of [
            { rows: [], vessels: {} },
            { rows: DINER.rows.map(row => row.slice(1)), vessels: {} },
            { rows: null, vessels: null },
        ]) {
            expect(() => validateLayout(DINER, layout as unknown as KitchenLayout, MENU, [])).not.toThrow();
            expect(validateLayout(DINER, layout as unknown as KitchenLayout, MENU, []).ok).toBe(false);
        }
    });
});

describe('the grid follows the layout (§15.2)', () => {
    it('compiles a layout by its hash — a moved counter is a different grid, the same rows the same one', () => {
        const moved = edit([1, 5, '.'], [10, 5, 'P']);
        const base = compileKitchenGrid('diner', [], MENU);
        const a = compileKitchenGrid('diner', [], MENU, moved);
        const b = compileKitchenGrid('diner', [], MENU, structuredClone(moved));
        expect(a).toBe(b);
        expect(a).not.toBe(base);
        expect(a.kinds[at(10, 5)]).toBe('counter');
        expect(a.kinds[at(1, 5)]).toBe('floor');
        expect(layoutHash(moved)).not.toBe(layoutHash(layoutOf(DINER)));
        expect(compileKitchenGrid('diner', [], MENU, layoutOf(DINER)).kinds).toEqual(base.kinds);
    });
});

/**
 * Inside walls (R21): the Split Kitchen's dividing wall is `partition`
 * (legend `=`), so planning may move it or take it down, never add one —
 * and the same floor rule as any other piece keeps a moved wall honest.
 *
 *      0         1         2
 *      012345678901234567890123
 *   0  ########################
 *   1  #CCCCCCCCCC=SSZJPPRPXPP#
 *   2  #..........H...........#
 *   3  #.........X=...........#
 *   4  #.BBYKR....H...........#
 *   5  #.==========PPP....PPPP#
 *   6  #......................#
 */
describe('validateLayout — inside walls (partition, R21)', () => {
    const SPLIT = getBlueprint('split')!;
    const splitMenu = SPLIT.defaultMenu;
    const splitEdit = (...cells: [number, number, string][]): KitchenLayout => {
        const layout = layoutOf(SPLIT);
        for (const [x, y, ch] of cells) {
            const row = layout.rows[y];
            layout.rows[y] = row.slice(0, x) + ch + row.slice(x + 1);
        }
        return layout;
    };
    const splitCodes = (layout: KitchenLayout) => validateLayout(SPLIT, layout, splitMenu, []).errors.map(e => e.code);

    it('reads the dividing wall as partitions inside a ring of fixed walls', () => {
        const grid = compileKitchenGrid('split', [], splitMenu);
        expect(grid.kinds[5 * W + 5]).toBe('partition');
        expect(grid.kinds[0]).toBe('wall');
    });

    it('takes the wall down, or moves a stretch of it, and the café still opens', () => {
        const down = splitEdit(...[3, 4, 5, 6, 7, 8, 9, 10].map((x): [number, number, string] => [x, 5, '.']));
        expect(splitCodes(down)).toEqual([]);
        expect(splitCodes(splitEdit([3, 5, '.'], [20, 7, '=']))).toEqual([]);
    });

    it('never builds a new one', () => {
        expect(splitCodes(splitEdit([20, 7, '=']))).toEqual(['count']);
    });

    it('refuses a wall moved to cut the kitchen off from the room', () => {
        expect(splitCodes(splitEdit([5, 5, '.'], [1, 5, '=']))).toContain('floor');
    });

    it('lets nothing cover an outer wall', () => {
        expect(splitCodes(splitEdit([0, 6, '=']))).toContain('fixed');
    });
});
