import { vi, type Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { Scene } from 'phaser';

import { DungeonScene } from '../app/features/dungeon/scenes/dungeon.scene';
import { DungeonItemManager } from '../app/features/dungeon/lib/dungeon-item-manager/dungeon-item-manager';
import type { DungeonStateManager } from '../app/features/dungeon/lib/dungeon-state';
import { DungeonTurnStore } from '../app/features/dungeon/lib/turn-system/dungeon-turn.store';
import type { EntityGrid } from '../app/features/dungeon/lib/turn-system/entity-grid';
import type { DungeonEntity } from '../app/features/dungeon/lib/turn-system/entity-types';
import { createEntityStats } from '../app/features/dungeon/lib/turn-system/entity-stats-factory';
import type { TurnEngine } from '../app/features/dungeon/lib/turn-system/turn-engine';
import { DungeonRunService } from '../app/features/dungeon/services/dungeon-run.service';
import { getDungeonById } from '../app/shared/config/dungeon-registry';
import { DungeonConfig } from '../app/shared/lib/floor-generator/tile-config';

/**
 * A dungeon entered for a spec: the scene's own `onCreate`, floor build,
 * `initTurnSystem` and bus subscriptions, with the real turn engine, item
 * manager and floor state. Art, sound and menus are the inert stand-in. The
 * spec mocks Phaser itself (`phaserModuleMock`).
 */

/** The dungeon every visit here is of. */
export const DEF = getDungeonById('frosty-forest')!;
export const SEED = 7919;
const TILE = DungeonConfig.TILE.TILE_SIZE;

type Call = (...args: unknown[]) => unknown;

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
    pendingVitalsRestore: null, turnsOnFloorCarry: undefined, carryOver: undefined, bossCarry: null, enemyCarry: null,
    eventHandlersWired: false, shopkeeper: undefined, graypatch: undefined, tutorialCoach: undefined, chatBubbles: undefined,
};

interface Drawn { x: number; y: number; active: boolean }

/** The item manager over a fake display list; `drawn()` is every item sprite still on it, as "x,y". */
function itemSprites() {
    const sprites: Drawn[] = [];
    const object = (x: number, y: number) => {
        const made: Drawn = { x, y, active: true };
        return orInert(Object.assign(made, { destroy: () => void (made.active = false) }));
    };
    const scene = orInert({
        add: {
            sprite: (x: number, y: number) => {
                const sprite = object(x, y);
                sprites.push(sprite);
                return sprite;
            },
            text: (x: number, y: number) => object(x, y),
        },
        // `get` is asked for an item drawn with its own art (`ownArtImage`), which some floors roll.
        textures: { exists: () => true, get: () => ({ source: [{ width: 24, height: 24 }], has: () => true }) },
        cameras: { main: { zoom: 1 } },
    });
    const manager = TestBed.runInInjectionContext(() => new DungeonItemManager(scene as unknown as Scene));
    const drawn = () => sprites
        .filter(sprite => sprite.active)
        .map(sprite => `${sprite.x / TILE - 0.5},${sprite.y / TILE - 0.5}`)
        .sort();
    return { manager, drawn };
}

/** The floor's turn engine, for {@link stopEntry}. */
let engine: TurnEngine | undefined;

/** Stop the visit's turn loop: after each test. */
export function stopEntry(): void {
    engine?.stop();
    engine = undefined;
}

/**
 * One visit of the dungeon, entered on floor 1 with `ally` beside the leader.
 * `extra` are scene fields of the spec's own; `arm` has the run before the floor is built.
 */
export async function enter(ally: string, party = false, extra: object = {}, arm: (run: DungeonRunService) => void = () => undefined) {
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    run.startRun(DEF, SEED);
    arm(run);
    const store = TestBed.runInInjectionContext(() => new DungeonTurnStore());
    const { manager, drawn } = itemSprites();
    const pickedUp: Mock = vi.fn();
    const claimItem: Mock = vi.fn();
    const partner = {
        id: 'partner', speciesName: ally, position: { x: 0, y: 0 }, direction: 'down',
        stats: createEntityStats(ally, 8), moves: ['Tackle'], isPlayer: false, isAlly: true,
        isRosterMember: true, statuses: [], heldItem: null as string | null,
    };
    const scene = orInert(Object.assign(Object.create(DungeonScene.prototype) as object, UNSET, {
        run,
        dungeonTurnStore: store,
        itemManager: manager,
        pickupSfx: { pickedUp },
        sceneVisit: {},
        busSubscriptions: [],
        currentMapName: DEF.tileset,
        currentPokemonId: '0025',
        session: orInert({ isActive: () => party, selfId: 'me', peers: () => [], peersOnFloor: () => [] }),
        floorSync: orInert({ claimItem, isHosting: () => true, round: () => 0, sharedEnemyRoster: () => null }),
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        scene: { isActive: () => true },
        floorTileset: async (mapName: string) => ({ mapName }),
        placeStairSprites: () => undefined,
        visitCheck: () => () => undefined,
        leaderSpriteVariant: () => ({}),
        spawnLeader(this: { player: unknown }) { this.player = inert; },
        resolveMpSpawn: (x: number, y: number) => ({ x, y }),
        leaderEntry: { id: 'r1', species: 'Pikachu', dexNo: 25, level: 8, xp: 0, moves: ['Tackle'], heldItem: null },
        spawnPartyAllies: async () => {
            const from = own.playerAdapter!.position;
            partner.position = { x: from.x + 1, y: from.y };
            own.entityGrid.add(partner as unknown as DungeonEntity);
        },
        allyCarry: new Map(), allyRoster: new Map(), activeMissions: [], enemies: [],
        storyGuestHealed: new Set(), megaHintsShown: new Set(),
        carriedEgg: { itemBindings: async () => [] },
        carryBagIn: async () => undefined, guardSavedRun: async () => null, settleLootRound: async () => undefined,
        runDungeonName: () => 'Frosty Forest', openAcquisitionRun: () => undefined,
        loadActiveMissions: async () => undefined, spawnStoryGuest: async () => undefined,
        spawnEscortClients: async () => undefined, spawnMissionObjectives: async () => undefined,
        spawnShopkeeper: async () => undefined, spawnBazaarKeepers: async () => undefined,
        maybeArmGraypatch: async () => undefined, rollFloorWeather: () => undefined,
        quicksaveRun: async () => true, revealFloor: async () => true, applySavedVitals: () => undefined,
        wakeDownedOnNewFloor: () => undefined, registerTutorialSkip: () => undefined, matchLeaderCoat: () => undefined,
        resolveLeaderMega: () => undefined, resolveLeaderForme: () => undefined, applyHeldBonuses: () => undefined,
        announceFloorEntry: () => undefined,
        ...extra,
    }));
    const own = scene as unknown as {
        playerAdapter?: { position: { x: number; y: number } };
        entityGrid: EntityGrid;
        dungeonState: DungeonStateManager;
        turnEngine?: TurnEngine;
    };
    await ((DungeonScene.prototype as unknown as Record<string, Call>)['onCreate'].call(scene) as Promise<void>);
    engine = own.turnEngine;
    const live = () => own.dungeonState.getItemLocations().map(item => `${item.x},${item.y}`).sort();
    /** Another build of the turn system: the next floor, or (`sameFloor`) this one again. */
    const rebuild = (sameFloor = false) =>
        (DungeonScene.prototype as unknown as Record<string, Call>)['initTurnSystem'].call(scene, 1, 1, false, sameFloor) as Promise<void>;
    return { scene, run, store, rebuild, partner, live, drawn, pickedUp, claimItem };
}
