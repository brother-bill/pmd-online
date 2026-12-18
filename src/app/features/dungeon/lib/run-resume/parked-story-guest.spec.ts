import { describe, expect, it } from 'vitest';

import { createEntityStats } from '../turn-system/entity-stats-factory';
import { CHIME_GUEST, TYRANITAR_CHASM_GUEST } from '../../scenes/story-guests';
import {
    freshStoryGuestRecord,
    oldRowStoryGuest,
    parkedStoryGuest,
    resumedStoryGuestCarry,
    resumedStoryGuestRecord,
} from './parked-story-guest';
import { entrySaveVitals } from './resumed-vitals';

/** Tyranitar as he stands on the Chasm's B34F: hurt, two moves spent. */
function tyranitarBody(hp = 97) {
    const stats = createEntityStats('Tyranitar', 48);
    stats.hp = hp;
    return { id: TYRANITAR_CHASM_GUEST.id, stats, moves: ['Crunch', 'Rock Slide', 'Earthquake', 'Dark Pulse'] };
}

const partner = { id: 'partner', stats: { hp: 30, maxHp: 30, level: 20 }, moves: ['Tackle'] };
const noPp = () => undefined;
const noLinks = () => undefined;

describe('parkedStoryGuest', () => {
    it("records this dungeon's guest on its feet: level, HP, moves, PP and links", () => {
        const body = tyranitarBody();
        const record = parkedStoryGuest('silent-chasm', [partner, body], () => [5, 0, 7, 10], () => [true, false, false]);
        expect(record).toEqual({
            id: 'story-guest-tyranitar',
            level: 48,
            hp: 97,
            maxHp: body.stats.maxHp,
            moves: ['Crunch', 'Rock Slide', 'Earthquake', 'Dark Pulse'],
            pp: [5, 0, 7, 10],
            moveLinks: [true, false, false],
        });
    });

    it('records no PP as every move full, and no links as none', () => {
        const record = parkedStoryGuest('silent-chasm', [tyranitarBody()], noPp, () => []);
        expect(record?.pp).toEqual([]);
        expect(record).not.toHaveProperty('moveLinks');
    });

    it('is null when the guest never joined, fainted, or is not this dungeon\'s', () => {
        expect(parkedStoryGuest('silent-chasm', [partner], noPp, noLinks)).toBeNull();
        expect(parkedStoryGuest('silent-chasm', [tyranitarBody(0)], noPp, noLinks)).toBeNull();
        // The same body, in a dungeon whose guest is Chime
        expect(parkedStoryGuest('northern-range', [tyranitarBody()], noPp, noLinks)).toBeNull();
        expect(parkedStoryGuest('tiny-woods', [tyranitarBody()], noPp, noLinks)).toBeNull();
        expect(parkedStoryGuest(undefined, [tyranitarBody()], noPp, noLinks)).toBeNull();
    });
});

describe('resumedStoryGuestCarry', () => {
    const record = () => parkedStoryGuest('silent-chasm', [tyranitarBody()], () => [5, 0, 7, 10], () => [true, false, false])!;

    it('rebuilds the stats at the recorded level, with the recorded HP, PP and links', () => {
        const carry = resumedStoryGuestCarry(record(), { rescued: false });
        expect(carry?.stats).toMatchObject({ level: 48, hp: 97, maxHp: createEntityStats('Tyranitar', 48).maxHp });
        expect(carry?.moves).toEqual(['Crunch', 'Rock Slide', 'Earthquake', 'Dark Pulse']);
        expect(carry?.pp).toEqual([5, 0, 7, 10]);
        expect(carry?.moveLinks).toEqual([true, false, false]);
    });

    it('a rescued run brings it back at full HP and PP', () => {
        const carry = resumedStoryGuestCarry(record(), { rescued: true });
        expect(carry?.stats.hp).toBe(carry?.stats.maxHp);
        expect(carry).not.toHaveProperty('pp');
    });

    it('stands it up at 1 HP at least, and never above its max', () => {
        expect(resumedStoryGuestCarry({ ...record(), hp: 0 }, { rescued: false })?.stats.hp).toBe(1);
        const over = resumedStoryGuestCarry({ ...record(), hp: 9999 }, { rescued: false });
        expect(over?.stats.hp).toBe(over?.stats.maxHp);
    });

    it('is nothing for no record, or for an id no guest has', () => {
        expect(resumedStoryGuestCarry(null, { rescued: false })).toBeUndefined();
        expect(resumedStoryGuestCarry(undefined, { rescued: true })).toBeUndefined();
        expect(resumedStoryGuestCarry({ ...record(), id: 'story-guest-nobody' }, { rescued: false })).toBeUndefined();
    });
});

