import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIFT_MAX, LIFT_NEUTRAL, LIFT_TINT, bakedAmbient, decodeLift, encodeLift, liftGain } from './light-lift';
import { LightLiftLayer } from './light-lift-layer';
import { lightingAtMinute } from './lighting-clock';
import type { LightSource } from './light-map';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => vi.restoreAllMocks());

const NIGHT = lightingAtMinute(23 * 60);
const WARM = 0xf0a458;

describe('light over a baked night: the maths', () => {
    it("puts back exactly what the night took: gain times night is the light's own color, as the light map draws it", () => {
        const night = bakedAmbient(NIGHT);
        const gain = liftGain(WARM, night);
        expect(gain.r * night.r).toBeCloseTo(0xf0 / 255, 5);
        expect(gain.g * night.g).toBeCloseTo(0xa4 / 255, 5);
        expect(gain.b * night.b).toBeCloseTo(0x58 / 255, 5);
        // Red and green raised, the night's blue taken down: warm light, not a gray-blue disc.
        expect(gain.r).toBeGreaterThan(gain.g);
        expect(gain.g).toBeGreaterThan(1);
        expect(gain.b).toBeLessThan(1);
    });

    it('holds a gain in the texture and back, never past what two draws can do', () => {
        for (const channel of [0, 0.3, 0.65, 1, 1.7, 2.4, 3.9]) {
            const back = decodeLift(encodeLift({ r: channel, g: 1, b: 1 }));
            expect(Math.abs(back.r - channel)).toBeLessThan(0.03);
            expect(back.g).toBe(1);
        }
        expect(liftGain(0xffffff, { r: 0.01, g: 0.2, b: 1 })).toEqual({ r: LIFT_MAX, g: LIFT_MAX, b: 1 });
        expect(encodeLift({ r: 99, g: 99, b: 99 })).toBe(0xffffff);
    });

    it('changes no pixel where no light falls: the rest texel, tinted, multiplies by exactly one', () => {
        const texel = ((LIFT_NEUTRAL & 255) / 255) * ((LIFT_TINT & 255) / 255);
        for (let pixel = 0; pixel < 256; pixel++) {
            let drawn = pixel;
            for (let draw = 0; draw < 2; draw++) drawn = Math.round(drawn * texel * 2);
            expect(drawn).toBe(pixel);
        }
        expect(decodeLift(LIFT_NEUTRAL)).toEqual({ r: 1, g: 1, b: 1 });
    });

    it('is no night at all by day', () => {
        expect(bakedAmbient(lightingAtMinute(12 * 60)).r).toBeGreaterThan(0.95);
        expect(bakedAmbient({ tint: 0xffffff, duskMix: 0 })).toEqual({ r: 1, g: 1, b: 1 });
    });
});

const lamp = (level: number, id = 'lamp'): LightSource => ({ id, x: 40, y: 50, radius: 20, colour: WARM, level, strength: 0.8 });

function fakeScene(renderer: object) {
    const made: Record<string, unknown>[] = [];
    const thing = (kind: string, extra: Record<string, unknown> = {}) => {
        const record: Record<string, unknown> = { kind, visible: true, ...extra };
        const proxy: Record<string, unknown> = new Proxy(record, {
            get: (target, key) => (key in target ? target[key as string] : (value: unknown) => {
                target[String(key).replace(/^set/, '').toLowerCase()] = value;
                return proxy;
            }),
        });
        record['destroy'] = () => (record['destroyed'] = true);
        made.push(record);
        return proxy;
    };
    const textures = new Map<string, Uint8ClampedArray>();
    const stamp = vi.fn();
    const render = vi.fn();
    const scene = {
        game: { renderer },
        events: { once: vi.fn(), off: vi.fn() },
        textures: {
            exists: () => true,
            remove: (key: string) => textures.delete(key),
            createCanvas: (key: string, w: number, h: number) => {
                const image = { data: new Uint8ClampedArray(w * h * 4) };
                textures.set(key, image.data);
                return { getContext: () => ({ createImageData: () => image, putImageData: () => undefined }), refresh: () => undefined };
            },
        },
        add: {
            renderTexture: () => thing('texture', { texture: { setFilter: () => undefined }, clear: () => undefined, fill: () => undefined, stamp, render }),
            image: () => thing('image'),
        },
    };
    return { scene: scene as unknown as Phaser.Scene, made, stamp, render, textures };
}
const layer = (scene: Phaser.Scene) =>
    new LightLiftLayer(scene, { x: 0, y: 0, width: 100, height: 100, depth: 9, canvasAmbient: { r: 0.3, g: 0.3, b: 0.6 } });

