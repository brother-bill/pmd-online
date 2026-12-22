import { REGION_ICON_IDS } from '../../components/region-icon/region-icon.types';
import { REGIONS, THREADS } from '../regions/regions.config';
import { computeUiScaleVars } from '../ui-scale.config';
import {
    WORLD_MAP,
    WORLD_MAP_EMBLEM_KEYS,
    WORLD_MAP_MARKER,
    WORLD_MAP_MARKER_AT,
    WORLD_MAP_NODES,
    WORLD_MAP_ROOT,
    worldMapCurrentRegion,
    worldMapEdges,
    worldMapFit,
    worldMapFurthestRegion,
    worldMapOffset,
    worldMapRegionState,
} from './world-map.config';

/**
 * What stops the picture drifting from the game (doc 41 §2.4). Every item
 * below is one of that section's eight, in its order; the last is §6.3's
 * target-size arithmetic ASSERTED over the supported containers rather than
 * recited in prose — the earlier draft's prose was off by a factor of two.
 */

interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

function hitBox(node: { x: number; y: number }): Rect {
    const half = WORLD_MAP.hitBox / 2;
    return { x: node.x - half, y: node.y - half, w: WORLD_MAP.hitBox, h: WORLD_MAP.hitBox };
}

const REGION_NODES = WORLD_MAP_NODES.filter(node => node.kind === 'region');

/** The supported containers §6.3 tabulates, landscape and portrait. */
const CONTAINERS: readonly [number, number][] = [
    [3840, 2160],
    [2560, 1440],
    [1920, 1080],
    [1366, 768],
    [844, 390],
    [390, 844],
    [320, 568],
];

