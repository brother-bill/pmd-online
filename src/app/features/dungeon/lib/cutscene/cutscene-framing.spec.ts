import type { CameraFraming, Cover, FramingTuning, FramingView, Rect } from './cutscene-framing';
import {
    clampToFloor,
    clearSpan,
    cssToViewRect,
    easeInOut,
    floorFillZoom,
    frameCast,
    frameSettled,
    frameSpeaker,
    keepOnFloor,
    legibleMinZoom,
    nudgeIntoStage,
    projectRect,
    rectAround,
    rectInClearView,
    standsInWorld,
    zoomLadder,
} from './cutscene-framing';

const TILE = 24;
const at = (tx: number, ty: number, w = 32, h = 40): Rect => rectAround((tx + 0.5) * TILE, (ty + 0.5) * TILE, w, h);

const TUNING: FramingTuning = { baseZoom: 5, minZoom: 2, zoomStep: 0.5, marginPx: 12 };

/** 1920x1080 with the design-size story box (two lines) and its face. */
const DESKTOP: FramingView = {
    width: 1920,
    height: 1080,
    covers: [
        { x: 16, y: 16, width: 560, height: 240, edge: 'top' },
        { x: 32, y: 692, width: 1856, height: 336, edge: 'bottom' },
        { x: 1624, y: 404, width: 240, height: 240, edge: 'bottom' },
    ],
};

/** The boss arena's cast: boss on row 4, the party walked up to row 8. */
const BOSS = at(10, 4, 64, 80);
const PARTY = [at(10, 8), at(9, 9), at(11, 9)];

describe('zoomLadder', () => {
    it('steps down from the base to the floor on whole and half zooms', () => {
        expect(zoomLadder(5, 2, 0.5)).toEqual([5, 4.5, 4, 3.5, 3, 2.5, 2]);
        expect(zoomLadder(5, 3, 1)).toEqual([5, 4, 3]);
    });

    it('starts from a base off the grid (a pinched zoom) and never zooms in', () => {
        expect(zoomLadder(4.3, 3, 0.5)).toEqual([4.3, 4, 3.5, 3]);
        expect(zoomLadder(1.5, 2, 0.5)).toEqual([1.5]);
    });

    it('stops at a floor that is off the grid', () => {
        expect(zoomLadder(5, 2.31, 0.5)).toEqual([5, 4.5, 4, 3.5, 3, 2.5]);
    });
});

describe('legibleMinZoom', () => {
    it('keeps the absolute floor where a tile is already big on the page', () => {
        // 1920x1080 canvas on a 1080-px-tall page: 1 CSS px per view px.
        expect(legibleMinZoom(2, 20, TILE, 1)).toBe(2);
    });

    it('raises the floor on a small canvas so a tile stays 20 CSS px', () => {
        // A 180-px-tall portrait-phone canvas.
        expect(legibleMinZoom(2, 20, TILE, 180 / 1080)).toBeCloseTo(5, 10);
    });
});

describe('the reported bug: a camera on the leader at the dungeon zoom', () => {
    it('puts the boss outside the strip the story box leaves', () => {
        const onLeader: CameraFraming = {
            centerX: (10 + 0.5) * TILE,
            centerY: (8 + 0.5) * TILE,
            zoom: 5,
            fits: true,
        };
        expect(rectInClearView(BOSS, onLeader, DESKTOP)).toBe(false);
    });

    it('frames boss and party clear of the HUD and the box', () => {
        const framing = frameCast([BOSS, ...PARTY], DESKTOP, TUNING)!;
        expect(framing.fits).toBe(true);
        for (const rect of [BOSS, ...PARTY]) {
            expect(rectInClearView(rect, framing, DESKTOP)).toBe(true);
        }
    });
});

