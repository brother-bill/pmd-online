import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The scene's module graph wraps a Phaser emitter at import: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';

import type { BossFloor } from './boss-floor';
import { DungeonScene } from './dungeon.scene';
import { BossArenaBackdrop } from '../lib/boss/boss-arena-backdrop';
import type { BossArena } from '../lib/boss/boss-arena-builder';
import { DungeonStateManager } from '../lib/dungeon-state';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonRunService } from '../services/dungeon-run.service';
import { initialFloorState, type FloorSimState } from '../../multiplayer/lib/floor-state';
import { parseRunStart } from '../../multiplayer/lib/parse';
import type { FloorEvent, RunStartPayload } from '../../multiplayer/lib/protocol';
import { bossSceneId, type ScenePhase } from '../../multiplayer/lib/scene-sync';
import { FloorSyncService } from '../../multiplayer/services/floor-sync.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { HubWorldScene } from '../../town/scenes/hub-world/hub-world.scene';
import type { PmdRunState } from '../../../core/services/database/database.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { PIT_BOSS_INTERVAL, PIT_ID, pitBossLevel, pitSegmentDef } from '../../../shared/config/pit-config';
import { RAID_FLOORS } from '../../../shared/config/raid-config';
import { bossWasTaken, withBossTaken, type BossMet, type PmdBossesTakenRecord } from '../../../shared/lib/boss-taken/boss-taken';
import { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';
import { resetGameplayRng } from '../../../shared/lib/util/rng';
import { FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

/**
 * A reload in a party's boss fight (player report 2026-12-24, a party of five
 * on Zapdos): "suddenly the boss fight was in a normal dungeon floor, complete
 * with stairs we were able to go down. The floor number kept going up and
 * Zapdos was the only enemy."
 *
 * Two faults made it. The reloaded member was told the arena's floor NUMBER
 * and nothing else, so its page generated an ordinary floor of that number,
 * with stairs, under a party standing in the arena. Its step on those stairs
 * opened the stairs vote for a number the arena shares, so the arena's members
 * followed it, onto a generated floor whose run still said "boss floor": the
 * boss spawned in the maze, and its stairs led to another such floor.
 *
 * A Pit run parked on a trial's floor takes the same way back in, alone or for
 * its party: the resume built an ordinary floor of that number, and the trial
 * and its shiny were gone.
 *
 * The town's own `followPartyRun`, the answer through `parseRunStart` as JSON,
 * the real run service, the scene's own `onCreate`, stairs and floor builds,
 * and the real floor sync for the fight that is joined.
 */

const DEF = getDungeonById('mt-thunder')!;
const LAST = DEF.floors;
const ARENA = LAST + 1;
const SEED = 7919;
const STOP = new Error('far enough: the bag comes next');
const WEEK = { weekKey: '2026-W52', raid: { boss: 'Rayquaza', dexNo: 384, sourceDungeonId: DEF.id }, source: 'local' };

type Call = (...args: unknown[]) => unknown;
const call = <T = unknown>(scene: object, name: string, ...args: unknown[]): T =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name].call(scene, ...args) as T;

/** Whatever a floor build reaches that is art, sound or a menu: it does nothing. */
const inert: unknown = new Proxy(function inertFn() { /* inert */ }, {
    get: (_t, key) => {
        if (key === 'then') return undefined;
        if (key === Symbol.toPrimitive) return () => '';
        return key === Symbol.iterator ? () => [][Symbol.iterator]() : inert;
    },
    apply: () => inert,
});

const orInert = <T extends object>(own: T): T =>
    new Proxy(own, { get: (t, key, r) => (key in t ? Reflect.get(t, key, r) as unknown : inert) });

/** The scene fields a build reads as "not set": the inert stand-in would read as set. */
const UNSET = {
    detourPending: undefined, secretRoom: undefined, dojoArena: undefined, bossArena: undefined, bossBackdrop: undefined,
    bossFloorController: undefined, stairsVote: null, waitingAtStairs: false, player: undefined, turnEngine: undefined,
    playerAdapter: undefined, tutorialMemoryLayout: undefined, visitTileset: undefined, pitWait: undefined,
    itemManager: undefined, leaderEntry: undefined, pendingVitalsRestore: null, turnsOnFloorCarry: undefined,
};

const newRun = () => TestBed.runInInjectionContext(() => new DungeonRunService());

type Mode = 'expedition' | 'raid' | 'pit';
const ARENA_OF: Record<Mode, number> = { expedition: ARENA, raid: RAID_FLOORS + 1, pit: PIT_BOSS_INTERVAL };

/** A member standing in the arena, the way the stairs put it there. */
function inArena(mode: Mode = 'expedition'): DungeonRunService {
    const run = newRun();
    if (mode === 'pit') {
        run.startPitRun(SEED);
        run.pitAdvanceTo(PIT_BOSS_INTERVAL);
    } else if (mode === 'raid') run.startRaidRun(WEEK as Parameters<DungeonRunService['startRaidRun']>[0], SEED);
    else run.startRun(DEF, SEED);
    run.enterBossFloor();
    return run;
}

const wire = (told: RunStartPayload): RunStartPayload => parseRunStart(JSON.parse(JSON.stringify(told)))!;

/** The reloaded page (or the late joiner's) follows the answer, with `parked` in its save. */
async function rejoin(told: RunStartPayload, parked: PmdRunState[] = []): Promise<DungeonRunService> {
    const run = newRun();
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        bagExtras: { moveOnSetOut: async () => undefined },
        run,
        session: { isActive: () => true },
        db: { listRunStates: async () => parked },
        raidSchedule: { resolve: async () => WEEK },
        runDisplayName: () => 'Mt. Thunder',
        closeGateUi: () => undefined,
        signalCarriedRescues: () => undefined,
        changeScene: async () => undefined,
    });
    const blocked = await (HubWorldScene.prototype as unknown as Record<string, Call>)['followPartyRun'].call(hub, wire(told), true);
    expect(blocked).toBeNull();
    return run;
}

