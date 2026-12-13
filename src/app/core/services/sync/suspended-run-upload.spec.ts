import { RUN_LOADOUT_LIMITS, SuspendedRunStateSchema } from '@singularity/pmd-contracts';
import type { PmdRunState } from '../database/database.service';
import {
    planServerSuspendedRun,
    readSuspendedRunAnswer,
    readSuspendedRunLedger,
    suspendedRunRow,
    suspendedRunState,
    writeSuspendedRunLedger,
} from './suspended-run-upload';

const RESTED_AT = '2026-12-09T13:58:00.000Z';

const SKY_TOWER: PmdRunState = {
    id: 'sky-tower',
    dungeonId: 'sky-tower',
    runSeed: 4242,
    floorNumber: 12,
    belly: 61,
    inventory: [
        { itemKey: 'oran-berry', count: 6 },
        { itemKey: 'reviver-seed', count: 2 },
    ],
    party: [{ rosterId: 'leader', hp: 40, maxHp: 52, pp: [10, 12] }],
    turnCount: 812,
    turnsOnFloor: 40,
    status: 'active',
    rescueJobId: null,
    lootedTiles: ['3,4', '8,9'],
    trapUses: { '5,5': 1 },
    money: 1250,
    maxBellyRaise: 10,
    cafeMeal: { dish: 'gummi-stew', floorsLeft: 2 },
    updatedAt: RESTED_AT,
};

const RUN_KEY = '6f1c2a3e-7b4d-4c8e-9a01-5d6e7f809a1b'; // gitleaks:allow (a made-up run grant key, not a credential)

