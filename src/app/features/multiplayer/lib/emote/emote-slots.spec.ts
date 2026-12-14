import {
    EMOTE_SLOT_COUNT,
    assignSlot,
    defaultSlots,
    deriveOwnedEmotes,
    emptySlots,
    normaliseSlots,
    parseSlots,
    serialiseSlots,
} from './emote-slots';
import { emotePrizeId, starterEmoteIds } from '../../../../shared/config/emotes/emote-registry';

/**
 * The wheel's slot model and the ownership union (doc 23 §11.2/§11.4).
 *
 * The union is the interesting half: it is DERIVED from records already on
 * disk rather than granted at an award site, and the two properties that
 * buys — idempotence and reload-safety — are what these assertions pin.
 */

const OWNED = (...ids: string[]) => new Set([...starterEmoteIds(), ...ids]);

describe('emote slots (doc 23 §11.2)', () => {
    it('is always exactly the BALANCE slot count', () => {
        expect(emptySlots()).toHaveLength(EMOTE_SLOT_COUNT);
        expect(defaultSlots(OWNED())).toHaveLength(EMOTE_SLOT_COUNT);
        expect(normaliseSlots([], OWNED())).toHaveLength(EMOTE_SLOT_COUNT);
        // Over-long stored lists are truncated, not honoured.
        expect(normaliseSlots(Array(40).fill('emoji.happy'), OWNED())).toHaveLength(
            EMOTE_SLOT_COUNT,
        );
    });

    it('fills a fresh wheel with the free starters, so the first press shows something', () => {
        const slots = defaultSlots(OWNED());
        const filled = slots.filter(Boolean);
        expect(filled).toHaveLength(starterEmoteIds().length);
        // Starters come first — the two free spokes are at the end, where
        // they read as "room for more" rather than as holes in the middle.
        expect(slots.slice(0, filled.length).every(Boolean)).toBe(true);
        expect(slots[EMOTE_SLOT_COUNT - 1]).toBeNull();
    });

    it('refuses an emote the player does not own', () => {
        const owned = OWNED();
        const slots = emptySlots();
        // 'anim.dance' is the brown belt's — not owned by a fresh save.
        expect(assignSlot(slots, 0, 'anim.dance', owned)).toBe(slots);
        // ...and one this build has never heard of.
        expect(assignSlot(slots, 0, 'anim.moonwalk', owned)).toBe(slots);
    });

    it('refuses an out-of-range slot', () => {
        const owned = OWNED();
        const slots = emptySlots();
        expect(assignSlot(slots, -1, 'emoji.happy', owned)).toBe(slots);
        expect(assignSlot(slots, EMOTE_SLOT_COUNT, 'emoji.happy', owned)).toBe(slots);
    });

    it('MOVES an emote already on the wheel rather than cloning it', () => {
        const owned = OWNED();
        let slots = emptySlots();
        slots = assignSlot(slots, 2, 'emoji.happy', owned);
        slots = assignSlot(slots, 5, 'emoji.happy', owned);
        expect(slots[2]).toBeNull();
        expect(slots[5]).toBe('emoji.happy');
        expect(slots.filter(id => id === 'emoji.happy')).toHaveLength(1);
    });

    it('clears a slot with null', () => {
        const owned = OWNED();
        let slots = assignSlot(emptySlots(), 3, 'emoji.note', owned);
        expect(slots[3]).toBe('emoji.note');
        slots = assignSlot(slots, 3, null, owned);
        expect(slots[3]).toBeNull();
    });

    it('round-trips through the stored string, keeping empty slots in place', () => {
        const owned = OWNED();
        let slots = assignSlot(emptySlots(), 0, 'emoji.heart', owned);
        slots = assignSlot(slots, 7, 'emoji.note', owned);
        const stored = serialiseSlots(slots);
        // Slot 7 must still be slot 7 after a reload, not slot 1.
        expect(parseSlots(stored, owned)).toEqual(slots);
        expect(parseSlots(stored, owned)[7]).toBe('emoji.note');
    });

    it('reads a stale or hand-edited stored wheel as empty slots', () => {
        const owned = OWNED();
        // An emote a later build removed, and one that is simply not owned.
        const stored = ['anim.moonwalk', 'anim.dance', 'emoji.heart'].join(',');
        const slots = parseSlots(stored, owned);
        expect(slots[0]).toBeNull();
        expect(slots[1]).toBeNull();
        expect(slots[2]).toBe('emoji.heart');
    });

    it('drops a duplicate in a stored wheel rather than wasting two spokes on it', () => {
        const owned = OWNED();
        const slots = normaliseSlots(['emoji.happy', 'emoji.happy'], owned);
        expect(slots[0]).toBe('emoji.happy');
        expect(slots[1]).toBeNull();
    });

    it('falls back to the default wheel for a missing or malformed store', () => {
        const owned = OWNED();
        expect(parseSlots(undefined, owned)).toEqual(defaultSlots(owned));
        expect(parseSlots('', owned)).toEqual(defaultSlots(owned));
        expect(parseSlots(42, owned)).toEqual(defaultSlots(owned));
    });
});

