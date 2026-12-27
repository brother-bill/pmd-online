import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PIT_ID } from '../../../shared/config/pit-config';
import { PAGE_DIED, stopAtWrite } from '../../../../testing/stop-at-write';
import {
    DatabaseService,
    type PmdBagEntry,
    type PmdPitPartyMember,
    type PmdRosterEntry,
    type PmdRunPartyMember,
    type PmdRunState,
} from '../database/database.service';
import { fakeDatabaseService, type FakeCollection } from '../database/database.testing';
import { handsAtResume, settledSave, withOwnHands } from './parked-hands';
import { SaveService } from './save.service';
import { bagHomewardFlag } from './suspended-runs';

const PARKED_AT = '2026-12-26T00:00:00.000Z';
const member = (id: string, heldItem: string | null, over: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id, species: 'Eevee', dexNo: 133, partySlot: 0, heldItem, level: 40, xp: 0, moves: ['Tackle'],
    isBossRecruit: false, recruitedAt: PARKED_AT, ...over,
});
const copy = (rosterId: string, heldItem: string | null, handLive = true): PmdPitPartyMember => ({
    rosterId, species: 'Eevee', dexNo: 133, level: 9, xp: 1, moves: ['Tackle'], heldItem, ...(handLive ? { handLive } : {}),
});
const run = (...pitParty: PmdPitPartyMember[]): PmdRunState => ({
    id: PIT_ID, dungeonId: PIT_ID, runSeed: 7, floorNumber: 8, belly: 80, inventory: [], status: 'active', rescueJobId: null,
    mode: 'pit', pitParty, updatedAt: PARKED_AT,
});

/** An ordinary run, which says it on its vitals. */
const vitals = (rosterId: string, heldItem: string | null): PmdRunPartyMember => ({ rosterId, hp: 5, maxHp: 9, pp: [], heldItem, handLive: true });
const dungeon = (...party: PmdRunPartyMember[]): PmdRunState => {
    const { mode: _pit, pitParty: _copies, ...row } = run();
    return { ...row, id: 'tiny-woods', dungeonId: 'tiny-woods', party };
};
/** A copy with no roster member. */
const own = (rosterId: string, heldItem: string | null, over: Partial<PmdPitPartyMember> = {}): PmdPitPartyMember =>
    ({ ...copy(rosterId, heldItem), handOwn: true, ...over });

function setup(roster: PmdRosterEntry[], parked: PmdRunState, storyFlags: Record<string, boolean> = {}) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags, updatedAt: '' }],
        roster: roster.map(entry => ({ ...entry })),
        runStates: [{ ...parked }],
    });
    const { pmdRoster, pmdRunState, pmdBag, pmdStorage, pmdProfile, pmdPendingGrants } = fake.collections;
    const page = stopAtWrite([pmdRoster, pmdRunState, pmdBag, pmdStorage, pmdProfile, pmdPendingGrants] as unknown as FakeCollection<Record<string, unknown>>[]);
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: fake.service }] });
    const save = TestBed.inject(SaveService);
    return {
        page,
        save,
        hands: async () => Object.fromEntries((await save.getRoster()).map(entry => [entry.id, entry.heldItem ?? null])),
        row: () => fake.collections.pmdRunState.rows[0] as unknown as PmdRunState,
        clear: () => fake.service.clearRunState(parked.dungeonId),
        /** Every copy that is home, storage's locked ones too, and nothing left to say it was a delivery. */
        home: () => {
            const [bag, storage] = [pmdBag, pmdStorage].map(collection => collection.rows as unknown as PmdBagEntry[]);
            const count = (rows: PmdBagEntry[]) => Object.fromEntries(rows.map(stack => [stack.itemId, stack.qty + (stack.lockedQty ?? 0)]));
            return { bag: count(bag), storage: count(storage), receipts: [...bag, ...storage].flatMap(stack => Object.keys(stack.tutorialSkipReceipts ?? {})) };
        },
    };
}

