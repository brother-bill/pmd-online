import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { FISHING_3D as F } from '../config/fishing-3d.config';
import type { AnglerPhase } from '../lib/pier/lake-phase';
import { PIER_PLACES } from '../lib/pier/pier-places';
import { lakeArmsLayout, lakeArmsRect, lakeFootprint, landHeight } from './lake-layout';
import { anglerBobber, anglerCasting, anglerFirstSeen, anglerLineAt, anglerOnPhase, anglerSag, pierBobberRest, pierFeet, type AnglerLine } from './lake-pier';
import { shoreZ } from './lakeside-shaders';

/** Another angler's line, phase by phase (doc 108 §4), and where each of them casts to. */

const R = F.reel;
const TIP = { x: 1.8, y: 2, z: -3.6 };
const REST = [1.8, -8] as const;
const SURFACE = 0.1;
const HANGING = { x: TIP.x, y: TIP.y - R.bobberHang, z: TIP.z };
const FLOATING = { x: REST[0], y: SURFACE, z: REST[1] };

const bobber = (line: AnglerLine, now: number, reduced = false) => anglerBobber(line, TIP, REST, SURFACE, now, reduced);

/** A line walked through `phases`, one every second from 1,000 ms, from an angler first seen at rest. */
function walk(phases: readonly AnglerPhase[], reduced = false): AnglerLine {
    return phases.reduce((line, phase, i) => anglerOnPhase(line, phase, 1000 * (i + 1), reduced), anglerFirstSeen('rest'));
}

describe('where the others cast to', () => {
    it('is one place each, in the water, off the decks, off what floats there and clear of your own bobber', () => {
        const [x0, z0, x1, z1] = lakeArmsRect();
        const afloat = lakeArmsLayout()
            .filter(piece => piece.slot !== 'lake_jetty')
            .map(piece => lakeFootprint(piece.slot, piece.x, piece.y, piece.z, piece.modelScale));
        const rests = PIER_PLACES.map(place => ({ place, at: pierBobberRest(place) }));
        for (const { place, at: [x, z] } of rests) {
            const where = `place ${place.index} at ${x.toFixed(2)}, ${z.toFixed(2)}`;
            expect(shoreZ(x) - z, where).toBeGreaterThan(1);
            const offDeck = Math.max(x0 - x, x - x1, z0 - z, z - z1);
            expect(offDeck, where).toBeGreaterThan(0.45);
            expect(Math.hypot(x - R.bobberRest[0], z - R.bobberRest[1]), where).toBeGreaterThan(0.9);
            for (const piece of afloat) expect(Math.hypot(x - piece.x, z - piece.z) - piece.r, `${where}, a pad`).toBeGreaterThan(0.12);
            for (const other of rests) {
                if (other.place !== place) expect(Math.hypot(x - other.at[0], z - other.at[1]), `${where} by ${other.place.index}`).toBeGreaterThan(0.6);
            }
            // Straight out from where they stand: nobody's line crosses a neighbor.
            expect(Math.abs(x - pierFeet(place).x), where).toBeLessThan(1);
        }
    });

    it('stands the arms on the deck and the shore on the land', () => {
        for (const place of PIER_PLACES) {
            const feet = pierFeet(place);
            expect(feet.y).toBe(place.on === 'arm' ? F.leaderAnchor[1] : landHeight(feet.x, feet.z));
            expect(feet.y).toBeGreaterThan(0);
        }
    });
});

describe('an angler’s line, by phase', () => {
    it('hangs from the rod at rest', () => {
        expect(bobber(anglerFirstSeen('rest'), 0)).toEqual(HANGING);
    });

    it('flies out on the cast, then floats on the swell', () => {
        const line = walk(['line-out']);
        expect(bobber(line, 1000)).toEqual(TIP);
        const mid = bobber(line, 1000 + R.castMs / 2);
        expect(mid.y).toBeGreaterThan(TIP.y);
        expect(mid.z).toBeCloseTo((TIP.z + REST[1]) / 2, 6);
        expect(anglerCasting(line, 1000 + R.castMs - 1, false)).toBe(true);
        expect(anglerCasting(line, 1000 + R.castMs, false)).toBe(false);
        expect(bobber(line, 1000 + R.castMs)).toEqual(FLOATING);
        expect(bobber(line, 60_000)).toEqual(FLOATING);
        expect(anglerSag(line, TIP, REST, 60_000)).toBeGreaterThan(0);
    });

    it('is pulled under by a bite, and tight on the reel', () => {
        const under = { ...FLOATING, y: SURFACE - R.biteDepth };
        const bite = walk(['line-out', 'bite']);
        expect(bobber(bite, 2000)).toEqual(under);
        const reel = walk(['line-out', 'bite', 'reeling']);
        expect(bobber(reel, 3000)).toEqual(under);
        // The same at any moment: nothing shakes.
        expect(bobber(reel, 9999)).toEqual(under);
        expect(anglerSag(reel, TIP, REST, 3000)).toBe(0);
    });

    it.each(['landed', 'missed', 'rest'] as const)('comes back to the rod when it ends as %s', phase => {
        const line = walk(['line-out', 'bite', 'reeling', phase]);
        const half = bobber(line, 4000 + BALANCE.fish3dReelInMs / 4);
        expect(half.z).toBeGreaterThan(REST[1]);
        expect(half.z).toBeLessThan(TIP.z);
        const after = 4000 + BALANCE.fish3dReelInMs;
        const home = anglerLineAt(line, after, false);
        expect(home.tackle.pose).toBe('stowed');
        expect(bobber(home, after)).toEqual(HANGING);
    });

    it('a rest heard while the line is still coming in does not cut it short', () => {
        const line = walk(['line-out', 'missed']);
        const rested = anglerOnPhase(line, 'rest', 2100, false);
        expect(bobber(rested, 2200).z).toBeLessThan(TIP.z);
        expect(rested.tackle).toEqual(line.tackle);
    });

    it('plays nothing that happened before they were first seen', () => {
        expect(anglerCasting(anglerFirstSeen('line-out'), 0, false)).toBe(false);
        expect(bobber(anglerFirstSeen('line-out'), 0)).toEqual(FLOATING);
        expect(bobber(anglerFirstSeen('landed'), 0)).toEqual(HANGING);
    });

    it('under reduced motion is simply on the water, and simply back', () => {
        const out = walk(['line-out'], true);
        expect(bobber(out, 1000, true)).toEqual(FLOATING);
        const back = walk(['line-out', 'bite', 'missed'], true);
        expect(bobber(back, 3000, true)).toEqual(HANGING);
        // Turned on with the bobber in the air, it lands at once.
        expect(bobber(walk(['line-out']), 1100, true)).toEqual(FLOATING);
    });
});
