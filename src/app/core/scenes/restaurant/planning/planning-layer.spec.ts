import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { getBlueprint } from '../../../../shared/config/restaurant/blueprints';
import { CAFE_ATLAS } from '../../../../shared/config/restaurant/cafe-furniture';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import { layoutOf } from '../../../../shared/lib/kitchen/kitchen-layout';
import type { LayoutVerdict } from '../../../../shared/lib/kitchen/kitchen-layout';
import type { KitchenLayerContext } from '../kitchen-layers';
import { restaurantLayout, roomShape } from '../restaurant-map';
import type { EditorAction, EditorContext, EditorEcho, LayoutDraft } from './index';
import { actionableCells, createPlanningLayer, draftArt, draftKinds, editLayout, startDraft } from './index';

/**
 * The planning layer over a recording stand-in scene: the draft in the café
 * atlas's own pieces (the flat blocks and their letters only while the atlas
 * is not in), the press-here marks — brackets empty-handed, dots holding,
 * one per cell `actionableCells` lists — the ghost under the cursor, and a
 * tap on the room still ending in `point`.
 */

const DINER = getBlueprint('diner')!;
const W = 24;
const at = (x: number, y: number) => y * W + x;
const editor: EditorContext = { blueprint: DINER, menu: DINER.defaultMenu, upgrades: [] };
const PLANNING = { phase: 'planning' } as KitchenState;

interface Call {
    name: string;
    args: unknown[];
}

class FakeGraphics {
    calls: Call[] = [];
    visible = false;
    depth = 0;
    destroyed = false;
    constructor() {
        return new Proxy(this, {
            get(target, prop, receiver) {
                if (prop in target) return Reflect.get(target, prop, receiver);
                return (...args: unknown[]) => {
                    target.calls.push({ name: String(prop), args });
                    return receiver;
                };
            },
        });
    }
    clear() {
        this.calls = [];
        return this;
    }
    setVisible(v: boolean) {
        this.visible = v;
        return this;
    }
    setDepth(d: number) {
        this.depth = d;
        return this;
    }
    destroy() {
        this.destroyed = true;
    }
    count(name: string) {
        return this.calls.filter(c => c.name === name).length;
    }
}

class FakeImage {
    alpha = 1;
    depth = 0;
    destroyed = false;
    constructor(
        readonly x: number,
        readonly y: number,
        readonly key: string,
        readonly frame: string,
    ) {}
    setOrigin() {
        return this;
    }
    setDepth(d: number) {
        this.depth = d;
        return this;
    }
    setAlpha(a: number) {
        this.alpha = a;
        return this;
    }
    destroy() {
        this.destroyed = true;
    }
}

function setup() {
    const graphics: FakeGraphics[] = [];
    const images: FakeImage[] = [];
    const texts: FakeImage[] = [];
    const listeners = new Map<unknown, (pointer: { worldX: number; worldY: number }) => void>();
    let atlas = true;
    const scene = {
        add: {
            graphics: () => {
                const g = new FakeGraphics();
                graphics.push(g);
                return g;
            },
            image: (x: number, y: number, key: string, frame: string) => {
                const image = new FakeImage(x, y, key, frame);
                images.push(image);
                return image;
            },
        },
        textures: { exists: (key: string) => atlas && key === CAFE_ATLAS.key },
        input: {
            on: (event: unknown, fn: (pointer: { worldX: number; worldY: number }) => void) => listeners.set(event, fn),
            off: (event: unknown) => listeners.delete(event),
        },
    };
    const layout = restaurantLayout('diner');
    let draft: LayoutDraft | null = startDraft(DINER, layoutOf(DINER));
    let verdict: LayoutVerdict | null = null;
    let echo: EditorEcho | null = null;
    const dispatched: EditorAction[] = [];
    const seam = {
        draft: () => draft,
        verdict: () => verdict,
        echo: () => echo,
        dispatch: (action: EditorAction) => {
            dispatched.push(action);
            if (!draft) return;
            ({ draft, echo } = editLayout(draft, action, editor));
        },
    };
    const context = {
        scene,
        grid: { blueprint: DINER },
        layout,
        text: (x: number, y: number, text: string) => {
            const t = new FakeImage(x, y, 'text', text);
            texts.push(t);
            return t;
        },
    } as unknown as KitchenLayerContext;
    const layer = createPlanningLayer(context, seam);
    const [room, marks, cursor] = graphics;
    const live = <T extends { destroyed: boolean }>(list: T[]) => list.filter(o => !o.destroyed);
    return {
        layer,
        room,
        marks,
        cursor,
        layout,
        dispatched,
        listeners,
        liveImages: () => live(images),
        liveTexts: () => live(texts),
        render: () => layer.render(PLANNING, PLANNING, 0),
        act: (action: EditorAction) => seam.dispatch(action),
        setDraft: (next: LayoutDraft | null) => (draft = next),
        draft: () => draft,
        setVerdict: (next: LayoutVerdict | null) => (verdict = next),
        setAtlas: (on: boolean) => (atlas = on),
    };
}

/** Each pickable cell gets four corner brackets of two arms, drawn twice (the dark backing, then the light). */
const BRACKET_LINES = 4 * 2 * 2;