describe('settleParkedHands', () => {
    it.each([
        ['the Pit', run(copy('a', null), copy('b', 'power_band'))],
        ['an ordinary dungeon', dungeon(vitals('a', null), vitals('b', 'power_band'))],
    ])('puts every slot back as parked, once, whatever write the page dies before: %s', async (_where, parked) => {
        for (let write = 1; ; write++) {
            TestBed.resetTestingModule();
            const s = setup([member('a', 'zinc_band'), member('b', null)], parked);
            s.page.dieAt(write);
            await s.save.settleParkedHands().catch((error: unknown) => expect(error).toBe(PAGE_DIED));
            const stopped = s.page.died();
            s.page.revive();
            await s.save.settleParkedHands();
            expect(await s.hands(), `write ${write}`).toEqual({ a: null, b: 'power_band' });

            // Town's from now on, and still the same run (`suspendedRunKey`)
            await s.save.updateRosterEntry('a', { heldItem: 'iron_thorn' });
            await s.save.settleParkedHands();
            expect(await s.hands(), `write ${write}`).toEqual({ a: 'iron_thorn', b: 'power_band' });
            expect(s.row().updatedAt).toBe(PARKED_AT);
            if (!stopped) {
                expect(write).toBeGreaterThan(3);
                return;
            }
        }
    });

    it('a row from before the mark leaves the roster as town has it', async () => {
        const s = setup([member('a', 'zinc_band')], run(copy('a', null, false)));
        await s.save.settleParkedHands();
        expect(await s.hands()).toEqual({ a: 'zinc_band' });
    });

    it('a run whose bag is on its way home is over: its team keeps what it ended with', async () => {
        const parked = run(copy('a', null));
        const s = setup([member('a', 'zinc_band')], parked, { [bagHomewardFlag(parked, { to: 'bag', round: 1 })]: true });
        await s.save.settleParkedHands();
        expect(await s.hands()).toEqual({ a: 'zinc_band' });
    });

    it('an item still in its hand stays stuck to it; one put back is not', async () => {
        const s = setup([
            member('a', 'zinc_band', { heldItemSticky: true }), member('b', 'zinc_band', { heldItemSticky: true }),
        ], run(copy('a', 'zinc_band'), copy('b', 'power_band')));
        await s.save.settleParkedHands();
        expect((await s.save.getRoster()).map(entry => [entry.heldItem, entry.heldItemSticky])).toEqual([['zinc_band', true], ['power_band', false]]);
    });

    it('an ordinary run settled says nothing of any hand, and keeps the vitals', async () => {
        const s = setup([member('a', null)], dungeon(vitals('a', null), vitals('gone', 'zinc_band')));
        await s.save.settleParkedHands();
        const { heldItem: _held, handLive: _live, ...left } = vitals('a', null);
        expect(s.row().party).toEqual([left, { ...left, rosterId: 'gone' }]);
    });

    it('a copy\'s own hand stays the row\'s to say, and no slot of that id is written', async () => {
        const s = setup([member('a', null), member('back', 'iron_thorn')], run(copy('a', null), own('released', 'zinc_band'), own('back', 'power_band')));
        await s.save.settleParkedHands();
        expect(s.row().pitParty).toEqual([copy('a', null, false), own('released', 'zinc_band'), own('back', 'power_band')]);
        expect(await s.hands()).toEqual({ a: null, back: 'iron_thorn' });
    });
});

