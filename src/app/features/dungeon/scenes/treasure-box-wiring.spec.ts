import { afterEach, describe, expect, it, vi } from 'vitest';

// EventBus wraps a Phaser emitter, so the package comes from the ONE shared
// factory (`phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DungeonScene } from './dungeon.scene';
import { EnemySpawner } from '../lib/turn-system';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { EXPEDITION_REGEN, FLAT_REGEN } from '../lib/turn-system/natural-regen';
import { DungeonRunService } from '../services/dungeon-run.service';
import type { CapRunKind } from '../lib/progression/first-clear-cap';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * Which runs let a foe leave a Treasure Box (doc 88 §5, EX-4b): an
 * expedition, and nothing else. Driven through the real `initTurnSystem`
 * over hand-built stand-ins (the `same-floor-rebuild.spec.ts` way), stopped
 * at the first thing it does after the engine's switches are set. The roll
 * itself is `treasure-box-drop.spec.ts`.
 */

const OTHER_KINDS: CapRunKind[] = ['seeded', 'pit', 'story', 'raid', 'dojo', 'tutorial'];
const STOP = new Error('far enough');

/** Build a floor of this run and return every chance its engine was given. */
async function chancesSet({ kind = 'expedition', active = true }: { kind?: CapRunKind; active?: boolean } = {}) {
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        player: { currentGridPosition: { x: 4, y: 4 }, defaultMoveName: 'Tackle', setTerrainPolicy: vi.fn() },
        leaderEntry: {
            id: 'r1', species: 'Pikachu', dexNo: 25, level: 12, xp: 0, moves: ['Thunder Shock'],
            heldItem: null, partySlot: 0,
        } as unknown as PmdRosterEntry,
        currentPokemonId: '0025',
        leaderMega: undefined,
        appearance: { bind: async () => () => undefined },
        carriedEgg: { itemBindings: async () => [] },
        session: { updateLocalStatus: vi.fn(), isActive: () => false },
        run: {
            isActive: () => active,
            capRunKind: () => kind,
            isStoryRun: () => kind === 'story',
            isTutorial: () => kind === 'tutorial',
            isSeeded: () => kind === 'seeded',
            isPit: () => kind === 'pit',
            isRaid: () => kind === 'raid',
            isDojo: () => kind === 'dojo',
            contentsSalt: () => null,
            floorSeed: () => 7,
            onBossFloor: () => false,
            dungeon: () => undefined,
            floorTileset: () => null,
            dojoBout: () => null,
            enemyLevelFor: () => 5,
            foeStrengthOn: () => undefined,
            restedBellyBonus: () => 0,
            expLadderScale: () => 1,
            expCatchUp: () => undefined,
            cafeMealOn: () => null,
            seededModifier: () => null,
            naturalRegenRule: DungeonRunService.prototype.naturalRegenRule,
            dl: () => 3,
            totalFloors: () => 5,
            buildEnemyPool: async () => [],
        },
        dungeonActionService: {},
        dungeonTurnStore: {
            maxBellyRaise: () => 0,
            floorNumber: () => 2,
            setLeaderSwitchLocked: vi.fn(),
            setExclusiveTeam: vi.fn(),
            addMessage: vi.fn(),
            setTerrainData: () => {
                throw STOP;
            },
        },
        dungeonState: {},
        dungeonRenderer: { getDataManager: () => ({}) },
        dungeonGenerationResult: { generationSteps: [{ dungeon_data: { list_tiles: [] } }] },
        entityGrid: new EntityGrid(),
        allyCarry: new Map(),
        enemies: [],
        shinySightings: { reset: vi.fn() },
        floorFishingController: { beginFloor: vi.fn(async () => undefined) },
        testApi: { registerTurnEngine: vi.fn() },
        partySpawnReservation: () => undefined,
        spawnPartyAllies: vi.fn(async () => undefined),
    });
    vi.spyOn(EnemySpawner, 'spawnEnemies').mockResolvedValue([]);
    const set = vi.spyOn(TurnEngine.prototype, 'setTreasureBoxChance');
    const initTurnSystem = (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => Promise<void>>)[
        'initTurnSystem'
    ];
    await expect(initTurnSystem.call(scene, 4, 4, false)).rejects.toBe(STOP);
    return set.mock.calls.map(([chance]) => chance);
}

describe('which runs let a foe leave a Treasure Box', () => {
    afterEach(() => vi.restoreAllMocks());

    it('an expedition does, at the tuned chance', async () => {
        expect(BALANCE.exclusiveItems.treasureBoxDropChance).toBeGreaterThan(0);
        expect(await chancesSet()).toEqual([BALANCE.exclusiveItems.treasureBoxDropChance]);
    });

    it.each(OTHER_KINDS)('a %s run does not', async kind => {
        expect(await chancesSet({ kind })).toEqual([0]);
    });

    it('free roam, with no run, does not', async () => {
        expect(await chancesSet({ active: false })).toEqual([0]);
    });
});

describe('how each run heals the team (owner 2026-12-29)', () => {
    afterEach(() => vi.restoreAllMocks());

    it.each(['expedition', ...OTHER_KINDS] as const)('a %s run hands its engine the right rule', async kind => {
        const set = vi.spyOn(TurnEngine.prototype, 'setNaturalRegenRule');
        await chancesSet({ kind });
        expect(set.mock.calls).toEqual([[kind === 'pit' || kind === 'dojo' ? FLAT_REGEN : EXPEDITION_REGEN]]);
    });
});