describe('world-map.config (doc 41 §2.4)', () => {
    it('1. every region has exactly one node, and every region node an existing region', () => {
        for (const region of REGIONS) {
            expect(REGION_NODES.filter(node => node.id === region.id), region.id).toHaveLength(1);
        }
        for (const node of REGION_NODES) {
            expect(REGIONS.some(region => region.id === node.id), node.id).toBe(true);
        }
        // …plus the four specials, once each, FIRST in focus order (§2.3):
        // the Pit, the Raid and the seeded runs (doc 87 §4.4).
        expect(WORLD_MAP_NODES.slice(0, 4).map(node => node.kind)).toEqual(['pit', 'raid', 'daily', 'weekly']);
        expect(WORLD_MAP_NODES).toHaveLength(REGIONS.length + 4);
    });

    it('2. the derived roads over the shipped config are the §2.1 chain', () => {
        const expected = REGIONS.slice(1).map((region, i) => ({
            from: REGIONS[i].id,
            to: region.id,
        }));
        expect(worldMapEdges()).toEqual(expected);
    });

    it('2b. a rank branch is not a road, and a cleared dungeon names its region', () => {
        const edges = worldMapEdges([
            {
                id: 'b',
                keyBase: 'x',
                tierRange: [1, 1],
                dungeons: [1, 1],
                travel: { kind: 'any', of: [{ kind: 'rank', tier: 2 }, { kind: 'cleared', dungeonId: 'tiny-woods' }] },
            },
        ]);
        expect(edges).toEqual([{ from: 'the-hometown-wilds', to: 'b' }]);
    });

    it('3. the graph is connected and rooted at the Hometown Wilds', () => {
        const root = REGIONS.find(region => region.id === WORLD_MAP_ROOT);
        expect(root).toBeDefined();
        const reached = new Set([WORLD_MAP_ROOT]);
        const edges = worldMapEdges();
        let grew = true;
        while (grew) {
            grew = false;
            for (const edge of edges) {
                if (reached.has(edge.from) && !reached.has(edge.to)) {
                    reached.add(edge.to);
                    grew = true;
                }
            }
        }
        expect([...reached].sort()).toEqual(REGIONS.map(region => region.id).sort());
        // Nothing leads INTO the root: it is where the road starts.
        expect(edges.some(edge => edge.to === WORLD_MAP_ROOT)).toBe(false);
    });

    it('4. no two node centres are closer than minNodeGap', () => {
        for (let i = 0; i < WORLD_MAP_NODES.length; i++) {
            for (let j = i + 1; j < WORLD_MAP_NODES.length; j++) {
                const a = WORLD_MAP_NODES[i];
                const b = WORLD_MAP_NODES[j];
                const gap = Math.hypot(a.x - b.x, a.y - b.y);
                expect(gap, `${a.id} ↔ ${b.id}`).toBeGreaterThanOrEqual(WORLD_MAP.minNodeGap);
            }
        }
    });

    it('5. every node and its hit box sit inside the stage, on whole source pixels', () => {
        const stage = { x: 0, y: 0, w: WORLD_MAP.stageW, h: WORLD_MAP.stageH };
        for (const node of WORLD_MAP_NODES) {
            const box = hitBox(node);
            expect(box.x, node.id).toBeGreaterThanOrEqual(stage.x);
            expect(box.y, node.id).toBeGreaterThanOrEqual(stage.y);
            expect(box.x + box.w, node.id).toBeLessThanOrEqual(stage.w);
            expect(box.y + box.h, node.id).toBeLessThanOrEqual(stage.h);
            expect(node.x % 3, `${node.id}.x`).toBe(0);
            expect(node.y % 3, `${node.id}.y`).toBe(0);
        }
        expect(WORLD_MAP.stageW / WORLD_MAP.artW).toBe(3);
        expect(WORLD_MAP.stageH / WORLD_MAP.artH).toBe(3);
    });

    it('6. every emblem key has a node and every node an emblem key, each a region icon (doc 69 R4)', () => {
        expect([...WORLD_MAP_NODES.map(node => node.emblemKey)].sort()).toEqual(
            [...WORLD_MAP_EMBLEM_KEYS].sort(),
        );
        for (const key of WORLD_MAP_EMBLEM_KEYS) expect(REGION_ICON_IDS).toContain(key);
    });

    it('7b. a spur is drawn exactly where the region has a lateral route, and lands on no node', () => {
        for (const node of REGION_NODES) {
            const hasThread = THREADS.some(thread => thread.regionId === node.id);
            expect(!!node.spur, node.id).toBe(hasThread);
            if (!node.spur) continue;
            const pip = { x: node.x + node.spur[0], y: node.y + node.spur[1] };
            for (const other of WORLD_MAP_NODES) {
                if (other.id === node.id) continue;
                const box = hitBox(other);
                const inside =
                    pip.x >= box.x && pip.x <= box.x + box.w && pip.y >= box.y && pip.y <= box.y + box.h;
                expect(inside, `${node.id} spur on ${other.id}`).toBe(false);
            }
        }
    });

    /**
     * §6.3: on screen a node is `hitBox x --map-fit x --ui-scale`, and since
     * the design box IS the container divided by `--ui-scale` that product is
     * `min(containerW/1920, containerH/1080)` — a fixed share of the container
     * whatever the magnification or the player's preference. Derived here
     * through the shipped `computeUiScaleVars`, not restated.
     */


    it.each(CONTAINERS)('8. %ix%i: every node target passes SC 2.5.8 outright or by spacing', (w, h) => {
        for (const pref of [0.75, 1, 2]) {
            const vars = computeUiScaleVars(w, h, pref);
            const scale = Number(vars['--ui-scale']);
            const boxW = parseFloat(vars['--ui-box-w']);
            const boxH = parseFloat(vars['--ui-box-h']);
            const onScreen = worldMapFit(boxW, boxH) * scale;
            // The scale cancels: the preference changes nothing here.
            expect(onScreen).toBeCloseTo(Math.min(w / 1920, h / 1080), 6);
            const node = WORLD_MAP.hitBox * onScreen;
            const gap = WORLD_MAP.minNodeGap * onScreen;
            // Outright, or a 24px circle on each target meets no other one.
            expect(node >= 24 || gap >= 24, `${w}x${h}@${pref}: node ${node}, gap ${gap}`).toBe(true);
        }
    });

    it('fits the stage without capping at 1, centred in the leftover', () => {
        expect(worldMapFit(1920, 1080)).toBe(1);
        expect(worldMapFit(2217, 1247)).toBeGreaterThan(1);
        expect(worldMapFit(1000, 2000)).toBeCloseTo(1000 / 1920, 9);
        const offset = worldMapOffset(1000, 2000);
        expect(offset.x).toBeCloseTo(0, 9);
        expect(offset.y).toBeCloseTo((2000 - 1080 * (1000 / 1920)) / 2, 9);
    });
});