interface Built { floor: number; arena: boolean; stairs: number }
interface Fields { bossArena?: BossArena; dungeonState: DungeonStateManager; bossFloor: BossFloor; stairsVote: unknown }

/** One member's dungeon scene; `built` is every floor it put its leader on. */
function sceneOf(run: DungeonRunService, over: object = {}) {
    const built: Built[] = [];
    const spawns: object[] = [];
    const store = TestBed.runInInjectionContext(() => new DungeonTurnStore());
    const own = Object.assign(Object.create(DungeonScene.prototype) as object, UNSET, {
        run,
        dungeonTurnStore: store,
        sceneVisit: {},
        currentMapName: DEF.tileset,
        session: orInert({ isActive: () => true, selfId: 'me', peers: () => [], peersOnFloor: () => [{ peerId: 'reloaded' }] }),
        scene: { isActive: () => true },
        floorTileset: async (mapName: string) => ({ mapName }),
        placeStairSprites: () => undefined,
        fadeToBlack: async () => true,
        cleanupTurnSystem: () => undefined,
        spawnLeader: (x: number, y: number) => void spawns.push({ x, y }),
        resolveMpSpawn: (x: number, y: number) => ({ x, y }),
        visitCheck: () => () => undefined,
        initTurnSystem: async (_x: number, _y: number, fresh = true) => void built.push({
            floor: fresh ? run.peekResumeFloor() : store.floorNumber(),
            arena: call<boolean>(scene, 'inBossArena'),
            stairs: fields.dungeonState.getStairLocations().length,
        }),
        ...over,
    });
    const scene: object = orInert(own);
    const fields = scene as unknown as Fields;
    /** Stand on the last regular floor, as if walked to. */
    const onFloor = (floor: number) => {
        store.startDungeon();
        store.jumpToFloor(floor);
        fields.dungeonState = new DungeonStateManager();
    };
    return { scene, fields, store, built, spawns, onFloor };
}

const arenaAt = (floor: number): Built => ({ floor, arena: true, stairs: 0 });

beforeEach(() => {
    TestBed.configureTestingModule({});
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    // The painting is art only
    vi.spyOn(BossArenaBackdrop.prototype, 'show').mockResolvedValue(undefined);
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    resetGameplayRng();
});

const row = (over: Partial<PmdRunState> = {}): PmdRunState => ({
    id: DEF.id, dungeonId: DEF.id, runSeed: SEED, floorNumber: ARENA, belly: 70, inventory: [], status: 'active',
    lootedTiles: ['2,2'], trapUses: { '3,3': 1 }, updatedAt: '2026-12-24T03:07:00.000Z',
    ...over,
});

