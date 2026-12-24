import { BALANCE } from '../../../shared/config/balance.config';
import {
    APRON,
    PIT_WALL,
    RIM,
    STAND_FROM,
    STAND_ROWS,
    TILE,
    arenaLayout,
    championFrame,
    crowdSlots,
    fitCamera,
    inTunnel,
    ringOf,
    type ArenaLayout,
} from './colosseum-layout';

/** Every pit the arena builds: the ladder's rows (exhibitions) and the army run's six (doc 64 v2.1 §1.1). */
const PITS = [...BALANCE.colosseum.ladder.map(row => row.pit), ...BALANCE.colosseum.pits]
    .map(([w, h]) => ({ w, h }))
    .filter((p, i, all) => all.findIndex(q => q.w === p.w && q.h === p.h) === i);

describe('arenaLayout: the bowl around every pit on the card', () => {
    it.each(PITS)('$w×$h: the rings are pit, apron, pit wall, six tiers, rim, then the dark', ({ w, h }) => {
        const layout = arenaLayout(w, h);
        const { pit } = layout;
        // Down the pit's middle column, north from the pit: floor, wall, tiers, rim.
        const col = pit.x + Math.floor(w / 2);
        expect(layout.cells[col]![pit.y]).toBe('floor');
        expect(layout.cells[col]![pit.y - APRON]).toBe('floor');
        expect(layout.cells[col]![pit.y - PIT_WALL]).toBe('wall');
        for (let d = STAND_FROM; d < RIM; d++) expect(layout.cells[col]![pit.y - d]).toBe('floor');
        expect(layout.cells[col]![pit.y - RIM]).toBe('wall');
        expect(STAND_ROWS).toBe(RIM - STAND_FROM);
    });

    it.each(PITS)('$w×$h: both gate tunnels run from the apron to the grid edge, mirrored', ({ w, h }) => {
        const layout = arenaLayout(w, h);
        for (const ty of layout.gateRows) {
            for (let tx = 0; tx < layout.pit.x; tx++) {
                expect(layout.cells[tx]![ty]).toBe('floor');
                expect(layout.cells[layout.gridW - 1 - tx]![ty]).toBe('floor');
            }
        }
    });

    it.each(PITS)('$w×$h: no seat is in a tunnel, an aisle, or behind a gate banner', ({ w, h }) => {
        const layout = arenaLayout(w, h);
        const aisles = new Set(layout.aisles.map(a => `${a.tx},${a.ty}`));
        const banners = layout.props.filter(p => p.role === 'banner');
        for (const strip of layout.strips) {
            for (const t of strip.tiles) {
                expect(inTunnel(layout, t.tx, t.ty)).toBe(false);
                expect(aisles.has(`${t.tx},${t.ty}`)).toBe(false);
                expect(ringOf(layout, t.tx, t.ty)).toBe(STAND_FROM + strip.row);
                if (strip.row === 0 && (strip.stand === 'west' || strip.stand === 'east')) {
                    expect(banners.some(b => Math.abs(b.tiles.y0 - t.ty) === 0)).toBe(false);
                }
            }
        }
    });

    it.each(PITS)('$w×$h: props never share a tile, and stand on the apron or a wall', ({ w, h }) => {
        const layout = arenaLayout(w, h);
        const seen = new Set<string>();
        for (const p of layout.props) {
            const key = `${p.tiles.x0},${p.tiles.y0}`;
            expect(seen.has(key)).toBe(false);
            seen.add(key);
            const d = ringOf(layout, p.tiles.x0, p.tiles.y0);
            const expected = p.role === 'flag' ? RIM : p.role === 'banner' ? PIT_WALL : APRON;
            expect(d).toBe(expected);
        }
        // The gong is on the north apron's middle, the hosts either side of it.
        const gong = layout.props.find(p => p.role === 'gong')!;
        expect(gong.tiles.y0).toBe(layout.pit.y - APRON);
        expect(layout.hosts).toHaveLength(2);
        expect(layout.hosts[0]!.x).toBeLessThan(gong.x);
        expect(layout.hosts[1]!.x).toBeGreaterThan(gong.x);
        for (const host of layout.hosts) expect(Math.floor(host.y / TILE)).toBe(layout.pit.y - APRON);
    });
});