describe('light over a baked night: the layer', () => {
    const webgl = () => ({ type: 2, gl: { DST_COLOR: 774, SRC_COLOR: 768, ZERO: 0, ONE: 1 }, blendModes: [{ enable: true }] as unknown[] });

    it('draws nothing by day, and draws its texture twice with a multiply that can brighten once a light is lit', () => {
        const renderer = webgl();
        const { scene, made, stamp, render } = fakeScene(renderer);
        const lift = layer(scene);
        lift.update({ r: 1, g: 1, b: 1 }, [lamp(0)], 0);
        expect(made).toEqual([]);
        lift.update(bakedAmbient(NIGHT), [lamp(1)], 100);
        expect(made.map(one => one['kind'])).toEqual(['texture', 'image']);
        expect(renderer.blendModes[1]).toMatchObject({ enable: true, func: [774, 768, 0, 1] });
        expect(made.every(one => one['blendmode'] === 1 && one['depth'] === 9)).toBe(true);
        expect(stamp).toHaveBeenCalledOnce();
        // Steady light, same night: nothing is redrawn.
        lift.update(bakedAmbient(NIGHT), [lamp(1)], 5_000);
        expect(render).toHaveBeenCalledOnce();
        lift.update({ r: 1, g: 1, b: 1 }, [lamp(0)], 6_000);
        expect(made.every(one => one['visible'] === false)).toBe(true);
        lift.destroy();
        expect(made.every(one => one['destroyed'])).toBe(true);
    });

    it('lights a Canvas game with the blends the browser has: every light baked together once, a dodge and a multiply', () => {
        const { scene, made, textures } = fakeScene({ type: 1 });
        const lift = layer(scene);
        lift.update({ r: 1, g: 1, b: 1 }, [lamp(0)], 0);
        expect(made).toEqual([]);
        // Two lights on one spot: no brighter than the light map would have them.
        lift.update({ r: 1, g: 1, b: 1 }, [lamp(0.5), lamp(0.5, 'again')], 0);
        expect(made).toHaveLength(2);
        expect(new Set(made.map(one => one['blendmode'])).size).toBe(2);
        expect(made.every(one => one['alpha'] === 0.5)).toBe(true);
        const [lower, raise] = [...textures.values()];
        const texel = (data: Uint8ClampedArray, x: number, y: number) => [...data.slice((y * 100 + x) * 4, (y * 100 + x) * 4 + 3)];
        const drawn = [0.3, 0.3, 0.6].map((night, channel) =>
            Math.min(1, (night * texel(lower, 40, 50)[channel]) / 255 / (1 - texel(raise, 40, 50)[channel] / 255)));
        [0xf0, 0xa4, 0x58].forEach((channel, i) => expect(Math.abs(drawn[i] - channel / 255)).toBeLessThan(0.06));
        // Out of the light's reach, neither changes a thing.
        expect(texel(lower, 95, 5)).toEqual([255, 255, 255]);
        expect(texel(raise, 95, 5)).toEqual([0, 0, 0]);
        lift.update({ r: 1, g: 1, b: 1 }, [lamp(1)], 0);
        expect(made).toHaveLength(2);
        lift.destroy();
        expect(made.every(one => one['destroyed'])).toBe(true);
        expect(textures.size).toBe(0);
    });
});
