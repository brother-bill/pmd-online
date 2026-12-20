import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import type { GridPosition } from '../../../../shared/types/grid';
import type { LogEntityRef, LogLine } from '../../../../shared/lib/log-line/log-line';
import { dtefAtlasFrames, fakeTileScene, tilesFromRows } from '../../../../../testing/dungeon-tile-scene.fake';
import { SimpleDungeonRenderer } from '../dungeon-renderer/simple-dungeon-renderer';
import { DungeonStateManager } from '../dungeon-state';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, EntityStatus } from './entity-types';
import type { SecondaryTerrainKind } from './terrain-traversal';
import { TurnEngine } from './turn-engine';

/**
 * Water washes off a burn (owner 2026-12-20, #7048 (a)): a burned body that
 * ends its step on a water tile is cured, with the burn's own "healed" line.
 *
 * Explorers of Sky's `ActivateTerrainEffects` (pret/pmd-sky
 * `asm/overlay_29_022F9744.s` L527-L537) cures on a non-lava secondary tile
 * with no team check and no mobility check (it reads `GetMobilityType` on
 * its lava branch only), so the leader, an ally, an enemy AND a floater are
 * all cured. Lava still burns a non-Fire crosser.
 *
 * Driven through the real run loop over a real renderer, data manager and
 * floor state; only input, animation and the store are fake. Every body
 * moves by a scripted action, so the species pick only who the body is
 * (a swimmer for water, a flyer for the floater), not whether it may step.
 */

/** A room; row y = 2 is the secondary terrain (water or lava, per test). */
const MAP = [
    '##########',
    '#........#',
    '#.~~~~~~.#',
    '#........#',
    '##########',
];

interface BodyScript {
    species: string;
    from: GridPosition;
    /** Steps, one per prompt; the body waits once they run out. */
    steps?: GridPosition[];
    burned?: boolean;
}

type Side = 'player' | 'ally' | 'enemy';

function body(id: string, script: BodyScript, side: Side) {
    const inputs = (script.steps ?? []).map(
        (to): EntityAction => ({ type: 'move', direction: 'down', targetPosition: { ...to } }),
    );
    const statuses: EntityStatus[] = script.burned ? [{ type: 'burn', turnsLeft: -1 }] : [];
    const entity = {
        id,
        speciesName: script.species,
        pokemonId: '0393',
        position: { ...script.from },
        direction: 'down' as const,
        stats: createEntityStats(script.species, 10),
        moves: ['Tackle'],
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        statuses,
        setConfusionRedirect: vi.fn(),
        waitForAction: (_engine: unknown, movementOnly = false) => {
            const next = movementOnly ? undefined : inputs.shift();
            return Promise.resolve<EntityAction>(next ?? { type: 'wait' });
        },
        executeAction: (action: EntityAction) => {
            if (action.type === 'move' && action.targetPosition) entity.position = { ...action.targetPosition };
            return Promise.resolve();
        },
        tickIdleWait: () => false,
        lockInput: vi.fn(),
        destroy: () => undefined,
    };
    return entity;
}

interface FixtureOptions {
    terrain?: SecondaryTerrainKind;
    leader?: Partial<BodyScript>;
    ally?: BodyScript;
    enemy?: BodyScript;
    rounds?: number;
}

function fixture(opts: FixtureOptions = {}) {
    const tiles = tilesFromRows(MAP);
    const fake = fakeTileScene('atlas', dtefAtlasFrames());
    const renderer = new SimpleDungeonRenderer(fake.scene, tiles.length, tiles[0].length, 'test', 'atlas');
    renderer.renderTiles(tiles);
    const dataManager = renderer.getDataManager();

    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);

    let turns = 0;
    const rounds = opts.rounds ?? 1;
    const store = {
        dungeonActive: () => turns < rounds,
        turnNumber: () => turns,
        advanceTurn: () => {
            turns++;
        },
        floorNumber: () => 3,
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        inventorySlots: () => 0,
        bagCap: () => 48,
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        terrainData: () => null,
        allyTactic: () => 'normal' as const,
        allyTacticFor: () => undefined,
        addMessage: vi.fn(),
        addToInventory: vi.fn(() => true),
        unpaidItems: () => [],
        earnRunMoney: vi.fn(),
    };

    const leader = body('player', { species: 'Piplup', from: { x: 1, y: 1 }, ...opts.leader }, 'player');
    const ally = opts.ally ? body('ally-1', opts.ally, 'ally') : null;
    const enemy = opts.enemy ? body('enemy-1', opts.enemy, 'enemy') : null;
    const grid = new EntityGrid();
    grid.add(leader as unknown as DungeonEntity);
    if (ally) grid.add(ally as unknown as DungeonEntity);
    if (enemy) grid.add(enemy as unknown as DungeonEntity);
    const engine = new TurnEngine(store as never, grid, dataManager, leader as never, state);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    engine.setBellyDisabled(true);
    engine.setSecondaryTerrain(opts.terrain ?? 'water');
    if (enemy) engine.setEnemies([enemy as unknown as DungeonEntity]);

    const burned = (who: { statuses: EntityStatus[] }) => who.statuses.some(s => s.type === 'burn');
    /** Every log line, as a `LogLine` (a status line arrives as one, a plain key with its params). */
    const lines = (): LogLine[] =>
        store.addMessage.mock.calls.map(([key, params]: unknown[]) =>
            typeof key === 'string' ? { key, params: params as LogLine['params'] } : (key as LogLine),
        );
    /** How many times `name` was cured of its burn, out loud. */
    const healedLines = (name: string) =>
        lines().filter(
            line =>
                line.key === 'dungeon.log.status.burn.expired' &&
                (line.params?.['name'] as LogEntityRef | undefined)?.name === name,
        ).length;

    return { engine, store, leader, ally, enemy, burned, lines, healedLines, run: () => engine.run() };
}

