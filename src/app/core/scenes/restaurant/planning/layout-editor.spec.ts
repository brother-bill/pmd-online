import { getBlueprint } from '../../../../shared/config/restaurant/blueprints';
import { layoutOf } from '../../../../shared/lib/kitchen/kitchen-layout';
import type { EditorAction, EditorContext, LayoutDraft } from './layout-editor';
import { EDITOR_ECHO_KEYS, draftChanged, draftKinds, draftLayout, draftVerdict, editLayout, paletteOf, startDraft } from './layout-editor';

/**
 * The layout editor's reducer (doc 45 §15.2, R11). The Diner, for the
 * coordinates below (x, y):
 *
 *      0         1         2
 *      012345678901234567890123
 *   0  ########################
 *   1  #CCCCCCSSZJPPBBYCCCCCCK#
 *   2  #.....................R#
 *   3  #.....................X#
 *   4  #......................#
 *   5  #PPPPPPPPP....PPPPPPPPP#
 *   6  #......................#
 *   7  #.sTs.sTs.sTs..........#
 *   8  #.,,,,,,,,,,,,,,,,,,,,,D
 *   9  #.sTs.sTs.sTs..........#
 *  10  #.....................M#
 *  11  ########################
 */

const DINER = getBlueprint('diner')!;
const W = 24;
const at = (x: number, y: number) => y * W + x;
const ch = (draft: LayoutDraft, x: number, y: number) => draft.rows[y][x];

function ctx(upgrades: string[] = [], menu: readonly string[] = DINER.defaultMenu): EditorContext {
    return { blueprint: DINER, menu, upgrades };
}

function run(draft: LayoutDraft, context: EditorContext, ...actions: EditorAction[]) {
    let echo = null;
    for (const action of actions) ({ draft, echo } = editLayout(draft, action, context));
    return { draft, echo };
}

const fresh = () => startDraft(DINER, layoutOf(DINER));

