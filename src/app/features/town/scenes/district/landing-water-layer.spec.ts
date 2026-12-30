import { describe, expect, it, vi } from 'vitest';
import { TestEventEmitter } from '../../../../../testing/phaser.mock';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LANDING_ART } from './landing-art';
import { SEA_SHEET, seaMoment } from './landing-water';
import { LandingWater } from './landing-water-layer';

/**
 * The Landing's sea on screen (`landing-water-layer.ts`): gray and still until
 * the story lets it be heard, then its colors and its movement, on the shader
 * and on the painted sheet.
 */

const drawn: { key: string; uniforms: Record<string, unknown>; destroyed: boolean }[] = [];

vi.mock('phaser', async () => {
    const { phaserModuleMock } = await import('../../../../../testing/phaser.mock');
    const mock = phaserModuleMock() as { default: Record<string, unknown> };
    const base = mock.default as { GameObjects?: Record<string, unknown>; Textures?: Record<string, unknown> };
    class Shader {
        private readonly row: (typeof drawn)[number];
        constructor(_scene: unknown, private readonly config: { name: string; setupUniforms(set: (name: string, value: unknown) => void): void }) {
            this.row = { key: config.name, uniforms: {}, destroyed: false };
            drawn.push(this.row);
        }
        setRenderToTexture(): void {}
        renderImmediate(): void {
            this.config.setupUniforms((name, value) => (this.row.uniforms[name] = value));
        }
        destroy(): void {
            this.row.destroyed = true;
        }
    }
    return { ...mock, default: { ...base, GameObjects: { ...base.GameObjects, Shader }, Textures: { ...base.Textures, FilterMode: { NEAREST: 1, LINEAR: 0 } } } };
});

interface Placed {
    key: string;
    alpha: number;
    visible: boolean;
    frame: number | undefined;
    destroyed: boolean;
}

function setup({ heard = true, gl = true, still = false, night = { lamps: [] as number[], moon: 0, dark: 0 } } = {}) {
    drawn.length = 0;
    const placed: Placed[] = [];
    const place = (_x: number, _y: number, key: string, frame?: number) => {
        const row: Placed & Record<string, unknown> = { key, alpha: 1, visible: true, frame, destroyed: false };
        const proxy: unknown = new Proxy(row, {
            get: (target, prop) => {
                if (prop === 'setAlpha') return (alpha: number) => (Object.assign(target, { alpha }), proxy);
                if (prop === 'setVisible') return (visible: boolean) => (Object.assign(target, { visible }), proxy);
                if (prop === 'setFrame') return (next: number) => (Object.assign(target, { frame: next }), proxy);
                if (prop === 'destroy') return () => void (target.destroyed = true);
                if (typeof prop === 'string' && prop.startsWith('set')) return () => proxy;
                return target[prop as string];
            },
        });
        placed.push(row);
        return proxy;
    };
    const events = new TestEventEmitter();
    const canvas = { getContext: () => ({ drawImage: () => undefined, getImageData: () => ({ data: new Uint8ClampedArray(4) }), putImageData: () => undefined }), refresh: () => undefined };
    const scene = {
        events,
        time: { now: 0 },
        add: { image: place, sprite: place, shader: () => undefined },
        game: {
            renderer: {
                ...(gl ? { gl: { FRAGMENT_SHADER: 1, HIGH_FLOAT: 2, getShaderPrecisionFormat: () => ({ precision: 23 }) } } : {}),
                on: () => undefined,
                off: () => undefined,
            },
        },
        textures: {
            exists: (key: string) => !key.startsWith('landing-sea:'),
            get: () => ({ setFilter: () => undefined }),
            getFrame: () => ({ source: { image: {} }, cutX: 0, cutY: 0 }),
            createCanvas: () => canvas,
            remove: () => undefined,
        },
    };
    let now = 0;
    const water = new LandingWater(scene as unknown as Phaser.Scene, { heard, weak: () => false, reducedMotion: () => still, night: () => night });
    const run = (ms: number, frame = 50) => {
        for (const end = now + ms; now < end; ) events.emit('update', (now += Math.min(frame, end - now)));
    };
    const day = () => drawn.find(row => row.key === 'landing-sea:day')!.uniforms;
    return { day, events, placed, run, water };
}

const { loopMs, stillAt, wakeMs } = BALANCE.landingSea;

