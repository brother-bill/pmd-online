import { RUN_LOADOUT_LIMITS, SAVE_LIMITS, SuspendedRunStateSchema, serializedSaveBytes, type SuspendedRunRecord } from '@singularity/pmd-contracts';
import { TUTORIAL_SKIP_ACTIVITY, type PmdRunState } from '../database/database.service';
import {
    PARKED_FLOOR_MAX,
    blobSuspendedRunKeys,
    blobSuspendedRuns,
    carriedRunOf,
    cloudRunsToAdopt,
    isKeepableSuspendedRun,
    mergeSuspendedRuns,
    parkedRunItemsFlag,
    parkedRunMoneyFlag,
    parkedRunOf,
    suspendedRunFate,
    suspendedRunsForBlob,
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

    it.each([
        ['Poké', parkedRunMoneyFlag, 'parked.money.'],
        ['bag', parkedRunItemsFlag, 'parked.items.'],
    ])('the %s receipt names one park, in a key the cloud save accepts', (_name, flag, prefix) => {
        expect(flag(run())).toBe(`${prefix}${suspendedRunKey(run())}`);
        // The longest id a row holds (`pmdRunStateSchema`)
        expect(flag(run({ dungeonId: 'x'.repeat(32) })).length).toBeLessThanOrEqual(SAVE_LIMITS.recordKeyMax);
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
        publicSeed: -77,
        layoutSource: 'salted',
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

    it('a Pit run on the deepest floor the contract takes goes up and comes back; one past it is left out, not sent to be refused', () => {
        const pit: PmdRunState = { ...SKY_TOWER, id: 'the-pit', dungeonId: 'the-pit', mode: 'pit', floorNumber: RUN_LOADOUT_LIMITS.maxFloor };
        const state = suspendedRunState(pit)!;
        const back = parkedRunOf({ ...state, slot: 1, storedAt: '2026-12-09T13:40:01.000Z' });
        expect(back).toMatchObject({ dungeonId: 'the-pit', mode: 'pit', floorNumber: pit.floorNumber, inventory: pit.inventory });
        expect(suspendedRunState({ ...pit, floorNumber: pit.floorNumber + 1 })).toBeNull();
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

    it('keeps a salted run’s public seed only beside its own seed (doc 87 §9.2.3)', () => {
        const base = {
            dungeonId: 'sky-tower', floor: 3, belly: 80, loot: [], bag: [], slot: 1 as const,
            suspendedAt: '2026-12-09T13:40:00.000Z', storedAt: '2026-12-09T13:40:01.000Z',
        };
        expect(parkedRunOf({ ...base, detail: { runSeed: 5, publicSeed: 6, layoutSource: 'salted' } })).toMatchObject({
            runSeed: 5, publicSeed: 6, layoutSource: 'salted',
        });
        // A derived seed has no public seed to go with it: offline.
        const derived = parkedRunOf({ ...base, detail: { publicSeed: 6, layoutSource: 'salted' } })!;
        expect(derived).not.toHaveProperty('publicSeed');
        expect(derived).not.toHaveProperty('layoutSource');
        // A field that does not read is left out.
        expect(parkedRunOf({ ...base, detail: { runSeed: 5, publicSeed: 2 ** 40, layoutSource: 'maybe' } })).not.toHaveProperty('layoutSource');
    });

    it('never rebuilds an id the run store cannot hold, or the tutorial\'s row', () => {
        const base = { floor: 1, belly: 1, loot: [], bag: [], suspendedAt: '2026-12-09T13:40:00.000Z', slot: 1 as const, storedAt: '2026-12-09T13:40:00.000Z' };
        expect(parkedRunOf({ ...base, dungeonId: 'x'.repeat(33) })).toBeNull();
        expect(parkedRunOf({ ...base, dungeonId: TUTORIAL_SKIP_ACTIVITY })).toBeNull();
    });

    describe('the floors\' coats a resume keeps (owner 2026-12-19, epic #85)', () => {
        const record = (row: PmdRunState): SuspendedRunRecord => ({ ...suspendedRunState(row)!, slot: 1, storedAt: '2026-12-09T13:40:01.000Z' });
        const base = {
            dungeonId: 'sky-tower', floor: 3, belly: 80, loot: [], bag: [], slot: 1 as const,
            suspendedAt: '2026-12-09T13:40:00.000Z', storedAt: '2026-12-09T13:40:01.000Z',
        };

        it('the coat salt and the shinies knocked out ride the server copy and come back whole', () => {
            const { id: _id, updatedAt: _at, ...expected } = { ...SKY_TOWER, coatSalt: 0x51a7, coatsTaken: [0, 4] };
            expect(parkedRunOf(record({ ...SKY_TOWER, coatSalt: 0x51a7, coatsTaken: [0, 4] }))).toEqual(expected);
            expect(parkedRunOf(record(SKY_TOWER))).not.toHaveProperty('coatSalt');
        });

        it('what does not read is dropped, and a record with no seed of its own keeps no coats', () => {
            for (const bad of [0, -1, 1.5, 0x80000000, '7']) {
                expect(parkedRunOf({ ...base, detail: { runSeed: 5, coatSalt: bad } }), String(bad)).not.toHaveProperty('coatSalt');
            }
            for (const bad of [[-1], [1.5], ['0'], 'x', Array.from({ length: 257 }, (_, i) => i)]) {
                expect(parkedRunOf({ ...base, detail: { runSeed: 5, coatsTaken: bad } }), JSON.stringify(bad)).not.toHaveProperty('coatsTaken');
            }
            expect(parkedRunOf({ ...base, detail: { coatSalt: 9, coatsTaken: [1] } })).not.toHaveProperty('coatSalt');
            expect(parkedRunOf({ ...base, detail: { coatSalt: 9, coatsTaken: [1] } })).not.toHaveProperty('coatsTaken');
        });

        it('the run\'s number rides both copies with the salt, also when the floor\'s own parts are dropped (doc 28 §3.1.4)', () => {
            const numberKey = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02'; // gitleaks:allow (a fixture run number, not a secret)
            const row: PmdRunState = { ...SKY_TOWER, coatSalt: 0x51a7, numberKey };
            expect(parkedRunOf(record(row))).toMatchObject({ coatSalt: 0x51a7, numberKey });
            expect(carriedRunOf(row)).toEqual(row);
            const crowded = suspendedRunState({ ...row, lootedTiles: Array.from({ length: 4000 }, (_, i) => `${i},${i}`) })!;
            expect(crowded.detail).toMatchObject({ coatSalt: 0x51a7, numberKey });
            for (const bad of ['', 'number-1', 7, null]) {
                expect(parkedRunOf({ ...base, detail: { runSeed: 5, numberKey: bad } }), String(bad)).not.toHaveProperty('numberKey');
                expect(carriedRunOf({ ...row, numberKey: bad }), String(bad)).not.toHaveProperty('numberKey');
            }
            // A record with no seed rebuilds other floors, which the number is not for
            expect(parkedRunOf({ ...base, detail: { numberKey } })).not.toHaveProperty('numberKey');
        });

        it('so does a number that came on the way, with its first floor, and the day to ask for one (doc 28 §3.1.4)', () => {
            const lateNumber = { numberKey: '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02', coatSalt: 1000, fromFloor: 40 }; // gitleaks:allow (a fixture run number, not a secret)
            const numberAskDay = '2027-01-04';
            for (const extra of [{ lateNumber }, { numberAskDay }]) {
                const row: PmdRunState = { ...SKY_TOWER, coatSalt: 0x51a7, ...extra };
                expect(parkedRunOf(record(row))).toMatchObject({ coatSalt: 0x51a7, ...extra });
                expect(carriedRunOf(row)).toEqual(row);
                // A record with no seed rebuilds other floors
                for (const field of Object.keys(extra)) expect(parkedRunOf({ ...base, detail: extra })).not.toHaveProperty(field);
            }
            const malformed = carriedRunOf({ ...SKY_TOWER, lateNumber: { ...lateNumber, fromFloor: 1 }, numberAskDay: 'soon' });
            expect(malformed).not.toHaveProperty('lateNumber');
            expect(malformed).not.toHaveProperty('numberAskDay');
        });

        it('a cure berry\'s guard on a member or the story guest comes back at its turns, and a count that does not read is dropped (doc 07 §6)', () => {
            const member = { rosterId: 'a', hp: 9, maxHp: 30, pp: [1] };
            const guest = { id: 'story-guest-tyranitar', level: 30, hp: 9, maxHp: 90, moves: ['Crunch'], pp: [1] };
            const row = (guards: Record<string, number>) => ({ ...SKY_TOWER, party: [{ ...member, guards }], storyGuest: { ...guest, guards } }) as PmdRunState;
            for (const back of [parkedRunOf(record(row({ poisonGuard: 41 }))), carriedRunOf(row({ poisonGuard: 41 }))]) {
                expect(back?.party).toEqual([{ ...member, guards: { poisonGuard: 41 } }]);
                expect(back?.storyGuest).toEqual({ ...guest, guards: { poisonGuard: 41 } });
            }
            expect(carriedRunOf(row({ poisonGuard: 9999, reflect: 4 }))?.party).toEqual([member]);
        });

        it('a two-turn move a member was charging comes back with its aim, and one that does not read is dropped (doc 83 §3.8)', () => {
            const member = { rosterId: 'a', hp: 9, maxHp: 30, pp: [1] };
            const row = (charge: unknown) => ({ ...SKY_TOWER, party: [{ ...member, charge }] }) as PmdRunState;
            const charge = { move: 'Solar Beam', aim: 'up-left' };
            for (const back of [parkedRunOf(record(row(charge))), carriedRunOf(row(charge))]) {
                expect(back?.party).toEqual([{ ...member, charge }]);
            }
            for (const bad of [{ move: 'Solar Beam', aim: 'sideways' }, { move: '', aim: 'up' }, { aim: 'up' }, 'Solar Beam', null]) {
                expect(carriedRunOf(row(bad))?.party).toEqual([member]);
            }
        });

        it('a detail over the bound leaves the knocked-out shinies with the floor\'s tiles, and keeps the salt', () => {
            const state = suspendedRunState({
                ...SKY_TOWER,
                coatSalt: 0x51a7,
                coatsTaken: [2],
                lootedTiles: Array.from({ length: 4000 }, (_, i) => `${i},${i}`),
            })!;
            const detail = state.detail as Record<string, unknown>;
            expect(detail['lootedTiles']).toBeUndefined();
            expect(detail['coatsTaken']).toBeUndefined();
            expect(detail['coatSalt']).toBe(0x51a7);
        });

        it('the boss already taken rides both copies, is kept when the floor\'s own parts are dropped, and is bounded (owner 2026-12-23)', () => {
            const row: PmdRunState = { ...SKY_TOWER, bossTakenFloor: 9 };
            expect(parkedRunOf(record(row))?.bossTakenFloor).toBe(9);
            expect(parkedRunOf(record(SKY_TOWER))).not.toHaveProperty('bossTakenFloor');
            expect(carriedRunOf(row)?.bossTakenFloor).toBe(9);
            const crowded = suspendedRunState({ ...row, lootedTiles: Array.from({ length: 4000 }, (_, i) => `${i},${i}`) })!;
            expect((crowded.detail as Record<string, unknown>)['lootedTiles']).toBeUndefined();
            expect((crowded.detail as Record<string, unknown>)['bossTakenFloor']).toBe(9);
            for (const bad of [0, -1, 1.5, '9', 100001]) {
                expect(parkedRunOf({ ...base, detail: { runSeed: 5, bossTakenFloor: bad } }), String(bad)).not.toHaveProperty('bossTakenFloor');
            }
            // A record with no seed rebuilds other floors, whose boss is another roll
            expect(parkedRunOf({ ...base, detail: { bossTakenFloor: 9 } })).not.toHaveProperty('bossTakenFloor');
        });

        it('the floors its shortcuts skipped ride both copies, also when the floor\'s own parts are dropped (doc 105 §8)', () => {
            const shortcuts = { skipped: 10, landing: 25 };
            const row: PmdRunState = { ...SKY_TOWER, shortcuts };
            expect(parkedRunOf(record(row))?.shortcuts).toEqual(shortcuts);
            expect(parkedRunOf(record(SKY_TOWER))).not.toHaveProperty('shortcuts');
            expect(carriedRunOf(row)).toEqual(row);
            const crowded = suspendedRunState({ ...row, lootedTiles: Array.from({ length: 4000 }, (_, i) => `${i},${i}`) })!;
            expect((crowded.detail as Record<string, unknown>)['shortcuts']).toEqual(shortcuts);
            // Without a seed the floors are others, and the skipped ones are still not walked
            expect(parkedRunOf({ ...base, detail: { shortcuts } })?.shortcuts).toEqual(shortcuts);
            for (const bad of [null, 10, {}, { skipped: 0, landing: 5 }, { skipped: 10 }, { skipped: 10, landing: 11 }, { skipped: 1.5, landing: 25 }, { skipped: 10, landing: 100001 }]) {
                expect(parkedRunOf({ ...base, detail: { runSeed: 5, shortcuts: bad } }), JSON.stringify(bad)).not.toHaveProperty('shortcuts');
                expect(carriedRunOf({ ...row, shortcuts: bad }), JSON.stringify(bad)).not.toHaveProperty('shortcuts');
            }
        });

        it('the order a Pit run set out in rides both copies, also when the floor\'s own parts and the team are dropped (doc 106 §5.3)', () => {
            const pitOrder = { pitDay: '2027-01-04', pitRule: 1 };
            const row: PmdRunState = { ...SKY_TOWER, id: 'the-pit', dungeonId: 'the-pit', mode: 'pit', pitOrder };
            expect(parkedRunOf(record(row))?.pitOrder).toEqual(pitOrder);
            expect(carriedRunOf(row)).toEqual(row);
            // The main quest's order is a word of its own; a row from before the field says none
            expect(carriedRunOf({ ...row, pitOrder: { pitRule: 0 } })?.pitOrder).toEqual({ pitRule: 0 });
            expect(parkedRunOf(record(SKY_TOWER))).not.toHaveProperty('pitOrder');
            const copy = { rosterId: 'r1', species: 'Riolu', dexNo: 447, level: 5, xp: 0, moves: Array.from({ length: 4000 }, () => 'Quick Attack') };
            const bare = suspendedRunState({ ...row, pitParty: [copy] })!.detail as Record<string, unknown>;
            expect(bare).not.toHaveProperty('pitParty');
            expect(bare['pitOrder']).toEqual(pitOrder);
            for (const bad of [null, 1, {}, { pitRule: 1 }, { pitDay: '2027-01-04' }, { pitDay: 'today', pitRule: 1 }, { ...pitOrder, pitRule: 1.5 }]) {
                expect(parkedRunOf({ ...base, detail: { runSeed: 5, pitOrder: bad } }), JSON.stringify(bad)).not.toHaveProperty('pitOrder');
                expect(carriedRunOf({ ...row, pitOrder: bad }), JSON.stringify(bad)).not.toHaveProperty('pitOrder');
            }
        });

        it('who was sent home rides both copies, also when the floor\'s own parts and the team are dropped', () => {
            const row: PmdRunState = { ...SKY_TOWER, sentHome: ['r1', 'r2'] };
            expect(parkedRunOf(record(row))?.sentHome).toEqual(['r1', 'r2']);
            expect(carriedRunOf(row)).toEqual(row);
            expect(parkedRunOf(record(SKY_TOWER))).not.toHaveProperty('sentHome');
            const crowded = suspendedRunState({ ...row, lootedTiles: Array.from({ length: 4000 }, (_, i) => `${i},${i}`) })!;
            expect((crowded.detail as Record<string, unknown>)['sentHome']).toEqual(['r1', 'r2']);
            for (const bad of [null, 1, [], [7], ['']]) {
                expect(carriedRunOf({ ...row, sentHome: bad }), JSON.stringify(bad)).not.toHaveProperty('sentHome');
            }
        });

        it('a beaten shiny still waiting for its answer rides both copies, also when the floor\'s own parts are dropped', () => {
            const recruitAsks = [{ species: 'Zubat', level: 7, moves: ['Absorb'], floor: 9, draw: 4, x: 5, y: 6 }];
            const row: PmdRunState = { ...SKY_TOWER, coatSalt: 77, coatsTaken: [4], recruitAsks };
            expect(parkedRunOf(record(row))?.recruitAsks).toEqual(recruitAsks);
            expect(carriedRunOf(row)?.recruitAsks).toEqual(recruitAsks);
            const crowded = suspendedRunState({ ...row, lootedTiles: Array.from({ length: 4000 }, (_, i) => `${i},${i}`) })!;
            expect((crowded.detail as Record<string, unknown>)['recruitAsks']).toEqual(recruitAsks);
            expect(carriedRunOf({ ...row, recruitAsks: [{ species: 'Zubat' }] })).not.toHaveProperty('recruitAsks');
            expect(parkedRunOf({ ...base, detail: { recruitAsks } })).not.toHaveProperty('recruitAsks');
        });

        it('a device-to-device carry keeps both, and drops what does not read', () => {
            const parked: PmdRunState = { ...SKY_TOWER, coatSalt: 77, coatsTaken: [3] };
            const wire = JSON.parse(JSON.stringify({ suspendedRuns: suspendedRunsForBlob([parked]) })) as { suspendedRuns: unknown };
            expect(blobSuspendedRuns(wire)).toEqual([parked]);
            const malformed = carriedRunOf({ ...SKY_TOWER, coatSalt: 0, coatsTaken: [-2] });
            expect(malformed).not.toHaveProperty('coatSalt');
            expect(malformed).not.toHaveProperty('coatsTaken');
        });
    });

    it("a Pit run's bought moves ride the server copy, so a resume elsewhere is not sold another (doc 97 §3)", () => {
        const pitParty = [{ rosterId: 'leader', species: 'Charmander', dexNo: 4, level: 24, xp: 13_824, moves: ['Ember', 'Dragon Breath'], heldItem: null, tutorMoves: 1 }];
        const state = suspendedRunState({ ...SKY_TOWER, mode: 'pit', pitParty })!;
        const back = (run: SuspendedRunRecord) => parkedRunOf(run)!.pitParty;
        const record: SuspendedRunRecord = { ...state, slot: 1, storedAt: '2026-12-22T13:40:01.000Z' };
        expect(back(record)).toEqual(pitParty);
        const forged = { ...(state.detail as object), pitParty: [{ ...pitParty[0], tutorMoves: 'none' }] };
        expect(back({ ...record, detail: forged } as SuspendedRunRecord)![0]).not.toHaveProperty('tutorMoves');
    });

    it("a Pit run's last restock rides both copies, however deep, so a restored run has no second one (doc 104 §6)", () => {
        const copy = { rosterId: 'leader', species: 'Charmander', dexNo: 4, level: 100, xp: 1_000_000, moves: ['Ember'], heldItem: null };
        const row = (restockFloor: unknown) => ({ ...SKY_TOWER, dungeonId: 'the-pit', id: 'the-pit', mode: 'pit', pitParty: [{ ...copy, restockFloor }] }) as PmdRunState;
        for (const floor of [107, 1216]) {
            const record: SuspendedRunRecord = { ...suspendedRunState(row(floor))!, slot: 1, storedAt: '2026-12-25T13:40:01.000Z' };
            expect(parkedRunOf(record)?.pitParty).toEqual([{ ...copy, restockFloor: floor }]);
            const wire = JSON.parse(JSON.stringify({ suspendedRuns: suspendedRunsForBlob([row(floor)]) })) as { suspendedRuns: unknown };
            expect(blobSuspendedRuns(wire)![0].pitParty).toEqual([{ ...copy, restockFloor: floor }]);
        }
        for (const bad of [0, -1, 107.5, '107']) expect(carriedRunOf(row(bad))?.pitParty, String(bad)).toEqual([copy]);
    });

    it("a Pit run's order rides both copies, a newer build's rule too, so a resume elsewhere lays its floors (doc 106 §5.3)", () => {
        const copy = { rosterId: 'leader', species: 'Charmander', dexNo: 4, level: 24, xp: 1, moves: ['Ember'], heldItem: null };
        const row = (order: object) => ({ ...SKY_TOWER, dungeonId: 'the-pit', id: 'the-pit', mode: 'pit', pitParty: [{ ...copy, ...order }] }) as PmdRunState;
        for (const order of [{ pitDay: '2027-01-04', pitRule: 1 }, { pitDay: '2027-01-04', pitRule: 2 }]) {
            const record: SuspendedRunRecord = { ...suspendedRunState(row(order))!, slot: 1, storedAt: '2027-01-08T13:40:01.000Z' };
            expect(parkedRunOf(record)?.pitParty).toEqual([{ ...copy, ...order }]);
            const wire = JSON.parse(JSON.stringify({ suspendedRuns: suspendedRunsForBlob([row(order)]) })) as { suspendedRuns: unknown };
            expect(blobSuspendedRuns(wire)![0].pitParty).toEqual([{ ...copy, ...order }]);
        }
        for (const bad of [{ pitRule: 1 }, { pitDay: 'today', pitRule: 1 }, { pitDay: '2027-01-04', pitRule: '1' }]) {
            expect(carriedRunOf(row(bad))?.pitParty, JSON.stringify(bad)).toEqual([copy]);
        }
    });

    it('a hand only the parked row knows stays marked in both copies (`parked-hands.ts`)', () => {
        const copy = { rosterId: 'released', species: 'Charmander', dexNo: 4, level: 9, xp: 1, moves: ['Ember'], heldItem: 'zinc_band' };
        const row = (handLive: unknown) => ({ ...SKY_TOWER, dungeonId: 'the-pit', id: 'the-pit', mode: 'pit', pitParty: [{ ...copy, handLive }] }) as PmdRunState;
        const record: SuspendedRunRecord = { ...suspendedRunState(row(true))!, slot: 1, storedAt: '2026-12-26T13:40:01.000Z' };
        expect(parkedRunOf(record)?.pitParty).toEqual([{ ...copy, handLive: true }]);
        expect(carriedRunOf(row(true))?.pitParty).toEqual([{ ...copy, handLive: true }]);
        for (const bad of [false, 1, 'true']) expect(carriedRunOf(row(bad))?.pitParty, String(bad)).toEqual([copy]);
    });

    it('so does what a copy with no roster member holds, or held as it fainted', () => {
        const copy = { rosterId: 'released', species: 'Charmander', dexNo: 4, level: 9, xp: 1, moves: ['Ember'], heldItem: 'zinc_band' };
        const row = (own: object) => ({ ...SKY_TOWER, dungeonId: 'the-pit', id: 'the-pit', mode: 'pit', pitParty: [{ ...copy, ...own }] }) as PmdRunState;
        const own = { handLive: true, handOwn: true, fallenHands: ['iron_thorn'] };
        const record: SuspendedRunRecord = { ...suspendedRunState(row(own))!, slot: 1, storedAt: '2026-12-26T13:40:01.000Z' };
        expect(parkedRunOf(record)?.pitParty).toEqual([{ ...copy, ...own }]);
        expect(carriedRunOf(row(own))?.pitParty).toEqual([{ ...copy, ...own }]);
        for (const bad of [{ handOwn: 1 }, { fallenHands: 'iron_thorn' }, { fallenHands: [] }, { fallenHands: [''] }]) {
            expect(carriedRunOf(row(bad))?.pitParty, JSON.stringify(bad)).toEqual([copy]);
        }
    });

    it('an ordinary run\'s hands ride both copies with its vitals, the mark never without its item', () => {
        const vitals = { rosterId: 'a', hp: 10, maxHp: 20, pp: [3] };
        const row = (hand: object) => ({ ...SKY_TOWER, party: [{ ...vitals, ...hand }] }) as PmdRunState;
        for (const heldItem of ['zinc_band', null]) {
            const hand = { heldItem, handLive: true };
            const record: SuspendedRunRecord = { ...suspendedRunState(row(hand))!, slot: 1, storedAt: '2026-12-26T13:40:01.000Z' };
            expect(parkedRunOf(record)?.party).toEqual([{ ...vitals, ...hand }]);
            expect(carriedRunOf(row(hand))?.party).toEqual([{ ...vitals, ...hand }]);
        }
        for (const bad of [{}, { heldItem: 'zinc_band' }, { handLive: true }, { heldItem: 7, handLive: true }]) {
            expect(carriedRunOf(row(bad))?.party, JSON.stringify(bad)).toEqual([vitals]);
        }
    });

    describe('the story guest standing at the park (bug #7010)', () => {
        const guest = {
            id: 'story-guest-tyranitar',
            level: 34,
            hp: 71,
            maxHp: 112,
            moves: ['crunch', 'rock-slide', 'earthquake'],
            pp: [12, 8, 5],
            moveLinks: [true, false],
        };
        const record = (row: PmdRunState): SuspendedRunRecord => ({ ...suspendedRunState(row)!, slot: 1, storedAt: '2026-12-09T13:40:01.000Z' });

        it('a guest rides the server copy and comes back whole', () => {
            const { id: _id, updatedAt: _at, ...expected } = { ...SKY_TOWER, storyGuest: guest };
            expect(parkedRunOf(record({ ...SKY_TOWER, storyGuest: guest }))).toEqual(expected);
        });

        it('null (no guest) stays null, and absent (parked before v19) stays absent', () => {
            expect(parkedRunOf(record({ ...SKY_TOWER, storyGuest: null }))!.storyGuest).toBeNull();
            expect(parkedRunOf(record(SKY_TOWER))).not.toHaveProperty('storyGuest');
        });

        it('a guest record that does not read is dropped, the rest of the run kept', () => {
            const base = {
                dungeonId: 'sky-tower', floor: 3, belly: 80, loot: [], bag: [], slot: 1 as const,
                suspendedAt: '2026-12-09T13:40:00.000Z', storedAt: '2026-12-09T13:40:01.000Z',
            };
            for (const bad of [
                'tyranitar',
                { ...guest, id: '' },
                { ...guest, level: 0 },
                { ...guest, hp: 'full' },
                { ...guest, moves: ['a', 'b', 'c', 'd', 'e'] },
                { ...guest, pp: [1.5] },
                { ...guest, moveLinks: [true, true, true, true] },
                { level: 34, hp: 1, maxHp: 1, moves: [], pp: [] },
            ]) {
                const row = parkedRunOf({ ...base, detail: { runSeed: 5, turnCount: 9, storyGuest: bad } })!;
                expect(row, JSON.stringify(bad)).not.toHaveProperty('storyGuest');
                expect(row.turnCount).toBe(9);
            }
        });

        it('a detail over the bound leaves the guest out with the party, and keeps the seed', () => {
            const state = suspendedRunState({
                ...SKY_TOWER,
                storyGuest: guest,
                pitParty: Array.from({ length: 200 }, (_, i) => ({
                    rosterId: `copy-${i}`, species: 'x'.repeat(40), dexNo: 1, level: 5, xp: 0, moves: ['tackle'],
                })),
            })!;
            const detail = state.detail as Record<string, unknown>;
            expect(detail['pitParty']).toBeUndefined();
            expect(detail['party']).toBeUndefined();
            expect(detail['storyGuest']).toBeUndefined();
            expect(detail['runSeed']).toBe(4242);
        });
    });
});

/**
 * The device's parked runs in the save blob (`PmdSaveBlob.suspendedRuns`,
 * job 9023): what a save carries, what a restore reads back, and how the
 * cloud copy's runs and the device's are merged.
 */
describe('suspended runs in the save blob', () => {
    const run = (over: Partial<PmdRunState> = {}): PmdRunState => ({
        id: 'sky-tower',
        dungeonId: 'sky-tower',
        runSeed: 4242,
        floorNumber: 12,
        belly: 61,
        inventory: [{ itemKey: 'oran-berry', count: 6 }, { itemKey: 'gold-ribbon', count: 1, sticky: true }],
        status: 'active',
        rescueJobId: null,
        updatedAt: '2026-12-09T13:40:00.000Z',
        ...over,
    });
    const magma = (over: Partial<PmdRunState> = {}) =>
        run({ id: 'magma-cavern', dungeonId: 'magma-cavern', updatedAt: '2026-12-08T10:00:00.000Z', ...over });

    describe('what a save carries (`suspendedRunsForBlob`)', () => {
        it('every plain parked run, newest first, as plain JSON', () => {
            const older = magma({ turnCount: undefined });
            const carried = suspendedRunsForBlob([older, run()]);
            expect(carried.map(row => row.dungeonId)).toEqual(['sky-tower', 'magma-cavern']);
            expect('turnCount' in carried[1], 'an undefined field is no field (canonicalJson refuses one)').toBe(false);
        });

        it('never a run awaiting rescue or the tutorial\'s row', () => {
            expect(suspendedRunsForBlob([
                run({ status: 'awaiting-rescue' }),
                run({ id: TUTORIAL_SKIP_ACTIVITY, dungeonId: TUTORIAL_SKIP_ACTIVITY }),
            ])).toEqual([]);
        });

        it('over the contract\'s bound, the oldest are left out rather than the save refused', () => {
            const looted = (i: number) => Array.from({ length: 4_000 }, (_, n) => `${i},${n}`);
            const rows = Array.from({ length: 12 }, (_, i) =>
                run({ id: `dungeon-${i}`, dungeonId: `dungeon-${i}`, lootedTiles: looted(i), updatedAt: `2026-12-${String(i + 1).padStart(2, '0')}T00:00:00.000Z` }),
            );
            const carried = suspendedRunsForBlob(rows);
            expect(carried.length).toBeGreaterThan(0);
            expect(carried.length).toBeLessThan(rows.length);
            expect(serializedSaveBytes(carried)).toBeLessThanOrEqual(SAVE_LIMITS.suspendedRunsBytes);
            expect(carried[0].dungeonId, 'the newest goes first').toBe('dungeon-11');
            expect(carried.map(row => row.dungeonId)).not.toContain('dungeon-0');
        });
    });

    describe('what a restore reads back (`blobSuspendedRuns`, `carriedRunOf`)', () => {
        it('a round trip through the wire is the same row, its stamp kept', () => {
            const parked = run({
                party: [{ rosterId: 'leader', hp: 40, maxHp: 52, pp: [10, 12] }],
                turnCount: 812,
                lootedTiles: ['3,4'],
                trapUses: { '5,5': 1 },
                money: 1250,
                moveRankPoints: { '33': 4 },
                cafeMeal: { dish: 'berry-stew', floorsLeft: 3 },
                storyDescentBeat: null,
                publicSeed: 17,
                layoutSource: 'salted',
            });
            const wire = JSON.parse(JSON.stringify({ suspendedRuns: suspendedRunsForBlob([parked]) })) as { suspendedRuns: unknown };
            expect(blobSuspendedRuns(wire)).toEqual([parked]);
            expect(blobSuspendedRunKeys(wire)).toEqual([suspendedRunKey(parked)]);
        });

        it('a Pit run on floor 1,500 comes back whole: the Pit has no last floor', () => {
            const pit = run({
                id: 'the-pit',
                dungeonId: 'the-pit',
                mode: 'pit',
                floorNumber: 1500,
                bossTakenFloor: 1500,
                pitParty: [{ rosterId: 'leader', species: 'Riolu', dexNo: 447, level: 100, xp: 1_000_000, moves: ['quick-attack'] }],
            });
            const wire = JSON.parse(JSON.stringify({ suspendedRuns: suspendedRunsForBlob([pit]) })) as { suspendedRuns: unknown };
            expect(blobSuspendedRuns(wire)).toEqual([pit]);
            expect(blobSuspendedRunKeys(wire), 'the stamp says the server was told about it').toEqual([suspendedRunKey(pit)]);
        });

        it('reads every floor a run can be parked on, and no value that is not a floor', () => {
            for (const floorNumber of [1, 999, 1000, PARKED_FLOOR_MAX]) {
                expect(carriedRunOf(run({ floorNumber }))?.floorNumber, String(floorNumber)).toBe(floorNumber);
            }
            for (const floorNumber of [0, -1, 1.5, PARKED_FLOOR_MAX + 1, Number.NaN]) {
                expect(carriedRunOf(run({ floorNumber })), String(floorNumber)).toBeNull();
            }
        });

        it('absent, or not a list, says nothing; an empty list is a save with none', () => {
            expect(blobSuspendedRuns({})).toBeNull();
            expect(blobSuspendedRuns({ suspendedRuns: { 'sky-tower': run() } })).toBeNull();
            expect(blobSuspendedRuns({ suspendedRuns: [] })).toEqual([]);
            expect(blobSuspendedRunKeys({})).toEqual([]);
        });

        it('a row that does not read is left out, and one field that does not read is dropped', () => {
            const rows = blobSuspendedRuns({
                suspendedRuns: [
                    'not a row',
                    { ...run(), runSeed: 'x' },
                    { ...run(), dungeonId: 'x'.repeat(33) },
                    { ...run(), status: 'awaiting-rescue' },
                    { ...run(), dungeonId: TUTORIAL_SKIP_ACTIVITY },
                    { ...run(), updatedAt: 'yesterday' },
                    { ...magma(), party: [{ rosterId: 7 }], inventory: [{ itemKey: 'oran-berry', count: 2 }, { itemKey: '', count: 1 }, { count: 3 }] },
                ],
            });
            expect(rows).toEqual([magma({ inventory: [{ itemKey: 'oran-berry', count: 2 }] })]);
        });

        it('carries the story guest standing at the park, null kept as null, a malformed one dropped (bug #7010)', () => {
            const guest = { id: 'story-guest-chime', level: 22, hp: 40, maxHp: 58, moves: ['confusion'], pp: [18] };
            const withGuest = run({ storyGuest: guest });
            const without = magma({ storyGuest: null });
            const wire = JSON.parse(JSON.stringify({ suspendedRuns: suspendedRunsForBlob([withGuest, without]) })) as { suspendedRuns: unknown };
            expect(blobSuspendedRuns(wire)).toEqual([withGuest, without]);
            expect(carriedRunOf({ ...without, storyGuest: null })!.storyGuest).toBeNull();
            const malformed = carriedRunOf({ ...run(), storyGuest: { ...guest, level: 101 } });
            expect(malformed).not.toBeNull();
            expect(malformed).not.toHaveProperty('storyGuest');
            expect(carriedRunOf(run())).not.toHaveProperty('storyGuest');
        });

        it('two rows of one activity: the newer', () => {
            const newer = run({ updatedAt: '2026-12-10T00:00:00.000Z', floorNumber: 14 });
            expect(blobSuspendedRuns({ suspendedRuns: [run(), newer] })).toEqual([newer]);
        });

        it('every row it reads is one the run store takes, id from its activity', () => {
            const row = carriedRunOf({ ...run(), id: 'something-else', rescueRewardItem: 'gold-ribbon' });
            expect(row?.id).toBe('sky-tower');
            expect(row && 'rescueRewardItem' in row).toBe(false);
        });
    });

    describe('a same-account restore (`mergeSuspendedRuns`)', () => {
        it('a cloud copy from before the field leaves every device run and writes none', () => {
            const local = [run(), magma()];
            expect(mergeSuspendedRuns(local, null, new Set([suspendedRunKey(run())]))).toEqual({ keep: local, adopt: [] });
        });

        it('writes the cloud copy\'s runs of activities the device has none of: rested on device A, restored on B', () => {
            expect(mergeSuspendedRuns([], [run()], new Set())).toEqual({ keep: [], adopt: [run()] });
        });

        it('a device run the server was never told about stays, and wins over the cloud\'s run of its activity', () => {
            const mine = run({ updatedAt: '2026-12-10T00:00:00.000Z', floorNumber: 15 });
            expect(mergeSuspendedRuns([mine], [run()], new Set([suspendedRunKey(run())]))).toEqual({ keep: [mine], adopt: [] });
        });

        it('the cloud copy\'s word wins for a run the server was told about: replaced, or ended', () => {
            const told = new Set([suspendedRunKey(run()), suspendedRunKey(magma())]);
            const playedOn = run({ updatedAt: '2026-12-11T00:00:00.000Z', floorNumber: 18 });
            // Sky Tower was played on elsewhere; Magma Cavern ended elsewhere.
            expect(mergeSuspendedRuns([run(), magma()], [playedOn], told)).toEqual({ keep: [], adopt: [playedOn] });
        });

        it('never keeps a rescue\'s row, whatever the cloud holds', () => {
            expect(mergeSuspendedRuns([run({ status: 'awaiting-rescue' })], [], new Set()).keep).toEqual([]);
        });

        it('the very row the cloud copy holds is the cloud copy\'s, heard of or not', () => {
            const partHome = run({ inventory: [] });
            expect(mergeSuspendedRuns([run(), magma()], [partHome], new Set())).toEqual({ keep: [magma()], adopt: [partHome] });
        });
    });

    describe('before the restore-or-keep question (`cloudRunsToAdopt`)', () => {
        it('writes a cloud run the device has none of, so either answer keeps it', () => {
            expect(cloudRunsToAdopt([], [run()], new Set())).toEqual([run()]);
        });

        it('never one this device ended since the server was told about it', () => {
            expect(cloudRunsToAdopt([], [run()], new Set([suspendedRunKey(run())]))).toEqual([]);
        });

        it('replaces a device run only when the server was told about it, with the cloud\'s newer word on it', () => {
            const playedOn = run({ updatedAt: '2026-12-11T00:00:00.000Z' });
            expect(cloudRunsToAdopt([run()], [playedOn], new Set([suspendedRunKey(run())]))).toEqual([playedOn]);
            expect(cloudRunsToAdopt([run()], [playedOn], new Set()), 'the device\'s own run wins').toEqual([]);
            expect(cloudRunsToAdopt([run()], [run()], new Set([suspendedRunKey(run())])), 'the same run').toEqual([]);
        });

        it('never over a rescue\'s row, and nothing from a cloud copy that says nothing', () => {
            expect(cloudRunsToAdopt([run({ status: 'awaiting-rescue' })], [run({ updatedAt: '2026-12-11T00:00:00.000Z' })], new Set())).toEqual([]);
            expect(cloudRunsToAdopt([], null, new Set())).toEqual([]);
        });
    });

    describe('what the prompt says of a device run (`suspendedRunFate`)', () => {
        const told = new Set([suspendedRunKey(run())]);

        it('kept, ended or lost', () => {
            expect(suspendedRunFate(run(), { sameAccount: true, server: [], accepted: new Set() })).toBe('kept');
            expect(suspendedRunFate(run(), { sameAccount: true, server: null, accepted: told })).toBe('kept');
            expect(suspendedRunFate(run(), { sameAccount: true, server: [run({ updatedAt: '2026-12-11T00:00:00.000Z' })], accepted: told })).toBe('kept');
            expect(suspendedRunFate(run(), { sameAccount: true, server: [], accepted: told })).toBe('ended');
            expect(suspendedRunFate(run(), { sameAccount: false, server: [run()], accepted: new Set() })).toBe('lost');
        });

        it('a note for a run ended elsewhere says so', () => {
            expect(suspendedRunNote(run(), false, true)).toEqual({
                dungeonId: 'sky-tower', floor: 12, items: 7, keptOnCloudChoice: false, endedElsewhere: true,
            });
            expect('endedElsewhere' in suspendedRunNote(run(), true, true)).toBe(false);
        });
    });
});
