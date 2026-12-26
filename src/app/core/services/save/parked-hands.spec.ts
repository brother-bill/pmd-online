import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PIT_ID } from '../../../shared/config/pit-config';
import { PAGE_DIED, stopAtWrite } from '../../../../testing/stop-at-write';
import { DatabaseService, type PmdPitPartyMember, type PmdRosterEntry, type PmdRunState } from '../database/database.service';
import { fakeDatabaseService, type FakeCollection } from '../database/database.testing';
import { handsAtResume, settledSave } from './parked-hands';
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

function setup(roster: PmdRosterEntry[], parked: PmdRunState, storyFlags: Record<string, boolean> = {}) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags, updatedAt: '' }],
        roster: roster.map(entry => ({ ...entry })),
        runStates: [{ ...parked }],
    });
    const page = stopAtWrite([fake.collections.pmdRoster, fake.collections.pmdRunState] as unknown as FakeCollection<Record<string, unknown>>[]);
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: fake.service }] });
    const save = TestBed.inject(SaveService);
    return {
        page,
        save,
        hands: async () => Object.fromEntries((await save.getRoster()).map(entry => [entry.id, entry.heldItem ?? null])),
        row: () => fake.collections.pmdRunState.rows[0] as unknown as PmdRunState,
    };
}

describe('settleParkedHands', () => {
    it('puts every slot back as parked, once, whatever write the page dies before', async () => {
        for (let write = 1; ; write++) {
            TestBed.resetTestingModule();
            const s = setup([member('a', 'zinc_band'), member('b', null)], run(copy('a', null), copy('b', 'power_band')));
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

    it('a member with no roster slot stays the row\'s to say', async () => {
        const s = setup([member('a', null)], run(copy('a', null), copy('released', 'zinc_band')));
        await s.save.settleParkedHands();
        expect(s.row().pitParty).toEqual([copy('a', null, false), copy('released', 'zinc_band')]);
    });
});

it('handsAtResume: the roster\'s slot, the row\'s word while it is live, and nothing for a member that left', () => {
    const roster = [member('a', 'iron_thorn'), member('b', 'iron_thorn')];
    const party = [copy('a', 'zinc_band', false), copy('b', 'zinc_band'), copy('released', 'zinc_band', false)];
    expect(handsAtResume(party, roster)).toEqual([copy('a', 'iron_thorn'), copy('b', 'zinc_band'), copy('released', null)]);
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
