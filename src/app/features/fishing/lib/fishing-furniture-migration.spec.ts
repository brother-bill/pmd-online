import { FISHING_JUNK, FISHING_PRIZES } from '../../../shared/config/fishing/fishing.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { emptyFishingRecord, fishingPrizeGrantId, furnitureOwed } from '../../../shared/lib/fishing-records/fishing-records';
import type { PmdFishingRecord } from '../../../shared/types/records/fishing';

/**
 * The backfill for saves made while the pond sold objects and handed over
 * nothing (doc 27 §7.3 × doc 31).
 *
 * The fixture below is a REAL shape of that save: a player who bought the
 * 100-ticket aquarium and a rod skin, hauled up two junk pieces, and owns a
 * pond emote. Before the fix all five were the same thing — a string in
 * `prizesOwned` — and only the emote actually did anything. After it, the two
 * furniture kinds resolve to pieces the home editor can place, and the
 * cosmetics are still cosmetics.
 */
const LEGACY_OWNER: PmdFishingRecord = {
    ...emptyFishingRecord(),
    totalCatches: 41,
    rod: 'good',
    tickets: 12,
    prizesOwned: [
        'aquarium',
        'skin-reed',
        'furniture-lily-lamp',
        'furniture-pebble-table',
        'emote-emoji-fish',
    ],
};

describe('an existing owner gets the piece they were sold (fishing furniture backfill)', () => {
    it('owes exactly the furniture in the record — cosmetics are left alone', () => {
        const owed = furnitureOwed(LEGACY_OWNER);
        expect(owed.map(row => row.prizeId).sort()).toEqual([
            'aquarium',
            'furniture-lily-lamp',
            'furniture-pebble-table',
        ]);
    });

    it('every owed piece is a registry row the editor can place', () => {
        for (const row of furnitureOwed(LEGACY_OWNER)) {
            expect(getFurnitureDef(row.furnitureId), row.furnitureId).toBeDefined();
        }
    });

    it('owes nothing for a record that never bought anything', () => {
        expect(furnitureOwed(emptyFishingRecord())).toEqual([]);
        expect(furnitureOwed({ ...emptyFishingRecord(), prizesOwned: [] })).toEqual([]);
    });

    it('ignores ids this build does not know rather than guessing', () => {
        // A prize removed in a later build, or a save written by a newer one.
        // The record keeps the id (nothing is dropped); it simply owes no
        // object here.
        const stranger: PmdFishingRecord = {
            ...emptyFishingRecord(),
            prizesOwned: ['furniture-from-the-future', 'aquarium'],
        };
        expect(furnitureOwed(stranger).map(row => row.prizeId)).toEqual(['aquarium']);
    });

    it('is idempotent by construction: one grant id per prize, spelled once', () => {
        // The backfill runs on every pond visit, so "run twice, own two
        // aquariums" is the failure mode that matters. The bound is the
        // deterministic grant id — `ItemGrantService` settles it once — so
        // what this pins is that the id is stable and unique per prize.
        const first = furnitureOwed(LEGACY_OWNER).map(row => fishingPrizeGrantId(row.prizeId));
        const second = furnitureOwed(LEGACY_OWNER).map(row => fishingPrizeGrantId(row.prizeId));
        expect(second).toEqual(first);
        expect(new Set(first).size).toBe(first.length);
        expect(first).toContain('fishing:prize:aquarium');
    });

    it('covers every furniture row the pond can award today', () => {
        // Own literally everything, and the backfill hands over one piece per
        // awardable row — the guard against a new prize being added to the
        // wall and quietly missing the migration.
        const everything: PmdFishingRecord = {
            ...emptyFishingRecord(),
            prizesOwned: [
                ...FISHING_PRIZES.map(prize => prize.id),
                ...FISHING_JUNK.map(junk => junk.id),
            ],
        };
        const expected = [
            ...FISHING_PRIZES.filter(prize => prize.kind === 'furniture'),
            ...FISHING_JUNK.filter(junk => junk.kind === 'furniture'),
        ].length;
        expect(furnitureOwed(everything)).toHaveLength(expected);
    });
});