describe('oldRowStoryGuest (a row parked before the record)', () => {
    const base = { dungeonId: 'silent-chasm', floor: 34, flagSet: () => true, beatDue: () => true };

    it('brings the guest back when it had joined, its beat is due and the floor is past the first', () => {
        expect(oldRowStoryGuest(base)).toBe(TYRANITAR_CHASM_GUEST);
    });

    it('brings nobody when it never joined, its beat is no longer due, or the floor is its join floor', () => {
        expect(oldRowStoryGuest({ ...base, flagSet: () => false })).toBeNull();
        expect(oldRowStoryGuest({ ...base, beatDue: () => false })).toBeNull();
        expect(oldRowStoryGuest({ ...base, floor: 1 })).toBeNull();
        expect(oldRowStoryGuest({ ...base, dungeonId: 'tiny-woods' })).toBeNull();
    });
});

describe('resumedStoryGuestRecord', () => {
    const deps = (flag: boolean, due: boolean) => ({
        flagSet: async () => flag,
        beatDue: async () => due,
        joinLevel: (guest: { levelsUnder: number }, floor: number) => floor + 20 - guest.levelsUnder,
        movesAt: async () => ['Bite', 'Rock Throw'],
    });

    it("keeps the row's record, and its null", async () => {
        const record = freshStoryGuestRecord(TYRANITAR_CHASM_GUEST, 40, ['Crunch']);
        expect(await resumedStoryGuestRecord({ floor: 34, storyGuest: record }, 'silent-chasm', deps(false, false))).toBe(record);
        expect(await resumedStoryGuestRecord({ floor: 34, storyGuest: null }, 'silent-chasm', deps(true, true))).toBeNull();
    });

    it("drops a record that is not this dungeon's guest", async () => {
        const chime = freshStoryGuestRecord(CHIME_GUEST, 30, ['Growl']);
        expect(await resumedStoryGuestRecord({ floor: 34, storyGuest: chime }, 'silent-chasm', deps(true, true))).toBeNull();
    });

    it('infers an old row\'s guest fresh at the join level, full HP and PP', async () => {
        const record = await resumedStoryGuestRecord({ floor: 34 }, 'silent-chasm', deps(true, true));
        const level = 34 + 20 - TYRANITAR_CHASM_GUEST.levelsUnder;
        expect(record).toEqual({
            id: 'story-guest-tyranitar',
            level,
            hp: createEntityStats('Tyranitar', level).maxHp,
            maxHp: createEntityStats('Tyranitar', level).maxHp,
            moves: ['Bite', 'Rock Throw'],
            pp: [],
        });
    });

    it('infers nobody for an old row whose beat is no longer due', async () => {
        expect(await resumedStoryGuestRecord({ floor: 34 }, 'silent-chasm', deps(true, false))).toBeNull();
    });
});

describe('entrySaveVitals: the story guest', () => {
    const guest = { id: 'story-guest-tyranitar', level: 48, hp: 20, maxHp: 160, moves: ['Crunch'], pp: [3] };

    it("saves the resume's guest as it stood, and a rescued one rested", () => {
        expect(entrySaveVitals({ party: [], rescued: false, storyGuest: guest }, 10).storyGuest).toEqual(guest);
        expect(entrySaveVitals({ party: [], rescued: true, storyGuest: guest }, 10).storyGuest).toEqual({ ...guest, hp: 160, pp: [] });
    });

    it('saves none for a fresh run, or a resume with none', () => {
        expect(entrySaveVitals(null, undefined).storyGuest).toBeNull();
        expect(entrySaveVitals({ party: [], rescued: false, storyGuest: null }, 3).storyGuest).toBeNull();
        expect(entrySaveVitals({ party: [], rescued: false }, 3).storyGuest).toBeNull();
    });
});
