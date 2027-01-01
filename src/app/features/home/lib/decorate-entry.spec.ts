import { describe, expect, it } from 'vitest';

import { DECORATE_BLOCK_KEYS, decorateEntry, houseDoor, sameHouseDoor, type HouseDoorFacts } from './decorate-entry';

const own: HouseDoorFacts = { visiting: false, furnishes: true, hasRooms: true };

describe('houseDoor: what the camp publishes', () => {
    it.each([
        { name: 'my own camp', facts: own, door: { place: 'yard', access: 'open' } },
        // Tier 0: a tent has no yard yet (`roomsForTier`), so the entry is there and says so.
        { name: 'outside my tent', facts: { ...own, hasRooms: false }, door: { place: 'yard', access: 'tent' } },
        // MP-1: somebody else's base has no entry at all.
        { name: 'a visited camp', facts: { ...own, visiting: true }, door: null },
        { name: 'a dev map preview', facts: { ...own, preview: true }, door: null },
        { name: 'a build without the yard\'s pieces', facts: { ...own, furnishes: false }, door: null },
    ])('$name', ({ facts, door }) => expect(houseDoor(facts)).toEqual(door));
});

describe('decorateEntry: what the button and the key do right now', () => {
    it('opens on the camp, says why outside a tent, and is hidden with no door and in the plain room', () => {
        expect(decorateEntry({ place: 'yard', access: 'open' })).toEqual({ kind: 'walk-in' });
        expect(decorateEntry({ place: 'yard', access: 'tent' })).toEqual({ kind: 'blocked', block: 'tent' });
        expect(decorateEntry(null)).toEqual({ kind: 'hidden' });
        expect(decorateEntry({ place: 'room', access: 'open' })).toEqual({ kind: 'hidden' });
    });

    it('every block has a line', () => {
        expect(DECORATE_BLOCK_KEYS).toEqual({ tent: 'story.home.editor.no-room' });
    });

    it('sameHouseDoor compares by value', () => {
        expect(sameHouseDoor(null, null)).toBe(true);
        expect(sameHouseDoor({ place: 'room', access: 'open' }, { place: 'room', access: 'open' })).toBe(true);
        expect(sameHouseDoor({ place: 'room', access: 'open' }, { place: 'yard', access: 'open' })).toBe(false);
        expect(sameHouseDoor({ place: 'room', access: 'open' }, null)).toBe(false);
    });
});