describe('a member who reloads in the boss arena comes back to the arena', () => {
    it.each<Mode>(['expedition', 'raid', 'pit'])('%s: the same floor number, the arena\'s tiles, no stairs', async mode => {
        const guest = await rejoin(inArena(mode).describeForParty(ARENA_OF[mode])!);
        const { scene, built, fields, spawns } = sceneOf(guest);
        await call(scene, 'onCreate');
        expect(built).toEqual([arenaAt(ARENA_OF[mode])]);
        expect(spawns).toEqual([{ ...fields.bossArena!.playerSpawn }]);
        expect(guest.isJoiningInProgress()).toBe(true);
    });

    it('with its own save of the run, parked in the arena or on the floor behind it', async () => {
        for (const floorNumber of [ARENA, LAST]) {
            const guest = await rejoin(inArena().describeForParty(ARENA)!, [row({ floorNumber })]);
            expect(guest.hasResume()).toBe(true);
            const { scene, built } = sceneOf(guest);
            await call(scene, 'onCreate');
            expect(built).toEqual([arenaAt(ARENA)]);
        }
    });

    it('told by a member still walking in: the run says boss floor before its floor number moves', async () => {
        const told = inArena().describeForParty(LAST)!;
        expect(told).toMatchObject({ floor: ARENA, arena: true });
    });

    it('told by another member who is itself still loading in, whose presence says floor 1', async () => {
        const first = await rejoin(inArena().describeForParty(ARENA)!);
        const told = first.describeForParty(1)!;
        expect(told).toMatchObject({ floor: ARENA, arena: true });
        const { scene, built } = sceneOf(await rejoin(told));
        await call(scene, 'onCreate');
        expect(built).toEqual([arenaAt(ARENA)]);
    });

    it('told by a build that names only the floor: one past the last is the arena', async () => {
        const { arena: _arena, ...old } = inArena().describeForParty(ARENA)!;
        const { scene, built } = sceneOf(await rejoin(old));
        await call(scene, 'onCreate');
        expect(built).toEqual([arenaAt(ARENA)]);
    });

    it('a party on a regular floor is joined on that floor, the last one included', async () => {
        for (const floor of [2, LAST]) {
            const host = newRun();
            host.startRun(DEF, SEED);
            const told = host.describeForParty(floor)!;
            expect(told).not.toHaveProperty('arena');
            const { scene, built } = sceneOf(await rejoin(told));
            await call(scene, 'onCreate');
            expect(built).toEqual([{ floor, arena: false, stairs: expect.any(Number) }]);
            expect(built[0].stairs).toBeGreaterThan(0);
        }
    });

    it('a Pit party on an ordinary floor of the trial\'s number (it paid, or an older build resumed it) is joined there', async () => {
        const host = newRun();
        host.startPitRun(SEED);
        host.pitAdvanceTo(PIT_BOSS_INTERVAL);
        const { scene, built } = sceneOf(await rejoin(host.describeForParty(PIT_BOSS_INTERVAL)!));
        await call(scene, 'onCreate');
        expect(built[0]).toMatchObject({ floor: PIT_BOSS_INTERVAL, arena: false });
    });
});

// ─── A Pit run parked on a trial's floor (owner 2026-12-24: every 100th floor's shiny is guaranteed) ───

