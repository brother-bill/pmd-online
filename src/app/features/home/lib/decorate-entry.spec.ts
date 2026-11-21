import {
    DECORATE_BLOCK_KEYS,
    decorateEntry,
    houseDoor,
    sameHouseDoor,
    type HouseDoorFacts,
} from './decorate-entry';

/**
 * The Decorate entry's one rule (owner playtest 2026-11-20: "sometimes there
 * was no Decorate menu at all" in the base). Every state the brief listed is
 * a row here, with what the rule decides for it. The states that never
 * reach the rule are listed at the end, with where each is held.
 */

const own: HouseDoorFacts = { place: 'room', visiting: false, lot: null, hasRooms: true };

describe('houseDoor: what a scene publishes for the ground it stands the player on', () => {
    const rows: { name: string; facts: HouseDoorFacts; door: ReturnType<typeof houseDoor> }[] = [
        { name: 'my own room', facts: own, door: { place: 'room', access: 'open' } },
        { name: 'my own yard (the camp outside my house)', facts: { ...own, place: 'yard' }, door: { place: 'yard', access: 'open' } },
        // Tier 0: a tent has no room and no yard grid (`roomsForTier`), so
        // the entry is there and says so, in the tent and outside it.
        { name: 'my tent (tier 0)', facts: { ...own, hasRooms: false }, door: { place: 'room', access: 'tent' } },
        { name: 'outside my tent (tier 0)', facts: { ...own, place: 'yard', hasRooms: false }, door: { place: 'yard', access: 'tent' } },
        // MP-1: somebody else's base has no entry at all (hidden on purpose:
        // it is not the player's to decorate, and a disabled button in every
        // house visited is the clutter #1620 / #1631 took away).
        { name: 'a visited room', facts: { ...own, visiting: true }, door: null },
        { name: 'a visited yard', facts: { ...own, place: 'yard', visiting: true }, door: null },
        { name: 'a model show home', facts: { ...own, visiting: true, hasRooms: true }, door: null },
        // Friend-plot slot views (doc 22 §6.4), room scene only.
        { name: 'a show home slot on my own road', facts: { ...own, lot: { edit: null } }, door: null },
        { name: "another player's lot", facts: { ...own, visiting: true, lot: { edit: null } }, door: null },
        { name: 'my own lot, May decorate on', facts: { ...own, visiting: true, lot: { edit: { mayDecorate: true } } }, door: { place: 'room', access: 'open' } },
        { name: 'my own lot, frozen', facts: { ...own, visiting: true, lot: { edit: { mayDecorate: false } } }, door: { place: 'room', access: 'frozen' } },
        // A dev map preview stages the plot for looking at, nobody's.
        { name: 'a dev map preview of the room', facts: { ...own, preview: true }, door: null },
        { name: 'a dev map preview of the yard', facts: { ...own, place: 'yard', preview: true }, door: null },
    ];
    for (const row of rows) {
        it(row.name, () => expect(houseDoor(row.facts)).toEqual(row.door));
    }

    it('a lot is never read on the yard: the outdoor camp has no slot view', () => {
        expect(houseDoor({ ...own, place: 'yard', lot: { edit: null } })).toEqual({ place: 'yard', access: 'open' });
    });
});

describe('decorateEntry: what the dock button and the key do right now', () => {
    it('no door: hidden', () => {
        expect(decorateEntry(null, false)).toEqual({ kind: 'hidden' });
    });

    it('the room opens the editor; the yard walks in and opens it on the Yard', () => {
        expect(decorateEntry({ place: 'room', access: 'open' }, false)).toEqual({ kind: 'open' });
        expect(decorateEntry({ place: 'yard', access: 'open' }, false)).toEqual({ kind: 'walk-in' });
    });

    it('a blocked door is shown with its reason, in the room and in the yard', () => {
        expect(decorateEntry({ place: 'room', access: 'tent' }, false)).toEqual({ kind: 'blocked', block: 'tent' });
        expect(decorateEntry({ place: 'yard', access: 'tent' }, false)).toEqual({ kind: 'blocked', block: 'tent' });
        expect(decorateEntry({ place: 'room', access: 'frozen' }, false)).toEqual({ kind: 'blocked', block: 'frozen' });
    });

    it('the editor up: hidden, whatever the door (its own Done is the way back)', () => {
        for (const door of [{ place: 'room', access: 'open' }, { place: 'yard', access: 'open' }, { place: 'room', access: 'frozen' }] as const) {
            expect(decorateEntry(door, true)).toEqual({ kind: 'hidden' });
        }
    });

    it('every block has a line, and the lines are existing keys', () => {
        expect(DECORATE_BLOCK_KEYS).toEqual({ tent: 'story.home.editor.no-room', frozen: 'story.home.plots.editor.frozen' });
    });

    it('sameHouseDoor compares by value', () => {
        expect(sameHouseDoor(null, null)).toBe(true);
        expect(sameHouseDoor({ place: 'room', access: 'open' }, { place: 'room', access: 'open' })).toBe(true);
        expect(sameHouseDoor({ place: 'room', access: 'open' }, { place: 'yard', access: 'open' })).toBe(false);
        expect(sameHouseDoor({ place: 'room', access: 'open' }, null)).toBe(false);
    });
});

/*
 * The states the brief named that are NOT inputs to the rule, because none
 * of them changes the door (each is pinned where it lives):
 *
 *  - the 3D renderer still loading, the model library not settled, J
 *    toggling walk mode, Escape from the 3D editor back to 2D, a 3D
 *    failure dropping the room to the 2D fallback: the scene keeps
 *    simulating behind every view and never re-publishes its door for
 *    one (`home-3d-walk.service.ts`; the e2e `decorate-entry.spec.ts`
 *    presses J twice and Escape and finds Decorate after each);
 *  - phone layout and the pad as last device: the button is a dock item
 *    on every layout (`ui-scale.config.spec.ts` sweeps the dock), its label
 *    follows the device (`boundPrompt`), and the pad's Y is registered by
 *    every 2D copy, including across the Plot / room swap
 *    (`home-editor.component.spec.ts`);
 *  - a cutscene or dialog holding input: the walker is not the player's
 *    then, so the key waits (`inputLive`) while the button stays drawn.
 */