describe('what the Pit\'s copies held of their own goes to storage when the run ends', () => {
    const ended = () => run(copy('a', 'iron_thorn', false), own('released', 'zinc_band', { fallenHands: ['zinc_band', 'power_band'] }));
    const HOME = { storage: { zinc_band: 2, power_band: 1 }, receipts: [] };
    const bagged = [{ itemKey: 'zinc_band', count: 1 }];

    /** On the next page, as every way into town does it. */
    const intoTown = async (s: ReturnType<typeof setup>) => {
        s.page.revive();
        await s.save.finishBagReturns();
        await s.save.settleParkedHands();
    };

    it.each(['bag', 'storage'] as const)('a run ended from town, its bag to the %s, whatever write the page dies before', async to => {
        for (let write = 1; ; write++) {
            TestBed.resetTestingModule();
            const s = setup([member('a', 'iron_thorn')], { ...ended(), inventory: bagged });
            const giveUp = async () => {
                await s.save.returnParkedItems(structuredClone(s.row()), to);
                await s.clear();
            };
            s.page.dieAt(write);
            await giveUp().catch((error: unknown) => expect(error).toBe(PAGE_DIED));
            const stopped = s.page.died();
            await intoTown(s);
            if (s.row()) await giveUp();
            const { bag, ...home } = s.home();
            expect(home, `write ${write}`).toEqual(to === 'bag' ? HOME : { ...HOME, storage: { ...HOME.storage, zinc_band: 3 } });
            expect(bag, `write ${write}`).toEqual(to === 'bag' ? { zinc_band: 1 } : {});
            expect(await s.hands()).toEqual({ a: 'iron_thorn' });
            if (!stopped) return;
        }
    });

    it.each(['bag', 'storage'] as const)('a run played to its end, its bag to the %s, whatever write the page dies before', async to => {
        for (let write = 1; ; write++) {
            TestBed.resetTestingModule();
            // Parked on arrival with the band still in the bag; the copy was given it since
            const parked = { ...run(copy('a', 'iron_thorn'), own('released', null)), inventory: [...bagged, { itemKey: 'power_band', count: 1 }] };
            const s = setup([member('a', 'iron_thorn')], parked);
            const settle = (pitParty: PmdPitPartyMember[], inventory: { itemId: string; qty: number }[]) =>
                s.save.settleRunBag({ dungeonId: PIT_ID, runSeed: 7, floorNumber: 8, belly: 80, pitParty }, inventory, { to, round: 1 });
            s.page.dieAt(write);
            await settle([copy('a', 'iron_thorn'), own('released', 'zinc_band')], [{ itemId: 'power_band', qty: 1 }])
                .catch((error: unknown) => expect(error).toBe(PAGE_DIED));
            const stopped = s.page.died();
            await intoTown(s);
            const { bag, storage, receipts } = s.home();
            if (s.row()) {
                // It never ended: the run is the one last saved, bag and all
                expect({ bag, storage, inventory: s.row().inventory }, `write ${write}`).toEqual({ bag: {}, storage: {}, inventory: parked.inventory });
            } else {
                expect({ bag, storage, receipts }, `write ${write}`).toEqual(to === 'bag'
                    ? { bag: { power_band: 1 }, storage: { zinc_band: 1 }, receipts: [] }
                    : { bag: {}, storage: { zinc_band: 1, power_band: 1 }, receipts: [] });
            }
            expect(await s.hands()).toEqual({ a: 'iron_thorn' });
            if (!stopped) return;
        }
    });

    it('with no bag to bring home', async () => {
        const s = setup([], ended());
        await s.save.returnParkedItems(s.row(), 'bag');
        expect(s.home()).toEqual({ bag: {}, ...HOME });
    });
});

it('handsAtResume: the roster\'s slot, the row\'s word while it is live, and nothing for a member that left', () => {
    const roster = [member('a', 'iron_thorn'), member('b', 'iron_thorn')];
    const party = [copy('a', 'zinc_band', false), copy('b', 'zinc_band'), copy('released', 'zinc_band', false)];
    expect(handsAtResume(party, roster)).toEqual([copy('a', 'iron_thorn'), copy('b', 'zinc_band'), own('released', null)]);
    // Its own from then on, also with one of its id back on the roster
    expect(handsAtResume([own('a', 'zinc_band')], roster)).toEqual([own('a', 'zinc_band')]);
});

it('withOwnHands: the mark on the copies still standing, and what the others held on the leader\'s row', () => {
    const resumed = [copy('a', null), own('b', 'zinc_band'), own('c', 'power_band'), own('d', null)];
    const once = withOwnHands([copy('a', null), copy('b', 'iron_thorn')], resumed);
    expect(once).toEqual([{ ...copy('a', null), fallenHands: ['power_band'] }, own('b', 'iron_thorn')]);
    expect(withOwnHands([copy('a', null)], once)[0].fallenHands).toEqual(['power_band', 'iron_thorn']);
    expect(withOwnHands([copy('a', null)], null)).toEqual([copy('a', null)]);
});

it('settledSave changes nothing it was given', () => {
    const roster = [member('a', 'zinc_band'), member('b', 'zinc_band')];
    const runs = [run(copy('a', null))];
    const before = structuredClone({ roster, runs });
    const settled = settledSave(runs, roster, {});
    expect(settled.roster.map(entry => entry.heldItem)).toEqual([null, 'zinc_band']);
    expect(settled.runs[0].pitParty).toEqual([copy('a', null, false)]);
    expect({ roster, runs }).toEqual(before);
});

it('settledSave: an ordinary run beside the Pit\'s, each with its own members', () => {
    const settled = settledSave(
        [run(copy('a', null)), dungeon(vitals('b', 'power_band'))], [member('a', 'zinc_band'), member('b', null), member('c', 'iron_thorn')], {});
    expect(settled.roster.map(entry => entry.heldItem)).toEqual([null, 'power_band', 'iron_thorn']);
    expect(settled.runs[1].party?.[0]).not.toHaveProperty('handLive');
});