describe.each([PIT_BOSS_INTERVAL, PIT_BOSS_INTERVAL * 2])('a Pit run parked on trial floor %i', FLOOR => {
    // Not about registering: `recruit-yes-reload.spec.ts` is
    useRecruitReceipts(false);
    const COATS = 4242;
    const met: BossMet = { dungeonId: PIT_ID, runSeed: SEED, coatSalt: COATS, floor: FLOOR };
    const pitRow = (over: Partial<PmdRunState> = {}) =>
        row({ id: PIT_ID, dungeonId: PIT_ID, floorNumber: FLOOR, mode: 'pit', coatSalt: COATS, lootedTiles: [], trapUses: {}, ...over });

    /** One player's save: the parked rows, the marks and the roster, across reloads. */
    function save(over: Partial<PmdRunState> = {}, taken?: PmdBossesTakenRecord) {
        const db = new FakeDatabaseService();
        const roster: { species: string; shiny?: boolean }[] = [];
        let marks = taken;
        const parked = db.saveRunState(pitRow(over));
        const saveService = {
            wasBossTaken: async (boss: BossMet) => bossWasTaken(marks, boss),
            noteBossTaken: async (boss: BossMet, on: boolean) => { marks = withBossTaken(marks, boss, on); },
            canAddToRoster: async () => true,
            addToRoster: async (species: string, _level: number, o: { shiny?: boolean }) => void roster.push({ species, shiny: o.shiny }),
        };
        const hubOf = (run: DungeonRunService, session: object) => Object.assign(Object.create(HubWorldScene.prototype) as object, {
            bagExtras: { moveOnSetOut: async () => undefined },
            run, session, db, save: saveService,
            pitPartyReady: async () => true,
            gatheringLine: { during: (work: Promise<unknown>) => work },
            rejoin: { partyInRun: async () => null },
            settleFloorBoosts: async () => undefined,
            runDisplayName: () => 'the Pit',
            closeGateUi: () => undefined,
            changeScene: async () => undefined,
        });
        const town = (name: string, hub: object, ...args: unknown[]) =>
            (HubWorldScene.prototype as unknown as Record<string, Call>)[name].call(hub, ...args);
        return {
            roster, saveService,
            row: async () => (await parked, (await db.getRunState(PIT_ID)) as PmdRunState),
            /** The board's Resume, alone or for a party; `start` is what the party hears. */
            async resume(party = false) {
                await parked;
                const run = newRun();
                const sent: RunStartPayload[] = [];
                const session = {
                    isActive: () => party,
                    broadcastRunStart: (dungeonId: string, runSeed: number, extras: object) => void sent.push(wire({ dungeonId, runSeed, ...extras })),
                };
                await town('launchFrozenPit', hubOf(run, session), await db.getRunState(PIT_ID));
                return { run, start: sent[0] };
            },
            async follow(start: RunStartPayload, inProgress = false) {
                await parked;
                const run = newRun();
                expect(await town('followPartyRun', hubOf(run, { isActive: () => true }), start, inProgress)).toBeNull();
                return run;
            },
            /** The real win of this floor's fight, up to the next floor. */
            async win(run: DungeonRunService) {
                const advanceFloor = vi.fn(async () => undefined);
                const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
                    run, db, saveService, auth: { isSignedIn: () => true },
                    crashReports: { reportRejection: () => () => undefined },
                    session: { isActive: () => false, peers: () => [] },
                    dungeonTurnStore: { addMessage: vi.fn(), floorNumber: () => FLOOR, resumeDungeon: vi.fn() },
                });
                Object.defineProperty(scene, 'advanceFloor', { value: advanceFloor });
                expect(await (scene as unknown as Fields).bossFloor.handlePitBossVictory()).toBe('continue');
                expect(advanceFloor).toHaveBeenCalledOnce();
            },
        };
    }

    /** The visit's first floor, built by the scene. */
    async function stand(run: DungeonRunService, alone = false) {
        const h = sceneOf(run, alone ? { session: orInert({ isActive: () => false, selfId: 'me', peers: () => [], peersOnFloor: () => [] }) } : {});
        await call(h.scene, 'onCreate');
        expect(h.built).toHaveLength(1);
        return h.built[0];
    }
    const onOrdinary = (built: Built) => {
        expect(built).toMatchObject({ floor: FLOOR, arena: false });
        expect(built.stairs).toBeGreaterThan(0);
    };

    beforeEach(() => {
        vi.spyOn(CutsceneDirector.prototype, 'flashWhite').mockResolvedValue(undefined);
    });

    it.each<[string, Partial<PmdRunState>]>([
        ['before the fight', {}],
        ['during it', { party: [{ rosterId: 'r1', hp: 3, maxHp: 90, pp: [1] }], turnsOnFloor: 40 }],
        ['by a build that put it on an ordinary floor', { lootedTiles: ['2,2'], shopHostile: true }],
        ['after an earlier trial paid', { bossTakenFloor: FLOOR - PIT_BOSS_INTERVAL }],
    ])('%s: comes back to the arena and its boss', async (_when, over) => {
        const { run } = await save(over).resume();
        expect(await stand(run, true)).toEqual(arenaAt(FLOOR));
        expect(run.dungeon()).toBe(pitSegmentDef(FLOOR));
        expect(run.bossLevel()).toBe(pitBossLevel(FLOOR));
        expect(run.onBossFloor()).toBe(true);
    });

    it('pays once: won after the reload, and a reload before the next floor is saved finds an ordinary floor', async () => {
        const s = save();
        const first = await s.resume();
        expect(await stand(first.run, true)).toEqual(arenaAt(FLOOR));
        await s.win(first.run);
        expect(s.roster).toEqual([{ species: pitSegmentDef(FLOOR).boss.species, shiny: true }]);
        expect((await s.row()).bossTakenFloor).toBe(FLOOR);

        const again = await s.resume();
        onOrdinary(await stand(again.run, true));
        // Whatever would still win a fight there pays nothing
        await s.win(again.run);
        expect(s.roster).toHaveLength(1);
    });

    it('is not fought again when only the save says it paid, and is when the save cannot be read', async () => {
        const paid = save({}, withBossTaken(undefined, met, true));
        onOrdinary(await stand((await paid.resume()).run, true));

        const unread = save();
        vi.spyOn(unread.saveService, 'wasBossTaken').mockRejectedValue(new Error('the save is closed'));
        const reported = vi.fn();
        const run = newRun();
        run.startPitRun(SEED);
        run.pitAdvanceTo(FLOOR);
        run.setCoatSalt(COATS);
        await (HubWorldScene.prototype as unknown as Record<string, Call>)['settleTrialPaid'].call(
            { run, save: unread.saveService, crashReports: { reportRejection: () => reported } }, FLOOR);
        expect(reported).toHaveBeenCalledOnce();
        expect(run.owesTrial(FLOOR)).toBe(true);
    });

    it('Try again on a build that failed comes back the same way', async () => {
        for (const over of [{}, { bossTakenFloor: FLOOR }]) {
            const run = newRun();
            run.startPitRun(SEED);
            run.pitAdvanceTo(FLOOR);
            run.resumeSaved(pitRow(over));
            const built = await stand(run, true);
            if ('bossTakenFloor' in over) onOrdinary(built);
            else expect(built).toEqual(arenaAt(FLOOR));
        }
    });

    it('the floors around it are ordinary ones, as they were', async () => {
        for (const floorNumber of [FLOOR - 1, FLOOR + 1]) {
            const { run, start } = await save({ floorNumber }).resume(true);
            expect(start).not.toHaveProperty('arena');
            expect(await stand(run)).toMatchObject({ floor: floorNumber, arena: false });
        }
    });

    it('in a party: everybody the resume brings stands in the arena, and so does who joins late', async () => {
        const host = await save().resume(true);
        expect(host.start).toMatchObject({ floor: FLOOR, arena: true });
        expect(await stand(host.run)).toEqual(arenaAt(FLOOR));
        // With no copy of the run, its own, one from the floor before, and one whose trial paid
        const guests = [save({ runSeed: SEED + 1, dungeonId: DEF.id, id: DEF.id }), save(), save({ floorNumber: FLOOR - 1 }), save({ bossTakenFloor: FLOOR })];
        const runs: DungeonRunService[] = [];
        for (const guest of guests) {
            const run = await guest.follow(host.start);
            expect(await stand(run)).toEqual(arenaAt(FLOOR));
            runs.push(run);
        }
        // Told by the host, or by a guest
        for (const teller of [host.run, runs[0]]) {
            const late = await save().follow(wire(teller.describeForParty(FLOOR)!), true);
            expect(await stand(late)).toEqual(arenaAt(FLOOR));
        }
        // Each is paid by their own record
        for (const [i, guest] of guests.entries()) await guest.win(runs[i]);
        expect(guests.map(guest => guest.roster.length)).toEqual([1, 1, 1, 0]);
    });

    it('in a party whose starter\'s trial paid, or whose starter\'s build does not say: everybody on the ordinary floor', async () => {
        const paid = await save({ bossTakenFloor: FLOOR }).resume(true);
        expect(paid.start).not.toHaveProperty('arena');
        onOrdinary(await stand(paid.run));
        const { arena: _arena, ...older } = (await save().resume(true)).start;
        for (const start of [paid.start, older]) onOrdinary(await stand(await save().follow(start)));
    });
});

