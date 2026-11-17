import ATLAS from '../../../../../../docs/design/cafe-art/cdn/feature/cafe/v2/cafe-art.json';
import { getDish } from '../../../../shared/config/cafe/recipes.config';
import { DONENESS_LOOKS } from './doneness-look';
import type { CellKind } from './blueprints';
import {
    CAFE_ATLAS,
    CAFE_CHEF_TABLE,
    CAFE_COUNTER_ART,
    CAFE_COUNTER_ITEMS,
    CAFE_COUNTER_RUN,
    CAFE_FOOD_FRAME_PX,
    CAFE_FOOD_FRAMES,
    CAFE_MOP_STAND,
    CAFE_PIECES,
    CAFE_RECORDS_PLAQUE,
    CAFE_STEAM_FRAMES,
    CAFE_STOVE_FRAMES,
    CAFE_UI_PATH,
    CAFE_VESSEL_ART,
    cafeCounterArt,
    cafeFoodFrame,
} from './cafe-furniture';
import type { CafeFrame } from './cafe-furniture';

/**
 * The café draws the owner-approved set (2026-11-06) from ONE atlas the art
 * build writes (`scripts/build-cafe-art.ts` → `docs/design/cafe-art/cdn/`,
 * uploaded as `feature/cafe/v2/`). Every frame named here must be in the
 * committed atlas at the size the room anchors it by, or a piece would draw
 * stretched or not at all.
 */
const FRAMES = ATLAS.frames as Record<string, { frame: { w: number; h: number } }>;

function expectFrame(art: CafeFrame, label: string): void {
    const frame = FRAMES[art.frame];
    expect(frame, `${label}: ${art.frame} is not in the atlas`).toBeDefined();
    expect({ w: frame.frame.w, h: frame.frame.h }, label).toEqual({ w: art.w, h: art.h });
}

describe('café art bindings (the approved concept, one atlas)', () => {
    it('points at the versioned atlas the art build writes', () => {
        expect(CAFE_ATLAS.image).toBe(`feature/cafe/v2/${ATLAS.meta.image}`);
        expect(CAFE_ATLAS.json).toBe('feature/cafe/v2/cafe-art.json');
        expect(CAFE_ATLAS.key).toBe(`cafe-art-${ATLAS.meta.version}`);
        expect(CAFE_UI_PATH).toBe('feature/cafe/v2/ui');
    });

    it('finds every piece, counter, appliance, vessel and plate in the atlas at its own size', () => {
        for (const [kind, art] of Object.entries(CAFE_PIECES)) expectFrame(art!, kind);
        for (const [variant, art] of Object.entries(CAFE_COUNTER_ART)) expectFrame(art, `counter ${variant}`);
        for (const [kind, art] of Object.entries(CAFE_COUNTER_ITEMS)) expectFrame(art!, `${kind} item`);
        for (const [key, art] of Object.entries(CAFE_VESSEL_ART)) expectFrame(art, key);
        expectFrame(CAFE_CHEF_TABLE, 'chef table');
        expectFrame(CAFE_RECORDS_PLAQUE, 'records plaque');
        for (const [key, art] of Object.entries(CAFE_MOP_STAND)) expectFrame(art, `mop ${key}`);
        for (const frame of [...CAFE_STOVE_FRAMES, ...CAFE_STEAM_FRAMES]) expect(FRAMES[frame], frame).toBeDefined();
    });

    it('never draws a run piece wider than its cell (the art bar: nothing overhangs sideways)', () => {
        for (const kind of CAFE_COUNTER_RUN) {
            const item = CAFE_COUNTER_ITEMS[kind];
            if (item) expect(item.w, kind).toBeLessThanOrEqual(16);
        }
        for (const [kind, art] of Object.entries(CAFE_PIECES)) {
            // The dining table tucks over the stools either side of it, and
            // the potted plant's leaves a pixel past its pot (`room-art.spec.ts`'s `WIDE`).
            if (kind === 'table' || kind === 'plant') continue;
            expect(art!.w, kind).toBeLessThanOrEqual(16);
        }
    });

    it('animates the stove in three frames of the same block', () => {
        const sizes = CAFE_STOVE_FRAMES.map(f => FRAMES[f].frame);
        for (const size of sizes) expect({ w: size.w, h: size.h }).toEqual({ w: 16, h: 28 });
    });
});

