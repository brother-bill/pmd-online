import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import type { PmdRunState } from '../../../core/services/database/database.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { CARRIED_WALLET, type CarriedWallet } from '../lib/carried-wallet';
import { DungeonStateManager } from '../lib/dungeon-state';
import type { PitTutorChoice, PitTutorSheet } from '../lib/progression/pit-tutor';
import { buildRestFloor } from '../lib/secret-room/rest-floor-builder';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { PPTracker } from '../lib/turn-system/pp-tracker';
import type { TileInteractionHandler } from '../lib/turn-system/tile-interaction-handler';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonRunService } from '../services/dungeon-run.service';

/**
 * Electivire's counter on a Pit rest floor through the scene (doc 97 §3): the
 * real `openBazaarStall`, `quicksaveRun` and `resolveStairsVote` over a real
 * run service, turn store and engine. The dialog is a stand-in the test
 * answers with what `pit-tutor-dialog.component.spec.ts` proves it closes with.
 */
const PRICE = BALANCE.pitRest.relearnCost;
const LEADER = ['Scratch', 'Growl', 'Dragon Breath', 'Smokescreen'];
const ALLY = ['Tackle', 'Growl'];
const REST_FLOOR = 22;
const LEADER_ORDER: PitTutorChoice = { memberId: 'player', move: 'Ember', forget: 'Growl' };
const ALLY_ORDER: PitTutorChoice = { memberId: 'ally-1', move: 'Growth', forget: null };

type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call => (DungeonScene.prototype as unknown as Record<string, Call>)[name];

interface Counter {
    readonly sheet: PitTutorSheet;
    closed: boolean;
    /** What the player does: an order, or nothing. */
    answer(choice?: PitTutorChoice | null): void;
}

function body(id: string, speciesName: string, moves: string[], x: number): DungeonEntity {
    return {
        id, speciesName, pokemonId: '0001', position: { x, y: 1 }, direction: 'down',
        stats: createEntityStats(speciesName, 20), moves: [...moves],
        isPlayer: id === 'player', isAlly: id !== 'player', statuses: [], heldItem: null,
    } as unknown as DungeonEntity;
}

