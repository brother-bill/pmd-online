import { WORLD_MAP_NODES } from '../../../features/town/config/world-map.config';
import type { NavDirection, NavPoint } from './nearest-in-direction';
import { nearestInDirection } from './nearest-in-direction';

/**
 * Directional navigation, against the REAL world map layout — moving a node
 * in `world-map.config.ts` re-runs every case here, so a re-layout that
 * strands a node (or sends an arrow somewhere absurd) goes red.
 */

/** The map as a fresh save sees it: the ten regions, no Pit or Raid yet. */
const REGIONS_ONLY = WORLD_MAP_NODES.filter(n => n.kind === 'region');

function go(
    nodes: readonly { id: string; x: number; y: number }[],
    from: string,
    dir: NavDirection,
): string | null {
    const index = nodes.findIndex(n => n.id === from);
    expect(index).toBeGreaterThanOrEqual(0);
    const next = nearestInDirection(nodes, index, dir);
    return next === null ? null : nodes[next].id;
}

describe('nearestInDirection', () => {
    it('owner 2026-10-05: on the top row, where the road runs right-to-left, Left moves LEFT', () => {
        // The road goes Lantern Marches → Riftfall → Sunless Span → Hollow
        // Crown → World's Edge: "next" is leftward on screen. Left must
        // follow the screen, not the road.
        expect(go(REGIONS_ONLY, 'the-riftfall-isles', 'left')).toBe('the-sunless-span');
        expect(go(REGIONS_ONLY, 'the-sunless-span', 'left')).toBe('the-hollow-crown');
        expect(go(REGIONS_ONLY, 'the-hollow-crown', 'left')).toBe('the-worlds-edge');
        // …and Right walks back the way it came, against the road.
        expect(go(REGIONS_ONLY, 'the-worlds-edge', 'right')).toBe('the-hollow-crown');
        expect(go(REGIONS_ONLY, 'the-hollow-crown', 'right')).toBe('the-sunless-span');
        expect(go(REGIONS_ONLY, 'the-sunless-span', 'right')).toBe('the-riftfall-isles');
    });

    it('walks the bottom row left and right along its road', () => {
        const row = [
            'the-hometown-wilds',
            'the-sealed-coast',
            'the-spine-of-the-sky',
            'the-riven-hours',
            'the-northern-reach',
            'the-lantern-marches',
        ];
        for (let i = 0; i + 1 < row.length; i++) {
            expect(go(REGIONS_ONLY, row[i], 'right')).toBe(row[i + 1]);
            expect(go(REGIONS_ONLY, row[i + 1], 'left')).toBe(row[i]);
        }
    });

    it('lets a diagonal neighbour on the zig-zag answer the arrow it leans toward', () => {
        // The Coast is 59.5° off Down from the Wilds — inside the ±60° cone,
        // and the only thing below them — so Down reaches it as Right does.
        expect(go(REGIONS_ONLY, 'the-hometown-wilds', 'down')).toBe('the-sealed-coast');
        expect(go(REGIONS_ONLY, 'the-sealed-coast', 'up')).toBe('the-hometown-wilds');
    });

    it('Up and Down cross between the rows', () => {
        expect(go(REGIONS_ONLY, 'the-spine-of-the-sky', 'up')).toBe('the-sunless-span');
        expect(go(REGIONS_ONLY, 'the-sunless-span', 'down')).toBe('the-riven-hours');
        expect(go(REGIONS_ONLY, 'the-hollow-crown', 'down')).toBe('the-spine-of-the-sky');
        expect(go(REGIONS_ONLY, 'the-northern-reach', 'up')).toBe('the-riftfall-isles');
        expect(go(REGIONS_ONLY, 'the-lantern-marches', 'down')).toBe('the-northern-reach');
    });

    it('stays put when nothing lies that way — no wrap', () => {
        expect(go(REGIONS_ONLY, 'the-hometown-wilds', 'left')).toBeNull();
        expect(go(REGIONS_ONLY, 'the-sealed-coast', 'down')).toBeNull();
        expect(go(REGIONS_ONLY, 'the-riven-hours', 'down')).toBeNull();
        expect(go(REGIONS_ONLY, 'the-lantern-marches', 'right')).toBeNull();
        expect(go(REGIONS_ONLY, 'the-worlds-edge', 'up')).toBeNull();
        expect(go(REGIONS_ONLY, 'the-worlds-edge', 'left')).toBeNull();
    });

    it('reaches the Pit and the Raid once they are on the map', () => {
        expect(go(WORLD_MAP_NODES, 'the-hometown-wilds', 'left')).toBe('pit');
        expect(go(WORLD_MAP_NODES, 'the-hometown-wilds', 'down')).toBe('raid');
        expect(go(WORLD_MAP_NODES, 'raid', 'left')).toBe('pit');
        expect(go(WORLD_MAP_NODES, 'raid', 'up')).toBe('the-hometown-wilds');
        expect(go(WORLD_MAP_NODES, 'pit', 'right')).toBe('raid');
        expect(go(WORLD_MAP_NODES, 'pit', 'left')).toBeNull();
    });

    it('leaves no node of the real map stranded: every one can be reached by some arrow', () => {
        const dirs: NavDirection[] = ['up', 'down', 'left', 'right'];
        for (const nodes of [REGIONS_ONLY, WORLD_MAP_NODES]) {
            const reached = new Set<number>();
            for (let i = 0; i < nodes.length; i++) {
                for (const dir of dirs) {
                    const next = nearestInDirection(nodes, i, dir);
                    if (next !== null) reached.add(next);
                }
            }
            expect(reached.size).toBe(nodes.length);
        }
    });

    it('breaks an exact tie toward the earlier index, whatever the order', () => {
        // Two points mirror-symmetric about the Right axis: same distance,
        // same off-axis offset.
        const points: NavPoint[] = [
            { x: 0, y: 0 },
            { x: 100, y: 40 },
            { x: 100, y: -40 },
        ];
        expect(nearestInDirection(points, 0, 'right')).toBe(1);
        expect(nearestInDirection([points[0], points[2], points[1]], 0, 'right')).toBe(1);
    });

    it('prefers a point on the axis over a nearer one off to the side', () => {
        const points: NavPoint[] = [
            { x: 0, y: 0 },
            { x: 60, y: 90 }, // nearer (108) but steep, scores 198
            { x: 150, y: 0 }, // farther (150) but straight ahead
        ];
        expect(nearestInDirection(points, 0, 'right')).toBe(2);
    });

    it('ignores what lies outside the ±60° cone, and what lies behind', () => {
        const points: NavPoint[] = [
            { x: 0, y: 0 },
            { x: 50, y: 100 }, // 63° off Right
            { x: -10, y: 0 }, // behind
        ];
        expect(nearestInDirection(points, 0, 'right')).toBeNull();
        expect(nearestInDirection(points, 0, 'down')).toBe(1);
    });

    it('answers null for an index that is not in the list', () => {
        expect(nearestInDirection([], 0, 'up')).toBeNull();
        expect(nearestInDirection([{ x: 0, y: 0 }], 3, 'up')).toBeNull();
    });
});
