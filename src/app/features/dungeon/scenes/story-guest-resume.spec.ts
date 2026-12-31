import { afterEach, describe, expect, it, vi } from 'vitest';

// The scene module pulls in EventBus, which wraps a Phaser emitter, so the
// package comes from the ONE shared factory (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';

import { DungeonScene } from './dungeon.scene';
import { TYRANITAR_CHASM_GUEST } from './story-guests';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { PartyCarry } from '../lib/turn-system/leader-switch';
import { parkedRunResume } from '../services/parked-resume';
import type { RunResume } from '../services/dungeon-run.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { validatedSaveStorage } from '../../../core/services/database/save-validation';
import { RosterIdentityService } from '../../../core/services/save/roster-identity.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService, type PmdRunState } from '../../../core/services/database/database.service';
import {
    pmdBagSchema,
    pmdProfileSchema,
    pmdRunStateSchema,
    pmdStorageSchema,
} from '../../../core/services/database/database.schema';

/**
 * Bug #7010 (player report: "tyrannitar isnt here with me on returning to
 * the dungeon", Silent Chasm B34F, solo). A story guest walks later floors
 * only in the scene's carry, so a parked run came back without it.
 *
 * Driven through the scene's own code over the real `SaveService` and
 * `DatabaseService` on an in-memory save: the park is the real
 * `quicksaveRun`, the resume the real `initTurnSystem` (a fresh entry, which
 * seeds the carry and writes the entry save, then made to throw at its next
 * step as `entry-save.spec.ts` does), and the floor's guest the real
 * `spawnStoryGuest`. Everything else the scene reaches is an inert stand-in.
 */

const CHASM = getDungeonById('silent-chasm')!;
const BUILD_FAILED = new Error('floor build stops here');
const TYRANITAR = TYRANITAR_CHASM_GUEST.id;
/** The floor curve the run stub reports: B34F is level 50, so he joins at 48. */
const enemyLevelFor = (floor: number) => floor + 16;

addRxPlugin(RxDBMigrationSchemaPlugin);
let opened: RxDatabase | undefined;
const identity = (version: number) =>
    Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (d: unknown) => d]));

/** Anything at all: every property is another one, every call returns one, never a thenable. */
const inert: unknown = new Proxy(function inertFn() { /* inert */ }, {
    get: (_target, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : inert),
    apply: () => inert,
});

/** `own`, with every member it does not name inert. */
function partly<T extends object>(own: T): T {
    return new Proxy(own, { get: (t, key, receiver) => (key in t ? Reflect.get(t, key, receiver) : inert) });
}

/** The scene over `own`, with every member it does not name inert. */
function standIn(own: Record<string, unknown>): DungeonScene {
    const target = Object.assign(Object.create(DungeonScene.prototype) as object, own);
    return new Proxy(target, {
        get: (t, key, receiver) => (key in t ? Reflect.get(t, key, receiver) : inert),
    }) as unknown as DungeonScene;
}

