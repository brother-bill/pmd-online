import { describe, expect, it, vi } from 'vitest';
import { TestEventEmitter } from '../../../../../testing/phaser.mock';
import { districtActorDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LANDING_FRAMES, LANDING_OBJECTS } from './landing-art.generated';
import { LANDING_PLANTS, LandingScenery, PalmSway, flameFrame, landingFrame } from './landing-scenery';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

/** What stands on the Landing (`landing-scenery.ts`): who is in front of whom, and what moves. */

const { frameMs, restMs } = BALANCE.landingPalms;

describe('PalmSway', () => {
    const palm = (draws: number[]) => new PalmSway(12, () => draws.shift() ?? 0.5, 0);

    it('sways once through its frames, rests for one to two seconds, and sways again', () => {
        const sway = palm([0]);
        const frames = Array.from({ length: 12_000 / 25 }, (_, i) => sway.frame(i * 25));
        const starts = frames.flatMap((frame, i) => (frame === 1 && frames[i - 1] === 0 ? [i * 25] : []));
        expect(starts.length).toBeGreaterThan(2);
        for (let i = 1; i < starts.length; i++) {
            const rest = starts[i] - starts[i - 1] - 12 * frameMs;
            expect(rest).toBeGreaterThanOrEqual(restMs.min - 25);
            expect(rest).toBeLessThanOrEqual(restMs.max + 50);
        }
        expect(Math.max(...frames)).toBe(11);
        expect(12 * frameMs).toBe(1_500);
    });

    it('draws every rest anew, so two palms part', () => {
        const one = palm(Array(20).fill(0));
        const two = palm([0, ...Array(20).fill(1)]);
        const same = Array.from({ length: 400 }, (_, i) => one.frame(i * 50) === two.frame(i * 50));
        expect(same.some(both => !both)).toBe(true);
    });
});

it('flameFrame goes round its frames from its own', () => {
    expect([0, 100, 200, 300].map(ms => flameFrame(ms, 100, 1, 3))).toEqual([1, 2, 0, 1]);
});

function setup(still: boolean) {
    const placed: { name: string; depth: number; frame: string; destroyed: boolean }[] = [];
    const image = (_x: number, _y: number, _key: string, frame: string) => {
        const row = { name: '', depth: 0, frame, destroyed: false };
        placed.push(row);
        const self = {
            setOrigin: () => self,
            setDepth: (depth: number) => ((row.depth = depth), self),
            setName: (name: string) => ((row.name = name), self),
            setFrame: (next: string) => ((row.frame = next), self),
            destroy: () => void (row.destroyed = true),
        };
        return self;
    };
    const names = new Set<string>();
    const texture = { has: (name: string) => names.has(name), add: (name: string) => void names.add(name), get: () => undefined };
    const events = new TestEventEmitter();
    const scene = { events, time: { now: 0 }, load: Object.assign(new TestEventEmitter(), { state: 0, list: { size: 0 } }), add: { image }, textures: { exists: (key: string) => key.endsWith('sprites'), get: () => texture } };
    let seed = 0;
    new LandingScenery(scene as unknown as Phaser.Scene, {
        reducedMotion: () => still,
        bodies: () => [],
        current: () => false, // The plants are the sway layer's own spec's.
        random: () => (seed = (seed + 0.37) % 1),
    });
    const of = (id: string) => placed.find(row => row.name === `landing:${id}`)!;
    return { events, names, of, placed };
}

describe('LandingScenery', () => {
    const standing = LANDING_OBJECTS.filter(object => !['bush', 'flower', 'tuft'].includes(object.kind));

    it('draws a walker behind what stands nearer, and before what stands farther', () => {
        const { of } = setup(true);
        for (const object of standing.filter(row => ['palm', 'tree', 'rock', 'ruin'].includes(row.kind))) {
            const { depth } = of(object.id);
            // A Pokémon's sprite is centered about 16 px over its feet.
            expect(districtActorDepth(object.footY - 16 - 12), object.id).toBeLessThan(depth);
            expect(districtActorDepth(object.footY + 4), object.id).toBeGreaterThan(depth);
        }
    });

    it('cuts every frame it shows', () => {
        const { names, placed } = setup(false);
        for (const row of placed) expect(names, row.name).toContain(row.frame);
        expect(names.size).toBe(Object.values(LANDING_FRAMES).reduce((sum, frame) => sum + frame[4], 0));
    });

    it('moves palms and flames, never all palms on one frame, and nothing under reduced motion', () => {
        const palms = standing.filter(object => object.kind === 'palm');
        const lamps = standing.filter(object => object.flameMs);
        expect(palms.length).toBeGreaterThan(4);
        expect(lamps.length).toBeGreaterThan(4);
        const seen = (still: boolean) => {
            const { events, of } = setup(still);
            const rows: string[][] = [];
            for (let ms = 0; ms < 6_000; ms += 50) {
                events.emit('update', ms);
                rows.push([...palms, ...lamps].map(object => of(object.id).frame));
            }
            return rows;
        };
        const moving = seen(false);
        for (let column = 0; column < palms.length + lamps.length; column++) expect(new Set(moving.map(row => row[column])).size).toBeGreaterThan(1);
        const inStep = moving.filter(row => new Set(row.slice(0, palms.length).map(frame => frame.split('#')[1])).size === 1);
        expect(inStep.length).toBeLessThan(moving.length / 4);
        for (const row of seen(true)) expect(row).toEqual([...palms, ...lamps].map(object => landingFrame(object.art)));
    });

    it('goes with the visit', () => {
        const { events, placed } = setup(false);
        events.emit('shutdown');
        expect(placed.every(row => row.destroyed)).toBe(true);
    });

    it("hands every plant to the square's sway, bending over its own foot", () => {
        expect(LANDING_PLANTS.length).toBeGreaterThan(20);
        expect(new Set(LANDING_PLANTS.map(plant => plant.seed)).size).toBeGreaterThan(5);
    });
});
