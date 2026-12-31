import { describe, expect, it, vi } from 'vitest';
import { TestEventEmitter } from '../../../../../testing/phaser.mock';
import { DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { lightLuma, lightMapAmbient, rgbOf } from '../../../../shared/lib/lighting/light-map';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import { LANTERN_WALL_POOL_LIGHT } from './landing-lantern-wall';
import { LANDING_LAMPS, LANDING_STREAKS } from './landing-lights';
import { LandingNight, floatingLanternLights } from './landing-night';

/**
 * The Landing's night (`landing-night.ts`): the square's light map on this
 * map, dark by the same clock, lit by the lamps, the spring and whatever is
 * fed to it. What shines on the sea is `LandingWater`'s, from `onWater`.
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

function setup({ minute = 21 * 60, still = true } = {}) {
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
    const scene = {
        events,
        time: { now: 0 },
        add: {
            image: (_x: number, _y: number, key: string) => thing('image', key),
            rectangle: () => thing('rectangle'),
            renderTexture: () => thing('map'),
        },
        textures: {
            exists: () => true,
            get: () => ({ key: 'glow' }),
            createCanvas: () => null,
            addCanvas: () => ({ setFilter: () => undefined }),
        },
    };
    let now = minute;
    const night = new LandingNight(scene as unknown as Phaser.Scene, {
        width: 960,
        height: 704,
        frame: () => lightingAtMinute(now),
        reducedMotion: () => still,
    });
    const at = (next: number, time = 10_000) => {
        now = next;
        // Twice: a lamp catches on the first and is burning on the second.
        events.emit('update', time);
        events.emit('update', time + 5_000);
    };
    return { at, events, made, night };
}

const luma = (night: LandingNight, x: number, y: number) => lightLuma(night.sample(x, y));
const lamp = (id: string) => LANDING_LAMPS.find(row => row.object.id === id)!;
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
        const { x, y } = lamp('lamp-left-1').light.light;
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
    it('lights the ground round every lamp by night, and none of it by day', () => {
        const { at, night } = setup();
        at(21 * 60);
        for (const { light, object } of LANDING_LAMPS) {
            expect(luma(night, light.light.x, light.light.y + 8), object.id).toBeGreaterThan(luma(night, UNLIT.x, UNLIT.y) * 1.4);
        }
        at(10 * 60);
        for (const { light, object } of LANDING_LAMPS) expect(luma(night, light.light.x, light.light.y), object.id).toBeCloseTo(1, 5);
    });

    it('has no edge to a light: no step on the way out of a lamp', () => {
        const { at, night } = setup();
        at(21 * 60);
        for (const { x, y } of [lamp('lamp-right-1').light.light, lamp('spring-lantern').light.light]) {
            const out = Array.from({ length: 110 }, (_, px) => luma(night, x - px, y));
            out.slice(1).forEach((value, i) => expect(Math.abs(value - out[i]), `${i}`).toBeLessThan(0.05));
        }
    });

    it('never turns the grass of the island yellow-green: its light is redder than it is green, by a third', () => {
        const { at, night } = setup();
        at(23 * 60);
        const { x, y } = lamp('spring-lantern').light.light;
        for (const dx of [-40, 30]) {
            const { r, g } = night.sample(x + dx, y + 8);
            expect(r / g, `${dx}`).toBeGreaterThan(1.25);
        }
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
        const [plain, paper, bright] = floatingLanternLights([{ x: 10, y: 20, level: 0.5, bright: false }, { x: 30, y: 40, level: 1, bright: true }]);
        expect(plain).toMatchObject({ x: 10, y: 20, level: 0.5, radius: BALANCE.landingNight.floating.radius });
        expect(bright.radius).toBeGreaterThan(plain.radius);
        // Red on the sea: any green in the wide light turns the blue water green.
        expect((plain.colour >> 8) & 255).toBeLessThan(((plain.colour >> 16) & 255) / 2);
        // The lantern's own paper is lit warm, by a light no wider than it.
        expect(paper).toMatchObject({ x: 10, y: 20, level: 0.5, radius: BALANCE.landingNight.floating.paper.radius });
        expect(paper.radius).toBeLessThan(plain.radius / 2);
    });
});

describe('LandingNight: what it hands the sea', () => {
    it('is a level for every reflection, the lantern wall\'s last, and the moon only by night', () => {
        const { at, night } = setup();
        night.feed(() => [{ id: LANTERN_WALL_POOL_LIGHT, ...UNLIT, radius: 30, colour: 0xffffff, level: 0.5, strength: 1 }]);
        at(23 * 60);
        const dark = night.onWater();
        expect(dark.lamps).toHaveLength(LANDING_STREAKS.length);
        for (const level of dark.lamps) expect(level).toBeGreaterThan(0.2);
        expect(dark.moon).toBeGreaterThan(0.5);
        at(10 * 60);
        const day = night.onWater();
        expect(day.lamps.slice(0, -1).every(level => level === 0)).toBe(true);
        expect(day).toMatchObject({ moon: 0, dark: 0 });
    });
});

describe('LandingNight: coming and going', () => {
    it('takes everything down with the visit', () => {
        const { events, made } = setup();
        events.emit('shutdown');
        expect(made.every(entry => entry.destroyed)).toBe(true);
    });
});