describe('championFrame: the ground the Champion screen looks at', () => {
    it.each(PITS)('$w×$h: the gong in the middle, the hosts, and the front of the north stand', ({ w, h }) => {
        const layout = arenaLayout(w, h);
        const f = championFrame(layout);
        const gong = layout.props.find(p => p.role === 'gong')!;
        expect((f.x + f.w / 2) * TILE).toBe(gong.x);
        for (const { x, y } of [gong, ...layout.hosts]) {
            expect(x).toBeGreaterThan(f.x * TILE);
            expect(x).toBeLessThan((f.x + f.w) * TILE);
            expect(y).toBeGreaterThan(f.y * TILE);
            expect(y).toBeLessThan((f.y + f.h) * TILE);
        }
        // At least three tiers of the crowd behind the pit wall.
        expect(layout.pit.y - f.y).toBeGreaterThanOrEqual(STAND_FROM + 3);
    });
});

describe('crowdSlots: the packed stands', () => {
    const layout: ArenaLayout = arenaLayout(34, 20);
    const spacing = BALANCE.colosseumPresenter.crowdSpacingPx;

    it('packs the Finale bowl with well over a thousand bodies', () => {
        const total = layout.strips.reduce((n, strip) => n + crowdSlots(strip, spacing).length, 0);
        expect(total).toBeGreaterThan(1200);
    });

    it('keeps every body on its own tier, sorted back to front', () => {
        for (const strip of layout.strips) {
            const slots = crowdSlots(strip, spacing);
            for (let i = 1; i < slots.length; i++) expect(slots[i]!.y).toBeGreaterThanOrEqual(slots[i - 1]!.y);
            for (const slot of slots) {
                const tile = { tx: Math.floor(slot.x / TILE), ty: Math.floor(slot.y / TILE) };
                expect(strip.tiles.some(t => t.tx === tile.tx && t.ty === tile.ty)).toBe(true);
            }
        }
    });

    it('seats the same crowd every build', () => {
        const strip = layout.strips[0]!;
        expect(crowdSlots(strip, spacing)).toEqual(crowdSlots(strip, spacing));
    });
});

