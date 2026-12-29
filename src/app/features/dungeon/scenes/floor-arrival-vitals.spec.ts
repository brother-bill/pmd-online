import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The scene's module graph wraps a Phaser emitter at import: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';

import { DungeonScene } from './dungeon.scene';
import { EnemySpawner, PlayerEntityAdapter } from '../lib/turn-system';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { EntityGrid } from '../lib/turn-system/entity-grid';
import type { PartyCarry } from '../lib/turn-system/leader-switch';
import type { PPTracker } from '../lib/turn-system/pp-tracker';
import type { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonRunService } from '../services/dungeon-run.service';
import { RosterIdentityService } from '../../../core/services/save/roster-identity.service';
import type { PmdRunState } from '../../../core/services/database/database.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { resetGameplayRng } from '../../../shared/lib/util/rng';

/**
 * The save a floor writes as the team arrives on it (player report
 * 2026-12-29: "When refreshing the page, PP get fully restored while in a
 * dungeon").
 *
 * That save runs before the turn loop starts, and the loop is what set up the
 * PP and put a resume's HP back. So the row said "every move full" on every
 * floor, and after one reload it said "full HP" too: the next reload healed
 * the team.
 *
 * Driven through the scene's own `onCreate`, floor build, `initTurnSystem`,
 * `captureCarryOver` and `quicksaveRun`, with the real run, turn store and
 * turn engine. Art, sound and menus are the inert stand-in.
 */

const DEF = getDungeonById('frosty-forest')!;
const SEED = 7919;
const LEADER_MOVES = ['Tackle', 'Growl'];
const PARTNER_MOVES = ['Vine Whip', 'Tackle'];

type Call = (...args: unknown[]) => unknown;
const method = (name: string) => (DungeonScene.prototype as unknown as Record<string, Call>)[name];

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
const unset = () => ({
    detourPending: undefined, secretRoom: undefined, dojoArena: undefined, bossArena: undefined, bossBackdrop: undefined,
    bossFloorController: undefined, stairsVote: null, waitingAtStairs: false, player: undefined, turnEngine: undefined,
    playerAdapter: undefined, tutorialMemoryLayout: undefined, visitTileset: undefined, pitWait: undefined,
    pendingVitalsRestore: null, turnsOnFloorCarry: undefined, carryOver: undefined, bossCarry: null, enemyCarry: null,
    eventHandlersWired: false, shopkeeper: undefined, graypatch: undefined, tutorialCoach: undefined, chatBubbles: undefined,
    pitResumeParty: null, carriedBagCustody: undefined,
});

interface SceneFields {
    playerAdapter: DungeonEntity;
    entityGrid: EntityGrid;
    turnEngine: TurnEngine;
    currentMapName: string;
    allyCarry: Map<string, PartyCarry>;
}

/** Every engine a test started, stopped after it. */
const engines: TurnEngine[] = [];