describe('layout editor (doc 45 §15.2)', () => {
    it('opens on the first chef spawn with nothing in hand and nothing changed', () => {
        const draft = fresh();
        expect(draft.cursor).toBe(at(4, 3));
        expect(draft.held).toBeNull();
        expect(draftChanged(draft, layoutOf(DINER))).toBe(false);
        expect(draftVerdict(draft, ctx()).ok).toBe(true);
    });

    it('moves the cursor and clamps it to the room', () => {
        const { draft } = run(fresh(), ctx(), { kind: 'move', dx: -10, dy: -10 });
        expect(draft.cursor).toBe(at(0, 0));
        const far = run(draft, ctx(), { kind: 'move', dx: 99, dy: 99 }).draft;
        expect(far.cursor).toBe(at(23, 11));
    });

    it('picks up a stove WITH its pot and puts it down on floor', () => {
        const context = ctx();
        const { draft: holding, echo } = run(fresh(), context, { kind: 'point', cell: at(7, 1), act: true });
        expect(echo?.key).toBe(EDITOR_ECHO_KEYS.picked);
        expect(holding.held).toMatchObject({ kind: 'stove', vessel: 'pot', from: at(7, 1) });
        expect(ch(holding, 7, 1)).toBe('.');
        expect(holding.vessels['7,1']).toBeUndefined();

        const { draft } = run(holding, context, { kind: 'point', cell: at(7, 2), act: true });
        expect(draft.held).toBeNull();
        expect(ch(draft, 7, 2)).toBe('S');
        expect(draft.vessels['7,2']).toBe('pot');
    });

    it('swaps two stations: the other goes back where the held one came from', () => {
        // The sink (22,1) and the rack (22,2).
        const { draft, echo } = run(
            fresh(),
            ctx(),
            { kind: 'point', cell: at(22, 1), act: true },
            { kind: 'point', cell: at(22, 2), act: true },
        );
        expect(echo?.key).toBe(EDITOR_ECHO_KEYS.swapped);
        expect(ch(draft, 22, 1)).toBe('R');
        expect(ch(draft, 22, 2)).toBe('K');
        expect(draft.held).toBeNull();
        // Still a sink with a rack beside it.
        expect(draftVerdict(draft, ctx()).ok).toBe(true);
    });

    it('lifts a table by either seat, WITH both seats, and rotates it', () => {
        const context = ctx();
        const { draft: holding } = run(fresh(), context, { kind: 'point', cell: at(2, 9), act: true });
        expect(holding.held).toMatchObject({ kind: 'table', rot: 0, from: at(3, 9) });
        expect(holding.rows[9].slice(2, 5)).toBe('...');

        const turned = run(holding, context, { kind: 'rotate' });
        expect(turned.echo?.key).toBe(EDITOR_ECHO_KEYS.rotated);
        expect(turned.draft.held?.rot).toBe(1);
        const back = run(turned.draft, context, { kind: 'rotate' }).draft;
        expect(back.held?.rot).toBe(0);
    });

    it('refuses the fixed cells and the chef spawns, and says why', () => {
        const context = ctx();
        expect(run(fresh(), context, { kind: 'point', cell: at(0, 0), act: true }).echo).toMatchObject({
            key: EDITOR_ECHO_KEYS.fixed,
            refused: true,
        });
        expect(run(fresh(), context, { kind: 'point', cell: at(5, 8), act: true }).echo?.key).toBe(EDITOR_ECHO_KEYS.fixed);
        expect(run(fresh(), context, { kind: 'point', cell: at(5, 4), act: true }).echo?.key).toBe(EDITOR_ECHO_KEYS.empty);

        const holding = run(fresh(), context, { kind: 'point', cell: at(10, 1), act: true }).draft;
        const onSpawn = run(holding, context, { kind: 'point', cell: at(4, 3), act: true });
        expect(onSpawn.echo?.key).toBe(EDITOR_ECHO_KEYS.spawn);
        expect(onSpawn.draft.held).not.toBeNull();
        // A table's seats cannot land on the path either.
        const table = run(fresh(), context, { kind: 'point', cell: at(3, 9), act: true }, { kind: 'rotate' }).draft;
        expect(run(table, context, { kind: 'point', cell: at(16, 9), act: true }).echo?.key).toBe(EDITOR_ECHO_KEYS.fixed);
    });

    it('cancel puts a piece back where it was', () => {
        const context = ctx();
        const holding = run(fresh(), context, { kind: 'point', cell: at(3, 7), act: true }, { kind: 'move', dx: 5, dy: 0 }).draft;
        const { draft, echo } = run(holding, context, { kind: 'cancel' });
        expect(echo?.key).toBe(EDITOR_ECHO_KEYS.returned);
        expect(draft.rows).toEqual(layoutOf(DINER).rows);
        expect(draftChanged(draft, layoutOf(DINER))).toBe(false);
    });

    it('lists bought pieces in the palette until they are placed', () => {
        const context = ctx(['extra_table', 'call_bell']);
        const draft = fresh();
        expect(paletteOf(draft, context)).toEqual([
            { kind: 'table', count: 1 },
            { kind: 'bell', count: 1 },
        ]);
        expect(paletteOf(draft, ctx())).toEqual([]);

        const { draft: holding, echo } = run(draft, context, { kind: 'take', piece: 'bell' });
        expect(echo?.key).toBe(EDITOR_ECHO_KEYS.taken);
        expect(paletteOf(holding, context).find(e => e.kind === 'bell')?.count).toBe(0);
        expect(run(holding, context, { kind: 'take', piece: 'table' }).echo?.key).toBe(EDITOR_ECHO_KEYS.handFull);

        const placed = run(holding, context, { kind: 'point', cell: at(5, 4), act: true }).draft;
        expect(draftKinds(placed, DINER)[at(5, 4)]).toBe('bell');
        expect(draftVerdict(placed, context).ok).toBe(true);

        // Stowed back from the palette.
        const stowed = run(draft, context, { kind: 'take', piece: 'table' }, { kind: 'cancel' });
        expect(stowed.echo?.key).toBe(EDITOR_ECHO_KEYS.stowed);
        expect(stowed.draft.held).toBeNull();
        expect(run(draft, ctx(), { kind: 'take', piece: 'bell' }).echo?.key).toBe(EDITOR_ECHO_KEYS.noneLeft);
    });

    it("is R11's done case: move the second board and a table, and the machine accepts it", () => {
        const context = ctx(['second_board']);
        const { draft } = run(
            fresh(),
            context,
            // The board slot (15,1) → the middle of the kitchen floor.
            { kind: 'point', cell: at(15, 1), act: true },
            { kind: 'point', cell: at(6, 4), act: true },
            // The table at (3,9) → the free end of the dining room.
            { kind: 'point', cell: at(3, 9), act: true },
            { kind: 'point', cell: at(16, 9), act: true },
        );
        expect(draft.held).toBeNull();
        expect(ch(draft, 6, 4)).toBe('Y');
        expect(draft.rows[9].slice(15, 18)).toBe('sTs');
        expect(draftVerdict(draft, context).errors).toEqual([]);
        expect(draftLayout(draft).rows).toEqual(draft.rows);
    });

    it('allows a breaking move mid-edit and reports the reason with its cell', () => {
        const context = ctx();
        // The sink's rack (22,2) off into the middle of the kitchen.
        const { draft } = run(
            fresh(),
            context,
            { kind: 'point', cell: at(22, 2), act: true },
            { kind: 'point', cell: at(6, 4), act: true },
        );
        const verdict = draftVerdict(draft, context);
        expect(verdict.ok).toBe(false);
        expect(verdict.errors.map(e => e.code)).toContain('sink');
    });

    it('moves an inside wall, puts it away with Cancel and puts it back up from the palette (R21)', () => {
        const split = getBlueprint('split')!;
        const context: EditorContext = { blueprint: split, menu: split.defaultMenu, upgrades: [] };
        const start = startDraft(split, layoutOf(split));
        // The Split Kitchen authors its dividing wall as partitions: listed, none spare.
        expect(paletteOf(start, context)).toEqual([{ kind: 'partition', count: 0 }]);
        const picked = run(start, context, { kind: 'point', cell: at(3, 5), act: true });
        expect(picked.echo?.key).toBe(EDITOR_ECHO_KEYS.picked);
        expect(ch(picked.draft, 3, 5)).toBe('.');

        const stowed = run(picked.draft, context, { kind: 'cancel' });
        expect(stowed.echo?.key).toBe(EDITOR_ECHO_KEYS.stowed);
        expect(stowed.draft.held).toBeNull();
        expect(paletteOf(stowed.draft, context)).toEqual([{ kind: 'partition', count: 1 }]);
        expect(draftVerdict(stowed.draft, context).ok).toBe(true);

        const rebuilt = run(stowed.draft, context, { kind: 'take', piece: 'partition' }, { kind: 'point', cell: at(20, 7), act: true });
        expect(rebuilt.echo?.key).toBe(EDITOR_ECHO_KEYS.placed);
        expect(ch(rebuilt.draft, 20, 7)).toBe('=');
        expect(draftVerdict(rebuilt.draft, context).ok).toBe(true);
        // The outer ring still refuses.
        expect(run(start, context, { kind: 'point', cell: at(0, 5), act: true }).echo?.key).toBe(EDITOR_ECHO_KEYS.fixed);
    });
});