describe('fitCamera: the pit centred in the room the HUD leaves, on the live canvas', () => {
    const steps = BALANCE.colosseumPresenter.zoomSteps;
    const RING_AT = 11; // `RING`: the pit's first tile.
    // ColosseumScene's reserves, in design px (equal to canvas px at 1080
    // tall): the top bar 72, the side panel 656, the placement panel 440,
    // the scoreboard 132, and a 16 px foot when no scoreboard shows.
    const stages = {
        ready: { margin: APRON + 1, side: 656, bottom: 16 },
        watching: { margin: APRON, side: 0, bottom: 132 },
        placing: { margin: APRON, side: 440, bottom: 16 },
    } as const;
    type Stage = keyof typeof stages;

    /** `ColosseumScene.cameraFit` for a pit, a stage and a canvas width. */
    function frame(pit: { w: number; h: number }, stage: Stage, width: number) {
        const { margin, side, bottom } = stages[stage];
        const canvas = { w: width, h: 1080 };
        const world = {
            x: (RING_AT - margin) * TILE,
            y: (RING_AT - margin) * TILE,
            w: (pit.w + margin * 2) * TILE,
            h: (pit.h + margin * 2) * TILE,
        };
        const view = { x: 0, y: 72, w: width - side, h: 1080 - 72 - bottom };
        return { world, view, canvas, fit: fitCamera(world, view, steps, canvas) };
    }

    /** Where a world point lands on the canvas under a fit. */
    const onScreen = (fit: ReturnType<typeof fitCamera>, canvas: { w: number; h: number }, x: number, y: number) => ({
        x: (x - fit.centerX) * fit.zoom + canvas.w / 2,
        y: (y - fit.centerY) * fit.zoom + canvas.h / 2,
    });

    it('16:9 golden numbers: the first and the last pit on the card, every stage', () => {
        const first = { w: 16, h: 10 };
        const last = { w: 34, h: 20 };
        expect(arenaLayout(first.w, first.h).pit.x).toBe(RING_AT);
        expect(frame(first, 'ready', 1920).fit).toEqual({ zoom: 2.5, centerX: 587.2, centerY: 372.8 });
        expect(frame(first, 'watching', 1920).fit).toEqual({ zoom: 3, centerX: 456, centerY: 394 });
        const placing = frame(first, 'placing', 1920).fit;
        expect(placing.zoom).toBe(3);
        expect(placing.centerX).toBeCloseTo(529.3333, 4);
        expect(placing.centerY).toBeCloseTo(374.6667, 4);
        const lastReady = frame(last, 'ready', 1920).fit;
        expect(lastReady.zoom).toBe(1.25);
        expect(lastReady.centerX).toBeCloseTo(934.4, 6);
        expect(lastReady.centerY).toBeCloseTo(481.6, 6);
        expect(frame(last, 'watching', 1920).fit).toEqual({ zoom: 1.5, centerX: 672, centerY: 524 });
    });

    it.each(['ready', 'watching', 'placing'] as const)('2400 wide, %s: every pit lands centred in the free area, wholly inside it', stage => {
        for (const pit of PITS) {
            const { world, view, canvas, fit } = frame(pit, stage, 2400);
            const mid = onScreen(fit, canvas, world.x + world.w / 2, world.y + world.h / 2);
            expect(mid.x).toBeCloseTo(view.x + view.w / 2, 6);
            expect(mid.y).toBeCloseTo(view.y + view.h / 2, 6);
            const topLeft = onScreen(fit, canvas, world.x, world.y);
            const bottomRight = onScreen(fit, canvas, world.x + world.w, world.y + world.h);
            expect(topLeft.x).toBeGreaterThanOrEqual(view.x - 1e-6);
            expect(topLeft.y).toBeGreaterThanOrEqual(view.y - 1e-6);
            expect(bottomRight.x).toBeLessThanOrEqual(view.x + view.w + 1e-6);
            expect(bottomRight.y).toBeLessThanOrEqual(view.y + view.h + 1e-6);
            // Never a smaller zoom than the same pit gets at 16:9: the extra width is room.
            expect(fit.zoom).toBeGreaterThanOrEqual(frame(pit, stage, 1920).fit.zoom);
        }
    });

    it('2400 wide: the last pit between bouts takes the extra room as a closer zoom', () => {
        const { world, view, canvas, fit } = frame({ w: 34, h: 20 }, 'ready', 2400);
        expect(fit.zoom).toBe(1.5);
        expect(onScreen(fit, canvas, world.x + world.w / 2, 0).x).toBeCloseTo((2400 - 656) / 2, 6);
        expect(view.w).toBe(1744);
    });

    it('a 1920 canvas assumed on a 2400 game frames the pit in the left 1920 px (the bug this pins)', () => {
        const { world, view, fit: right } = frame({ w: 16, h: 10 }, 'ready', 2400);
        const wrong = fitCamera(world, view, steps, { w: 1920, h: 1080 });
        const live = { w: 2400, h: 1080 };
        const midX = world.x + world.w / 2;
        expect(onScreen(right, live, midX, 0).x).toBeCloseTo(view.w / 2, 6);
        expect(onScreen(wrong, live, midX, 0).x).toBeCloseTo(view.w / 2 + (2400 - 1920) / 2, 6);
    });
});
