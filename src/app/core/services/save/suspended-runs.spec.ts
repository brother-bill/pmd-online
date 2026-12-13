import { RUN_LOADOUT_LIMITS, SuspendedRunStateSchema, type SuspendedRunRecord } from '@singularity/pmd-contracts';
import { TUTORIAL_SKIP_ACTIVITY, type PmdRunState } from '../database/database.service';
import {
    isKeepableSuspendedRun,
    parkedRunOf,
    suspendedRecordKey,
    suspendedRunKey,
    suspendedRunNote,
    suspendedRunState,
    suspendedRunsToKeep,
} from './suspended-runs';

/** Which parked runs a same-account restore keeps (`suspended-runs.ts`, Discord report 2026-12-09). */
describe('suspended runs across a restore', () => {
    const run = (over: Partial<PmdRunState> = {}): PmdRunState => ({
        id: 'sky-tower',
        dungeonId: 'sky-tower',
        runSeed: 1,
        floorNumber: 12,
        belly: 61,
        inventory: [{ itemKey: 'oran-berry', count: 6 }, { itemKey: 'gold-ribbon', count: 1, sticky: true }],
        status: 'active',
        updatedAt: '2026-12-09T13:40:00.000Z',
        ...over,
    });

    it('keeps a plain parked run: a Rest, a floor quicksave, the Pit, a raid', () => {
        expect(isKeepableSuspendedRun(run())).toBe(true);
        expect(isKeepableSuspendedRun(run({ id: 'the-pit', dungeonId: 'the-pit', mode: 'pit' }))).toBe(true);
        expect(isKeepableSuspendedRun(run({ id: 'weekly-raid', dungeonId: 'weekly-raid' }))).toBe(true);
    });

    it('never keeps a run frozen awaiting rescue, or the tutorial’s recovery row', () => {
        expect(isKeepableSuspendedRun(run({ status: 'awaiting-rescue' }))).toBe(false);
        expect(isKeepableSuspendedRun(run({ id: TUTORIAL_SKIP_ACTIVITY, dungeonId: TUTORIAL_SKIP_ACTIVITY }))).toBe(false);
        expect(isKeepableSuspendedRun(run({ tutorialSkipSettlement: { id: 'x' } as PmdRunState['tutorialSkipSettlement'] }))).toBe(false);
    });

    it('leaves a run the server already holds to the server copy', () => {
        const parked = run();
        const other = run({ id: 'magma-cavern', dungeonId: 'magma-cavern' });
        expect(suspendedRunsToKeep([parked, other])).toEqual([parked, other]);
        expect(suspendedRunsToKeep([parked, other], new Set([suspendedRunKey(parked)]))).toEqual([other]);
    });

    it('a later park of the same run is a different key', () => {
        expect(suspendedRunKey(run())).not.toBe(suspendedRunKey(run({ updatedAt: '2026-12-09T14:00:00.000Z' })));
    });

    it('notes the floor and every item in the bag', () => {
        expect(suspendedRunNote(run(), true)).toEqual({ dungeonId: 'sky-tower', floor: 12, items: 7, keptOnCloudChoice: true });
        expect(suspendedRunNote(run({ inventory: [] }), false).items).toBe(0);
    });
});