describe('frameCast', () => {
    const OPEN: FramingView = { width: 1920, height: 1080, covers: [] };

    it('keeps the base zoom when the cast already fits, centred on it', () => {
        const cast = [at(10, 8), at(11, 8)];
        const framing = frameCast(cast, OPEN, TUNING)!;
        expect(framing.zoom).toBe(5);
        expect(framing.centerX).toBeCloseTo(11 * TILE, 6);
        expect(framing.centerY).toBeCloseTo(8.5 * TILE, 6);
    });

    it('zooms out only as far as it must', () => {
        // 216 world px tall, 240 with the margins: 1080 / 240 = 4.5.
        const cast = [rectAround(240, 12, TILE, TILE), rectAround(240, 204, TILE, TILE)];
        const framing = frameCast(cast, OPEN, TUNING)!;
        expect(framing.zoom).toBe(4.5);
        const tighter = frameCast(cast, OPEN, { ...TUNING, zoomStep: 1 })!;
        expect(tighter.zoom).toBe(4);
    });

    it('sits the cast in the middle of the clear strip, not the screen', () => {
        const box: Cover = { x: 0, y: 700, width: 1920, height: 380, edge: 'bottom' };
        const view: FramingView = { ...OPEN, covers: [box] };
        const framing = frameCast([BOSS, ...PARTY], view, TUNING)!;
        const shown = projectRect(BOSS, framing, view);
        const party = projectRect(PARTY[2], framing, view);
        // Boss's top and party's bottom equally far from the strip's edges.
        expect(shown.y - 0).toBeCloseTo(700 - (party.y + party.height), 6);
    });

    it('slides the cast sideways past a cover that blocks the middle', () => {
        // A top block over the left two thirds, a bottom box under the middle:
        // the middle column has a 200-px strip, the right third all of it.
        const view: FramingView = {
            ...OPEN,
            covers: [
                { x: 0, y: 0, width: 1300, height: 500, edge: 'top' },
                { x: 400, y: 700, width: 900, height: 380, edge: 'bottom' },
            ],
        };
        const framing = frameCast([BOSS, ...PARTY], view, { ...TUNING, minZoom: 3 })!;
        expect(framing.fits).toBe(true);
        for (const rect of [BOSS, ...PARTY]) expect(rectInClearView(rect, framing, view)).toBe(true);
        expect(projectRect(BOSS, framing, view).x).toBeGreaterThanOrEqual(1300);
    });

    it('says when the cast cannot fit at the floor zoom', () => {
        const tall = [at(10, 0), at(10, 40)];
        const framing = frameCast(tall, OPEN, TUNING)!;
        expect(framing.fits).toBe(false);
        expect(framing.zoom).toBe(2);
    });

    it('frames nothing for an empty cast', () => {
        expect(frameCast([], OPEN, TUNING)).toBeNull();
    });
});

describe('frameSpeaker', () => {
    it('puts the speaker in the clear strip at the given zoom', () => {
        const framing = frameSpeaker(BOSS, DESKTOP, 3, 12);
        expect(framing.zoom).toBe(3);
        expect(framing.fits).toBe(true);
        expect(rectInClearView(BOSS, framing, DESKTOP)).toBe(true);
    });

    it('drops the margin before giving up on a gap a few px too narrow', () => {
        // A 500-px gap between two top corners; the speaker is 480 wide at 5x
        // flush, 600 with its margin.
        const view: FramingView = {
            width: 1920,
            height: 1080,
            covers: [
                { x: 0, y: 0, width: 700, height: 800, edge: 'top' },
                { x: 1200, y: 0, width: 720, height: 800, edge: 'top' },
            ],
        };
        const speaker = rectAround(100, 100, 96, 96);
        const framing = frameSpeaker(speaker, view, 5, 12);
        expect(framing.fits).toBe(true);
        expect(rectInClearView(speaker, framing, view)).toBe(true);
    });

    it('keeps the head in view when the speaker is taller than any strip', () => {
        const view: FramingView = {
            width: 1920,
            height: 1080,
            covers: [{ x: 0, y: 300, width: 1920, height: 780, edge: 'bottom' }],
        };
        const speaker = rectAround(0, 0, 80, 120);
        const framing = frameSpeaker(speaker, view, 4, 0);
        expect(framing.fits).toBe(false);
        expect(projectRect(speaker, framing, view).y).toBeCloseTo(0, 6);
    });
});

describe('frameSettled', () => {
    // The intro's last framing, then the co-op settle warps the hero two
    // tiles over to its combat slot (arenaSlotsAround: rank 3 is (-2, 0)).
    const SLOT = at(8, 8);

    it('frames the whole cast with the hero on its slot when it fits', () => {
        const framing = frameSettled([BOSS, SLOT, ...PARTY.slice(1)], BOSS, SLOT, DESKTOP, TUNING)!;
        expect(framing.shot).toBe('cast');
        for (const rect of [BOSS, SLOT, ...PARTY]) expect(rectInClearView(rect, framing, DESKTOP)).toBe(true);
    });

    it('falls back to the boss and the hero when the whole cast cannot fit', () => {
        // A straggler far down the room no zoom on the ladder can take in.
        const straggler = at(10, 40);
        const framing = frameSettled([BOSS, SLOT, straggler], BOSS, SLOT, DESKTOP, TUNING)!;
        expect(framing.shot).toBe('pair');
        expect(rectInClearView(BOSS, framing, DESKTOP)).toBe(true);
        expect(rectInClearView(SLOT, framing, DESKTOP)).toBe(true);
    });

    it('keeps the hero in the clear strip even when the boss cannot come too', () => {
        // A small landscape phone at its floor zoom: a strip 300 view px tall.
        const phone: FramingView = {
            width: 1920,
            height: 1080,
            covers: [{ x: 0, y: 300, width: 1920, height: 780, edge: 'bottom' }],
        };
        const tight = { ...TUNING, minZoom: 5 };
        const framing = frameSettled([BOSS, SLOT], BOSS, SLOT, phone, tight)!;
        expect(framing.shot).toBe('hero');
        expect(rectInClearView(SLOT, framing, phone)).toBe(true);
    });

    it('is the case the old camera missed: centred on the hero, the box covers it', () => {
        // What a warp landing did: re-arm the follow, i.e. the hero at the
        // middle of the view — which on a phone is under the story box.
        const phone: FramingView = {
            width: 1920,
            height: 1080,
            covers: [{ x: 0, y: 471, width: 1920, height: 609, edge: 'bottom' }],
        };
        const onHero: CameraFraming = {
            centerX: SLOT.x + SLOT.width / 2,
            centerY: SLOT.y + SLOT.height / 2,
            zoom: 3.5,
            fits: false,
        };
        expect(rectInClearView(SLOT, onHero, phone)).toBe(false);
        const settled = frameSettled([BOSS, SLOT], BOSS, SLOT, phone, { ...TUNING, minZoom: 3.5 })!;
        expect(rectInClearView(SLOT, settled, phone)).toBe(true);
    });
});