describe('the party marker (doc 41 §4.3)', () => {
    const scale = WORLD_MAP.stageW / WORLD_MAP.artW;
    const size = { w: WORLD_MAP_MARKER.w * scale, h: WORLD_MAP_MARKER.h * scale };
    const overlap = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

    it('stands clear of the emblem, the request pins, a teammate flag and the label, from either side', () => {
        expect(size).toEqual({ w: 72, h: 96 });
        // Boxes from the node's centre, in stage px.
        const emblem: Rect = { x: -48, y: -48, w: 96, h: 96 };
        // gate-map.component.ts, .pins: from -120, -96; two pins tall, and wide enough for a two-digit count.
        const pins: Rect = { x: -120, y: -96, w: 126, h: 142 };
        // story-layer.ts: a flag from +48, -48 with its name under it, more of them fanning right.
        const teammates: Rect = { x: 48, y: -48, w: 400, h: 72 };
        for (const label of ['above', 'below'] as const) {
            const box: Rect = { ...WORLD_MAP_MARKER_AT[label], ...size };
            for (const [name, other] of Object.entries({ emblem, pins, teammates })) {
                expect(overlap(box, other), `${label}: ${name}`).toBe(false);
            }
            // The plate starts past the hit box, on the label's side only.
            if (label === 'below') expect(box.y + box.h).toBeLessThanOrEqual(0);
            else expect(box.y).toBeGreaterThanOrEqual(0);
        }
    });

    it('stays on the stage at every region node', () => {
        for (const node of REGION_NODES) {
            const at = WORLD_MAP_MARKER_AT[node.label];
            expect(node.x + at.x, node.id).toBeGreaterThanOrEqual(0);
            expect(node.y + at.y, node.id).toBeGreaterThanOrEqual(0);
            expect(node.x + at.x + size.w, node.id).toBeLessThanOrEqual(WORLD_MAP.stageW);
            expect(node.y + at.y + size.h, node.id).toBeLessThanOrEqual(WORLD_MAP.stageH);
        }
    });
});

describe('world-map node state (doc 41 §5)', () => {
    const progress = (arrived: string[], cleared: string[]) => ({
        isRegionArrived: (id: string) => arrived.includes(id),
        isCleared: (id: string) => cleared.includes(id),
    });

    it('shut, open and cleared are derived from the save alone', () => {
        const ids = ['a', 'b'];
        expect(worldMapRegionState('r', ids, progress([], ['a', 'b']))).toBe('shut');
        expect(worldMapRegionState('r', ids, progress(['r'], ['a']))).toBe('open');
        expect(worldMapRegionState('r', ids, progress(['r'], ['a', 'b']))).toBe('cleared');
    });

    it('the furthest region is the last arrived one in config order, the root on a fresh save', () => {
        expect(worldMapFurthestRegion(progress([], []))).toBe(WORLD_MAP_ROOT);
        expect(worldMapFurthestRegion(progress([WORLD_MAP_ROOT, 'the-sealed-coast'], []))).toBe(
            'the-sealed-coast',
        );
    });

    it('current follows the region the player set out to, not the furthest one', () => {
        const save = progress([WORLD_MAP_ROOT, 'the-sealed-coast'], []);
        expect(worldMapCurrentRegion(save, WORLD_MAP_ROOT)).toBe(WORLD_MAP_ROOT);
        expect(worldMapCurrentRegion(save, 'the-sealed-coast')).toBe('the-sealed-coast');
    });

    it('current falls back to the furthest region when where the player is is unknown', () => {
        const save = progress([WORLD_MAP_ROOT, 'the-sealed-coast'], []);
        expect(worldMapCurrentRegion(save)).toBe('the-sealed-coast');
        expect(worldMapCurrentRegion(save, null)).toBe('the-sealed-coast');
        // A region the save has not arrived in, or no region at all, is not "here".
        const shut = REGIONS.find(region => !save.isRegionArrived(region.id))!.id;
        expect(worldMapCurrentRegion(save, shut)).toBe('the-sealed-coast');
        expect(worldMapCurrentRegion(save, 'not-a-region')).toBe('the-sealed-coast');
        expect(worldMapCurrentRegion(progress([], []), null)).toBe(WORLD_MAP_ROOT);
    });
});