describe('suspended run upload (#6247): the parked run as api-time keeps it', () => {
    afterEach(() => localStorage.clear());

    it('a parked row uploads as floor, belly, loot and bag, stamped with the row, and comes back the same row', () => {
        const state = suspendedRunState(SKY_TOWER, {
            runId: 'sky-tower',
            entry: [{ itemId: 'oran-berry', qty: 4 }],
            runKey: RUN_KEY,
        });
        expect(state).not.toBeNull();
        expect(SuspendedRunStateSchema.safeParse(state).success).toBe(true);
        expect(state).toMatchObject({
            dungeonId: 'sky-tower',
            floor: 12,
            belly: 61,
            bag: [
                { itemId: 'oran-berry', qty: 6 },
                { itemId: 'reviver-seed', qty: 2 },
            ],
            loot: [
                { itemId: 'oran-berry', qty: 2 },
                { itemId: 'reviver-seed', qty: 2 },
            ],
            runKey: RUN_KEY,
            suspendedAt: RESTED_AT,
        });
        // What a resume needs comes back whole.
        const { id: _id, ...parked } = SKY_TOWER;
        expect(suspendedRunRow(state!)).toEqual(parked);
    });

    it('never uploads a run frozen awaiting rescue, or the tutorial row', () => {
        expect(suspendedRunState({ ...SKY_TOWER, status: 'awaiting-rescue' }, { runId: 'sky-tower' })).toBeNull();
    });

    it('a detail over its bound sheds the floor ledgers first, and still sends the run', () => {
        const lootedTiles = Array.from({ length: 4000 }, (_, i) => `${i},${i}`);
        const state = suspendedRunState({ ...SKY_TOWER, lootedTiles }, { runId: 'sky-tower' });
        expect(state).not.toBeNull();
        expect(SuspendedRunStateSchema.safeParse(state).success).toBe(true);
        const detail = state!.detail as Record<string, unknown>;
        expect(detail['lootedTiles']).toBeUndefined();
        expect(detail['inventory']).toEqual(SKY_TOWER.inventory);
        expect(JSON.stringify(detail).length).toBeLessThanOrEqual(RUN_LOADOUT_LIMITS.detailBytes);
    });

    it('a record with no detail still rebuilds a resumable run from its bag', () => {
        const row = suspendedRunRow({
            dungeonId: 'sky-tower',
            floor: 12,
            belly: 61,
            loot: [],
            bag: [{ itemId: 'apple', qty: 3 }],
            suspendedAt: RESTED_AT,
        });
        expect(row).toMatchObject({
            dungeonId: 'sky-tower',
            floorNumber: 12,
            belly: 61,
            inventory: [{ itemKey: 'apple', count: 3 }],
            status: 'active',
            updatedAt: RESTED_AT,
        });
        expect(Number.isFinite(row.runSeed)).toBe(true);
    });

    it('reads a GET answer: a record, null for none, undefined when it does not say', () => {
        const record = { ...suspendedRunState(SKY_TOWER, { runId: 'sky-tower' })!, slot: 1, storedAt: RESTED_AT };
        expect(readSuspendedRunAnswer({ suspendedRun: record })?.floor).toBe(12);
        expect(readSuspendedRunAnswer({ suspendedRun: null })).toBeNull();
        expect(readSuspendedRunAnswer({ blob: null })).toBeUndefined();
        expect(readSuspendedRunAnswer({ suspendedRun: { dungeonId: 'x' } })).toBeUndefined();
    });

    it('keeps its ledger per account and slot', () => {
        writeSuspendedRunLedger(696, 1, { owed: { runId: 'sky-tower', entry: [{ itemId: 'apple', qty: 1 }] } });
        expect(readSuspendedRunLedger(696, 1)).toEqual({ owed: { runId: 'sky-tower', entry: [{ itemId: 'apple', qty: 1 }] } });
        expect(readSuspendedRunLedger(8, 1)).toEqual({});
        expect(readSuspendedRunLedger(696, 2)).toEqual({});
        writeSuspendedRunLedger(696, 1, {});
        expect(readSuspendedRunLedger(696, 1)).toEqual({});
    });

    describe('the GET answer against this device (owner: "takes the server copy if the device has none")', () => {
        const record = suspendedRunState(SKY_TOWER, { runId: 'sky-tower' })!;
        const held = { dungeonId: 'sky-tower', suspendedAt: RESTED_AT };

        it('no run of the activity here: the server copy comes back', () => {
            expect(planServerSuspendedRun(record, [], {})).toMatchObject({ kind: 'restore', row: { floorNumber: 12 } });
        });

        it('the same state here: nothing to do', () => {
            expect(planServerSuspendedRun(record, [SKY_TOWER], {})).toEqual({ kind: 'keep' });
        });

        it('a newer copy of its own here (resumed and parked again, never uploaded): kept', () => {
            const newer = { ...SKY_TOWER, floorNumber: 14, updatedAt: '2026-12-09T15:00:00.000Z' };
            expect(planServerSuspendedRun(record, [newer], { held })).toEqual({ kind: 'keep' });
        });

        it('the copy here is the one the server held before, and another device rested since: the newer one replaces it', () => {
            const later = { ...record, floor: 15, suspendedAt: '2026-12-10T09:00:00.000Z' };
            expect(planServerSuspendedRun(later, [SKY_TOWER], { held })).toMatchObject({
                kind: 'replace',
                row: { floorNumber: 15 },
                over: held,
            });
        });

        it('the server holds none, and the copy here is the one it held: ended on another device, dropped', () => {
            expect(planServerSuspendedRun(null, [SKY_TOWER], { held })).toEqual({ kind: 'drop', state: held });
            expect(planServerSuspendedRun(null, [SKY_TOWER], {})).toEqual({ kind: 'keep' });
        });

        it('the server still holds a run this device ended (its DELETE never landed): forgotten, never put back', () => {
            expect(planServerSuspendedRun(record, [], { held })).toEqual({ kind: 'forget', dungeonId: 'sky-tower' });
            expect(planServerSuspendedRun(record, [], { clearing: 'sky-tower' })).toEqual({ kind: 'forget', dungeonId: 'sky-tower' });
        });

        it('a run frozen awaiting rescue here is not a copy of the server run', () => {
            const frozen = { ...SKY_TOWER, status: 'awaiting-rescue' as const };
            expect(planServerSuspendedRun(record, [frozen], {}).kind).toBe('restore');
        });
    });
});
