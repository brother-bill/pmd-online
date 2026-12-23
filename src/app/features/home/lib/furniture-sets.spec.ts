import { afterEach, describe, expect, it } from 'vitest';
import { FURNITURE_SETS, getFurnitureSet } from '../config/furniture-sets.config';
import { convertFurniture, usePacks } from '../../../shared/config/pack-assets';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { compareBySet, furnitureSetOf, furnitureSetsIn, furnitureSetsOffered, setEffects } from './furniture-sets';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';

/**
 * A room's furniture sets, derived from its placements (doc 58 §4.2.1).
 */

let counter = 0;
function piece(furnitureId: string): PlacedItem {
    const n = ++counter;
    return {
        instanceId: `${furnitureId}-${n}`,
        furnitureId,
        x: n % 6,
        y: Math.floor(n / 6) % 5,
        rot: 0,
        layer: getFurnitureDef(furnitureId)!.layer,
    };
}

function room(furnitureIds: readonly string[]): RoomLayout {
    return { id: 'main', w: 6, h: 5, placed: furnitureIds.map(piece) };
}

const cottage = getFurnitureSet('cottage')!;

function progressOf(r: RoomLayout, id: string) {
    return furnitureSetsIn(r).find(progress => progress.set.id === id)!;
}

describe('furnitureSetsIn (doc 58 §4.2.1)', () => {
    it('lists every set, in table order, even with nothing placed', () => {
        for (const r of [undefined, room([])]) {
            const progress = furnitureSetsIn(r);
            expect(progress.map(p => p.set.id)).toEqual(FURNITURE_SETS.map(set => set.id));
            for (const p of progress) {
                expect(p.placed).toEqual([]);
                expect(p.missing).toEqual(p.set.members);
                expect(p.complete).toBe(false);
            }
        }
    });

    it('completes a set at exactly minPieces distinct members', () => {
        const below = cottage.members.slice(0, cottage.minPieces - 1);
        const at = cottage.members.slice(0, cottage.minPieces);
        expect(progressOf(room(below), 'cottage').complete).toBe(false);
        expect(progressOf(room(at), 'cottage').complete).toBe(true);
        expect(progressOf(room(cottage.members), 'cottage').complete).toBe(true);
    });

    it('counts a member once however many copies are placed', () => {
        const [first, second] = cottage.members;
        const copies = Array.from({ length: cottage.minPieces + 2 }, () => first);
        const progress = progressOf(room([...copies, second]), 'cottage');
        expect(progress.placed).toEqual([first, second]);
        expect(progress.complete).toBe(false);
    });

    it('reports placed and missing in the set’s own order, whatever order the room sent', () => {
        const progress = progressOf(room([cottage.members[3], 'chest', cottage.members[0]]), 'cottage');
        expect(progress.placed).toEqual([cottage.members[0], cottage.members[3]]);
        expect(progress.missing).toEqual(cottage.members.filter((_, i) => i !== 0 && i !== 3));
    });

    it('ignores pieces in no set', () => {
        for (const p of furnitureSetsIn(room(['chest', 'crate', 'bed', 'barrel']))) expect(p.placed).toEqual([]);
    });
});

describe('setEffects', () => {
    it('returns only completed sets’ effects, in table order', () => {
        const winter = getFurnitureSet('winter')!;
        const music = getFurnitureSet('music')!;
        const ids = [
            ...winter.members.slice(0, winter.minPieces),
            ...cottage.members.slice(0, cottage.minPieces),
            // One short: progress, but no effect.
            ...music.members.slice(0, music.minPieces - 1),
        ];
        expect(setEffects(room(ids))).toEqual([cottage.effects, winter.effects]);
        expect(setEffects(undefined)).toEqual([]);
    });
});

describe('furnitureSetOf (#4820 part 5)', () => {
    it('answers every member with its own set, read off the table', () => {
        for (const set of FURNITURE_SETS) {
            for (const id of set.members) expect(furnitureSetOf(id), `${set.id}: ${id}`).toBe(set);
        }
    });

    it('answers a piece in no set, and an unknown id, with undefined', () => {
        expect(getFurnitureDef('chair_wood')).toBeDefined();
        expect(furnitureSetOf('chair_wood')).toBeUndefined();
        expect(furnitureSetOf('not-a-piece')).toBeUndefined();
    });
});

describe('once the old furniture is converted', () => {
    afterEach(() => { usePacks(false); convertFurniture(false); });

    it('no old set is listed or finished: the furnished rooms are the sets then', () => {
        const full = { placed: cottage.members.map(piece) } as unknown as RoomLayout;
        expect(setEffects(full)).toHaveLength(1);
        usePacks();
        convertFurniture();
        expect(furnitureSetsOffered()).toEqual([]);
        expect(furnitureSetsIn(full)).toEqual([]);
        expect(setEffects(full)).toEqual([]);
    });
});

describe('compareBySet (#4820 part 5)', () => {
    it('orders pieces by the table, with a piece in no set after every set', () => {
        const firstOfEach = FURNITURE_SETS.map(set => set.members[set.members.length - 1]);
        const shuffled = ['chair_wood', ...[...firstOfEach].reverse()];
        expect([...shuffled].sort(compareBySet)).toEqual([...firstOfEach, 'chair_wood']);
    });

    it('calls two pieces of one set, or two in none, a tie for the caller to break', () => {
        expect(compareBySet(cottage.members[0], cottage.members[1])).toBe(0);
        expect(compareBySet('chair_wood', 'not-a-piece')).toBe(0);
    });
});