describe('clearSpan', () => {
    it('ignores covers beside the columns', () => {
        expect(clearSpan(DESKTOP, 800, 1100)).toEqual({ top: 0, bottom: 692 });
        expect(clearSpan(DESKTOP, 1500, 1700)).toEqual({ top: 0, bottom: 404 });
        expect(clearSpan(DESKTOP, 100, 300)).toEqual({ top: 256, bottom: 692 });
    });
});

describe('cssToViewRect', () => {
    const canvas = { left: 0, top: 100, width: 960, height: 540 };

    it('scales a page rect into view px', () => {
        expect(cssToViewRect({ left: 480, top: 370, width: 96, height: 54 }, canvas, 1920, 1080)).toEqual({
            x: 960,
            y: 540,
            width: 192,
            height: 108,
        });
    });

    it('clips to the canvas, and drops what lies wholly outside it', () => {
        expect(cssToViewRect({ left: 0, top: 600, width: 960, height: 100 }, canvas, 1920, 1080)).toEqual({
            x: 0,
            y: 1000,
            width: 1920,
            height: 80,
        });
        expect(cssToViewRect({ left: 0, top: 700, width: 960, height: 100 }, canvas, 1920, 1080)).toBeNull();
    });
});

describe('easeInOut', () => {
    it('starts and ends still, and is clamped', () => {
        expect(easeInOut(0)).toBe(0);
        expect(easeInOut(0.5)).toBe(0.5);
        expect(easeInOut(1)).toBe(1);
        expect(easeInOut(2)).toBe(1);
        expect(easeInOut(-1)).toBe(0);
    });
});

describe('nudgeIntoStage', () => {
    // A 432 x 352 painting at (36, 28); a 1920 x 1080 view with a story box
    // over its bottom third.
    const STAGE: Rect = { x: 36, y: 28, width: 432, height: 352 };
    const BOX: Cover = { x: 0, y: 720, width: 1920, height: 360, edge: 'bottom' };
    const VIEW: FramingView = { width: 1920, height: 1080, covers: [BOX] };
    const boss = rectAround(252, 108, 48, 48);
    const hero = rectAround(252, 300, 24, 30);

    it('slides the whole way onto the painting when that hides nobody', () => {
        const open = { ...VIEW, covers: [] };
        const framing: CameraFraming = { centerX: 252, centerY: 230, zoom: 3, fits: true };
        expect(rectInClearView(boss, framing, open) && rectInClearView(hero, framing, open)).toBe(true);
        const moved = nudgeIntoStage(framing, [boss, hero], STAGE, open);
        // 1080 / 3 = 360 of view on 352 of painting: centred on it.
        expect(moved.centerY).toBe(28 + 176);
        expect(moved.zoom).toBe(3);
    });

    it('stops where the next step would put someone under the box, and keeps the zoom', () => {
        // Zoom 4: 270 world px of view. The painting wants the centre at
        // 380 - 135 = 245 or above; the hero's feet (315) over the box's top
        // (view y 720) want it at 315 - 180 / 4 = 270 or below.
        const framing: CameraFraming = { centerX: 252, centerY: 300, zoom: 4, fits: true };
        expect(rectInClearView(hero, framing, VIEW)).toBe(true);
        const moved = nudgeIntoStage(framing, [boss, hero], STAGE, VIEW);
        expect(moved.zoom).toBe(4);
        expect(rectInClearView(hero, moved, VIEW)).toBe(true);
        expect(moved.centerY).toBeLessThan(300);
        expect(moved.centerY).toBeCloseTo(270, 0);
    });

    it('does not hold anyone who was not on screen to begin with', () => {
        const framing: CameraFraming = { centerX: 400, centerY: 204, zoom: 5, fits: false };
        const offscreen = rectAround(60, 204, 24, 30);
        expect(rectInClearView(offscreen, framing, { ...VIEW, covers: [] })).toBe(false);
        const moved = nudgeIntoStage(framing, [offscreen], STAGE, { ...VIEW, covers: [] });
        // 384 of view: the right edge comes back to the painting's.
        expect(moved.centerX).toBe(36 + 432 - 192);
    });

    it('moves nothing already inside the painting', () => {
        const framing: CameraFraming = { centerX: 252, centerY: 204, zoom: 5, fits: true };
        expect(nudgeIntoStage(framing, [boss, hero], STAGE, VIEW)).toEqual(framing);
    });
});

