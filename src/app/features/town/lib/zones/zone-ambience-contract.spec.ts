import { BALANCE } from '../../../../shared/config/balance.config';
import { orderZoneWaterRegions, parseZoneAmbienceSpec } from './zone-ambience-contract';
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