describe('deriveOwnedEmotes (doc 23 §11.4)', () => {
    const NOTHING = { purchased: [], belts: [], fishingPrizes: [], ledgerSpecies: [] };

    it('gives a brand-new save exactly the starters, with no record at all', () => {
        expect([...deriveOwnedEmotes(NOTHING)].sort()).toEqual([...starterEmoteIds()].sort());
    });

    it('unions every ladder that is already on disk', () => {
        const owned = deriveOwnedEmotes({
            purchased: ['emoji.star'],
            belts: ['white', 'yellow'],
            fishingPrizes: [emotePrizeId('emoji.fish'), 'skin-reed'],
            ledgerSpecies: ['daisy'],
        });
        expect(owned.has('emoji.star')).toBe(true); // bought at Wares
        expect(owned.has('anim.showoff')).toBe(true); // white belt
        expect(owned.has('emoji.shock')).toBe(true); // yellow belt
        expect(owned.has('emoji.fish')).toBe(true); // pond prize
        expect(owned.has('emoji.flower')).toBe(true); // ledger first
        // ...and nothing a ladder did not actually give.
        expect(owned.has('anim.dance')).toBe(false); // brown belt, unearned
    });

    it('gives the little dance once the second Lantern Festival has played, and not before', () => {
        expect(deriveOwnedEmotes(NOTHING).has('anim.little-dance')).toBe(false);
        expect(deriveOwnedEmotes({ ...NOTHING, storyBeats: ['act4.terapagos'] }).has('anim.little-dance')).toBe(false);
        expect(deriveOwnedEmotes({ ...NOTHING, storyBeats: ['act4.festival'] }).has('anim.little-dance')).toBe(true);
    });

    it('ignores a non-emote fishing prize', () => {
        const owned = deriveOwnedEmotes({ ...NOTHING, fishingPrizes: ['skin-gilded', 'aquarium'] });
        expect([...owned].sort()).toEqual([...starterEmoteIds()].sort());
    });

    it('ignores a purchase of an emote this build no longer has', () => {
        const owned = deriveOwnedEmotes({ ...NOTHING, purchased: ['emoji.ghost-of-a-row'] });
        expect(owned.has('emoji.ghost-of-a-row')).toBe(false);
    });

    it('is idempotent — running it twice is running it once', () => {
        const sources = {
            purchased: ['emoji.star', 'emoji.star'],
            belts: ['white', 'white'],
            fishingPrizes: [emotePrizeId('emoji.fish')],
            ledgerSpecies: ['daisy'],
        };
        expect(deriveOwnedEmotes(sources)).toEqual(deriveOwnedEmotes(sources));
    });

    it('survives a reload: the same records give the same set', () => {
        // The point of deriving rather than granting — nothing here was
        // written by an award site, so nothing can have been missed by one.
        const before = deriveOwnedEmotes({ ...NOTHING, belts: ['white', 'yellow', 'orange'] });
        const after = deriveOwnedEmotes({ ...NOTHING, belts: ['orange', 'white', 'yellow'] });
        expect(after).toEqual(before);
    });
});
