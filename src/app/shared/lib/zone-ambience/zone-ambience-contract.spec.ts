import { readdirSync, readFileSync } from 'node:fs';
import { BALANCE } from '../../config/balance.config';
import { orderZoneWaterRegions, parseZoneAmbienceSpec, ZONE_MOODS, zoneAmbienceQuality } from './zone-ambience-contract';
import type { ZoneWaterRegion } from './zone-ambience-contract';

const rectangle = (x = 0, y = 0, width = 100, height = 100) => [
    { x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height },
];
const still = () => ({ id: 'pond', kind: 'still', outline: rectangle() });
const flowing = () => ({ ...still(), id: 'river', kind: 'flowing', direction: { x: -2, y: 1 }, speed: 8 });
const falling = () => ({ ...still(), id: 'falls', kind: 'falling', height: 40,
    footBand: rectangle(0, 90, 100, 10), spray: true });
const spec = (water: unknown[] = [still()]) => ({ version: 1, slug: 'test-zone',
    painting: { width: 100, height: 100 }, water });
const parse = (input: unknown) => parseZoneAmbienceSpec(input, 'test-zone', { width: 100, height: 100 });

describe('zone ambience contract', () => {
    it('accepts still, flowing and downward falling water with holes and opt-in foam', () => {
        const input = { ...spec([{ ...still(), holes: [rectangle(20, 20, 10, 10)], shoreFoam: true }, flowing(), falling()]), biome: 'forest' };
        expect(parse(input)).toEqual(input);
        expect(parse({ ...spec([]), biome: false })?.biome).toBe(false);
        expect(parse(spec([]))?.biome).toBeUndefined();
    });

    it.each(['sky', 'relic'])('accepts the explicit %s boss biome override in v1', biome => {
        const input = { ...spec(), biome };
        expect(parse(input)).toEqual(input);
        expect(parse({ ...input, presentation: {} })).toBeNull();
        expect(parse({ ...input, painting: { width: 99, height: 100 } })).toBeNull();
        expect(parse({ ...input, water: [{ ...still(), kind: 'unknown' }] })).toBeNull();
    });

    it('preserves optional still opacity and leaves legacy absence absent', () => {
        expect(parse(spec())?.water[0]).not.toHaveProperty('opacity');
        for (const opacity of [0, 0.22, 1]) {
            const input = spec([{ ...still(), opacity }]);
            expect(parse(input)).toEqual(input);
        }
    });

    it.each([null, undefined, NaN, Infinity, -Infinity, -0.01, 1.01, '0.22', false])(
        'rejects invalid explicit still opacity %s', opacity => expect(parse(spec([{ ...still(), opacity }]))).toBeNull());

    it('rejects opacity on flowing and falling water rather than silently dropping it', () => {
        expect(parse(spec([{ ...flowing(), opacity: 0.22 }]))).toBeNull();
        expect(parse(spec([{ ...falling(), opacity: 0.22 }]))).toBeNull();
    });

    it('accepts finite nonzero vectors independently of their magnitude', () => {
        for (const magnitude of [Number.MIN_VALUE, Number.MAX_VALUE]) {
            expect(parse(spec([{ ...flowing(), direction: { x: magnitude, y: magnitude } }]))).not.toBeNull();
        }
    });

    it('copies nested geometry rather than retaining input references', () => {
        const input = spec([flowing()]);
        const result = parse(input)!;
        expect(result).toEqual(input);
        expect(result.painting).not.toBe(input.painting);
        expect(result.water).not.toBe(input.water);
        const source = flowing();
        const copy = parse(spec([source]))!;
        source.outline[0].x = 99;
        source.direction.x = 99;
        expect(copy.water[0].outline[0].x).toBe(0);
        expect((copy.water[0] as Extract<ZoneWaterRegion, { kind: 'flowing' }>).direction.x).toBe(-2);
    });

    it('orders falling above flowing above still without mutating authored order', () => {
        const water = parse(spec([falling(), flowing(), still(), { ...still(), id: 'pond-two' }]))!.water;
        expect(orderZoneWaterRegions(water).map(row => row.id)).toEqual(['pond', 'pond-two', 'river', 'falls']);
        expect(water.map(row => row.id)).toEqual(['falls', 'river', 'pond', 'pond-two']);
    });

    it.each([null, undefined, [], 'json', {}, { ...spec(), version: 2 },
        { ...spec(), slug: 'other' }, { ...spec(), biome: 'unknown' },
        { ...spec(), biome: null }, { ...spec(), unexpected: true },
        { ...spec(), painting: { width: 100, height: 100, zoom: 4 } },
        { ...spec(), painting: { width: NaN, height: 100 } },
        { ...spec(), painting: { width: 100.5, height: 100 } },
        { ...spec(), painting: { width: 0, height: 100 } },
        { ...spec(), painting: { width: Infinity, height: 100 } },
        { ...spec(), painting: { width: 99, height: 100 } },
    ])('rejects malformed root data %#', input => expect(parse(input)).toBeNull());

    it.each([
        { ...still(), kind: 'unknown' }, { ...still(), id: '' }, { ...still(), id: '../bad' },
        { ...still(), speed: 1 }, { ...still(), shoreFoam: 1 },
        { ...still(), holes: null }, { ...still(), outline: [] },
        { ...still(), outline: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }] },
        { ...still(), outline: [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 100, y: 0 }] },
        { ...still(), outline: [...rectangle(), { x: 0, y: 0 }] },
        { ...still(), outline: rectangle(-1) },
        { ...still(), outline: rectangle(0, 0, 101) },
        { ...still(), outline: [{ x: NaN, y: 0 }, ...rectangle().slice(1)] },
        { ...still(), outline: [{ x: 0, y: 0, z: 1 }, ...rectangle().slice(1)] },
        { ...flowing(), direction: { x: 0, y: 0 } },
        { ...flowing(), direction: { x: Infinity, y: 1 } },
        { ...flowing(), speed: 0 }, { ...flowing(), speed: -1 }, { ...flowing(), speed: Infinity },
        { ...falling(), height: 0 }, { ...falling(), height: NaN },
        { ...falling(), footBand: undefined }, { ...falling(), spray: 'yes' },
        { ...falling(), direction: { x: 0, y: 1 } },
    ])('rejects bad regions atomically %#', region => expect(parse(spec([{ ...still(), id: 'good' }, region]))).toBeNull());

    it('rejects duplicate ids', () => expect(parse(spec([still(), still()]))).toBeNull());

    it('rejects holes outside, touching, overlapping, or nested in each other', () => {
        for (const holes of [[rectangle(90, 90, 20, 20)], [rectangle(0, 0, 10, 10)],
            [rectangle(10, 10, 30, 30), rectangle(30, 30, 30, 30)],
            [rectangle(10, 10, 50, 50), rectangle(20, 20, 10, 10)]]) {
            expect(parse(spec([{ ...still(), holes }]))).toBeNull();
        }
    });

    it('rejects a foot band crossing or enclosing a hole', () => {
        const holes = [rectangle(40, 40, 10, 10)];
        expect(parse(spec([{ ...falling(), holes, footBand: rectangle(30, 30, 40, 40) }]))).toBeNull();
        expect(parse(spec([{ ...falling(), holes, footBand: rectangle(30, 40, 40, 5) }]))).toBeNull();
        expect(parse(spec([{ ...falling(), holes }]))).not.toBeNull();
    });

    it('checks entire foot-band edges against a concave outline, not only vertices', () => {
        const outline = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 },
            { x: 60, y: 100 }, { x: 60, y: 20 }, { x: 40, y: 20 }, { x: 40, y: 100 }, { x: 0, y: 100 }];
        expect(parse(spec([{ ...falling(), outline, footBand: rectangle(10, 80, 80, 10) }]))).toBeNull();
        expect(parse(spec([{ ...falling(), outline, footBand: rectangle(0, 80, 20, 20) }]))).not.toBeNull();
    });

    it('accepts reverse winding and fractional native coordinates', () => {
        expect(parse(spec([{ ...still(), outline: rectangle(0.5, 0.5, 99, 99).reverse() }]))).not.toBeNull();
    });

    it('bounds regions, holes, per-polygon vertices and the total vertex budget', () => {
        const limits = BALANCE.zoneAmbience.limits;
        expect(parse(spec(Array.from({ length: limits.maxRegions + 1 }, (_, i) => ({ ...still(), id: `pond-${i}` }))))).toBeNull();
        expect(parse(spec([{ ...still(), holes: Array.from({ length: limits.maxHolesPerRegion + 1 }, () => rectangle()) }]))).toBeNull();
        expect(parse(spec([{ ...still(), outline: Array.from({ length: limits.maxVerticesPerPolygon + 1 }, () => ({ x: 1, y: 1 })) }]))).toBeNull();
        const circle = Array.from({ length: limits.maxVerticesPerPolygon }, (_, i) => ({
            x: 50 + 40 * Math.cos(i * 2 * Math.PI / limits.maxVerticesPerPolygon),
            y: 50 + 40 * Math.sin(i * 2 * Math.PI / limits.maxVerticesPerPolygon),
        }));
        const regions = Array.from({ length: limits.maxTotalVertices / circle.length }, (_, i) => ({ ...still(), id: `pond-${i}`, outline: circle }));
        expect(parse(spec(regions))).not.toBeNull();
        expect(parse(spec([...regions, { ...still(), id: 'overflow' }]))).toBeNull();
    });

    it('permits parsing before image load but requires matching dimensions before mount', () => {
        expect(parseZoneAmbienceSpec(spec(), 'test-zone')).not.toBeNull();
        expect(parseZoneAmbienceSpec(spec(), 'test-zone', { width: 200, height: 100 })).toBeNull();
        expect(parseZoneAmbienceSpec({ ...spec(), painting: { width: 4097, height: 100 } }, 'test-zone')).toBeNull();
        expect(parseZoneAmbienceSpec({ ...spec([]), painting: { width: 4096, height: 4096 } }, 'test-zone')).toBeNull();
    });
});