describe('what a member who joined in the arena parks', () => {
    /** The real floor entry up to the bag; the park's ledger, and what the arena's own state holds. */
    async function park(guest: DungeonRunService) {
        const { scene, fields, store } = sceneOf(guest, {
            initTurnSystem: (DungeonScene.prototype as unknown as Record<string, Call>)['initTurnSystem'],
            carryBagIn: () => { throw STOP; },
            guardSavedRun: async () => null,
            runDungeonName: () => 'Mt. Thunder',
            redrawFloorItems: () => undefined, drawVisibleTraps: () => undefined,
        });
        fields.dungeonState = new DungeonStateManager();
        await call(scene, 'buildDungeon', DEF.tileset, guest.peekResumeFloor(), true);
        Object.assign(scene, { player: {} });
        await expect(call<Promise<void>>(scene, 'initTurnSystem', 1, 1, true)).rejects.toBe(STOP);
        const ledger = (DungeonScene as unknown as { floorLedger(s: object): Partial<PmdRunState> }).floorLedger(scene);
        return { ledger, store, looted: fields.dungeonState.getLootedTiles(), arena: call<boolean>(scene, 'inBossArena') };
    }

    it('keeps its own record of the floor behind, and marks none of it on the arena', async () => {
        const { ledger, store, looted, arena } = await park(await rejoin(inArena().describeForParty(ARENA)!, [row()]));
        expect(arena).toBe(true);
        expect(store.floorNumber()).toBe(ARENA);
        expect(ledger).toEqual({ floorNumber: LAST, lootedTiles: ['2,2'], trapUses: { '3,3': 1 } });
        expect(looted).toEqual([]);
    });

    it('takes the party\'s record of it when it has none, so the floor is not laid out full again', async () => {
        const host = newRun();
        host.startRun(DEF, SEED);
        const h = sceneOf(host);
        h.onFloor(LAST);
        vi.spyOn(h.fields.dungeonState, 'getLootedTiles').mockReturnValue(['4,4', 'bazaar-sold:1']);
        await call(h.scene, 'performFloorAdvance');
        expect(h.built).toEqual([arenaAt(ARENA)]);
        const { ledger } = await park(await rejoin(host.describeForParty(ARENA)!));
        // Ursaring's rows are each player's own
        expect(ledger).toEqual({ floorNumber: LAST, lootedTiles: ['4,4'], trapUses: {} });
    });
});