/** Rest and leave's server copy (#6247): the state the upload carries, and the row a device rebuilds from it. */
describe('a suspended run on the wire', () => {
    const SKY_TOWER: PmdRunState = {
        id: 'sky-tower',
        dungeonId: 'sky-tower',
        runSeed: 4242,
        floorNumber: 12,
        belly: 61,
        inventory: [
            { itemKey: 'oran_berry', count: 9, sticky: false },
            { itemKey: 'reviver_seed', count: 2, sticky: false },
            { itemKey: 'power_band', count: 1, sticky: false },
        ],
        party: [{ rosterId: 'leader', hp: 40, maxHp: 52, pp: [10, 12] }],
        turnCount: 812,
        turnsOnFloor: 40,
        shopTheftValue: 0,
        status: 'active',
        rescueJobId: null,
        lootedTiles: ['3,4', '8,9'],
        trapUses: { '5,5': 1 },
        money: 1250,
        maxBellyRaise: 5,
        cafeMeal: { dish: 'berry-tart', floorsLeft: 2 },
        storyDescentBeat: null,
        updatedAt: '2026-12-09T13:40:00.000Z',
    };
    const RUN_KEY = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e01'; // gitleaks:allow (a fixture run key, not a secret)
    const carriedIn = [{ itemId: 'oran_berry', qty: 6 }, { itemId: 'power_band', qty: 1 }];

    it('carries floor, belly, bag and loot, stamped with the row it came from', () => {
        const state = suspendedRunState(SKY_TOWER, { runKey: RUN_KEY, carriedIn })!;
        expect(SuspendedRunStateSchema.safeParse(state).success).toBe(true);
        expect(state).toMatchObject({
            dungeonId: 'sky-tower',
            floor: 12,
            belly: 61,
            bag: [{ itemId: 'oran_berry', qty: 9 }, { itemId: 'reviver_seed', qty: 2 }, { itemId: 'power_band', qty: 1 }],
            loot: [{ itemId: 'oran_berry', qty: 3 }, { itemId: 'reviver_seed', qty: 2 }],
            runKey: RUN_KEY,
            suspendedAt: SKY_TOWER.updatedAt,
        });
        expect(suspendedRecordKey(state)).toBe(suspendedRunKey(SKY_TOWER));
    });

    it('with no loadout to count from, the loot is empty and the bag still goes', () => {
        const state = suspendedRunState(SKY_TOWER)!;
        expect(state.loot).toEqual([]);
        expect(state.bag).toHaveLength(3);
        expect(state.runKey).toBeUndefined();
    });

    it('rebuilds the same run on a device that has none: what a resume reads', () => {
        const state = suspendedRunState(SKY_TOWER, { carriedIn })!;
        const record: SuspendedRunRecord = { ...state, slot: 1, storedAt: '2026-12-09T13:40:01.000Z' };
        const { id: _id, updatedAt: _at, ...expected } = SKY_TOWER;
        expect(parkedRunOf(record)).toEqual(expected);
    });

    it('a detail over the bound leaves out the floor\'s tiles first, never the seed', () => {
        const tiles = Array.from({ length: 3000 }, (_, i) => `${i},${i}`);
        const state = suspendedRunState({ ...SKY_TOWER, lootedTiles: tiles })!;
        expect(SuspendedRunStateSchema.safeParse(state).success).toBe(true);
        const detail = state.detail as Record<string, unknown>;
        expect(detail['lootedTiles']).toBeUndefined();
        expect(detail['runSeed']).toBe(4242);
        expect(detail['party']).toEqual(SKY_TOWER.party);
        expect(new TextEncoder().encode(JSON.stringify(detail)).length).toBeLessThanOrEqual(RUN_LOADOUT_LIMITS.detailBytes);
    });

    it('a state the contract would refuse is no state, so the save goes up without it', () => {
        expect(suspendedRunState({ ...SKY_TOWER, floorNumber: 0 })).toBeNull();
        expect(suspendedRunState({ ...SKY_TOWER, updatedAt: 'yesterday' })).toBeNull();
    });

    it('reads the opaque detail field by field: what does not read is left out, and a lost seed is derived', () => {
        const record: SuspendedRunRecord = {
            dungeonId: 'sky-tower',
            floor: 3,
            belly: 80,
            loot: [],
            bag: [{ itemId: 'oran_berry', qty: 2 }],
            suspendedAt: '2026-12-09T13:40:00.000Z',
            slot: 1,
            storedAt: '2026-12-09T13:40:01.000Z',
            detail: { party: [{ rosterId: 7 }], mode: 'arena', trapUses: { '1,1': 400 }, money: 'lots', turnCount: 30 },
        };
        const row = parkedRunOf(record)!;
        expect(row).toEqual({
            dungeonId: 'sky-tower',
            runSeed: expect.any(Number),
            floorNumber: 3,
            belly: 80,
            inventory: [{ itemKey: 'oran_berry', count: 2, sticky: false }],
            status: 'active',
            rescueJobId: null,
            turnCount: 30,
        });
        expect(parkedRunOf(record)!.runSeed, 'the same record, the same floors').toBe(row.runSeed);
    });

    it('never rebuilds an id the run store cannot hold, or the tutorial\'s row', () => {
        const base = { floor: 1, belly: 1, loot: [], bag: [], suspendedAt: '2026-12-09T13:40:00.000Z', slot: 1 as const, storedAt: '2026-12-09T13:40:00.000Z' };
        expect(parkedRunOf({ ...base, dungeonId: 'x'.repeat(33) })).toBeNull();
        expect(parkedRunOf({ ...base, dungeonId: TUTORIAL_SKIP_ACTIVITY })).toBeNull();
    });
});