const pool = () => ({ id: 'magma', kind: 'pool', outline: rectangle(10, 10, 40, 40) });
const lavaFlow = () => ({ ...pool(), id: 'lava-river', kind: 'flowing', direction: { x: 1, y: 0 }, speed: 6 });
const lavaFall = () => ({ ...pool(), id: 'lava-fall', kind: 'falling', height: 30, footBand: rectangle(10, 45, 40, 5) });
const light = () => ({ id: 'torch', x: 20, y: 30, radius: 24, color: '#ffaa33', strength: 0.8, flicker: 'flame' });
const lamp = () => ({ id: 'post', sheet: 'Garden_Lantern_Post.None', x: 50, y: 80,
    lightOffset: { x: 0, y: -20 }, radius: 32, color: '#FFE0A0' });
const full = (extra: Record<string, unknown>): Record<string, unknown> => ({ ...spec([]), ...extra });

describe('zone ambience contract: lava, lights, lamps and mood', () => {
    it('accepts every new field together and returns it equal and freshly copied', () => {
        const input = full({ water: [still()], lava: [{ ...pool(), glow: 0.6, pulse: 2.5, holes: [rectangle(20, 20, 5, 5)] }, lavaFlow(), lavaFall()],
            lights: [light(), { ...light(), id: 'crystal', flicker: 'pulse' }, { ...light(), id: 'window', flicker: 'steady', strength: 1 }],
            lamps: [lamp()], mood: 'volcanic' });
        const result = parse(input)!;
        expect(result).toStrictEqual(input);
        expect(result.lava).not.toBe(input['lava']);
        expect(result.lamps![0].lightOffset).not.toBe(lamp().lightOffset);
    });

    it('leaves each new field absent when it is absent, and empty when authored empty', () => {
        const result = parse(spec())!;
        for (const field of ['lava', 'lights', 'lamps', 'mood']) expect(result).not.toHaveProperty(field);
        expect(parse(full({ lava: [], lights: [], lamps: [] }))).toStrictEqual(full({ lava: [], lights: [], lamps: [] }));
    });

    it.each([
        ['an unknown root field beside the new ones', { lava: [], torches: [] }],
        ['lava that is not an array', { lava: {} }],
        ['lights that are not an array', { lights: null }],
        ['lamps that are not an array', { lamps: 'post' }],
        ['an unknown mood', { mood: 'gloomy' }],
        ['a mood that is not a string', { mood: 1 }],
        ['a null mood', { mood: null }],
    ])('rejects %s', (_name, extra) => expect(parse(full(extra))).toBeNull());

    it.each(ZONE_MOODS)('accepts the %s mood', mood => expect(parse(full({ mood }))?.mood).toBe(mood));

    it.each([
        { ...pool(), kind: 'still' }, { ...pool(), kind: 'unknown' }, { ...pool(), id: 'Bad Id' },
        { ...pool(), shoreFoam: true }, { ...pool(), opacity: 0.5 }, { ...pool(), extra: 1 },
        { ...pool(), glow: -0.01 }, { ...pool(), glow: 1.01 }, { ...pool(), glow: NaN }, { ...pool(), glow: '0.5' },
        { ...pool(), pulse: 0 }, { ...pool(), pulse: -1 }, { ...pool(), pulse: Infinity }, { ...pool(), pulse: '2' },
        { ...pool(), outline: rectangle(0, 0, 101) }, { ...pool(), holes: [rectangle(0, 0, 200, 200)] },
        { ...pool(), holes: null },
        { ...lavaFlow(), direction: { x: 0, y: 0 } }, { ...lavaFlow(), speed: 0 }, { ...lavaFlow(), pulse: 1 },
        { ...lavaFall(), height: 0 }, { ...lavaFall(), footBand: undefined }, { ...lavaFall(), spray: true },
        { ...lavaFall(), footBand: rectangle(60, 60, 10, 10) },
    ])('rejects a bad lava region atomically %#', region =>
        expect(parse(full({ water: [still()], lava: [{ ...pool(), id: 'good' }, region] }))).toBeNull());

    it('accepts glow at both ends of its range', () => {
        for (const glow of [0, 1]) expect(parse(full({ lava: [{ ...pool(), glow }] }))?.lava?.[0]).toMatchObject({ glow });
    });

    it('shares one id space between water and lava, and another between lights and lamps', () => {
        expect(parse(full({ water: [still()], lava: [{ ...pool(), id: 'pond' }] }))).toBeNull();
        expect(parse(full({ lights: [light()], lamps: [{ ...lamp(), id: 'torch' }] }))).toBeNull();
        expect(parse(full({ lights: [light(), light()] }))).toBeNull();
        expect(parse(full({ lamps: [lamp(), lamp()] }))).toBeNull();
        // A region and a light may share a name: they are different things.
        expect(parse(full({ lava: [{ ...pool(), id: 'torch' }], lights: [light()] }))).not.toBeNull();
    });

    it('counts lava toward the region and the total vertex limits with water', () => {
        const limits = BALANCE.zoneAmbience.limits;
        const water = Array.from({ length: limits.maxRegions - 1 }, (_, i) => ({ ...still(), id: `pond-${i}` }));
        expect(parse(full({ water, lava: [pool()] }))).not.toBeNull();
        expect(parse(full({ water, lava: [pool(), { ...pool(), id: 'magma-two' }] }))).toBeNull();
        expect(parse(full({ lava: Array.from({ length: limits.maxRegions + 1 }, (_, i) => ({ ...pool(), id: `magma-${i}` })) }))).toBeNull();
        const circle = Array.from({ length: limits.maxVerticesPerPolygon }, (_, i) => ({
            x: 50 + 40 * Math.cos(i * 2 * Math.PI / limits.maxVerticesPerPolygon),
            y: 50 + 40 * Math.sin(i * 2 * Math.PI / limits.maxVerticesPerPolygon),
        }));
        const rings = limits.maxTotalVertices / circle.length;
        const waterRings = Array.from({ length: rings - 1 }, (_, i) => ({ ...still(), id: `pond-${i}`, outline: circle }));
        expect(parse(full({ water: waterRings, lava: [{ ...pool(), outline: circle }] }))).not.toBeNull();
        expect(parse(full({ water: waterRings, lava: [{ ...pool(), outline: circle }, { ...pool(), id: 'overflow' }] }))).toBeNull();
    });

    it.each([
        { ...light(), x: -1 }, { ...light(), y: 101 }, { ...light(), x: NaN }, { ...light(), x: '20' },
        { ...light(), radius: 0 }, { ...light(), radius: Infinity },
        { ...light(), radius: BALANCE.zoneAmbience.limits.maxPaintingDimension + 1 },
        { ...light(), color: 'orange' }, { ...light(), color: '#fa3' }, { ...light(), color: '#ffaa33ff' }, { ...light(), color: 0xffaa33 },
        { ...light(), strength: 0 }, { ...light(), strength: 1.01 }, { ...light(), strength: NaN },
        { ...light(), flicker: 'strobe' }, { ...light(), flicker: undefined },
        { ...light(), id: '' }, { ...light(), id: '../torch' }, { ...light(), z: 1 }, { ...light(), sheet: 'Lantern_Stone.None' },
        (({ strength: _strength, ...rest }) => rest)(light()),
    ])('rejects a bad light atomically %#', bad => expect(parse(full({ lights: [{ ...light(), id: 'good' }, bad] }))).toBeNull());

    it('accepts lights on the painting edge, and every flicker', () => {
        expect(parse(full({ lights: [{ ...light(), x: 0, y: 0 }, { ...light(), id: 'corner', x: 100, y: 100 }] }))).not.toBeNull();
        for (const flicker of ['flame', 'steady', 'pulse']) expect(parse(full({ lights: [{ ...light(), flicker }] }))).not.toBeNull();
    });

    it.each([
        { ...lamp(), sheet: '' }, { ...lamp(), sheet: 'objects/Garden_Lantern_Post.None' }, { ...lamp(), sheet: '../x.None' },
        { ...lamp(), sheet: 'Garden Lantern.None' }, { ...lamp(), sheet: 'Garden_Lantern_Post.' }, { ...lamp(), sheet: 'Garden_Lantern_Post.None.png' },
        { ...lamp(), sheet: 7 }, { ...lamp(), x: 101 }, { ...lamp(), y: -1 },
        { ...lamp(), lightOffset: { x: 0, y: -81 } }, { ...lamp(), lightOffset: { x: 0 } }, { ...lamp(), lightOffset: { x: 0, y: -2, z: 1 } },
        { ...lamp(), radius: -4 }, { ...lamp(), color: '#ffe0a' }, { ...lamp(), strength: 1 }, { ...lamp(), flicker: 'flame' },
        (({ lightOffset: _offset, ...rest }) => rest)(lamp()),
    ])('rejects a bad lamp atomically %#', bad => expect(parse(full({ lamps: [{ ...lamp(), id: 'good' }, bad] }))).toBeNull());

    it('accepts an objects-manifest key with or without its suffix', () => {
        for (const sheet of ['Lantern_Stone.None', 'House_Hero_Torchic_V1.Night', 'Turn2_stump_table']) {
            expect(parse(full({ lamps: [{ ...lamp(), sheet }] }))?.lamps?.[0].sheet).toBe(sheet);
        }
    });

    it('bounds the number of lights and lamps', () => {
        const limits = BALANCE.zoneAmbience.limits;
        const lights = (n: number) => Array.from({ length: n }, (_, i) => ({ ...light(), id: `torch-${i}` }));
        const lamps = (n: number) => Array.from({ length: n }, (_, i) => ({ ...lamp(), id: `post-${i}` }));
        expect(parse(full({ lights: lights(limits.maxLights), lamps: lamps(limits.maxLamps) }))).not.toBeNull();
        expect(parse(full({ lights: lights(limits.maxLights + 1) }))).toBeNull();
        expect(parse(full({ lamps: lamps(limits.maxLamps + 1) }))).toBeNull();
    });

    it('reads quality as full when the caller supplies none', () => {
        expect(zoneAmbienceQuality({})).toBe('full');
        expect(zoneAmbienceQuality({ quality: () => 'light' })).toBe('light');
        expect(zoneAmbienceQuality({ quality: () => 'full' })).toBe('full');
    });
});

