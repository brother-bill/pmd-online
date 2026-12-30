import { describe, expect, it, vi } from 'vitest';
import { TestEventEmitter } from '../../../../../testing/phaser.mock';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { lightLuma, lightMapAmbient, rgbOf } from '../../../../shared/lib/lighting/light-map';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import { LANTERN_ART } from '../../../story/scenes/story-lantern-art';
import { GUILD_LAMP_SHEETS } from './guild-grounds-lamps';
import { LANDING_LAMP_LAYOUTS, LANDING_LIGHTS, landingLampSolids } from './landing-lights';
import { LandingNight, floatingLanternLights, landingMoonLights } from './landing-night';

/**
 * The Landing's night (`landing-night.ts`): the square's light map on this
 * map, dark by the same clock, lit by the lamps, the moon and whatever is
 * fed to it.
 */

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

interface Made {
    kind: string;
    key?: string;
    name?: string;
    alpha: number;
    depth: number;
    visible: boolean;
    fill?: number;
    destroyed: boolean;
}

function setup({ minute = 21 * 60, sheets = true, still = true, hour = undefined as undefined | (() => number) } = {}) {
    const made: Made[] = [];
    const thing = (kind: string, key?: string) => {
        const record: Made & Record<string, unknown> = { kind, key, alpha: 1, depth: 0, visible: true, destroyed: false };
        const proxy: unknown = new Proxy(record, {
            get: (target, prop) => {
                if (prop in target) return target[prop as string];
                if (prop === 'setAlpha') return (value: number) => (Object.assign(target, { alpha: value }), proxy);
                if (prop === 'setDepth') return (value: number) => (Object.assign(target, { depth: value }), proxy);
                if (prop === 'setVisible') return (value: boolean) => (Object.assign(target, { visible: value }), proxy);
                if (prop === 'setName') return (value: string) => (Object.assign(target, { name: value }), proxy);
                if (prop === 'setFillStyle') return (value: number) => (Object.assign(target, { fill: value }), proxy);
                if (prop === 'destroy') return () => void (target.destroyed = true);
                return prop === 'texture' ? undefined : () => proxy;
            },
        });
        made.push(record);
        return proxy;
    };
    const events = new TestEventEmitter();
    const posts = new Set<string>(sheets ? Object.values(GUILD_LAMP_SHEETS).map(sheet => sheet.key) : []);
    const scene = {
        events,
        time: { now: 0 },
        add: {
            image: (_x: number, _y: number, key: string) => thing('image', key),
            rectangle: () => thing('rectangle'),
            renderTexture: () => thing('map'),
        },
        textures: {
            exists: (key: string) => posts.has(key) || !Object.values(GUILD_LAMP_SHEETS).some(sheet => sheet.key === key),
            get: () => ({ key: 'glow' }),
            createCanvas: () => null,
            addCanvas: () => ({ setFilter: () => undefined }),
        },
    };
    const solids: unknown[] = [];
    let now = minute;
    const night = new LandingNight(scene as unknown as Phaser.Scene, {
        width: 504,
        height: 576,
        frame: () => lightingAtMinute(hour?.() ?? now),
        reducedMotion: () => still,
        addSolid: rect => solids.push(rect),
    });
    const at = (next: number, time = 10_000) => {
        now = next;
        // Twice: a lamp catches on the first and is burning on the second.
        events.emit('update', time);
        events.emit('update', time + 5_000);
    };
    return { at, events, made, night, solids };
}

const luma = (night: LandingNight, x: number, y: number) => lightLuma(night.sample(x, y));
const lamp = (id: string) => LANDING_LAMP_LAYOUTS.find(row => row.spot.id === id)!;
/** Nobody's light reaches here. */
const UNLIT = { x: 24, y: 130 };

describe('LandingNight: the hour', () => {
    it('is as dark as the square at every hour, dusk and dawn too, and nothing at all by day', () => {
        const { at, night } = setup();
        for (const hour of [5, 6, 13, 17, 18.4, 21, 24]) {
            at(hour * 60);
            const { r, g, b } = rgbOf(lightMapAmbient(lightingAtMinute(hour * 60)));
            const here = night.sample(UNLIT.x, UNLIT.y);
            expect([here.r, here.g, here.b], `${hour}`).toEqual([r, g, b]);
        }
        at(10 * 60);
        expect(night.sample(UNLIT.x, UNLIT.y)).toEqual({ r: 1, g: 1, b: 1 });
        const { x, y } = lamp('landing-road').light.light;
        expect(night.sample(x, y)).toEqual({ r: 1, g: 1, b: 1 });
    });

    it('darkens the mirrored margin of a tall phone with the map', () => {
        const { at, made } = setup();
        const margins = made.filter(entry => entry.name === 'light-map:margin');
        expect(margins).toHaveLength(4);
        at(21 * 60);
        for (const margin of margins) {
            expect(margin).toMatchObject({ visible: true, depth: DISTRICT_LIGHTING_DEPTHS.lightMap, fill: lightMapAmbient(lightingAtMinute(21 * 60)) });
        }
        at(10 * 60);
        expect(margins.every(margin => !margin.visible)).toBe(true);
    });
});

