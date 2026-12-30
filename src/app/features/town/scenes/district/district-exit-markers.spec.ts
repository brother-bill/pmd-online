import { describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../../shared/config/balance.config';
import { EXIT_MARKER_ART } from '../../config/exit-marker-art.config';
import { Scenes } from '../../../../shared/enums/scenes';
import { DistrictExitMarkers, chaseTiming, chevron, exitWash, pathTiles } from './district-exit-markers';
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
    it('fades gold in from the way out, with no box, and points chevrons down the road patch, on the ground band', () => {
        const { scene, graphics } = recordingScene();
        new DistrictExitMarkers(scene as never, [FOREST_ROAD_HOME], options(false));
        const rows = Math.floor(40 / BALANCE.exitMarker.chevronSpacingPx);
        // The ground layer, then one layer per row of chevrons.
        expect(graphics).toHaveLength(1 + rows);
        expect(graphics.every(g => g['depth'] === DISTRICT_DEPTHS.exitMarker)).toBe(true);
        expect(DISTRICT_DEPTHS.exitMarker).toBeGreaterThan(DISTRICT_DEPTHS.patch);
        expect(DISTRICT_DEPTHS.exitMarker).toBeLessThan(DISTRICT_DEPTHS.prop);
        const [ground, ...layers] = graphics;
        const groundCalls = ground['calls'] as [string, ...number[]][];
        // The wash is a strip a pixel from the map's edge to the patch's far end, each fainter than the last.
        const strips = groundCalls.filter(call => call[0] === 'fillRect');
        expect(strips.map(call => call[1])).toEqual(Array.from({ length: 48 }, (_, i) => 390 - i));
        expect(strips.every(call => call[2] === 304 && call[3] === 1 && call[4] === 16)).toBe(true);
        const alphas = groundCalls.filter(call => call[0] === 'fillStyle').map(call => call[2]);
        expect(alphas[0]).toBe(BALANCE.exitMarker.washAlpha);
        expect(alphas.every((alpha, i) => i === 0 || alpha < alphas[i - 1])).toBe(true);
        expect(alphas.at(-1)).toBeLessThan(0.02);
        expect(groundCalls.some(call => call[0] === 'strokeRect')).toBe(false);
        // One row every `chevronSpacingPx` down the 40 px patch, one column on a 16 px road, the last tip on the trigger's inner edge.
        const tips = layers.map(g => (g['calls'] as [string, ...number[]][])
            .filter(call => call[0] === 'fillTriangle').map(call => [call[1], call[2]]));
        expect(tips.every(row => row.length === 1)).toBe(true);
        expect(tips.at(-1)?.[0]).toEqual([383, 312]);
        expect(tips.flat().every(([x, y]) => x >= 343 && x <= 383 && y === 312)).toBe(true);
    });

    it.each([
        ['right', { x: 90, y: 0, w: 8, h: 16 }, { x: 50, y: 0, w: 40, h: 16 }, { x: 97, y: 0, w: 1, h: 16 }, { x: 50, y: 0, w: 1, h: 16 }],
        ['left', { x: 0, y: 0, w: 8, h: 16 }, { x: 8, y: 0, w: 40, h: 16 }, { x: 0, y: 0, w: 1, h: 16 }, { x: 47, y: 0, w: 1, h: 16 }],
        ['up', { x: 0, y: 0, w: 32, h: 16 }, { x: 0, y: 16, w: 32, h: 40 }, { x: 0, y: 0, w: 32, h: 1 }, { x: 0, y: 55, w: 32, h: 1 }],
        ['down', { x: 0, y: 90, w: 32, h: 16 }, { x: 0, y: 50, w: 32, h: 40 }, { x: 0, y: 105, w: 32, h: 1 }, { x: 0, y: 50, w: 32, h: 1 }],
    ] as const)('washes a way out %s from the map\'s edge inward', (dir, trigger, path, first, last) => {
        const strips = exitWash({ dir, trigger, path }, 0.4);
        expect(strips[0]).toEqual({ rect: first, alpha: 0.4 });
        expect(strips.at(-1)?.rect).toEqual(last);
        expect(strips.at(-1)?.alpha).toBeLessThan(0.02);
    });

    it('rings the gold in a dark halo, under it, so it reads on a pale road', () => {
        const { scene, graphics } = recordingScene();
        new DistrictExitMarkers(scene as never, [FOREST_ROAD_HOME], options(false));
        const { haloWidthPx } = BALANCE.exitMarker;
        for (const g of graphics.slice(1)) {
            const calls = (g['calls'] as [string, ...number[]][]).map(call => call[0] === 'lineStyle' ? `lineStyle:${call[1]}` : call[0]);
            const halo = calls.indexOf(`lineStyle:${haloWidthPx}`);
            expect(halo).toBeGreaterThanOrEqual(0);
            // Every gold shape is drawn after its halo.
            const gold = calls.findIndex(call => call === 'fillTriangle');
            expect(gold).toBeGreaterThan(halo);
        }
        expect(haloWidthPx).toBeGreaterThan(1);
    });

    it('marks a wide road mouth across its width', () => {
        const guildRoad: ExitSign = {
            ...FOREST_ROAD_HOME,
            dir: 'down',
            trigger: { x: 112, y: 680, w: 96, h: 16 },
            path: { x: 112, y: 640, w: 96, h: 40 },
        };
        const { scene, graphics } = recordingScene();
        new DistrictExitMarkers(scene as never, [guildRoad], options(false));
        const last = (graphics.at(-1)?.['calls'] as [string, ...number[]][]).filter(call => call[0] === 'fillTriangle');
        expect(last.map(call => [call[1], call[2]])).toEqual([[128, 680], [160, 680], [192, 680]]);
    });

    it('lights the rows in turn toward the way out, stepping that way, and holds still under reduced motion', () => {
        const moving = recordingScene();
        new DistrictExitMarkers(moving.scene as never, [FOREST_ROAD_HOME], options(false));
        const rows = moving.graphics.length - 1;
        expect(moving.tweens).toHaveLength(rows);
        const configs = moving.tweens.map(tween => tween['config'] as Record<string, unknown>);
        for (const config of configs) {
            expect(config).toMatchObject({ alpha: 1, x: BALANCE.exitMarker.chaseNudgePx, y: 0, yoyo: true, repeat: -1 });
        }
        const delays = configs.map(config => config['delay'] as number);
        expect(delays).toEqual([...delays].sort((a, b) => a - b));
        expect(new Set(delays).size).toBe(rows);
        // The ground layer never dims; a row never below the chase's floor.
        expect(moving.graphics[0]['alpha']).toBe(1);
        expect(moving.graphics.slice(1).every(g => g['alpha'] === BALANCE.exitMarker.chaseMinAlpha)).toBe(true);
        expect(BALANCE.exitMarker.chaseMinAlpha).toBeGreaterThanOrEqual(0.6);

        const still = recordingScene();
        new DistrictExitMarkers(still.scene as never, [FOREST_ROAD_HOME], options(true));
        expect(still.tweens).toHaveLength(0);
        expect(still.graphics.slice(1).every(g => g['alpha'] === BALANCE.exitMarker.restAlpha)).toBe(true);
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

    it('runs the chase once per period, first row first and the last finishing as it ends', () => {
        const period = 1200;
        const timings = [0, 1, 2].map(index => chaseTiming(index, 3, period));
        for (const timing of timings) expect(2 * timing.duration + timing.repeatDelay).toBe(period);
        expect(timings[0].delay).toBe(0);
        expect(timings[2].delay + 2 * timings[2].duration).toBe(period);
        expect(chaseTiming(0, 1, period).delay).toBe(0);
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