/** The real `initTurnSystem`, whole, with the boss floor's own scenes as doubles. `joined` null: the real `joinFight`, alone. */
async function enterArena(joined: boolean | null, run?: DungeonRunService) {
    vi.spyOn(TurnEngine.prototype, 'run').mockResolvedValue(undefined);
    const said: string[] = [];
    const visit = run ?? await rejoin(inArena().describeForParty(ARENA)!);
    const turnShopHostile = vi.fn(async () => undefined);
    const { scene, fields } = sceneOf(visit, {
        ...(joined === null ? { session: orInert({ isActive: () => false, selfId: 'me', peers: () => [] }) } : {}),
        turnShopHostile,
        initTurnSystem: (DungeonScene.prototype as unknown as Record<string, Call>)['initTurnSystem'],
        carryBagIn: async () => undefined, guardSavedRun: async () => null, runDungeonName: () => 'Mt. Thunder',
        loadActiveMissions: async () => void said.push('missions'),
        spawnStoryGuest: async () => undefined, spawnPartyAllies: async () => undefined, openAcquisitionRun: () => undefined,
        quicksaveRun: async () => true, revealFloor: async () => true, applySavedVitals: () => undefined,
        wakeDownedOnNewFloor: () => undefined, registerTutorialSkip: () => undefined, matchLeaderCoat: () => undefined,
        resolveLeaderMega: () => undefined, resolveLeaderForme: () => undefined, applyHeldBonuses: () => undefined,
        maybeArmGraypatch: async () => undefined, bossIntroDone: false, carryOver: undefined, bossCarry: null, enemyCarry: null,
        allyCarry: new Map(), storyGuestHealed: new Set(), megaHintsShown: new Set(), enemies: [],
        currentPokemonId: '0025', carriedEgg: { itemBindings: async () => [] },
        leaderEntry: { id: 'r1', species: 'Pikachu', dexNo: 25, level: 30, xp: 0, moves: ['Tackle'], heldItem: null },
    });
    fields.dungeonState = new DungeonStateManager();
    await call(scene, 'buildDungeon', DEF.tileset, visit.peekResumeFloor(), true);
    Object.assign(scene, { player: inert });
    const floor = Object.assign(fields.bossFloor, {
        ...(joined === null ? {} : { joinFight: vi.fn(async () => { said.push('join'); return joined; }) }),
        runBossIntroCinematic: vi.fn(async () => void said.push('intro')),
        hidingFloorDue: async () => false, askStoryBeat: () => undefined, prewarmBossIntro: () => undefined,
    });
    await call(scene, 'initTurnSystem', 1, 1, true);
    return { said, floor, turnShopHostile, introDone: (scene as { bossIntroDone?: boolean }).bossIntroDone, ran: vi.mocked(TurnEngine.prototype.run) };
}

describe('the floor entry of a member who joined in the arena', () => {
    it('goes into a fight that is on without the intro, its jobs read first, and its turns start', async () => {
        const { said, introDone, ran } = await enterArena(true);
        expect(said).toEqual(['missions', 'join']);
        expect(introDone).toBe(true);
        expect(ran).toHaveBeenCalledOnce();
    });

    it('plays the intro when the party is not at the fight yet', async () => {
        const { said, introDone, ran } = await enterArena(false);
        expect(said).toEqual(['missions', 'join', 'intro']);
        expect(introDone).toBe(true);
        expect(ran).toHaveBeenCalledOnce();
    });
});

describe('the floor entry of a Pit run that comes back to its trial alone', () => {
    it('plays the boss\'s intro, which stands it up, and starts the turns; a shop robbed on that number is not there', async () => {
        const run = newRun();
        run.startPitRun(SEED);
        run.pitAdvanceTo(PIT_BOSS_INTERVAL);
        run.resumeSaved(row({ id: PIT_ID, dungeonId: PIT_ID, floorNumber: PIT_BOSS_INTERVAL, shopHostile: true }));
        const { said, introDone, ran, turnShopHostile } = await enterArena(null, run);
        expect(said).toEqual(['intro']);
        expect(introDone).toBe(true);
        expect(ran).toHaveBeenCalledOnce();
        expect(turnShopHostile).not.toHaveBeenCalled();
    });
});

