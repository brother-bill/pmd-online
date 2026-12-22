import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mission } from '@singularity/pmd-contracts';
import { enInstant } from '../../../../testing/en-pack';
import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';

/**
 * A floor's mission staging belongs to that floor (owner 2026-10-05): "on
 * subsequent floors and even the boss floor, the rescue pokemon is still on
 * the map (sometimes in the wall)".
 *
 * Two causes, both pinned here:
 *  - the client's sprite is a bare scene object that no floor teardown
 *    reached, so it stood on every later floor at this floor's pixels;
 *  - a detour room keeps the floor NUMBER of the floor it was entered from,
 *    so `targetFloor` restaged the client in there, at a tile drawn from the
 *    previous floor's generation — a wall of the room.
 * Plus the party half: the quest-item coordinates `startMultiplayerFloor`
 * seeds into the shared item ledger must not outlive their floor either.
 *
 * Driven through `DungeonScene.prototype[...]` over a hand-built stand-in, as
 * `co-op-missions.spec.ts` and `floor-advance.spec.ts` do.
 */

const call = (scene: object, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[
        method
    ].apply(scene, args);

const rescue: Mission = {
    id: 'daily-rescue-caterpie',
    kind: 'daily',
    type: 'rescue',
    dungeonId: 'tiny-woods',
    targetFloor: 1,
    client: 'Bidoof',
    target: 'Caterpie',
    difficulty: 1,
    reward: { money: 100, rp: 10 },
};

const findItem: Mission = {
    ...rescue,
    id: 'daily-find-berry',
    type: 'find-item',
    target: 'oran_berry',
};

const CLIENT_TILE = { x: 4, y: 7 };

describe('mission staging is torn down with its floor', () => {
    let store: DungeonTurnStore;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
    });

    /** Enough scene for `spawnMissionObjectives` AND `cleanupTurnSystem`. */
    function makeScene(missions: { mission: Mission; ownerPeerIds?: string[] }[]) {
        const dungeonState = {
            setMissionClient: vi.fn(),
            clearMissionClient: vi.fn(),
            setItemAt: vi.fn(),
        };
        const loadPokemon = vi.fn().mockResolvedValue(null);
        const findFreeMissionTile = vi.fn(() => ({ ...CLIENT_TILE }));
        const spawnEscortClients = vi.fn().mockResolvedValue(undefined);
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            trans: { instant: enInstant },
            activeMissions: missions.map(entry => ({
                doc: { id: entry.mission.id, status: 'accepted', progress: {} },
                ...entry,
            })),
            sharedMissionsDone: new Set<string>(),
            foundMissionItems: new Set<string>(),
            missionClientTiles: new Map(),
            missionClientSprites: new Map(),
            missionItemTiles: new Map(),
            floorObjectiveIds: new Set<string>(),
            deliveryItemsLeftAt: new Map<string, string>(),
            dungeonState,
            dungeonTurnStore: store,
            pokemonLoader: { loadPokemon },
            findFreeMissionTile,
            spawnEscortClients,
            // ── what `cleanupTurnSystem` reads (see floor-advance.spec.ts) ──
            testApi: { registerTurnEngine: vi.fn(), registerBossArenaAmbienceReader: vi.fn() },
            session: { isActive: () => false },
            floorSync: { stopFloor: vi.fn(), takeUnsentItems: () => [], reportStairsWait: vi.fn() },
            stairsVote: null,
            waitingAtStairs: false,
            enemies: [],
            peerMirrors: new Map(),
            shopCarpetSprites: [],
            bazaarStallSprites: [],
        });
        return { scene, dungeonState, loadPokemon, findFreeMissionTile, spawnEscortClients };
    }

    it('a rescue client staged on B1F is gone — sprite, tile and question — once the floor is left', async () => {
        const h = makeScene([{ mission: rescue }]);
        await call(h.scene, 'spawnMissionObjectives');
        expect(h.dungeonState.setMissionClient).toHaveBeenCalledOnce();
        // The stairs on B1F ask while Caterpie is still waiting.
        expect(call(h.scene, 'unfinishedFloorMissions')).toEqual([rescue]);

        // The sprite the loader would have drawn (stubbed out above).
        const sprite = { destroy: vi.fn() };
        h.scene.missionClientSprites.set(rescue.id, sprite);

        // The stairs: the scene's own teardown, then the store moves on.
        call(h.scene, 'cleanupTurnSystem', true);
        expect(h.scene.testApi.registerBossArenaAmbienceReader).toHaveBeenCalledExactlyOnceWith(undefined);
        expect(sprite.destroy).toHaveBeenCalledOnce();
        expect(h.dungeonState.clearMissionClient).toHaveBeenCalledExactlyOnceWith(
            CLIENT_TILE.x,
            CLIENT_TILE.y,
        );
        expect(h.scene.missionClientSprites.size).toBe(0);
        expect(h.scene.missionClientTiles.size).toBe(0);

        store.advanceFloor();
        await call(h.scene, 'spawnMissionObjectives');
        // B2F stages nothing for a B1F job, and has nothing to ask about.
        expect(h.dungeonState.setMissionClient).toHaveBeenCalledOnce();
        expect(h.scene.missionClientTiles.size).toBe(0);
        expect(call(h.scene, 'unfinishedFloorMissions')).toEqual([]);
    });

    it('a rescued client stops the question at once', async () => {
        const h = makeScene([{ mission: rescue }]);
        Object.assign(h.scene, { saveService: { completeMission: vi.fn().mockResolvedValue(undefined) } });
        await call(h.scene, 'spawnMissionObjectives');
        call(h.scene, 'settleMissionCompletion', rescue.id);
        expect(call(h.scene, 'unfinishedFloorMissions')).toEqual([]);
    });

    it('a detour room with the same floor number stages nothing — but the escort still walks in', async () => {
        const h = makeScene([{ mission: rescue }]);
        Object.assign(h.scene, { secretRoom: { tiles: [], spawn: { x: 1, y: 1 } } });
        await call(h.scene, 'spawnMissionObjectives');
        expect(h.spawnEscortClients).toHaveBeenCalledOnce();
        expect(h.findFreeMissionTile).not.toHaveBeenCalled();
        expect(h.dungeonState.setMissionClient).not.toHaveBeenCalled();
        expect(call(h.scene, 'unfinishedFloorMissions')).toEqual([]);
    });

    it("the next floor's party sync never inherits this floor's quest-item tile", async () => {
        // The boss floor never runs `spawnMissionObjectives`, so only the
        // teardown stands between `missionItemTiles` and the shared ledger.
        const h = makeScene([{ mission: findItem, ownerPeerIds: ['owner'] }]);
        await call(h.scene, 'spawnMissionObjectives');
        expect(h.scene.missionItemTiles.size).toBe(1);
        expect(call(h.scene, 'unfinishedFloorMissions')).toEqual([findItem]);

        call(h.scene, 'cleanupTurnSystem', true);
        expect(h.scene.testApi.registerBossArenaAmbienceReader).toHaveBeenCalledExactlyOnceWith(undefined);
        expect(h.scene.missionItemTiles.size).toBe(0);
        expect(call(h.scene, 'unfinishedFloorMissions')).toEqual([]);
    });

    it('a client sprite still loading when the floor goes is never drawn', async () => {
        const h = makeScene([{ mission: rescue }]);
        let finishLoad!: (manager: unknown) => void;
        h.loadPokemon.mockReturnValue(new Promise(resolve => (finishLoad = resolve)));
        // Drawing the client starts at `scene.add` (the driver's
        // `initSprites`), so any read of it is a sprite put on the floor.
        const draw = vi.fn(() => {
            throw new Error('drew a client onto a floor that is gone');
        });
        Object.assign(h.scene, { add: { sprite: draw } });
        const staging = call(h.scene, 'spawnMissionObjectives') as Promise<void>;
        await vi.waitFor(() => expect(h.loadPokemon).toHaveBeenCalled());
        call(h.scene, 'cleanupTurnSystem', true);
        expect(h.scene.testApi.registerBossArenaAmbienceReader).toHaveBeenCalledExactlyOnceWith(undefined);
        finishLoad({});
        await staging;
        expect(draw).not.toHaveBeenCalled();
        expect(h.scene.missionClientSprites.size).toBe(0);
    });

    it('stages a B5F job in a three-floor dungeon on its last regular floor (2026-10-26 floor rebalance)', async () => {
        // Board jobs name B1F–B5F; Tiny Woods now has three regular floors.
        const deep: Mission = { ...rescue, id: 'daily-rescue-deep', targetFloor: 5 };
        const h = makeScene([{ mission: deep }]);
        await call(h.scene, 'spawnMissionObjectives'); // B1F
        store.advanceFloor();
        await call(h.scene, 'spawnMissionObjectives'); // B2F
        expect(h.dungeonState.setMissionClient).not.toHaveBeenCalled();
        store.advanceFloor();
        await call(h.scene, 'spawnMissionObjectives'); // B3F, whose stairs lead to the boss
        expect(h.dungeonState.setMissionClient).toHaveBeenCalledOnce();
        expect(call(h.scene, 'missionObjectiveLabel', deep)).toBe('Rescue Caterpie on B3F');
        // A special job (#7152) goes through the same floor and its own words.
        const guard: Mission = { ...deep, type: 'escort', variant: 'bodyguard', target: 'Zubat' };
        expect(call(h.scene, 'missionObjectiveLabel', guard)).toBe('Guard Bidoof and defeat Zubat on B3F');
    });
});
