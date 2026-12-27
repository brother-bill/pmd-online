import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity, EntityStats, EntityStatus } from '../lib/turn-system/entity-types';
import type { LeaderSwitchHost } from '../lib/turn-system/leader-switch';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { DEFAULT_PMD_STAT_STAGES } from '../../../shared/lib/pokemon-data';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import type { Direction8, GridPosition } from '../../../shared/types/grid';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * A leader switch keeps everyone where they stood and as they were (player
 * report 2026-12-03, solo, Tiny Woods): switching between Turtwig and Axew
 * wiped every stat stage, raised and lowered, and put the partner back on
 * the tile beside the leader. A switch hands over control and the camera;
 * the floor and the moment go on, so nobody moves and nothing about the
 * party changes. The stairs still reset stages and statuses, as before.
 *
 * Driven through the scene's own pieces over a hand-built stand-in (the
 * `roster-coat.spec.ts` way): the switch host's capture and re-key, the
 * leader half of the real `initTurnSystem` (stopped once the leader is
 * built, the `turn-system-build-superseded.spec.ts` way), and the real
 * `spawnPartyAllies` / `spawnAllyEntity` for the demoted member, with a
 * real `EntityGrid` and `EnemyEntity`. Only the sprite driver is stubbed.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

function rosterEntry(over: Partial<PmdRosterEntry>): PmdRosterEntry {
    return { xp: 0, heldItem: null, ...over } as PmdRosterEntry;
}

const TURTWIG = rosterEntry({
    id: 'roster-turtwig', species: 'Turtwig', dexNo: 387, level: 10, moves: ['Tackle'], partySlot: 0,
});
const AXEW = rosterEntry({
    id: 'roster-axew', species: 'Axew', dexNo: 610, level: 10, moves: ['Scratch'], partySlot: 1,
});

const TURTWIG_TILE = { x: 5, y: 5 };
const AXEW_TILE = { x: 9, y: 3 };

/** Stages are stored 0–20, neutral 10 (`DEFAULT_PMD_STAT_STAGES`). */
const NEUTRAL = DEFAULT_PMD_STAT_STAGES.atk;

function stats(species: string, stages: Partial<EntityStats['statStages']>): EntityStats {
    const s = createEntityStats(species, 10);
    s.statStages = { ...s.statStages, ...stages };
    return s;
}

/** The leader as the switch reads it: a body on a tile, facing somewhere. */
function leaderOnBoard(): DungeonEntity {
    return {
        id: 'player',
        speciesName: 'Turtwig',
        position: { ...TURTWIG_TILE },
        direction: 'right',
        // Raised: Attack +2 (a Swords Dance)
        stats: stats('Turtwig', { atk: NEUTRAL + 2 }),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: true,
        statuses: [{ type: 'poison', turnsLeft: -1, data: { tickCounter: 3 } }],
    } as unknown as DungeonEntity;
}

/** The partner: Defense lowered (a Leer), and confused. */
function partnerOnBoard(): DungeonEntity {
    return {
        id: AXEW.id,
        speciesName: 'Axew',
        position: { ...AXEW_TILE },
        direction: 'up',
        stats: stats('Axew', { def: NEUTRAL - 1 }),
        moves: ['Scratch'],
        isPlayer: false,
        isAlly: true,
        statuses: [{ type: 'confusion', turnsLeft: 4 }],
    } as unknown as DungeonEntity;
}

function makeScene() {
    const grid = new EntityGrid();
    const leader = leaderOnBoard();
    grid.add(leader);
    grid.add(partnerOnBoard());
    const tweens = { killTweensOf: vi.fn() };
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        playerAdapter: leader,
        entityGrid: grid,
        leaderEntry: TURTWIG,
        allyCarry: new Map(),
        allyRoster: new Map([[AXEW.id, AXEW]]),
        turnEngine: { getPpSnapshot: () => [20], getMoveLinks: () => undefined },
        session: { isActive: () => false, updateLocalStatus: vi.fn() },
        tweens,
        pokemonLoader: { loadPokemon: vi.fn(async () => ({})) },
        appearance: { getLook: async () => ({ ids: [], fit: {} }), bind: async () => () => undefined },
        mayFieldLocalAllies: () => true,
        findAdjacentFreeTile: vi.fn((at: GridPosition) => ({ x: at.x + 1, y: at.y })),
        firstClearCap: null,
    });
    return scene as Record<string, unknown>;
}

/** The new leader's walker: stands on `at`, turns when told to. */
function walker(at: GridPosition) {
    const body = {
        currentGridPosition: { ...at },
        direction: 'down' as Direction8,
        defaultMoveName: 'Tackle',
        setTerrainPolicy: vi.fn(),
        setAsleep: vi.fn(),
        face(d: Direction8) {
            body.direction = d;
        },
    };
    return body;
}

const STOP = new Error('stop after the leader');

interface BuiltLeader {
    stats: EntityStats;
    statuses: EntityStatus[];
    direction: Direction8;
    position: GridPosition;
}

/**
 * The leader half of the real `initTurnSystem`: the build is stopped at the
 * allies (they are driven on their own below), so what comes back is the
 * leader exactly as the rebuild made it.
 */
