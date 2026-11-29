import { vi } from 'vitest';

// The loader imports Phaser for its Loader events; the package comes from
// the ONE shared factory (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Scene } from 'phaser';
import { TestBed } from '@angular/core/testing';
import { DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import type { Direction8 } from '../../../../shared/types/grid';
import { ParticleLoaderService, type ParticleManifest, type ParticleSheet } from './particle-loader.service';
import {
    directionAngle,
    orientedHeading,
    particleOrientation,
    particleRotateType,
    travelDirection,
} from './particle-orientation';

const DIRS: readonly Direction8[] = ['down', 'down-left', 'left', 'up-left', 'up', 'up-right', 'right', 'down-right'];

/** Two angles name the same heading (mod 2π). */
function sameHeading(a: number, b: number): boolean {
    const d = Math.abs((((a - b) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
    return d < 1e-9;
}

describe('particleRotateType: the PMDO suffix of a sheet key', () => {
    it.each([
        ['Hydro_Pump_RSE.Dir1', 'dir1'],
        ['Leaf_Storm_Leaf.Dir2', 'dir2'],
        ['Wave_Circle_Blue.Dir5', 'dir5'],
        ['Ice_Shard.Dir8', 'dir8'],
        ['Air_Slash_Particle.Flip', 'flip'],
        ['Ember.None', 'none'],
        ['Water_Spout_Down.33', 'none'],
        ['Bubbles_Blue', 'none'],
    ] as const)('%s → %s', (key, type) => {
        expect(particleRotateType(key)).toBe(type);
    });
});

describe('particleOrientation: every rotate type faces all eight directions', () => {
    for (const dir of DIRS) {
        it(`${dir}: a directional sheet's art points ${dir}`, () => {
            const want = directionAngle(dir);
            for (const key of ['Hydro_Pump_RSE.Dir1', 'Leaf_Storm_Leaf.Dir2', 'Wave_Circle_Blue.Dir5', 'Ice_Shard.Dir8']) {
                expect(sameHeading(orientedHeading(particleOrientation(key, dir)), want), `${key} ${dir}`).toBe(true);
            }
        });
    }

    // The table itself, so a reviewer reads row / mirror / turn per facing.
    // prettier-ignore
    const TABLE: readonly [Direction8, dir1: number, dir2: [Direction8, number], dir5: [Direction8, boolean], flip: boolean][] = [
        ['down',       0,            ['down', 0],                  ['down', false],    false],
        ['down-left',  Math.PI / 4,  ['down-left', 0],             ['down-left', false], false],
        ['left',       Math.PI / 2,  ['down', Math.PI / 2],        ['left', false],    false],
        ['up-left',    3 * Math.PI / 4, ['down-left', Math.PI / 2], ['up-left', false], false],
        ['up',         Math.PI,      ['down', Math.PI],            ['up', false],      false],
        ['up-right',   -3 * Math.PI / 4, ['down-left', Math.PI],   ['up-left', true],  true],
        ['right',      -Math.PI / 2, ['down', -Math.PI / 2],       ['left', true],     true],
        ['down-right', -Math.PI / 4, ['down-left', -Math.PI / 2],  ['down-left', true], true],
    ];

    it.each(TABLE)('%s: Dir1 turn, Dir2 row + turn, Dir5 row + mirror, Flip mirror', (dir, dir1, dir2, dir5, flip) => {
        const one = particleOrientation('Hydro_Pump_RSE.Dir1', dir);
        expect(one.row).toBe('down');
        expect(one.flipX).toBe(false);
        expect(one.rotation).toBeCloseTo(dir1, 9);

        const two = particleOrientation('Leaf_Storm_Leaf.Dir2', dir);
        expect([two.row, two.flipX]).toEqual([dir2[0], false]);
        expect(two.rotation).toBeCloseTo(dir2[1], 9);

        expect(particleOrientation('Wave_Circle_Blue.Dir5', dir)).toEqual({ row: dir5[0], flipX: dir5[1], rotation: 0 });
        expect(particleOrientation('Ice_Shard.Dir8', dir)).toEqual({ row: dir, flipX: false, rotation: 0 });
        expect(particleOrientation('Air_Slash_Particle.Flip', dir)).toEqual({ row: 'down', flipX: flip, rotation: 0 });
        // A sheet with one undirected row plays as drawn, whichever way.
        expect(particleOrientation('Ember.None', dir)).toEqual({ row: 'down', flipX: false, rotation: 0 });
    });
});

describe('travelDirection: the facing of a shot, read off its two points', () => {
    it.each(DIRS)('%s', dir => {
        const d = DIRECTION_OFFSETS[dir];
        expect(travelDirection(100, 100, 100 + d.x * 72, 100 + d.y * 72)).toBe(dir);
    });

    it('has none for a shot that goes nowhere', () => {
        expect(travelDirection(5, 5, 5, 5)).toBeNull();
        expect(travelDirection(5, 5, Number.NaN, 5)).toBeNull();
    });
});

/* ── The loader puts the orientation on the sprite ─────────────────────── */

interface FacedSprite {
    flipX: boolean;
    rotation: number;
    played: string[];
    x: number;
    y: number;
}

function sheet(key: string, rowDirections: readonly string[]): ParticleSheet {
    const [name] = key.split('.');
    return {
        key, name, image: `${key}.png`, json: `${key}.json`,
        rows: rowDirections.length, frames_per_row: 4, frame_width: 32, frame_height: 32,
        row_directions: [...rowDirections], flip_hint: false,
    };
}

function loaderWith(sheets: ParticleSheet[]): ParticleLoaderService {
    const service = TestBed.inject(ParticleLoaderService);
    const manifest: ParticleManifest = { version: 'spec', count: sheets.length, particles: sheets };
    // initFromCache() is the only way in, and it reads a Phaser scene cache.
    (service as unknown as { manifest: ParticleManifest }).manifest = manifest;
    for (const s of sheets) (service as unknown as { loaded: Set<string> }).loaded.add(s.key);
    return service;
}

/** A scene double whose animations are exactly the rows each sheet has. */
function sceneWith(sheets: ParticleSheet[]): { scene: Scene; sprites: FacedSprite[] } {
    const anims = new Set(sheets.flatMap(s => s.row_directions.map(row => `particle:${s.key}:${row}`)));
    const sprites: FacedSprite[] = [];
    const scene = {
        anims: { exists: (key: string) => anims.has(key) },
        add: {
            sprite: (x: number, y: number) => {
                const state: FacedSprite = { flipX: false, rotation: 0, played: [], x, y };
                sprites.push(state);
                const sprite = {
                    setOrigin: () => sprite,
                    setDepth: () => sprite,
                    setFlipX: (v: boolean) => ((state.flipX = v), sprite),
                    setRotation: (v: number) => ((state.rotation = v), sprite),
                    on: () => sprite,
                    off: () => sprite,
                    destroy: () => undefined,
                    anims: { play: (config: { key: string }) => state.played.push(config.key), stop: () => undefined },
                };
                return sprite;
            },
        },
        time: { addEvent: () => ({ remove: () => undefined }) },
        tweens: { add: () => ({ remove: () => undefined }) },
    };
    return { scene: scene as unknown as Scene, sprites };
}

describe('ParticleLoaderService: a played particle is faced', () => {
    const HYDRO = sheet('Hydro_Pump_RSE.Dir1', ['down']);
    const WAVE = sheet('Wave_Circle_Blue.Dir5', ['down', 'down-left', 'left', 'up-left', 'up']);
    const ICE = sheet('Ice_Shard.Dir8', DIRS);
    beforeEach(() => TestBed.configureTestingModule({}));
    afterEach(() => TestBed.resetTestingModule());

    it.each(DIRS)('a shot with no facing of its own faces the line it flies: %s', async dir => {
        const all = [HYDRO, WAVE, ICE];
        const loader = loaderWith(all);
        const { scene, sprites } = sceneWith(all);
        const d = DIRECTION_OFFSETS[dir];
        for (const s of all) await loader.playTo(scene, s.key, 120, 120, 120 + d.x * 48, 120 + d.y * 48);
        const want = directionAngle(dir);
        sprites.forEach((sprite, i) => {
            const key = all[i].key;
            // Starts on the user…
            expect([sprite.x, sprite.y], key).toEqual([120, 120]);
            // …plays the row the orientation names (no fallback to `down`)…
            const o = particleOrientation(key, dir);
            expect(sprite.played, key).toEqual([`particle:${key}:${o.row}`]);
            // …and points where it is going.
            const heading = orientedHeading({ row: o.row, flipX: sprite.flipX, rotation: sprite.rotation });
            expect(sameHeading(heading, want), `${key} ${dir}`).toBe(true);
        });
    });

    it('a Dir5 sheet facing right plays its LEFT row mirrored (it played the down row)', async () => {
        const loader = loaderWith([WAVE]);
        const { scene, sprites } = sceneWith([WAVE]);
        await loader.playOnceAt(scene, WAVE.key, 0, 0, 'right');
        expect(sprites[0]).toMatchObject({ played: [`particle:${WAVE.key}:left`], flipX: true, rotation: 0 });
    });

    it('a direction that is not a facing plays the art as drawn', async () => {
        const loader = loaderWith([HYDRO]);
        const { scene, sprites } = sceneWith([HYDRO]);
        await loader.playOnceAt(scene, HYDRO.key, 0, 0, 'sideways');
        expect(sprites[0]).toMatchObject({ played: [`particle:${HYDRO.key}:down`], flipX: false, rotation: 0 });
    });
});
