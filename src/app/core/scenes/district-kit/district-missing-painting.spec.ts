import { DISTRICT_DEPTHS } from './district-plumbing';
import { MISSING_PAINTING_LOOK, mountMissingPainting, paintingMissing } from './district-missing-painting';

/**
 * A painted map with no painting degrades visibly (ticket 5066): the ground
 * over the whole map and every wall drawn on it, never black.
 */
describe('district missing painting', () => {
    function recordingGraphics() {
        const calls: (string | number)[][] = [];
        const g = {
            depth: -1,
            setDepth(depth: number) {
                g.depth = depth;
                return g;
            },
            fillStyle: (color: number) => calls.push(['fillStyle', color]),
            lineStyle: (_w: number, color: number) => calls.push(['lineStyle', color]),
            fillRect: (...args: number[]) => calls.push(['fillRect', ...args]),
            strokeRect: (...args: number[]) => calls.push(['strokeRect', ...args]),
            fillCircle: (...args: number[]) => calls.push(['fillCircle', ...args]),
            strokeCircle: (...args: number[]) => calls.push(['strokeCircle', ...args]),
        };
        return { g, calls };
    }

    it('is missing only for a painted map whose texture is not in the cache', () => {
        const scene = { textures: { exists: (key: string) => key === 'held-below' } } as never;
        expect(paintingMissing(scene, 'feature/region/saltlight.png', 'held-below')).toBe(false);
        expect(paintingMissing(scene, 'feature/region/saltlight.png', 'region-below')).toBe(true);
        // A tile-shaped map has no painting to miss.
        expect(paintingMissing(scene, undefined, 'region-below')).toBe(false);
    });

    it('fills the whole map with the ground, then draws every collider as a wall, at the painting depth', () => {
        const { g, calls } = recordingGraphics();
        const scene = { add: { graphics: () => g } } as never;
        mountMissingPainting(scene, { width: 640, height: 480 }, [
            { kind: 'rect', x: 10, y: 20, w: 30, h: 40 },
            { kind: 'circle', cx: 100, cy: 120, r: 8 },
        ]);
        expect(g.depth).toBe(DISTRICT_DEPTHS.below);
        expect(calls.slice(0, 2)).toEqual([
            ['fillStyle', MISSING_PAINTING_LOOK.ground],
            ['fillRect', 0, 0, 640, 480],
        ]);
        expect(calls).toContainEqual(['fillRect', 10, 20, 30, 40]);
        expect(calls).toContainEqual(['strokeRect', 10, 20, 30, 40]);
        expect(calls).toContainEqual(['fillCircle', 100, 120, 8]);
        expect(calls.filter(call => call[0] === 'fillStyle' && call[1] === MISSING_PAINTING_LOOK.wall)).toHaveLength(2);
    });
});