describe('LandingNight: what is lit', () => {
    it('lights the ground under every lamp by night, and none of it by day', () => {
        const { at, made, night, solids } = setup();
        expect(solids).toEqual(landingLampSolids(LANDING_LAMP_LAYOUTS));
        at(21 * 60);
        for (const { spot } of LANDING_LAMP_LAYOUTS) {
            expect(luma(night, spot.x, spot.y - 6), spot.id).toBeGreaterThan(luma(night, UNLIT.x, UNLIT.y) * 1.4);
        }
        const shines = made.filter(entry => entry.key === LANTERN_ART.glowTexture);
        expect(shines).toHaveLength(2);
        expect(shines.every(shine => shine.alpha > 0)).toBe(true);
        at(10 * 60);
        expect(shines.every(shine => shine.alpha === 0)).toBe(true);
    });

    it('has no edge to a light: no step on the way out of a lamp or the moon', () => {
        const { at, night } = setup();
        at(21 * 60);
        for (const { x, y } of [lamp('landing-camp-east').light.light, LANDING_LIGHTS.moonlight[1]]) {
            const out = Array.from({ length: 80 }, (_, px) => luma(night, x - px, y));
            out.slice(1).forEach((value, i) => expect(Math.abs(value - out[i]), `${i}`).toBeLessThan(0.05));
        }
    });

    it('lays the moon on the sea at night, blue rather than warm, and not at dusk', () => {
        const [, middle] = LANDING_LIGHTS.moonlight;
        const { at, night } = setup();
        at(21 * 60);
        const lit = night.sample(middle.x, middle.y);
        expect(lit.b).toBeGreaterThan(lit.r);
        expect(lightLuma(lit)).toBeGreaterThan(luma(night, UNLIT.x, UNLIT.y) * 1.4);
        at(19 * 60);
        expect(luma(night, middle.x, middle.y)).toBeCloseTo(luma(night, UNLIT.x, UNLIT.y), 5);
    });

    it('swells the moonlight slowly, and holds it still under reduced motion', () => {
        const levels = (still: boolean) => Array.from({ length: 30 }, (_, i) => landingMoonLights(LANDING_LIGHTS.moonlight, 1, i * 400, still)[0].level);
        expect(new Set(levels(true))).toEqual(new Set([1]));
        const moving = levels(false);
        expect(Math.max(...moving) - Math.min(...moving)).toBeGreaterThan(0.1);
        expect(Math.max(...moving)).toBeLessThanOrEqual(1);
    });

    it('lights the map by what is fed to it, until it is taken out', () => {
        const { at, night } = setup();
        const stop = night.feed(() => [{ id: 'x', ...UNLIT, radius: 30, colour: 0xffffff, level: 1, strength: 1 }]);
        at(21 * 60);
        expect(luma(night, UNLIT.x, UNLIT.y)).toBeGreaterThan(0.9);
        stop();
        at(21 * 60);
        expect(luma(night, UNLIT.x, UNLIT.y)).toBeLessThan(0.5);
    });

    it("lights the water by each of the festival's lanterns, wider by a bright one", () => {
        const [plain, bright] = floatingLanternLights([{ x: 10, y: 20, level: 0.5, bright: false }, { x: 30, y: 40, level: 1, bright: true }]);
        expect(plain).toMatchObject({ x: 10, y: 20, level: 0.5, radius: BALANCE.landingNight.floating.radius });
        expect(bright.radius).toBeGreaterThan(plain.radius);
    });
});

describe('LandingNight: coming and going', () => {
    it('leaves out a post whose sheet failed, with its light and its foot', () => {
        const { at, night, solids } = setup({ sheets: false });
        expect(solids).toEqual([]);
        at(21 * 60);
        const { x, y } = lamp('landing-road').light.light;
        expect(luma(night, x, y)).toBeCloseTo(luma(night, UNLIT.x, UNLIT.y), 5);
    });

    it('takes everything down with the visit', () => {
        const { events, made } = setup();
        events.emit('shutdown');
        expect(made.every(entry => entry.destroyed)).toBe(true);
    });
});
