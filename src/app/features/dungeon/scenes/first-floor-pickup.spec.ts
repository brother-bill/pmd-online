import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The scene's module graph wraps a Phaser emitter at import: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import type { Scene } from 'phaser';

import { DungeonScene } from './dungeon.scene';
import { DungeonItemManager } from '../lib/dungeon-item-manager/dungeon-item-manager';
import type { DungeonStateManager } from '../lib/dungeon-state';
import { EnemySpawner, PlayerEntityAdapter } from '../lib/turn-system';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import type { EntityGrid } from '../lib/turn-system/entity-grid';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonRunService } from '../services/dungeon-run.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import { resetGameplayRng } from '../../../shared/lib/util/rng';

/**
 * An ally's Pickup on the first floor of a visit (player report 2026-12-25,
 * Frosty Forest B1F: "the tile keeps showing the item even though it has been
 * picked. Works every time").
 *
 * Pickup takes its item as the turn loop starts (`applyFloorEntryPickup`),
 * and the scene hears of it on `FLOOR_ITEMS_CONSUMED`. `onCreate` wired its
 * bus handlers after `initTurnSystem`, whose last call starts that loop, so
 * on the first floor of every visit the event had no listener: the sprite
 * stayed over an empty tile, no sound played, and a party was never told the
 * tile was spent. Every later floor of the visit had the handlers already.
 *
 * Driven through the scene's own `onCreate`, floor build, `initTurnSystem`
 * and bus subscriptions, with the real turn engine, item manager and floor
 * state. Art, sound and menus are the inert stand-in.
 */

const DEF = getDungeonById('frosty-forest')!;
const SEED = 7919;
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

/** The floor's turn engine, stopped after each test. */
let engine: TurnEngine | undefined;

/** One visit of the dungeon, entered on floor 1 with `ally` beside the leader. */
async function enter(ally: string, party = false) {
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    run.startRun(DEF, SEED);
    const store = TestBed.runInInjectionContext(() => new DungeonTurnStore());
    const { manager, drawn } = itemSprites();
    const pickedUp = vi.fn();
    const claimItem = vi.fn();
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
    return { partner, live, drawn, pickedUp, claimItem };
}

describe('an ally\'s Pickup on the first floor of a visit', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({});
        vi.spyOn(console, 'info').mockImplementation(() => undefined);
        vi.spyOn(EnemySpawner, 'spawnEnemies').mockResolvedValue([]);
        // The turn loop runs up to the leader's first prompt and stays there.
        vi.spyOn(PlayerEntityAdapter.prototype, 'waitForAction').mockReturnValue(new Promise(() => undefined));
    });
    afterEach(() => {
        engine?.stop();
        engine = undefined;
        vi.restoreAllMocks();
        resetGameplayRng();
    });

    it.each(['Munchlax', 'Phanpy'])('%s takes the item\'s sprite off the floor with the item, and it sounds once', async species => {
        const { partner, live, drawn, pickedUp } = await enter(species);
        expect(partner.heldItem).not.toBeNull();
        expect(live().length).toBeGreaterThan(0);
        expect(drawn()).toEqual(live());
        expect(pickedUp.mock.calls).toEqual([[partner.heldItem]]);
    });

    it('is claimed for the party, so nobody else can take the same item', async () => {
        const { partner, claimItem } = await enter('Munchlax', true);
        expect(claimItem).toHaveBeenCalledOnce();
        expect(claimItem.mock.lastCall![1]).toBe(partner.heldItem);
    });

    it('leaves every item drawn when nobody has Pickup', async () => {
        const { partner, live, drawn, pickedUp } = await enter('Bulbasaur');
        expect(partner.heldItem).toBeNull();
        expect(drawn()).toEqual(live());
        expect(pickedUp).not.toHaveBeenCalled();
    });
});
