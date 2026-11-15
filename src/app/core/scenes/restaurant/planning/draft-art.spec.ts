import ATLAS from '../../../../../../docs/design/cafe-art/cdn/feature/cafe/v1/cafe-art.json';
import { BLUEPRINTS, getBlueprint } from '../../../../shared/config/restaurant/blueprints';
import type { CellKind } from '../../../../shared/config/restaurant/blueprints';
import { layoutOf } from '../../../../shared/lib/kitchen/kitchen-layout';
import { restaurantLayout, roomShape } from '../restaurant-map';
import { roomArt } from '../room/room-art';
import { draftArt, heldArt } from './draft-art';
import type { EditorAction, EditorContext, LayoutDraft } from './layout-editor';
import { draftKinds, editLayout, isFixedKind, startDraft } from './layout-editor';

/**
 * The layout editor's draft in the café's own art: the room `roomArt` lists
 * for the draft's grid (the scene's own list), the mop's stand the modifiers
 * layer would draw on shift, and the held piece on its own for the ghost.
 * The Diner's coordinates are `layout-editor.spec.ts`'s map.
 */

const FRAMES = ATLAS.frames as Record<string, { frame: { w: number; h: number } }>;
const DINER = getBlueprint('diner')!;
const W = 24;
const at = (x: number, y: number) => y * W + x;
const shape = roomShape(restaurantLayout('diner'));

function run(draft: LayoutDraft, context: EditorContext, ...actions: EditorAction[]): LayoutDraft {
    for (const action of actions) draft = editLayout(draft, action, context).draft;
    return draft;
}

const ctx = (upgrades: string[] = []): EditorContext => ({ blueprint: DINER, menu: DINER.defaultMenu, upgrades });
const framesAt = (pieces: ReturnType<typeof draftArt>, c: number) => pieces.filter(p => p.cell === c).map(p => p.frame);

describe('the layout draft in the café art', () => {
    it.each(BLUEPRINTS.map(b => [b.id] as const))('draws the untouched %s exactly as the room does', id => {
        const blueprint = getBlueprint(id)!;
        const room = roomShape(restaurantLayout(id));
        const kinds = draftKinds(startDraft(blueprint, layoutOf(blueprint)), blueprint);
        expect(draftArt(room, kinds)).toEqual(roomArt(room, kinds));
    });

    it('moves a piece’s own art with it: the stove off the counter run onto the floor', () => {
        const before = draftArt(shape, draftKinds(startDraft(DINER, layoutOf(DINER)), DINER));
        expect(framesAt(before, at(7, 1))).toContain('station_stove');
        const draft = run(startDraft(DINER, layoutOf(DINER)), ctx(), { kind: 'point', cell: at(7, 1), act: true }, { kind: 'point', cell: at(7, 3), act: true });
        const after = draftArt(shape, draftKinds(draft, DINER));
        expect(framesAt(after, at(7, 3))).toContain('station_stove');
        expect(framesAt(after, at(7, 1))).not.toContain('station_stove');
    });

    it('gives every movable piece in the draft a real atlas frame on its cell, a placed mop included', () => {
        const context = ctx(['mop', 'call_bell', 'serving_hatch', 'extra_table', 'extra_counter']);
        const draft = run(
            startDraft(DINER, layoutOf(DINER)),
            context,
            { kind: 'take', piece: 'mop' },
            { kind: 'point', cell: at(20, 10), act: true },
            { kind: 'take', piece: 'bell' },
            { kind: 'point', cell: at(5, 4), act: true },
            { kind: 'take', piece: 'hatch' },
            { kind: 'point', cell: at(10, 4), act: true },
            { kind: 'take', piece: 'counter' },
            { kind: 'point', cell: at(14, 4), act: true },
            { kind: 'take', piece: 'table' },
            { kind: 'point', cell: at(17, 9), act: true },
        );
        expect(draft.held).toBeNull();
        const kinds = draftKinds(draft, DINER);
        const placed: CellKind[] = ['mop', 'bell', 'hatch', 'counter', 'table'];
        for (const kind of placed) expect(kinds).toContain(kind);
        const pieces = draftArt(shape, kinds);
        for (const piece of pieces) expect(FRAMES[piece.frame], piece.frame).toBeDefined();
        kinds.forEach((kind, c) => {
            if (kind === 'floor' || isFixedKind(kind)) return;
            const standing = pieces.filter(p => p.cell === c && (p.band === 'prop' || p.band === 'wall'));
            expect(standing.length, `${kind} at ${c}`).toBeGreaterThan(0);
        });
        expect(framesAt(pieces, at(20, 10))).toContain('station_mop');
    });

    describe('the held piece alone, for the ghost under the cursor', () => {
        it('stands a table with both its stools, either way round', () => {
            expect(heldArt(shape, DINER, { kind: 'table', rot: 0 }, at(16, 9)).map(p => [p.cell, p.frame])).toEqual([
                [at(15, 9), 'stool'],
                [at(16, 9), 'table_flower'],
                [at(17, 9), 'stool'],
            ]);
            expect(heldArt(shape, DINER, { kind: 'table', rot: 1 }, at(16, 9)).map(p => p.cell)).toEqual([at(16, 8), at(16, 9), at(16, 10)]);
        });

        it('draws a counter-run station as a lone counter with its appliance, and an inside wall as a wall', () => {
            expect(heldArt(shape, DINER, { kind: 'board', rot: 0 }, at(6, 4)).map(p => p.frame)).toEqual(['counter_single', 'item_board']);
            expect(heldArt(shape, DINER, { kind: 'crate', rot: 0 }, at(6, 4)).map(p => p.frame)).toEqual(['crate_empty']);
            const wall = heldArt(shape, DINER, { kind: 'partition', rot: 0 }, at(6, 4));
            expect(wall.map(p => p.band)).toEqual(['wall']);
        });

        it('leaves out a seat that would stand off the room', () => {
            expect(heldArt(shape, DINER, { kind: 'table', rot: 0 }, at(0, 4)).map(p => p.cell)).toEqual([at(0, 4), at(1, 4)]);
        });
    });
});