describe('the timed food frames (steak and hotcakes, five stages each)', () => {
    it('names a frame for every dish with a doneness look, after its own stage words', () => {
        expect(Object.keys(CAFE_FOOD_FRAMES).sort()).toEqual(Object.keys(DONENESS_LOOKS).sort());
        for (const [dish, frames] of Object.entries(CAFE_FOOD_FRAMES)) {
            const words = getDish(dish)?.doneness;
            expect(words, dish).toBeDefined();
            const raw = DONENESS_LOOKS[dish].rawWord;
            expect(frames, dish).toEqual([raw, ...words!, 'burnt'].map(word => `food_${dish}_${word}`));
        }
    });

    it('maps raw, the three bands and burnt onto the frames, and nothing else', () => {
        expect(cafeFoodFrame('steak', -1)).toBe('food_steak_raw');
        expect(cafeFoodFrame('steak', 1)).toBe('food_steak_medium');
        expect(cafeFoodFrame('hotcakes', 3)).toBe('food_hotcakes_burnt');
        expect(cafeFoodFrame('steak', 4)).toBeNull();
        expect(cafeFoodFrame('steak', -2)).toBeNull();
        expect(cafeFoodFrame('salad', 0)).toBeNull();
    });

    // The v2 atlas carries all ten (v1 had none, and `foodTexture()` painted
    // the food). A missing frame would show a sprite at one stage and a
    // painted oval at the next, and one at another size would draw stretched.
    it('has every one of the ten frames in the committed atlas, each 12x12', () => {
        const all = Object.values(CAFE_FOOD_FRAMES).flat();
        expect(all).toHaveLength(10);
        for (const frame of all) {
            expect(FRAMES[frame], `${frame} is not in the atlas`).toBeDefined();
            expect({ w: FRAMES[frame].frame.w, h: FRAMES[frame].frame.h }, frame).toEqual({ w: CAFE_FOOD_FRAME_PX, h: CAFE_FOOD_FRAME_PX });
        }
    });
});

describe('the counter run is one piece of joinery', () => {
    it('finishes each end of a run and fills its middle', () => {
        const kinds: CellKind[] = ['wall', 'counter', 'board', 'counter', 'wall'];
        expect(cafeCounterArt(kinds, 1, 5)?.frame).toBe('counter_left');
        expect(cafeCounterArt(kinds, 2, 5)?.frame).toBe('counter_middle');
        expect(cafeCounterArt(kinds, 3, 5)?.frame).toBe('counter_right');
        expect(cafeCounterArt(kinds, 0, 5)).toBeUndefined();
    });

    it('gives a lone counter both finished ends, and lets a stove, sink or pass break the run', () => {
        expect(cafeCounterArt(['wall', 'counter', 'wall'], 1, 3)?.frame).toBe('counter_single');
        const kinds: CellKind[] = ['counter', 'stove', 'counter', 'sink', 'counter', 'pass'];
        for (const cell of [0, 2, 4]) expect(cafeCounterArt(kinds, cell, 6)?.frame, String(cell)).toBe('counter_single');
        expect(cafeCounterArt(kinds, 1, 6)).toBeUndefined();
    });

    it('never joins a run across a row break', () => {
        // Two rows of two: the right end of row 0 does not join the left of row 1.
        const kinds: CellKind[] = ['counter', 'counter', 'counter', 'counter'];
        expect(cafeCounterArt(kinds, 1, 2)?.frame).toBe('counter_right');
        expect(cafeCounterArt(kinds, 2, 2)?.frame).toBe('counter_left');
    });
});