/** One page load: a scene of its own, entering the run fresh or from `row`. */
async function load(row?: PmdRunState) {
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    run.startRun(DEF, SEED);
    if (row) run.resumeSaved(row);
    const store = TestBed.runInInjectionContext(() => new DungeonTurnStore());
    const rows: PmdRunState[] = [];
    const mate = { id: 'mate', species: 'Bulbasaur', dexNo: 1, level: 20, xp: 0, moves: PARTNER_MOVES, heldItem: null };
    const scene = orInert(Object.assign(Object.create(DungeonScene.prototype) as object, unset(), {
        run,
        rosterIdentity: new RosterIdentityService(),
        dungeonTurnStore: store,
        // Through JSON, as the save keeps it
        db: { saveRunState: async (saved: PmdRunState) => void rows.push(JSON.parse(JSON.stringify(saved)) as PmdRunState) },
        sceneVisit: {},
        busSubscriptions: [],
        currentMapName: DEF.tileset,
        currentPokemonId: '0025',
        session: orInert({ isActive: () => false, selfId: 'me', peers: () => [], peersOnFloor: () => [] }),
        floorSync: orInert({ isHosting: () => true, round: () => 0, sharedEnemyRoster: () => null }),
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        scene: { isActive: () => true },
        floorTileset: async (mapName: string) => ({ mapName }),
        placeStairSprites: () => undefined,
        visitCheck: () => () => undefined,
        leaderSpriteVariant: () => ({}),
        spawnLeader(this: { player: unknown }) { this.player = inert; },
        resolveMpSpawn: (x: number, y: number) => ({ x, y }),
        leaderEntry: { id: 'lead', species: 'Pikachu', dexNo: 25, level: 20, xp: 0, moves: LEADER_MOVES, heldItem: null },
        // The partner stands up fresh, or as the last floor left it, as the scene's own spawn has it
        spawnPartyAllies: async () => {
            const { x, y } = own.playerAdapter.position;
            own.entityGrid.add({
                id: 'mate', speciesName: 'Bulbasaur', position: { x: x + 1, y }, direction: 'down',
                stats: own.allyCarry.get('mate')?.stats ?? createEntityStats('Bulbasaur', 20),
                moves: [...PARTNER_MOVES], isPlayer: false, isAlly: true, isRosterMember: true, statuses: [], heldItem: null,
            } as unknown as DungeonEntity);
        },
        allyCarry: new Map(), allyRoster: new Map([['mate', mate]]), heldBack: new Map(), activeMissions: [], enemies: [],
        storyGuestHealed: new Set(), megaHintsShown: new Set(),
        carriedEgg: { itemBindings: async () => [] },
        carryBagIn: async () => undefined, guardSavedRun: async () => null, settleLootRound: async () => undefined,
        runDungeonName: () => 'Frosty Forest', openAcquisitionRun: () => undefined, resumedStoryGuest: async () => null,
        loadActiveMissions: async () => undefined, spawnStoryGuest: async () => undefined,
        spawnEscortClients: async () => undefined, spawnMissionObjectives: async () => undefined,
        spawnShopkeeper: async () => undefined, spawnBazaarKeepers: async () => undefined,
        maybeArmGraypatch: async () => undefined, rollFloorWeather: () => undefined, revealFloor: async () => true,
        wakeDownedOnNewFloor: () => undefined, registerTutorialSkip: () => undefined, matchLeaderCoat: () => undefined,
        resolveLeaderMega: () => undefined, resolveLeaderForme: () => undefined, applyHeldBonuses: () => undefined,
        announceFloorEntry: () => undefined,
    }));
    const own = scene as unknown as SceneFields;
    const call = (name: string, ...args: unknown[]) => method(name).call(scene, ...args);

    await (call('onCreate') as Promise<void>);
    engines.push(own.turnEngine);

    /** A party body by its roster id. */
    const body = (id: 'lead' | 'mate') =>
        (id === 'lead' ? own.playerAdapter : own.entityGrid.getAllAllies().find(ally => ally.id === id)!);
    return {
        /** The row the last floor arrival wrote. */
        saved: () => rows.at(-1)!,
        vitals: (id: 'lead' | 'mate') => ({ hp: body(id).stats.hp, pp: own.turnEngine.getPpSnapshot(body(id).id) }),
        maxHp: (id: 'lead' | 'mate') => body(id).stats.maxHp,
        guards: (id: 'lead' | 'mate') => (body(id).statuses ?? []).map(({ type, turnsLeft }) => ({ type, turnsLeft })),
        /** Fight a little: `hp` lost, and `casts` of the member's first move. */
        spend: (id: 'lead' | 'mate', hp: number, casts: number) => {
            const { ppTracker } = own.turnEngine as unknown as { ppTracker: PPTracker };
            const member = body(id);
            member.stats.hp -= hp;
            for (let i = 0; i < casts; i++) ppTracker.deductPP(member.id, member.moves[0]);
        },
        /** Take the stairs, as the scene's floor advance does. */
        descend: async () => {
            call('captureCarryOver');
            own.turnEngine.stop();
            const next = store.floorNumber() + 1;
            await (call('buildDungeon', own.currentMapName, next) as Promise<void>);
            store.advanceFloor(next);
            store.resetForNewFloor();
            const spawn = call('builtFloorSpawn') as { x: number; y: number };
            call('spawnLeader', spawn.x, spawn.y);
            await (call('initTurnSystem', spawn.x, spawn.y, false) as Promise<void>);
            engines.push(own.turnEngine);
        },
    };
}