describe('standsInWorld', () => {
    it('frames a sprite on the floor and leaves out one pinned to the screen (a figure on a painting or a blank stage)', () => {
        expect(standsInWorld({ scrollFactorX: 1, scrollFactorY: 1 })).toBe(true);
        expect(standsInWorld({ scrollFactorX: 0.5, scrollFactorY: 0.5 })).toBe(true);
        expect(standsInWorld({ scrollFactorX: 0, scrollFactorY: 0 })).toBe(false);
    });
});

describe('keeping a boss scene on the map (owner playtest 2026-11-29)', () => {
    // The arena's tiles, 21 x 17: what an unpainted boss floor draws.
    const ARENA: Rect = { x: 0, y: 0, width: 504, height: 408 };
    const OPEN: FramingView = { width: 1920, height: 1080, covers: [] };

    it('floorFillZoom: the zoom at which the view fits inside the floor, stepped up, never above the base', () => {
        // 1920 / 504 = 3.81 -> 4; 1080 / 408 = 2.65 is the looser axis.
        expect(floorFillZoom(ARENA, OPEN, 5, 0.5)).toBe(4);
        // A phone's 2338-wide game needs 4.64 -> 5, the base.
        expect(floorFillZoom(ARENA, { width: 2338, height: 1080 }, 5, 0.5)).toBe(5);
        // A player pulled back with the Specs keeps their zoom.
        expect(floorFillZoom(ARENA, OPEN, 3, 0.5)).toBe(3);
        expect(floorFillZoom({ ...ARENA, width: 0 }, OPEN, 5, 0.5)).toBe(5);
    });

    it('clampToFloor: inside the floor where the view fits, the floor centred where it cannot', () => {
        // Zoom 5: 384 x 216 of view. Aimed past the west wall, it stops at the wall.
        const west = clampToFloor({ centerX: -100, centerY: 204, zoom: 5, fits: true }, ARENA, OPEN);
        expect(west.centerX).toBeCloseTo(192, 5);
        expect(west.centerY).toBe(204);
        // Zoom 2: 960 x 540, wider and taller than the arena: centred on it both ways.
        const wide = clampToFloor({ centerX: 40, centerY: 100, zoom: 2, fits: false }, ARENA, OPEN);
        expect(wide.centerX).toBeCloseTo(252, 0);
        expect(wide.centerY).toBeCloseTo(204, 0);
    });

    it('frameCast with a floor takes a zoom only if the clamped framing still holds the whole cast', () => {
        const cast = [at(10, 4, 64, 80), at(10, 8), at(9, 9), at(11, 9)];
        const framed = frameCast(cast, DESKTOP, TUNING, ARENA)!;
        expect(framed.fits).toBe(true);
        for (const who of cast) expect(rectInClearView(who, framed, DESKTOP)).toBe(true);
        expect(clampToFloor(framed, ARENA, DESKTOP)).toEqual(framed);
    });

    it('keepOnFloor: clamps when that hides nobody, slides only as far as it may otherwise', () => {
        const hero = at(10, 8);
        const framing: CameraFraming = { centerX: 400, centerY: 204, zoom: 5, fits: false };
        const held = keepOnFloor(framing, [hero], ARENA, OPEN);
        expect(held.centerX + 192).toBeCloseTo(504, 0);
        // A box over everything but a strip the clamp would take the hero out of.
        const strip: FramingView = { ...OPEN, covers: [{ x: 0, y: 0, width: 600, height: 1080, edge: 'top' }] };
        const atWall: CameraFraming = { centerX: 252 + (960 - 700) / 5, centerY: 204, zoom: 5, fits: false };
        expect(rectInClearView(hero, atWall, strip)).toBe(true);
        const kept = keepOnFloor(atWall, [hero], ARENA, strip);
        expect(rectInClearView(hero, kept, strip)).toBe(true);
        expect(kept.centerX).toBeGreaterThanOrEqual(ARENA.x);
        expect(kept.centerX).toBeLessThanOrEqual(ARENA.x + ARENA.width);
    });
});