describe('the arena has no stairs', () => {
    /** A member who took the last floor's stairs into the arena. */
    async function member() {
        const run = newRun();
        run.startRun(DEF, SEED);
        const h = sceneOf(run);
        h.onFloor(LAST);
        await call(h.scene, 'performFloorAdvance');
        expect(h.built).toEqual([arenaAt(ARENA)]);
        return { run, ...h };
    }

    it('a teammate\'s vote for stairs on the arena\'s number moves nobody', async () => {
        const h = await member();
        vi.useFakeTimers();
        call(h.scene, 'joinTeammateStairsVote', { floor: ARENA, secret: 0 }, 'reloaded');
        await vi.advanceTimersByTimeAsync(BALANCE.stairsVoteMs * 2);
        expect(h.fields.stairsVote).toBeNull();
        expect(h.built).toEqual([arenaAt(ARENA)]);
        expect(h.store.floorNumber()).toBe(ARENA);
        // Whatever asks for the next floor in the arena gets none
        await call(h.scene, 'performFloorAdvance');
        expect(h.built).toHaveLength(1);
    });

    it('a generated floor is never the boss floor: no guardian in its maze, and its stairs lead to the arena', async () => {
        const h = await member();
        // The state the report's party was in: the latch on, a maze built past the arena
        await call(h.scene, 'advanceFloor');
        expect(h.built[1]).toMatchObject({ floor: ARENA + 1, arena: false });
        expect(h.built[1].stairs).toBeGreaterThan(0);
        expect(h.run.onBossFloor()).toBe(false);
        // Every member takes the same way out, to the same arena and its fight
        await call(h.scene, 'performFloorAdvance');
        expect(h.built[2]).toEqual(arenaAt(ARENA + 2));
        expect(h.run.describeForParty(ARENA + 2)).toMatchObject({ floor: ARENA + 2, arena: true });
    });

    it('the next run on the same scene starts on no arena, though this one ended in it', async () => {
        const h = await member();
        h.run.endRun();
        h.run.startRun(DEF, SEED + 1);
        await call(h.scene, 'buildDungeon', DEF.tileset, 1, true);
        expect(h.fields.bossArena).toBeUndefined();
    });
});

// ─── The fight, as the reloaded member finds it ───

const SELF = 'mmm-self';
const HOST = 'aaa-host';
const NEXT = 'bbb-next';

class FakeSession {
    readonly selfId = SELF;
    present: string[] = [];
    asked = 0;
    peers = () => this.present.map(peerId => ({ peerId, floor: ARENA, location: 'dungeon', hp: 20, maxHp: 20, ssv: 1, hsv: 1, inCutscene: 0 }));
    peersOnFloor = () => this.peers();
    isActive = () => true;
    supportsPartyVotes = () => true;
    updateLocalStatus = () => undefined;
    broadcastFloorEvents = (_events: FloorEvent[]) => undefined;
    sendFloorIntent = () => undefined;
    requestSnapshot = () => void (this.asked += 1);
    sendSnapshot = () => undefined;
    requestFloorHistory = () => undefined;
    sendFloorHistoryPage = () => undefined;
    onSnapshot?: (state: FloorSimState, from: string) => void;
}