describe('the planning layer (doc 45 §15.2)', () => {
    it('draws the draft in the café atlas’s own pieces, and no letters', () => {
        const t = setup();
        t.render();
        const shape = roomShape(t.layout);
        const expected = draftArt(shape, draftKinds(t.draft()!, DINER)).map(p => p.frame);
        const drawn = t.liveImages().filter(i => i.alpha === 1);
        expect(drawn.map(i => i.frame)).toEqual(expected);
        expect(drawn.every(i => i.key === CAFE_ATLAS.key)).toBe(true);
        expect(drawn.map(i => i.frame)).toEqual(expect.arrayContaining(['station_stove', 'crate_empty', 'table_flower', 'stool']));
        expect(t.liveTexts()).toEqual([]);
        // Above the live room: every piece at the layer's depth or more, under the marks and the cursor.
        expect(Math.min(...drawn.map(i => i.depth))).toBeGreaterThanOrEqual(40);
        expect(Math.max(...drawn.map(i => i.depth))).toBeLessThan(t.marks.depth);
        expect(t.marks.depth).toBeLessThan(t.cursor.depth);
    });

    it('re-dresses the room when a piece moves, and stands the held piece see-through under the cursor', () => {
        const t = setup();
        t.render();
        t.act({ kind: 'point', cell: at(7, 1), act: true });
        t.act({ kind: 'move', dx: 0, dy: 2 });
        t.render();
        const ghost = t.liveImages().filter(i => i.alpha < 1);
        expect(ghost.map(i => i.frame)).toEqual(['station_stove']);
        expect(ghost[0].x).toBe(7 * 16 + 8);
        expect(ghost[0].depth).toBeGreaterThan(t.marks.depth);
        expect(ghost[0].depth).toBeLessThan(t.cursor.depth);
        // The stove is in hand, so the room has one stove fewer.
        const stoves = (frames: string[]) => frames.filter(f => f === 'station_stove').length;
        const room = t.liveImages().filter(i => i.alpha === 1).map(i => i.frame);
        const before = draftArt(roomShape(t.layout), draftKinds(startDraft(DINER, layoutOf(DINER)), DINER)).map(p => p.frame);
        expect(stoves(room)).toBe(stoves(before) - 1);

        t.act({ kind: 'confirm' });
        t.render();
        expect(t.liveImages().filter(i => i.alpha < 1)).toEqual([]);
        expect(t.liveImages().some(i => i.frame === 'station_stove' && i.x === 7 * 16 + 8 && i.y === 4 * 16)).toBe(true);
    });

    it('brackets every cell that can be picked up while empty-handed, and dots every drop cell while holding', () => {
        const t = setup();
        t.render();
        const pickable = actionableCells(t.draft()!, DINER);
        expect(pickable.length).toBeGreaterThan(0);
        expect(t.marks.count('lineBetween')).toBe(pickable.length * BRACKET_LINES);
        expect(t.marks.count('fillRect')).toBe(0);

        t.act({ kind: 'point', cell: at(3, 9), act: true });
        t.render();
        const droppable = actionableCells(t.draft()!, DINER);
        expect(droppable.length).toBeGreaterThan(0);
        expect(droppable).not.toContain(at(5, 8));
        expect(t.marks.count('lineBetween')).toBe(0);
        // A dot is a dark backing square and a light one.
        expect(t.marks.count('fillRect')).toBe(droppable.length * 2);
        const centres = t.marks.calls.filter(c => c.name === 'fillRect').map(c => c.args.slice(0, 2));
        expect(centres).toContainEqual([16 * 16 + 8 - 1.5, 9 * 16 + 8 - 1.5]);
    });

    it('keeps the red blame outlines over the marks, and the cursor’s full outline', () => {
        const t = setup();
        t.setVerdict({ ok: false, errors: [{ code: 'sink', cell: at(22, 1) }] } as unknown as LayoutVerdict);
        t.render();
        const outlines = t.marks.calls.filter(c => c.name === 'strokeRect');
        expect(outlines).toEqual([{ name: 'strokeRect', args: [22 * 16 + 1, 16 + 1, 14, 14] }]);
        expect(t.cursor.calls.filter(c => c.name === 'strokeRect').map(c => c.args)).toEqual([[4 * 16, 3 * 16, 16, 16]]);
    });

    it('falls back to blocks, station primitives and letters until the atlas is in, then swaps to the art', () => {
        const t = setup();
        t.setAtlas(false);
        t.render();
        expect(t.liveImages()).toEqual([]);
        // Letters only where no appliance primitive says what the piece is: a crate's C, never a stove's S.
        const letters = t.liveTexts().map(x => x.frame);
        expect(letters).toContain('C');
        expect(letters).toContain('T');
        expect(letters).not.toContain('S');
        expect(t.room.count('fillRect')).toBeGreaterThan(0);

        t.setAtlas(true);
        t.render();
        expect(t.liveTexts()).toEqual([]);
        expect(t.liveImages().length).toBeGreaterThan(0);
    });

    it('draws nothing once nobody is editing, and a tap still points and acts', () => {
        const t = setup();
        t.render();
        // The one pointer listener (the shared phaser mock names no POINTER_DOWN, so its key is not ours to pick).
        expect(t.listeners.size).toBe(1);
        [...t.listeners.values()][0]({ worldX: 7 * 16 + 3, worldY: 16 + 3 });
        expect(t.dispatched).toEqual([{ kind: 'point', cell: at(7, 1), act: true }]);

        t.setDraft(null);
        t.render();
        expect(t.liveImages()).toEqual([]);
        expect([t.room.visible, t.marks.visible, t.cursor.visible]).toEqual([false, false, false]);
        t.layer.destroy();
        expect(t.listeners.size).toBe(0);
    });
});