const method = (name: string) =>
    (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[name];

interface Body {
    id: string;
    species: string;
    stats: ReturnType<typeof createEntityStats>;
    moves: string[];
    position: { x: number; y: number };
}

/** The floor's bodies: what the park reads and what the spawn adds to. */
function floorGrid(allies: Body[]) {
    return {
        allies,
        getAllAllies: () => allies,
        getAt: () => undefined,
        add: (entity: Body) => {
            allies.push(entity);
        },
    };
}

async function harness(opts: { party?: boolean; beatDue?: boolean; flagSet?: boolean } = {}) {
    opened = await createRxDatabase({
        name: `guest_resume_${randomToken(10)}`,
        storage: validatedSaveStorage(getRxStorageMemory()),
        multiInstance: false,
    });
    await opened.addCollections({
        pmdProfile: { schema: pmdProfileSchema, migrationStrategies: identity(pmdProfileSchema.version) },
        pmdBag: { schema: pmdBagSchema, migrationStrategies: identity(pmdBagSchema.version) },
        pmdStorage: { schema: pmdStorageSchema, migrationStrategies: identity(pmdStorageSchema.version) },
        pmdRunState: { schema: pmdRunStateSchema, migrationStrategies: identity(pmdRunStateSchema.version) },
    });
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database: opened,
        ready: Promise.resolve(),
        saveEpoch: signal(0),
        saveOperations: Promise.resolve(),
    }) as DatabaseService;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
    const save = TestBed.inject(SaveService);
    vi.spyOn(save, 'getStorageCaps').mockResolvedValue({ kangaskhan: 500, home: 500, materials: 500, exclusive: 500 });
    await save.updateProfile({
        money: 100,
        rankPoints: 0,
        storyFlags: opts.flagSet === false ? {} : { [TYRANITAR_CHASM_GUEST.flag]: true },
    });
    const store = TestBed.inject(DungeonTurnStore);
    store.endDungeon();

    let resume: RunResume | null = null;
    const run = {
        isActive: () => true,
        isPit: () => false,
        isDojo: () => false,
        isTutorial: () => false,
        isRaid: () => false,
        isStoryRun: () => false,
        isSeeded: () => false,
        consumeResume: () => {
            const taken = resume;
            resume = null;
            return taken;
        },
        hasResume: () => resume !== null,
        isFollowingParty: () => false,
        resumeSaved: (state: PmdRunState) => {
            resume = parkedRunResume(state, state.floorNumber);
        },
        consumeJoinFloor: () => null,
        takeRestedBellyBonus: async () => 0,
        takeCafeMeal: async () => null,
        runSeed: () => 77,
        restedBellyBonus: () => 0,
        cafeMealOn: () => null,
        dungeon: () => CHASM,
        raidWeekKey: () => null,
        descent: () => null,
        enemyLevelFor,
    };
    // A real sprite id, so the body's shadow has a size to look up; never a thenable.
    const manager = partly({ getPokemonId: () => '0001', getCurrentVariantId: () => '0000', then: undefined });
    const loadPokemon = vi.fn(async () => manager);
    const setMoveLinks = vi.fn();
    const allyCarry = new Map<string, PartyCarry>();
    const scene = standIn({
        db,
        saveService: save,
        rosterIdentity: new RosterIdentityService(),
        dungeonTurnStore: store,
        crashReports: { reportRejection: () => () => undefined },
        run,
        storyDirector: { dueBeat: async (beat: string) => (opts.beatDue !== false && beat === TYRANITAR_CHASM_GUEST.beat ? { id: beat } : null) },
        session: partly({ isActive: () => opts.party === true }),
        mayFieldLocalAllies: () => opts.party !== true,
        allyCarry,
        // The guest is no roster member, so the team he stands with is empty
        allyRoster: new Map(),
        heldBack: new Map(),
        storyGuestHealed: new Set<string>(),
        player: { destroy: vi.fn() },
        leaderEntry: undefined,
        pendingVitalsRestore: null,
        pitResumeParty: null,
        turnsOnFloorCarry: undefined,
        carriedBagCustody: undefined,
        dungeonState: {
            markLooted: vi.fn(),
            getLootedTiles: () => [],
            restoreTrapUses: vi.fn(),
            getTrapUses: () => ({}),
            getItemLocations: () => [],
        },
        drawVisibleTraps: vi.fn(),
        runDungeonName: () => 'Silent Chasm',
        openAcquisitionRun: () => {
            throw BUILD_FAILED;
        },
        cleanupTurnSystem: vi.fn(),
        pokemonLoader: { loadPokemon },
    });
    const own = scene as unknown as Record<string, unknown>;

    /** Stand the team on `floor` with these allies, the turn engine reading their PP. */
    const standOn = (floor: number, allies: Body[], pp: Record<string, number[]> = {}) => {
        store.startDungeon('Silent Chasm');
        store.jumpToFloor(floor);
        const grid = floorGrid(allies);
        Object.assign(own, {
            entityGrid: grid,
            playerAdapter: { id: 'hero', position: { x: 5, y: 5 }, stats: { hp: 40, maxHp: 40 } },
            turnEngine: {
                getPpSnapshot: (id: string) => pp[id],
                getMoveLinks: () => [],
                getTurnsOnFloor: () => 120,
                setMoveLinks,
            },
        });
        return grid;
    };

    /** Save & leave: the real quicksave over the floor as it stands. */
    const park = async () => {
        expect(await method('quicksaveRun').call(scene)).toBe(true);
        return (await db.getRunState(CHASM.id))!;
    };

    /** Walk back in from the board: a fresh entry with this resume, up to its entry save. */
    const resumeFrom = async (row: PmdRunState, extra: Partial<RunResume> = {}) => {
        resume = { ...parkedRunResume(row, row.floorNumber), ...extra };
        // Something to carry in, so the entry save (`carryBagIn`) is written
        await save.addToBag('oran_berry', 1);
        Object.assign(own, { entityGrid: undefined, playerAdapter: undefined, turnEngine: undefined });
        await expect(method('initTurnSystem').call(scene, 4, 4, true)).rejects.toBe(BUILD_FAILED);
        // The resume put the team back on its floor
        const grid = standOn(store.floorNumber(), []);
        return grid;
    };

    /** The floor's mission step, which brings the guest (`spawnMissionObjectives`). */
    const spawnGuest = (floor: number, bossFloor = false) =>
        method('spawnStoryGuest').call(scene, floor, { bossFloor });

    const saved = () => db.getRunState(CHASM.id);

    return { db, save, store, scene, allyCarry, standOn, park, resumeFrom, spawnGuest, saved, loadPokemon };
}

