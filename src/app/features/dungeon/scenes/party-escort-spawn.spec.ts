import { describe, expect, it, vi } from 'vitest';
import type { Mission } from '@singularity/pmd-contracts';

import { DungeonScene } from './dungeon.scene';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import type { DungeonEntity } from '../lib/turn-system/entity-types';

/**
 * Discord #bugs (2026-12-10): in a party, even a party of one, the escort
 * client started on a random mission tile at least 8 tiles from the spawn,
 * alone, and usually fell before anyone reached it. A party escort now
 * walks in beside the party's seeded spawn on every floor, as a solo escort
 * walks in beside its leader, on a tile no teammate spawns on.
 */
const escort: Mission = {
    id: 'daily-escort', kind: 'daily', type: 'escort',
    dungeonId: 'not-a-registry-dungeon', targetFloor: 4, client: 'Bidoof',
    difficulty: 1, reward: { money: 100, rp: 10 },
};

const SEED = { x: 5, y: 5 };

/**
 * A Phaser object nobody looks at: its own fields as given, and every other
 * property a call that answers with another such object (so `anims.stop()`,
 * `setDepth(…).setOrigin(…)` all run). Never a thenable.
 */
function inert(own: Record<string, unknown> = {}): unknown {
    const call = () => inert();
    return new Proxy(Object.assign(call, own), {
        get: (target, key) =>
            key in own ? own[key as string] : key === 'then' ? undefined : inert(),
    });
}

/** A loaded sprite manager: ready, no fault, and every other call a no-op. */
function fakeManager() {
    const known: Record<string, unknown> = {
        fault: () => undefined,
        isReady: () => true,
        getSpeciesLabel: () => 'Bidoof',
        getPokemonId: () => '0399',
        getCurrentVariantId: () => '0000',
        getAnimationNames: () => [],
        getRequestedAnimationNames: () => [],
        hasAnimationInManifest: () => false,
    };
    return new Proxy(known, {
        // Not a thenable: the loader's promise resolves to the manager itself.
        get: (target, key: string) =>
            key in target ? target[key] : key === 'then' ? undefined : () => undefined,
    });
}

function partyScene(
    floor: number,
    opts: { carried?: boolean; blocked?: { x: number; y: number }; peers?: string[] } = {},
) {
    const grid = new EntityGrid();
    // The leader stands on the seeded spawn (party rank 0).
    grid.add({ id: 'player', position: { ...SEED }, isAlly: true } as unknown as DungeonEntity);
    if (opts.blocked) {
        grid.add({ id: 'enemy-0', position: { ...opts.blocked }, isAlly: false } as unknown as DungeonEntity);
    }
    const sprite = () => inert({ scene: {}, x: 0, y: 0, active: true, visible: true });
    const findFreeMissionTile = vi.fn(() => ({ x: 20, y: 20 }));
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        entityGrid: grid,
        playerAdapter: { position: { ...SEED } },
        // 'a-self' ranks first, so the leader stands on the seed.
        session: {
            isActive: () => true,
            selfId: 'a-self',
            peers: () => (opts.peers ?? []).map(peerId => ({ peerId })),
        },
        openingFloor: floor === 1,
        dojoArena: null,
        bossArena: null,
        activeMissions: [{ mission: escort, doc: { id: escort.id, status: 'accepted' } }],
        allyCarry: new Map(),
        pendingEscortCompletions: [],
        floorSync: {
            carriedEscort: () => opts.carried
                ? {
                    escortId: `escort-${escort.id}`, missionId: escort.id, species: 'Bidoof',
                    level: 6, pos: { x: 30, y: 2 }, dir: 'left', hp: 9, maxHp: 20,
                }
                : null,
        },
        mpSeededSpawn: { ...SEED },
        dungeonRenderer: {
            // An open 11x11 room of ground (type 2: a spawn ring never takes
            // type 1, the dungeon's water, lava or chasm, #6099).
            getDataManager: () => ({
                getTileAt: (x: number, y: number) =>
                    x >= 0 && x <= 10 && y >= 0 && y <= 10 ? { type: 2 } : undefined,
            }),
        },
        run: { enemyLevelFor: () => 5, sparring: () => null, onBossFloor: () => false },
        dungeonTurnStore: { floorNumber: () => floor, addMessage: vi.fn() },
        pokemonLoader: { loadPokemon: vi.fn(async () => fakeManager()) },
        add: { sprite },
        anims: { get: () => undefined, exists: () => false },
        textures: { exists: () => false },
        findFreeMissionTile,
    }) as DungeonScene;
    return { scene, grid, findFreeMissionTile };
}

function spawnEscortClients(scene: DungeonScene, floor: number): Promise<void> {
    return (DungeonScene.prototype as unknown as Record<string, (floor: number) => Promise<void>>)
        ['spawnEscortClients'].call(scene, floor);
}

function escortOn(grid: EntityGrid) {
    return grid.getAllAllies().find(ally => ally.id === `escort-${escort.id}`);
}

describe('a party escort walks in beside the party', () => {
    it('joins on floor 1 right beside the leader of a party of one', async () => {
        const h = partyScene(1);
        await spawnEscortClients(h.scene, 1);
        expect(escortOn(h.grid)?.position).toEqual({ x: 5, y: 4 });
        expect(h.findFreeMissionTile).not.toHaveBeenCalled();
    });

    it('walks in beside the leader again on a later floor, with its carried HP', async () => {
        const h = partyScene(3, { carried: true });
        await spawnEscortClients(h.scene, 3);
        const walker = escortOn(h.grid);
        expect(walker?.position).toEqual({ x: 5, y: 4 });
        expect(walker?.stats.hp).toBe(9);
        expect(h.findFreeMissionTile).not.toHaveBeenCalled();
    });

    it('leaves every teammate their spawn tile', async () => {
        // Teammates rank 1 and 2: up, then right of the seed.
        const h = partyScene(1, { peers: ['b-peer', 'c-peer'] });
        await spawnEscortClients(h.scene, 1);
        expect(escortOn(h.grid)?.position).toEqual({ x: 5, y: 6 });
    });

    it('steps past a tile an enemy holds', async () => {
        const h = partyScene(1, { blocked: { x: 5, y: 4 } });
        await spawnEscortClients(h.scene, 1);
        expect(escortOn(h.grid)?.position).toEqual({ x: 6, y: 5 });
    });
});