const savedMember = (row: PmdRunState, id: string) => row.party!.find(member => member.rosterId === id)!;

describe('the save a floor writes as the team arrives', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({});
        vi.spyOn(console, 'info').mockImplementation(() => undefined);
        vi.spyOn(EnemySpawner, 'spawnEnemies').mockResolvedValue([]);
        // The turn loop runs up to the leader's first prompt and stays there.
        vi.spyOn(PlayerEntityAdapter.prototype, 'waitForAction').mockReturnValue(new Promise(() => undefined));
    });
    afterEach(() => {
        for (const engine of engines.splice(0)) engine.stop();
        vi.restoreAllMocks();
        resetGameplayRng();
    });

    /** Floor 2, reached with the leader and the partner both hurt and short of PP. */
    async function secondFloor() {
        const page = await load();
        page.spend('lead', 7, 4);
        page.spend('mate', 5, 3);
        const left = { lead: page.vitals('lead'), mate: page.vitals('mate') };
        await page.descend();
        return { page, left };
    }

    it('keeps the PP the team walked down with, and a reload gives back exactly that', async () => {
        const { page, left } = await secondFloor();
        const row = page.saved();
        expect(row.floorNumber).toBe(2);
        expect(savedMember(row, 'lead')).toMatchObject(left.lead);
        expect(savedMember(row, 'mate')).toMatchObject(left.mate);

        const reloaded = await load(row);
        expect(reloaded.vitals('lead')).toEqual(left.lead);
        expect(reloaded.vitals('mate')).toEqual(left.mate);
    });

    it('a second reload on the same floor heals nobody and refills no move', async () => {
        const { page, left } = await secondFloor();
        const once = await load(page.saved());
        expect(savedMember(once.saved(), 'lead')).toMatchObject(left.lead);

        const twice = await load(once.saved());
        expect(twice.vitals('lead')).toEqual(left.lead);
        expect(twice.vitals('mate')).toEqual(left.mate);
    });

    it('a second reload keeps a berry\'s guard at the turns it had left', async () => {
        const { page } = await secondFloor();
        const row = page.saved();
        savedMember(row, 'lead').guards = { lumGuard: 9 };
        const once = await load(row);
        expect(savedMember(once.saved(), 'lead').guards).toEqual({ lumGuard: 9 });
        expect((await load(once.saved())).guards('lead')).toEqual([{ type: 'lumGuard', turnsLeft: 9 }]);
    });

    it('a rescued run is saved rested, not as the team collapsed', async () => {
        const { page } = await secondFloor();
        const original = DungeonRunService.prototype.consumeResume;
        const asRescued = vi.spyOn(DungeonRunService.prototype, 'consumeResume').mockImplementation(function (this: DungeonRunService) {
            const resume = original.call(this);
            return resume && { ...resume, rescued: true };
        });
        const rescued = await load(page.saved());
        const full = rescued.vitals('lead');
        expect(full.hp).toBe(rescued.maxHp('lead'));
        expect(savedMember(rescued.saved(), 'lead')).toMatchObject({ hp: rescued.maxHp('lead'), pp: [] });
        // …and the reload after it is just as rested
        asRescued.mockRestore();
        expect((await load(rescued.saved())).vitals('lead')).toEqual(full);
    });
});