/** Tyranitar standing on B34F: level 48, hurt to 97 HP. */
function tyranitar(hp = 97): Body {
    const stats = createEntityStats('Tyranitar', 48);
    stats.hp = hp;
    return { id: TYRANITAR, species: 'Tyranitar', stats, moves: ['Crunch', 'Rock Slide', 'Earthquake', 'Dark Pulse'], position: { x: 6, y: 5 } };
}

/** A row parked before v19: no `storyGuest` field at all. */
async function oldRow(h: Awaited<ReturnType<typeof harness>>, floor: number): Promise<PmdRunState> {
    h.standOn(floor, []);
    const row = await h.park();
    const { storyGuest: _none, ...old } = row;
    return old as PmdRunState;
}

afterEach(async () => {
    vi.restoreAllMocks();
    if (opened && !opened.closed) await opened.remove();
    opened = undefined;
});

describe('a story guest across a park (bug #7010)', () => {
    it('a Silent Chasm run parked on B34F with Tyranitar standing resumes with him on B34F at his recorded HP', async () => {
        const h = await harness();
        h.standOn(34, [tyranitar(97)], { [TYRANITAR]: [5, 0, 7, 10] });
        const row = await h.park();
        expect(row.floorNumber).toBe(34);
        expect(row.storyGuest).toMatchObject({ id: TYRANITAR, level: 48, hp: 97, pp: [5, 0, 7, 10] });

        const grid = await h.resumeFrom(row);
        // The entry save, written before he has spawned, keeps him
        expect((await h.saved())?.storyGuest).toEqual(row.storyGuest);
        expect(h.allyCarry.get(TYRANITAR)?.pp).toEqual([5, 0, 7, 10]);

        await h.spawnGuest(34);
        const body = grid.allies.find(ally => ally.id === TYRANITAR);
        expect(h.store.floorNumber()).toBe(34);
        expect(body?.stats).toMatchObject({ level: 48, hp: 97, maxHp: tyranitar().stats.maxHp });
        expect(body?.moves).toEqual(['Crunch', 'Rock Slide', 'Earthquake', 'Dark Pulse']);
        // Carried, so the join is not played again
        expect(await h.save.getStoryFlag(TYRANITAR_CHASM_GUEST.flag)).toBe(true);
    });

    it('a null record (none standing at the park) resumes without him', async () => {
        const h = await harness();
        // He fainted on the way down: the park records nobody
        h.standOn(34, [tyranitar(0)]);
        const row = await h.park();
        expect(row.storyGuest).toBeNull();

        const grid = await h.resumeFrom(row);
        expect(h.allyCarry.has(TYRANITAR)).toBe(false);
        expect((await h.saved())?.storyGuest).toBeNull();
        await h.spawnGuest(34);
        expect(grid.allies).toEqual([]);
        expect(h.loadPokemon).not.toHaveBeenCalled();
    });

    it('a rescued resume brings him at full HP and PP', async () => {
        const h = await harness();
        h.standOn(34, [tyranitar(12)], { [TYRANITAR]: [0, 0, 1, 0] });
        const row = await h.park();

        const grid = await h.resumeFrom(row, { rescued: true });
        expect(h.allyCarry.get(TYRANITAR)?.pp).toBeUndefined();
        // …and the entry save is the rescue's, as the party's is
        expect((await h.saved())?.storyGuest).toMatchObject({ hp: tyranitar().stats.maxHp, pp: [] });

        await h.spawnGuest(34);
        const body = grid.allies.find(ally => ally.id === TYRANITAR);
        expect(body).toBeDefined();
        expect(body?.stats.hp).toBe(tyranitar().stats.maxHp);
    });

    it('an old row (no field) with his flag set and Pecharunt due brings him back fresh at the floor curve', async () => {
        const h = await harness();
        const row = await oldRow(h, 34);
        expect(row).not.toHaveProperty('storyGuest');

        const grid = await h.resumeFrom(row);
        const level = enemyLevelFor(34) - TYRANITAR_CHASM_GUEST.levelsUnder;
        const fresh = createEntityStats('Tyranitar', level);
        expect((await h.saved())?.storyGuest).toMatchObject({ id: TYRANITAR, level, hp: fresh.maxHp, pp: [] });

        await h.spawnGuest(34);
        const body = grid.allies.find(ally => ally.id === TYRANITAR);
        expect(body?.stats).toMatchObject({ level, hp: fresh.maxHp, maxHp: fresh.maxHp });
    });

    it('the same old row with Pecharunt no longer due does not', async () => {
        const h = await harness({ beatDue: false });
        const row = await oldRow(h, 34);

        const grid = await h.resumeFrom(row);
        expect(h.allyCarry.has(TYRANITAR)).toBe(false);
        expect((await h.saved())?.storyGuest).toBeNull();
        await h.spawnGuest(34);
        expect(grid.allies).toEqual([]);
    });

    it('an old row whose guest never joined (no flag) does not', async () => {
        const h = await harness({ flagSet: false });
        const row = await oldRow(h, 34);

        await h.resumeFrom(row);
        expect(h.allyCarry.has(TYRANITAR)).toBe(false);
    });

    it('an SOS freeze records him too, and the rescue brings him back rested', async () => {
        const h = await harness();
        h.standOn(34, [tyranitar(3)], { [TYRANITAR]: [0, 0, 0, 0] });
        Object.assign(h.scene as unknown as Record<string, unknown>, {
            rescueCodes: { sosCodeFor: () => 'SOS-CODE' },
            showRescueCode: vi.fn(async () => undefined),
        });
        expect(await method('freezeWithRescueCode').call(h.scene, CHASM, 34, false)).toBe(true);
        const row = (await h.saved())!;
        expect(row.status).toBe('awaiting-rescue');
        expect(row.storyGuest).toMatchObject({ id: TYRANITAR, hp: 3, pp: [0, 0, 0, 0] });

        const grid = await h.resumeFrom({ ...row, status: 'active' }, { rescued: true });
        await h.spawnGuest(34);
        expect(grid.allies.find(ally => ally.id === TYRANITAR)?.stats.hp).toBe(tyranitar().stats.maxHp);
    });

    it('a party resume never fields him, and its entry save keeps him for the next solo resume', async () => {
        const h = await harness({ party: true });
        h.standOn(34, [tyranitar(97)]);
        const row = await h.park();

        const grid = await h.resumeFrom(row);
        expect((await h.saved())?.storyGuest).toEqual(row.storyGuest);
        await h.spawnGuest(34);
        expect(grid.allies).toEqual([]);
        expect(h.loadPokemon).not.toHaveBeenCalled();
    });

    it("stays above the Keeper's room: a resume on B40F does not field him", async () => {
        const h = await harness();
        h.standOn(34, [tyranitar(97)]);
        const row = { ...(await h.park()), floorNumber: CHASM.floors + 1 };

        const grid = await h.resumeFrom(row);
        await h.spawnGuest(CHASM.floors + 1, true);
        expect(grid.allies).toEqual([]);
    });
});
