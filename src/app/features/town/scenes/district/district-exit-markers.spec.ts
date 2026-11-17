import { describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../../shared/config/balance.config';
import { EXIT_MARKER_ART } from '../../config/exit-marker-art.config';
import { Scenes } from '../../../../shared/enums/scenes';
import { DistrictExitMarkers, chevron, pathTiles } from './district-exit-markers';
import type { ExitSign } from '../../../../core/scenes/district-kit/district-exit-signs';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';

/**
 * The 2D marker draws what fires (owner playtest 2026-11-13: the exit's
 * "hitbox is hard to tell since its invisible"). Against a recording scene:
 * a Phaser game is not stood up under jsdom.
 */

const FOREST_ROAD_HOME: ExitSign = {
    name: 'hub',
    to: Scenes.HubWorld,
    dir: 'right',
    trigger: { x: 383, y: 304, w: 8, h: 16 },
    path: { x: 343, y: 304, w: 40, h: 16 },
    placeKey: 'story.loading.place.hub',
};

function recordingScene() {
    const graphics: Record<string, unknown>[] = [];
    const tweens: Record<string, unknown>[] = [];
    const scene = {
        add: {
            graphics: () => {
                const calls: [string, ...number[]][] = [];
                const g: Record<string, unknown> = { calls, alpha: 1, depth: 0, destroyed: false };
                const record = (name: string) => (...args: number[]) => { calls.push([name, ...args]); return g; };
                for (const name of ['fillStyle', 'fillRect', 'lineStyle', 'strokeRect', 'fillTriangle', 'strokeTriangle']) g[name] = record(name);
                g['setDepth'] = (depth: number) => { g['depth'] = depth; return g; };
                g['setName'] = () => g;
                g['setAlpha'] = (alpha: number) => { g['alpha'] = alpha; return g; };
                g['destroy'] = () => { g['destroyed'] = true; };
                graphics.push(g);
                return g;
            },
        },
        tweens: {
            add: (config: Record<string, unknown>) => {
                const tween = { config, remove: vi.fn() };
                tweens.push(tween);
                return tween;
            },
        },
        textures: { exists: () => false },
    };
    return { scene, graphics, tweens };
}

const options = (reducedMotion: boolean) => ({ reducedMotion, assetUrl: (path: string) => path, alive: () => true });

describe('DistrictExitMarkers', () => {
    it('outlines exactly the trigger and points chevrons down the road patch, on the ground band', () => {
        const { scene, graphics } = recordingScene();
        new DistrictExitMarkers(scene as never, [FOREST_ROAD_HOME], options(false));
        expect(graphics).toHaveLength(1);
        const [g] = graphics;
        expect(g['depth']).toBe(DISTRICT_DEPTHS.exitMarker);
        expect(DISTRICT_DEPTHS.exitMarker).toBeGreaterThan(DISTRICT_DEPTHS.patch);
        expect(DISTRICT_DEPTHS.exitMarker).toBeLessThan(DISTRICT_DEPTHS.prop);
        const calls = g['calls'] as [string, ...number[]][];
        expect(calls).toContainEqual(['fillRect', 383, 304, 8, 16]);
        expect(calls).toContainEqual(['strokeRect', 383.5, 304.5, 7, 15]);
        const tips = calls.filter(call => call[0] === 'fillTriangle').map(call => [call[1], call[2]]);
        // The road patch washed too, fainter than the trigger.
        expect(calls).toContainEqual(['fillRect', 343, 304, 40, 16]);
        // One every `chevronSpacingPx` down the 40 px patch, the last one's tip on the trigger's inner edge.
        expect(tips).toHaveLength(Math.floor(40 / BALANCE.exitMarker.chevronSpacingPx));
        expect(tips.at(-1)).toEqual([383, 312]);
        expect(tips.every(([x, y]) => x >= 343 && x <= 383 && y === 312)).toBe(true);
    });

    it('breathes, and holds still under reduced motion', () => {
        const moving = recordingScene();
        new DistrictExitMarkers(moving.scene as never, [FOREST_ROAD_HOME], options(false));
        expect(moving.tweens).toHaveLength(1);
        expect(moving.tweens[0]['config']).toMatchObject({ alpha: BALANCE.exitMarker.maxAlpha, yoyo: true, repeat: -1 });

        const still = recordingScene();
        new DistrictExitMarkers(still.scene as never, [FOREST_ROAD_HOME], options(true));
        expect(still.tweens).toHaveLength(0);
        expect(still.graphics[0]['alpha']).toBe(BALANCE.exitMarker.restAlpha);
    });

    it('takes everything down with it', () => {
        const { scene, graphics, tweens } = recordingScene();
        const markers = new DistrictExitMarkers(scene as never, [FOREST_ROAD_HOME, { ...FOREST_ROAD_HOME, name: 'other' }], options(false));
        markers.destroy();
        markers.destroy();
        expect(graphics.every(g => g['destroyed'])).toBe(true);
        expect(tweens.every(tween => (tween['remove'] as ReturnType<typeof vi.fn>).mock.calls.length === 1)).toBe(true);
    });

    it('asks the CDN for nothing until the art ships', () => {
        expect(EXIT_MARKER_ART.path.shipped).toBe(false);
        expect(EXIT_MARKER_ART.arrow.shipped).toBe(false);
        const { scene } = recordingScene();
        const load = vi.fn();
        new DistrictExitMarkers({ ...scene, load: { image: load } } as never, [FOREST_ROAD_HOME], options(false));
        expect(load).not.toHaveBeenCalled();
    });
});

describe('the marker shapes', () => {
    it('points an arrowhead each way, tip first', () => {
        expect(chevron(10, 10, 'right', 5, 4)).toEqual([{ x: 10, y: 10 }, { x: 6, y: 5 }, { x: 6, y: 15 }]);
        expect(chevron(10, 10, 'left', 5, 4)).toEqual([{ x: 10, y: 10 }, { x: 14, y: 5 }, { x: 14, y: 15 }]);
        expect(chevron(10, 10, 'down', 5, 4)).toEqual([{ x: 10, y: 10 }, { x: 5, y: 6 }, { x: 15, y: 6 }]);
        expect(chevron(10, 10, 'up', 5, 4)).toEqual([{ x: 10, y: 10 }, { x: 5, y: 14 }, { x: 15, y: 14 }]);
    });

    it('covers a road patch in whole path tiles, the last row and column cropped', () => {
        const cells = pathTiles({ x: 343, y: 304, w: 40, h: 16 }, { w: 24, h: 24 });
        expect(cells).toEqual([
            { x: 343, y: 304, w: 24, h: 16 },
            { x: 367, y: 304, w: 16, h: 16 },
        ]);
        const area = pathTiles({ x: 0, y: 0, w: 96, h: 40 }, { w: 24, h: 24 }).reduce((sum, cell) => sum + cell.w * cell.h, 0);
        expect(area).toBe(96 * 40);
    });
});
