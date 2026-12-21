import { describe, expect, it } from 'vitest';
import { PartyExclusiveSets, exclusiveSetFor, exclusiveSetKey } from './party-exclusive-set';

/**
 * The party's exclusive sets (doc 88 §3 Co-op, §9 Q2; doc 91 §6, EX-1e):
 * every player's non-egg items in one union, copies across players one
 * item, and an egg item read only from its owner's set.
 */
describe('exclusiveSetFor', () => {
    it('adds every other player\'s non-egg items to the player\'s own set, each item once, sorted', () => {
        const own = [{ item: 'grass_silk' }];
        const guest = [{ item: 'white_silk' }, { item: 'grass_silk' }];
        const third = [{ item: 'fire_silk' }];
        expect(exclusiveSetFor(own, [guest, third])).toEqual([
            { item: 'fire_silk' },
            { item: 'grass_silk' },
            { item: 'white_silk' },
        ]);
        expect(exclusiveSetFor([], [])).toEqual([]);
    });

    it('keeps the player\'s own egg entries and never another player\'s', () => {
        const own = [{ item: 'yellow_jewel', rosterId: 'elekid-1' }];
        // The guest's Elekid has the SAME roster id in the guest's save.
        const guest = [{ item: 'thundershard', rosterId: 'elekid-1' }, { item: 'white_silk' }];
        expect(exclusiveSetFor(own, [guest])).toEqual([
            { item: 'white_silk' },
            { item: 'yellow_jewel', rosterId: 'elekid-1' },
        ]);
    });

    it('puts a peer\'s egg item sent without a roster id in as a bare name, which no egg test matches', () => {
        // `eggItemHelps` asks for the member's roster id, so a bare name helps
        // nobody (the hook's side is `exclusive-bag-hook.spec.ts`).
        expect(exclusiveSetFor([], [[{ item: 'yellow_jewel' }]])).toEqual([{ item: 'yellow_jewel' }]);
    });
});

describe('PartyExclusiveSets', () => {
    it('keeps each peer\'s last set, one snapshot object until something changes', () => {
        const sets = new PartyExclusiveSets();
        const empty = sets.snapshot();
        expect(empty.size).toBe(0);
        expect(sets.receive('a', { set: [{ item: 'grass_silk' }], leader: 'ra' })).toBe(true);
        const first = sets.snapshot();
        expect(first).not.toBe(empty);
        expect(first.get('a')).toEqual({ set: [{ item: 'grass_silk' }], leader: 'ra' });
        // The same set again changes nothing, and the snapshot stays the same object.
        expect(sets.receive('a', { set: [{ item: 'grass_silk' }], leader: 'ra' })).toBe(false);
        expect(sets.snapshot()).toBe(first);
        // A new set, or a new leader, replaces the last.
        expect(sets.receive('a', { set: [{ item: 'grass_silk' }], leader: 'rb' })).toBe(true);
        expect(sets.receive('a', { set: [{ item: 'white_silk' }], leader: 'rb' })).toBe(true);
        expect(sets.snapshot().get('a')?.set).toEqual([{ item: 'white_silk' }]);
    });

    it('drops a peer on leave, keeps an empty set as none, and clears for a new room', () => {
        const sets = new PartyExclusiveSets();
        sets.receive('a', { set: [{ item: 'grass_silk' }], leader: null });
        sets.receive('b', { set: [{ item: 'white_silk' }], leader: null });
        expect(sets.drop('a')).toBe(true);
        expect(sets.drop('a')).toBe(false);
        expect([...sets.snapshot().keys()]).toEqual(['b']);
        // An empty set reads as no set, as an older peer's silence does.
        expect(sets.receive('b', { set: [], leader: null })).toBe(true);
        expect(sets.snapshot().size).toBe(0);
        expect(sets.receive('c', { set: [], leader: null })).toBe(false);
        sets.receive('d', { set: [{ item: 'fire_silk' }], leader: null });
        sets.clear();
        expect(sets.snapshot().size).toBe(0);
    });

    it('keys a set so an egg entry and a name differ', () => {
        expect(exclusiveSetKey([{ item: 'yellow_jewel' }])).not.toBe(
            exclusiveSetKey([{ item: 'yellow_jewel', rosterId: 'e' }]),
        );
        expect(exclusiveSetKey([])).toBe('');
    });
});