describe("the Pit relearner's counter in the scene", () => {
    let run: DungeonRunService;
    let store: InstanceType<typeof DungeonTurnStore>;
    let walletRead: Promise<number>;
    const debits: number[] = [];

    beforeEach(() => {
        debits.length = 0;
        walletRead = Promise.resolve(400);
        const wallet: CarriedWallet = { read: () => walletRead, debit: amount => void debits.push(amount) };
        TestBed.configureTestingModule({ providers: [{ provide: CARRIED_WALLET, useValue: wallet }] });
        run = TestBed.inject(DungeonRunService);
        store = TestBed.inject(DungeonTurnStore);
        run.startPitRun(7);
        run.pitAdvanceTo(REST_FLOOR);
        store.startDungeon();
        while (store.floorNumber() < REST_FLOOR) store.advanceFloor();
        store.earnRunMoney(300);
    });
    afterEach(() => vi.restoreAllMocks());

    /** `stubborn`: closing the dialog does not settle it, so an answer can still land after it. */
    async function restFloor(opts: { party?: boolean; stubborn?: boolean } = {}) {
        await store.refreshWallet();
        const leader = body('player', 'Charmander', LEADER, 1);
        const ally = body('ally-1', 'Bulbasaur', ALLY, 2);
        const grid = new EntityGrid();
        grid.add(leader);
        grid.add(ally);
        const room = buildRestFloor(1);
        const state = new DungeonStateManager();
        state.setBazaarStall(room.keeper.x, room.keeper.y, room.keeper);
        const engine = new TurnEngine(store, grid, { getTileAt: () => ({ type: 1 }) } as never, leader as never, state);
        const { ppTracker } = engine as unknown as { ppTracker: PPTracker };
        for (const member of [leader, ally]) ppTracker.initEntity(member.id, member.moves);

        const counters: Counter[] = [];
        const saveRunState = vi.fn(async (_row: PmdRunState) => undefined);
        const updateRosterEntry = vi.fn();
        const publishSoon = vi.fn();
        const setMoveDecision = vi.fn<(open: boolean) => void>();
        const performFloorAdvance = vi.fn(async () => undefined);
        const scene: Record<string, unknown> = Object.assign(Object.create(DungeonScene.prototype) as object, {
            run,
            dungeonTurnStore: store,
            dungeonState: state,
            turnEngine: engine,
            entityGrid: grid,
            playerAdapter: leader,
            leaderEntry: { id: 'roster-char', species: 'Charmander', dexNo: 4 },
            allyRoster: new Map([['ally-1', { id: 'roster-bulba', species: 'Bulbasaur', dexNo: 1 }]]),
            enemies: [],
            pendingVitalsRestore: null,
            pitResumeParty: null,
            db: { saveRunState },
            saveService: { updateRosterEntry },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            session: { isActive: () => opts.party === true, updateLocalStatus: vi.fn() },
            scene: { isActive: () => true },
            // The party has left whatever is open here: a host from before the
            // wait, or its word given first. The wait is `pit-party-wait.spec.ts`'s.
            floorSync: {
                partyLeavesTogether: () => false,
                partyExit: () => ({ deciding: [], leave: null }),
                dropsActions: () => false,
                setMoveDecision,
                askToLeave: vi.fn(),
            },
            inputDevice: { idleMs: () => 0 },
            moveWaitNotice: { show: vi.fn() },
            snapshotPartyVitals: () => [],
            performFloorAdvance,
            leavingQuestion: null,
            leavingQuestionBuild: 0,
            stairsVote: null,
            dialogService: {
                open: (_component: unknown, { data }: { data: PitTutorSheet }) => {
                    const closed = new Subject<PitTutorChoice | null | undefined>();
                    const settle = (choice?: PitTutorChoice | null) => {
                        closed.next(choice);
                        closed.complete();
                    };
                    const counter: Counter = { sheet: data, closed: false, answer: settle };
                    counters.push(counter);
                    return {
                        closed,
                        close: () => {
                            counter.closed = true;
                            if (!opts.stubborn) settle();
                        },
                    };
                },
            },
        });
        Object.defineProperty(scene, 'partyPresence', { value: { publishSoon } });
        engine.onBazaarStall = async kind => method('openBazaarStall').call(scene, kind) as Promise<string | null | undefined>;
        const { tileHandler } = engine as unknown as { tileHandler: TileInteractionHandler };
        const walkUp = () => method('openBazaarStall').call(scene, 'tutor') as Promise<string | null | undefined>;
        /** The dialog of the `n`th walk up, once the wallet and the stock are read. */
        const counter = (n = 1) => vi.waitFor(() => {
            expect(counters).toHaveLength(n);
            return counters[n - 1];
        });
        const standing = () => ({
            moves: [[...leader.moves], [...ally.moves]],
            carried: store.carriedMoney(),
            debits: [...debits],
            left: run.tutorMovesLeft(),
            saves: saveRunState.mock.calls.length,
        });
        const vote = () => {
            scene['stairsVote'] = { floor: REST_FLOOR, ready: new Set(), endsAt: 0 };
            return method('resolveStairsVote').call(scene) as Promise<void>;
        };
        return {
            scene, engine, room, leader, ally, tileHandler, counters, counter, walkUp, standing, vote,
            saveRunState, updateRosterEntry, publishSoon, performFloorAdvance, setMoveDecision,
        };
    }

    it.each([
        ['the leader', LEADER_ORDER, [['Scratch', 'Ember', 'Dragon Breath', 'Smokescreen'], ALLY]],
        ['an ally', ALLY_ORDER, [LEADER, ['Tackle', 'Growl', 'Growth']]],
    ] as const)('teaches %s and parks the move with the lower purse, the roster untouched', async (_, order, moves) => {
        const floor = await restFloor();
        const visit = floor.walkUp();
        const { sheet, answer } = await floor.counter();
        expect(sheet.members.map(member => member.id)).toEqual(['player', 'ally-1']);
        expect(sheet).toMatchObject({ money: 700, movesLeft: BALANCE.pitRest.movesPerRun });
        answer(order);

        expect(await visit).toBe(order.move);
        expect([floor.leader.moves, floor.ally.moves]).toEqual(moves);
        // This run's Poké first, then the wallet
        expect(store.runMoney()).toBe(0);
        expect(debits).toEqual([PRICE - 300]);

        expect(floor.saveRunState).toHaveBeenCalledOnce();
        const parked = floor.saveRunState.mock.calls[0][0];
        expect(parked).toMatchObject({ mode: 'pit', floorNumber: REST_FLOOR, money: 0 });
        expect(parked.pitParty!.map(member => member.moves)).toEqual(moves);
        expect(floor.updateRosterEntry).not.toHaveBeenCalled();
        // Alone, there is nobody to tell
        expect(floor.publishSoon).not.toHaveBeenCalled();
    });

    it("the run's one purchase survives a reload", async () => {
        const floor = await restFloor();
        const visit = floor.walkUp();
        (await floor.counter()).answer(LEADER_ORDER);
        await visit;
        expect(run.tutorMovesLeft()).toBe(BALANCE.pitRest.movesPerRun - 1);
        const parked = floor.saveRunState.mock.calls[0][0];
        expect(parked.pitParty![0]).not.toHaveProperty('pitRule');

        run.startPitRun(7);
        expect(run.tutorMovesLeft()).toBe(BALANCE.pitRest.movesPerRun);
        run.resumeSaved(parked);
        expect(run.tutorMovesLeft()).toBe(BALANCE.pitRest.movesPerRun - 1);
    });

    it("a save names the order the run's dungeons come in, on the leader's row (doc 106 §5.3)", async () => {
        const order = { pitDay: '2027-01-04', pitRule: 1 };
        run.startPitRun(7, order);
        run.pitAdvanceTo(REST_FLOOR);
        const floor = await restFloor();
        const visit = floor.walkUp();
        (await floor.counter()).answer(LEADER_ORDER);
        await visit;
        const [leader, partner] = floor.saveRunState.mock.calls[0][0].pitParty!;
        expect(leader).toMatchObject({ ...order, tutorMoves: 1 });
        for (const field of ['pitDay', 'pitRule']) expect(partner).not.toHaveProperty(field);
    });

    it('left without an order, changes nothing and saves nothing', async () => {
        const floor = await restFloor();
        const before = floor.standing();
        const visit = floor.walkUp();
        (await floor.counter()).answer();
        expect(await visit).toBeNull();
        expect(floor.standing()).toEqual(before);
    });

    it('opens again on a second walk up, not while the leader stays beside him', async () => {
        const floor = await restFloor();
        const { keeper, spawn } = floor.room;
        const step = (at: { x: number; y: number }) => {
            floor.leader.position = at;
            return floor.tileHandler.checkTile(floor.leader, at, floor.engine);
        };
        const visit = (kind: string | undefined) =>
            (floor.engine as unknown as { visitBazaarStall(kind?: string): Promise<boolean> }).visitBazaarStall(kind);
        for (const n of [1, 2]) {
            const there = step({ x: keeper.x, y: keeper.y + 1 });
            expect(there).toMatchObject({ type: 'bazaar-stall', stallKind: 'tutor' });
            const talk = visit(there.stallKind);
            (await floor.counter(n)).answer();
            expect(await talk).toBe(false);
            expect(step({ x: keeper.x + 1, y: keeper.y + 1 }).type).not.toBe('bazaar-stall');
            // The walk from the entrance to the stairs is out of his reach
            expect(step({ x: keeper.x, y: spawn.y }).type).not.toBe('bazaar-stall');
        }
    });

    it('in a party, the buyer tells the others about the new move', async () => {
        const floor = await restFloor({ party: true });
        const visit = floor.walkUp();
        (await floor.counter()).answer(LEADER_ORDER);
        await visit;
        expect(floor.publishSoon).toHaveBeenCalledOnce();
    });

    it.each([
        ['closes it', false],
        ['drops the order that lands after it', true],
    ])('in a party, a stairs vote resolving with the counter open %s and charges nothing', async (_, stubborn) => {
        const floor = await restFloor({ party: true, stubborn });
        const before = floor.standing();
        const visit = floor.walkUp();
        const counter = await floor.counter();
        await floor.vote();
        expect(counter.closed).toBe(true);
        expect(floor.performFloorAdvance).toHaveBeenCalledOnce();
        if (stubborn) counter.answer(LEADER_ORDER);
        // Undefined: no visit to record, unlike a counter left by the player
        expect(await visit).toBeUndefined();
        expect(floor.standing()).toEqual(before);
        expect(floor.publishSoon).not.toHaveBeenCalled();
    });

    it('is a move decision for the party from the step beside him to its close (doc 97 §5.1)', async () => {
        const floor = await restFloor({ party: true });
        const visit = floor.walkUp();
        expect(floor.setMoveDecision.mock.calls).toEqual([[true, false]]);
        (await floor.counter()).answer(null);
        await visit;
        await vi.waitFor(() => expect(floor.setMoveDecision.mock.calls).toEqual([[true, false], [false]]));
    });

    it('a vote resolving while the wallet is still being read opens no counter at all', async () => {
        const floor = await restFloor({ party: true });
        let read!: (money: number) => void;
        walletRead = new Promise(resolve => (read = resolve));
        const visit = floor.walkUp();
        await floor.vote();
        read(400);
        expect(await visit).toBeUndefined();
        expect(floor.counters).toEqual([]);
    });

    it('the floor torn down by anything else closes it too', async () => {
        const floor = await restFloor();
        const before = floor.standing();
        const visit = floor.walkUp();
        const counter = await floor.counter();
        method('retireLeavingQuestion').call(floor.scene);
        expect(counter.closed).toBe(true);
        expect(await visit).toBeUndefined();
        expect(floor.standing()).toEqual(before);
    });
});