async function buildLeader(scene: Record<string, unknown>, at: GridPosition): Promise<BuiltLeader> {
    let built: BuiltLeader | undefined;
    Object.assign(scene, {
        player: walker(at),
        currentPokemonId: '0610',
        leaderMega: undefined,
        run: {
            isActive: () => false,
            onBossFloor: () => false,
            dungeon: () => undefined,
            dojoBout: () => null,
            isPit: () => false,
        },
        dungeonActionService: {},
        dungeonTurnStore: { floorNumber: () => 1 },
        dungeonState: { getTileStateAt: () => undefined },
        spawnPartyAllies: vi.fn(async () => {
            const adapter = scene['playerAdapter'] as BuiltLeader;
            built = {
                stats: structuredClone(adapter.stats),
                statuses: structuredClone(adapter.statuses ?? []),
                direction: adapter.direction,
                position: { ...adapter.position },
            };
            // Stop the build here: the rest of the floor is not under test
            throw STOP;
        }),
    });
    await expect(method('initTurnSystem').call(scene, at.x, at.y, false)).rejects.toBe(STOP);
    delete scene['spawnPartyAllies'];
    if (!built) throw new Error('the leader was never built');
    return built;
}

/** The real ally spawn, on a fresh floor grid with the new leader already on it. */
async function spawnAllies(
    scene: Record<string, unknown>,
    leaderAt: GridPosition,
    party: PmdRosterEntry[],
): Promise<DungeonEntity[]> {
    const grid = new EntityGrid();
    const leader = { id: 'player', position: { ...leaderAt }, isPlayer: true, isAlly: true } as DungeonEntity;
    grid.add(leader);
    Object.assign(scene, {
        entityGrid: grid,
        playerAdapter: leader,
        saveService: { getParty: async () => party },
        run: { isPit: () => false, dojoBout: () => null },
    });
    await method('spawnPartyAllies').call(scene, false);
    return grid.getAllAllies();
}

describe('a leader switch keeps the party as it stood (player report 2026-12-03)', () => {
    beforeEach(() => {
        const sprite = { setPosition: vi.fn() };
        vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({
            sprite, shadow: sprite,
        } as unknown as ReturnType<PMDAnimationDriver['initSprites']>);
        vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setAsleep').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories').mockImplementation(() => []);
    });
    afterEach(() => vi.restoreAllMocks());

    it('the promoted partner leads from its own tile, with its lowered Defense and its confusion', async () => {
        const scene = makeScene();
        const host = method('leaderSwitchHost').call(scene) as LeaderSwitchHost;

        host.captureParty();
        expect(host.repointCarry(AXEW.id)).toBe(true);
        scene['leaderEntry'] = { ...AXEW, partySlot: 0 };

        const axew = await buildLeader(scene, AXEW_TILE);

        expect(axew.position).toEqual(AXEW_TILE);
        expect(axew.direction).toBe('up');
        expect(axew.stats.statStages.def).toBe(NEUTRAL - 1);
        expect(axew.statuses).toEqual([{ type: 'confusion', turnsLeft: 4 }]);
    });

    it('the demoted leader stays on its own tile, with its raised Attack and its poison', async () => {
        const scene = makeScene();
        const host = method('leaderSwitchHost').call(scene) as LeaderSwitchHost;
        host.captureParty();
        host.repointCarry(AXEW.id);
        scene['leaderEntry'] = { ...AXEW, partySlot: 0 };
        await buildLeader(scene, AXEW_TILE);

        const allies = await spawnAllies(scene, AXEW_TILE, [
            { ...TURTWIG, partySlot: 1 },
            { ...AXEW, partySlot: 0 },
        ]);

        expect(allies).toHaveLength(1);
        const turtwig = allies[0];
        expect(turtwig.id).toBe(TURTWIG.id);
        // Where it stood, not the tile beside the new leader
        expect(turtwig.position).toEqual(TURTWIG_TILE);
        expect(scene['findAdjacentFreeTile']).not.toHaveBeenCalled();
        expect(turtwig.direction).toBe('right');
        expect(turtwig.stats.statStages.atk).toBe(NEUTRAL + 2);
        expect(turtwig.statuses).toEqual([{ type: 'poison', turnsLeft: -1, data: { tickCounter: 3 } }]);
    });

    it('the stairs still reset stat stages and statuses, and walk the ally in beside the leader', async () => {
        const scene = makeScene();
        // A floor advance captures with no board (`advanceFloor`)
        method('captureCarryOver').call(scene);

        const turtwig = await buildLeader(scene, { x: 2, y: 2 });
        expect(turtwig.stats.statStages.atk).toBe(NEUTRAL);
        expect(turtwig.statuses).toEqual([]);

        const allies = await spawnAllies(scene, { x: 2, y: 2 }, [TURTWIG, AXEW]);
        expect(allies).toHaveLength(1);
        const axew = allies[0];
        expect(axew.position).toEqual({ x: 3, y: 2 });
        expect(axew.stats.statStages.def).toBe(NEUTRAL);
        expect(axew.statuses ?? []).toEqual([]);
    });
});