describe('the sea once it is heard', () => {
    it('is in its colors and moves with the time', () => {
        const { day, run, water } = setup();
        expect(water.report()).toMatchObject({ mode: 'shader', gray: 0 });
        const from = water.report().moment;
        run(loopMs / 2);
        expect(water.report().moment).not.toBe(from);
        expect(day()).toMatchObject({ uGray: 0, uTime: water.report().moment });
    });

    it('is drawn only when it has a new picture', () => {
        const { run, water } = setup();
        const before = water.report().draws;
        run(loopMs, 5);
        expect(water.report().draws - before).toBeLessThanOrEqual(BALANCE.landingSea.steps + 1);
    });

    it('stands on its one still moment under reduced motion', () => {
        const { run, water } = setup({ still: true });
        run(loopMs * 0.7);
        expect(water.report()).toMatchObject({ gray: 0, moment: stillAt });
    });
});

describe('the sea before it is heard', () => {
    it('is gray and holds one moment, however long it is looked at, by night too', () => {
        const { day, run, water } = setup({ heard: false, night: { lamps: [1, 1], moon: 1, dark: 1 } });
        const moment = water.report().moment;
        expect(moment).toBe(seaMoment(stillAt * loopMs));
        run(20_000);
        expect(water.report()).toMatchObject({ gray: 1, moment });
        expect(day()).toMatchObject({ uGray: 1, uTime: moment });
        // What shines on it is muted by the same gray.
        expect(drawn.find(row => row.key === 'landing-sea:night')!.uniforms).toMatchObject({ uGray: 1, uTime: moment });
    });

    it('gets its color and its movement back over the wake, and says when', async () => {
        const { run, water } = setup({ heard: false });
        const woken = vi.fn();
        const wake = water.wake().then(woken);
        run(wakeMs / 2);
        expect(water.report().gray).toBeCloseTo(0.5, 1);
        await Promise.resolve();
        expect(woken).not.toHaveBeenCalled();
        run(wakeMs / 2 + 60);
        await wake;
        expect(water.report().gray).toBe(0);
        const moment = water.report().moment;
        run(loopMs / 3);
        expect(water.report().moment).not.toBe(moment);
    });

    it('is woken at once under reduced motion, and still does not move', async () => {
        const { run, water } = setup({ heard: false, still: true });
        await water.wake();
        run(1_000);
        expect(water.report()).toMatchObject({ gray: 0, moment: stillAt });
    });

    it('lets go of whoever waits for the wake when the visit ends', async () => {
        const { events, water } = setup({ heard: false });
        const wake = water.wake();
        events.emit('shutdown');
        await expect(wake).resolves.toBeUndefined();
    });
});

describe('the sea without the shader', () => {
    const sea = (placed: Placed[]) => placed.find(row => row.key === LANDING_ART.seaSheet.key)!;
    const gray = (placed: Placed[]) => placed.find(row => row.key === 'landing-sea:gray');

    it('plays the painted frames, on the same loop', () => {
        const { placed, run, water } = setup({ gl: false });
        expect(water.report().mode).toBe('sheet');
        const seen = new Set<number>();
        for (let i = 0; i < 60; i++) {
            run(loopMs / 60);
            seen.add(sea(placed).frame!);
        }
        expect(seen.size).toBe(SEA_SHEET.frames);
        expect(gray(placed)).toBeUndefined();
    });

    it('lies gray over its still frame until it is heard, then fades to the sea', () => {
        const { placed, run, water } = setup({ gl: false, heard: false });
        run(5_000);
        expect(sea(placed).frame).toBe(SEA_SHEET.stillFrame);
        expect(gray(placed)).toMatchObject({ alpha: 1, visible: true });
        void water.wake();
        run(wakeMs / 2);
        expect(gray(placed)!.alpha).toBeCloseTo(0.5, 1);
        run(wakeMs);
        expect(gray(placed)!.visible).toBe(false);
    });
});

it('takes everything down with the visit', () => {
    for (const gl of [true, false]) {
        const { events, placed } = setup({ gl, heard: false, night: { lamps: [1], moon: 1, dark: 1 } });
        events.emit('shutdown');
        expect(placed.every(row => row.destroyed)).toBe(true);
        expect(drawn.every(row => row.destroyed)).toBe(true);
    }
});