const WATER = { x: 2, y: 2 };

describe('water washes off a burn', () => {
    it('the leader stepping onto water is cured, with the burn healed line', async () => {
        const f = fixture({ leader: { steps: [WATER], burned: true } });

        await f.run();

        expect(f.leader.position).toEqual(WATER);
        expect(f.burned(f.leader)).toBe(false);
        expect(f.healedLines('Piplup')).toBe(1);
    });

    it('an ally stepping onto water is cured', async () => {
        const f = fixture({
            leader: { from: { x: 8, y: 1 } },
            ally: { species: 'Squirtle', from: { x: 3, y: 1 }, steps: [{ x: 3, y: 2 }], burned: true },
        });

        await f.run();

        expect(f.ally!.position).toEqual({ x: 3, y: 2 });
        expect(f.burned(f.ally!)).toBe(false);
        expect(f.healedLines('Squirtle')).toBe(1);
    });

    it('an ally traded back onto water by the leader is cured', async () => {
        // The leader stands in the water and swaps with the ally beside it:
        // the ally's half of the swap ends on the water tile.
        const f = fixture({
            leader: { from: WATER, steps: [{ x: 2, y: 1 }] },
            ally: { species: 'Squirtle', from: { x: 2, y: 1 }, burned: true },
        });

        await f.run();

        expect(f.leader.position).toEqual({ x: 2, y: 1 });
        expect(f.ally!.position).toEqual(WATER);
        expect(f.burned(f.ally!)).toBe(false);
    });

    it('an enemy stepping onto water is cured', async () => {
        const f = fixture({
            leader: { from: { x: 1, y: 1 } },
            enemy: { species: 'Psyduck', from: { x: 6, y: 3 }, steps: [{ x: 6, y: 2 }], burned: true },
        });

        await f.run();

        expect(f.enemy!.position).toEqual({ x: 6, y: 2 });
        expect(f.burned(f.enemy!)).toBe(false);
    });

    it('a floater over water is cured too: EoS checks no mobility for the cure', async () => {
        const f = fixture({ leader: { species: 'Pidgey', steps: [WATER], burned: true } });

        await f.run();

        expect(f.burned(f.leader)).toBe(false);
        expect(f.healedLines('Pidgey')).toBe(1);
    });

    it('a step onto plain floor cures nothing', async () => {
        const f = fixture({ leader: { steps: [{ x: 2, y: 1 }], burned: true } });

        await f.run();

        expect(f.burned(f.leader)).toBe(true);
        expect(f.healedLines('Piplup')).toBe(0);
    });

    it('a body that is not burned hears nothing', async () => {
        const f = fixture({ leader: { steps: [WATER] } });

        await f.run();

        expect(f.lines().map(line => line.key)).not.toContain('dungeon.log.status.burn.expired');
    });
});

describe('lava still burns', () => {
    it('a non-Fire floater landing on lava is burned, and not cured', async () => {
        const f = fixture({ terrain: 'lava', leader: { species: 'Pidgey', steps: [WATER] } });

        await f.run();

        expect(f.burned(f.leader)).toBe(true);
    });

    it('a burned non-Fire crosser stays burned on lava', async () => {
        const f = fixture({ terrain: 'lava', leader: { species: 'Pidgey', steps: [WATER], burned: true } });

        await f.run();

        expect(f.burned(f.leader)).toBe(true);
        expect(f.healedLines('Pidgey')).toBe(0);
    });

    it('an ally landing on lava is burned now that its step runs the same check', async () => {
        const f = fixture({
            terrain: 'lava',
            leader: { species: 'Charmander', from: { x: 8, y: 1 } },
            ally: { species: 'Pidgey', from: { x: 3, y: 1 }, steps: [{ x: 3, y: 2 }] },
        });

        await f.run();

        expect(f.ally!.position).toEqual({ x: 3, y: 2 });
        expect(f.burned(f.ally!)).toBe(true);
    });

    it('a chasm neither burns nor cures', async () => {
        const f = fixture({ terrain: 'chasm', leader: { species: 'Pidgey', steps: [WATER], burned: true } });

        await f.run();

        expect(f.burned(f.leader)).toBe(true);
    });
});