describe('joining the fight in the arena', () => {
    let sync: FloorSyncService;
    let session: FakeSession;

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: PartySessionService, useClass: FakeSession }] });
        sync = TestBed.inject(FloorSyncService);
        session = TestBed.inject(PartySessionService) as unknown as FakeSession;
    });
    afterEach(() => sync.stopFloor());

    /** The arena as its host holds it, `seq` events in. */
    const floorOf = (hostId: string, phase: ScenePhase | null, over: Partial<FloorSimState> = {}): FloorSimState => ({
        ...initialFloorState(ARENA, hostId), combat: 'host', seq: 40,
        ...(phase ? { scene: { sceneId: bossSceneId(ARENA), phase, step: 0 } } : {}),
        ...over,
    });
    const guardian = { 'boss-0': { pos: { x: 9, y: 4 }, hp: 31 } } as unknown as FloorSimState['enemies'];

    function arrive(present: string[]) {
        session.present = present;
        const endReasons: string[] = [];
        const boss = { id: 'boss-0', destroy: vi.fn() };
        const engine = { setEnemies: vi.fn(), recheckAnnihilation: vi.fn(), stop: vi.fn() };
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            scene: { isActive: () => true },
            time: { addEvent: () => ({ remove: () => undefined }) },
            run: { dungeon: () => DEF, runInstanceId: () => 'run', isPit: () => false, isRaid: () => false, runSeed: () => SEED },
            dungeonTurnStore: {
                floorNumber: () => ARENA, addMessage: () => undefined, setEndReason: (reason: string) => endReasons.push(reason),
            },
            saveService: { setStoryFlag: async () => undefined },
            musicService: { play: vi.fn() },
            player: {}, enemies: [], entityGrid: { remove: vi.fn() }, turnEngine: engine, seedFloorSyncEnemies: vi.fn(),
            bossArena: {}, session, floorSync: sync,
        });
        const floor = (scene as unknown as { bossFloor: BossFloor }).bossFloor;
        Object.assign(floor as object, {
            spawnBosses: vi.fn(async () => [boss]), armBossScript: vi.fn(), mountFightChain: vi.fn(), mountInvertedArena: vi.fn(),
            recordBossStoryBeat: vi.fn(async () => undefined),
        });
        // As the scene does while it builds the floor: a cold join, which asks for the host's
        sync.startFloor(ARENA, undefined, { joiningInProgress: true });
        const joined = floor.joinFight([]);
        return { scene: scene as { enemies: object[] }, floor, engine, boss, joined, endReasons };
    }

    it('mid-fight: the guardian is on the board at once, with no intro to hold the party\'s turns', async () => {
        const h = arrive([HOST]);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(h.floor.spawnBosses).not.toHaveBeenCalled();
        session.onSnapshot!(floorOf(HOST, 'battle', { enemies: guardian }), HOST);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(await h.joined).toBe(true);
        expect(h.scene.enemies).toEqual([h.boss]);
        expect(h.engine.setEnemies).toHaveBeenCalledWith([h.boss]);
        expect(h.floor.sceneSnapshot()).toMatchObject({ local: 'battle', shared: { phase: 'battle' }, leading: false });
        // The HP it is fought at is the party's (`takeHostEnemyVitals` reads this)
        expect(sync.sharedEnemyRoster()?.enemies['boss-0']).toMatchObject({ hp: 31 });
        // A guest's empty board still ends nothing before the host says so
        expect(h.floor.mayEndFight()).toBe(false);
    });

    it.each<ScenePhase>(['hiding', 'intro'])('the host still in its %s: the arrival plays the scene with the party', async phase => {
        const h = arrive([HOST]);
        session.onSnapshot!(floorOf(HOST, phase), HOST);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(await h.joined).toBe(false);
        expect(h.floor.spawnBosses).not.toHaveBeenCalled();
    });

    it('before the host has opened the scene at all: the same', async () => {
        const h = arrive([HOST]);
        session.onSnapshot!(floorOf(HOST, null), HOST);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(await h.joined).toBe(false);
    });

    it.each<ScenePhase>(['outro', 'done'])('the guardian already down (%s): nothing to fight, and the win is ours to end the run on', async phase => {
        const h = arrive([HOST]);
        session.onSnapshot!(floorOf(HOST, phase, { defeatedEnemies: ['boss-0'] }), HOST);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(await h.joined).toBe(true);
        expect(h.boss.destroy).toHaveBeenCalledOnce();
        expect(h.scene.enemies).toEqual([]);
        expect(h.floor.mayEndFight()).toBe(true);
        h.floor.checkScenePhase();
        expect(h.engine.recheckAnnihilation).toHaveBeenCalled();
    });

    it('a party that passed the boss by without a fight: we leave with it', async () => {
        const h = arrive([HOST]);
        session.onSnapshot!(floorOf(HOST, 'done'), HOST);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(await h.joined).toBe(true);
        expect(h.floor.spawnBosses).not.toHaveBeenCalled();
        expect(h.floor.bossPassedWithoutFight).toBe(true);
        expect(h.endReasons).toEqual(['clear']);
    });

    it('the host leaves while we load: the next host\'s fight is joined, and we never host a floor of our own', async () => {
        const h = arrive([HOST, NEXT]);
        await vi.advanceTimersByTimeAsync(500);
        session.present = [NEXT];
        await vi.advanceTimersByTimeAsync(5_000);
        expect(sync.isHosting()).toBe(false);
        expect(sync.currentHostId()).toBe(NEXT);
        expect(h.floor.spawnBosses).not.toHaveBeenCalled();
        session.onSnapshot!(floorOf(NEXT, 'battle', { enemies: guardian }), NEXT);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(await h.joined).toBe(true);
        expect(h.scene.enemies).toEqual([h.boss]);
    });

    it('everybody left while we loaded: the arena is ours, from its intro', async () => {
        const h = arrive([HOST]);
        session.present = [];
        await vi.advanceTimersByTimeAsync(BALANCE.partySceneWait.legacyHostMs + 1_000);
        expect(await h.joined).toBe(false);
        expect(sync.isHosting()).toBe(true);
    });
});