function canonical(value: unknown): string {
    return JSON.stringify(value, (_key, item: unknown) => item && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
}

describe('shipped zone ambience sidecars', () => {
    const files = readdirSync('public/zone-ambience').filter(name => name.endsWith('.json')).sort();

    it('ships the four friend areas and eight boss arenas this contract was widened over', () => {
        expect(files).toEqual(expect.arrayContaining([
            'peanut-swamp.json', 'rub-a-dub-river.json', 'turtleshell-pond.json', 'waterfall-lake.json',
            'magma-cavern.json', 'mt-blaze.json', 'mt-faraway.json', 'mt-steel.json', 'mt-thunder.json',
            'northern-range.json', 'sky-tower.json', 'stormy-sea.json',
        ]));
    });

    it('ships the beach and isle friend areas, each with lamps and a mood (parent #4613)', () => {
        const coast = ['enclosed-island', 'final-island', 'ice-floe-beach', 'legendary-island', 'shallow-beach', 'southern-island'];
        expect(files).toEqual(expect.arrayContaining(coast.map(slug => `${slug}.json`)));
        for (const slug of coast) {
            const spec = JSON.parse(readFileSync(`public/zone-ambience/${slug}.json`, 'utf8')) as { lamps?: unknown[]; mood?: string };
            expect(spec.lamps?.length, slug).toBeGreaterThan(0);
            expect(spec.mood, slug).toBe(slug === 'ice-floe-beach' ? 'alpine' : 'coastal');
        }
    });

    it.each(files)('%s still parses to exactly what it says', name => {
        const text = readFileSync(`public/zone-ambience/${name}`, 'utf8');
        const input = JSON.parse(text) as { slug: string; painting: { width: number; height: number } };
        const parsed = parseZoneAmbienceSpec(input, input.slug, input.painting);
        expect(parsed).toStrictEqual(input);
        expect(`${name}`).toBe(`${input.slug}.json`);
        // Serialized key-sorted, the parse and the file are the same bytes: nothing added, dropped or retyped.
        expect(canonical(parsed)).toBe(canonical(JSON.parse(text)));
    });
});
