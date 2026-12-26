import { GRAPHICS } from '../../../../shared/config/graphics.config';
import type { GraphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { FISHING_3D } from '../../config/fishing-3d.config';
import { PIER_PLACES, isPlaceDrawn, pierDrawnCount, pierSpot, placeAnglers, type PierStander } from './pier-places';

/** Who stands where on the shared pier (doc 108 §3), and how many each preset draws (§8). */

const NO_CASTS: ReadonlySet<number> = new Set();
const newcomer = (arrival: number, party = false): PierStander => ({ arrival, party, place: null });
const crowd = (count: number): PierStander[] => Array.from({ length: count }, (_, i) => newcomer(i));
const indexes = (anglers: readonly PierStander[]) => Object.fromEntries(anglers.map(a => [a.arrival, a.place?.index ?? null]));

describe('the places', () => {
    it('are twelve on the arms, six a side, then 37 on the shore, nearest first and alternating sides', () => {
        expect(PIER_PLACES.map(place => place.index)).toEqual([...Array(49).keys()]);
        const arms = PIER_PLACES.filter(place => place.on === 'arm');
        expect(arms).toEqual(PIER_PLACES.slice(0, 12));
        expect(arms.filter(place => place.side === 1)).toHaveLength(6);
        expect(PIER_PLACES.slice(0, 4).map(({ side, step }) => [side, step])).toEqual([[1, 0], [-1, 0], [1, 1], [-1, 1]]);
        expect(PIER_PLACES.slice(12, 14).map(({ on, side, step }) => [on, side, step])).toEqual([['shore', 1, 0], ['shore', -1, 0]]);
    });

    it('stand apart, further out with every step, and the arms\' six fit on a jetty turned sideways', () => {
        const spots = PIER_PLACES.map(pierSpot);
        expect(new Set(spots.map(spot => `${spot.on} ${spot.x}`)).size).toBe(49);
        const { w, d } = FISHING_3D.contact.deckShade.deck;
        const arms = spots.filter(spot => spot.on === 'arm').map(spot => Math.abs(spot.x));
        expect(Math.max(...arms)).toBeLessThan(w / 2 + d);
        for (const side of [1, -1]) {
            const right = PIER_PLACES.filter(place => place.on === 'shore' && place.side === side).map(place => pierSpot(place).x * side);
            expect(right).toEqual([...right].sort((a, b) => a - b));
            expect(right[0]).toBeGreaterThan(FISHING_3D.dressing.jettyFootClearance);
        }
    });
});

describe('placeAnglers', () => {
    it.each([0, 1, 3, 12, 13, 49])('places %i others in the order they came, the arms first', count => {
        const placed = placeAnglers(crowd(count), NO_CASTS);
        expect(placed.map(a => a.place?.index)).toEqual([...Array(count).keys()]);
        expect(placed.filter(a => a.place?.on === 'arm')).toHaveLength(Math.min(count, 12));
    });

    it('stands the first two right beside you, one on each side', () => {
        const placed = placeAnglers(crowd(2), NO_CASTS);
        expect(placed.map(a => a.place && pierSpot(a.place).x)).toEqual([FISHING_3D.pier.arm.first, -FISHING_3D.pier.arm.first]);
    });

    it('gives the arms to the party first, however late they came', () => {
        const placed = placeAnglers([...crowd(13), newcomer(13, true)], NO_CASTS);
        expect(indexes(placed)[13]).toBe(0);
        expect(indexes(placed)[0]).toBe(1);
        expect(placed.filter(a => a.place?.on === 'shore').map(a => a.arrival)).toEqual([11, 12]);
    });

    it('keeps every place when others leave and join, and returns whoever did not move as the same object', () => {
        const before = placeAnglers(crowd(14), NO_CASTS);
        const stay = before.filter(a => a.arrival !== 3 && a.arrival !== 12);
        const after = placeAnglers([...stay, newcomer(14)], NO_CASTS);
        for (const angler of stay) expect(after).toContain(angler);
        // The free arm place is 13's, who waits on the shore; the new one takes the shore's nearest.
        expect(indexes(after)[14]).toBe(12);
    });

    it('moves the first on the shore to the free arm place at their next cast, and nobody else', () => {
        const before = placeAnglers(crowd(15), NO_CASTS).filter(a => a.arrival !== 5);
        // The second on the shore casts: the place is not theirs.
        expect(placeAnglers(before, new Set([13]))).toEqual(before);
        const after = placeAnglers(before, new Set([12, 13, 14]));
        expect(indexes(after)[12]).toBe(5);
        expect(after.filter((a, i) => a !== before[i]).map(a => a.arrival)).toEqual([12]);
        // Nothing is free now, so the next cast moves nobody.
        expect(placeAnglers(after, new Set([13]))).toEqual(after);
    });

    it('lets as many cast onto the arms as there are free places, the party before the others', () => {
        const all = placeAnglers(crowd(16), NO_CASTS).map(a => (a.arrival === 15 ? { ...a, party: true } : a));
        const before = all.filter(a => a.arrival !== 0 && a.arrival !== 7);
        const after = placeAnglers(before, new Set([12, 13, 14, 15]));
        expect(indexes(after)).toMatchObject({ 15: 0, 12: 7, 13: 13, 14: 14 });
    });

    it('gives a newcomer an arm place nobody ahead is waiting for: any with the shore empty, a party-mate before a waiting stranger', () => {
        const alone = placeAnglers(crowd(12), NO_CASTS).filter(a => a.arrival !== 4);
        expect(indexes(placeAnglers([...alone, newcomer(12)], NO_CASTS))[12]).toBe(4);
        const waiting = placeAnglers(crowd(13), NO_CASTS).filter(a => a.arrival !== 4);
        expect(indexes(placeAnglers([...waiting, newcomer(13)], NO_CASTS))[13]).toBe(13);
        expect(indexes(placeAnglers([...waiting, newcomer(13, true)], NO_CASTS))[13]).toBe(4);
    });

    it('holds no place for those past the 49th, until one frees', () => {
        const placed = placeAnglers(crowd(51), NO_CASTS);
        expect(placed.filter(a => !a.place).map(a => a.arrival)).toEqual([49, 50]);
        const after = placeAnglers(placed.filter(a => a.arrival !== 20), NO_CASTS);
        expect(indexes(after)).toMatchObject({ 49: 20, 50: null });
    });
});

describe('how many are drawn', () => {
    const presets = Object.keys(GRAPHICS.presets) as GraphicsPreset[];

    it('is the arms at Low and software, 24 at Medium, everyone at High and Ultra', () => {
        const counts = Object.fromEntries(presets.map(preset => [preset, pierDrawnCount(GRAPHICS.presets[preset], preset)]));
        expect(counts).toEqual({ software: 12, low: 12, medium: 24, high: 49, ultra: 49 });
    });

    it('reads a Custom row as the preset it resembles: every preset\'s own row gives its own count', () => {
        for (const preset of presets) {
            const row = GRAPHICS.presets[preset];
            expect(pierDrawnCount(row, null)).toBe(pierDrawnCount(row, preset));
        }
        expect(pierDrawnCount({ ...GRAPHICS.presets.high, renderScale: 0.95 }, null)).toBe(12);
        expect(pierDrawnCount({ ...GRAPHICS.presets.high, textureSize: 512 }, null)).toBe(24);
    });

    it('goes by place, nearest first, and never draws somebody with none', () => {
        expect(PIER_PLACES.filter(place => isPlaceDrawn(place, 12)).every(place => place.on === 'arm')).toBe(true);
        expect(isPlaceDrawn(PIER_PLACES[11], 12)).toBe(true);
        expect(isPlaceDrawn(PIER_PLACES[12], 12)).toBe(false);
        expect(isPlaceDrawn(null, 49)).toBe(false);
    });
});
