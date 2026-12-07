import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { pushLog } from '../../../../../testing/log-text';
import type { DungeonEntity, EntityAction } from './entity-types';

/**
 * Speed is Explorers of Sky's (owner 2026-12-06, ticket #5790, from the
 * Discord report "Agility breaks basic attacks"): a sped-up Pokémon gets
 * two FULL actions a turn, attacks included, whether it is the leader, a
 * partner or a foe. Before it the extra action was a step only, and an
 * attack entered for it was put off to the normal round.
 *
 * The real run loop drives every case; strikes, input and animation are
 * fake, so what is counted is who the loop gave an action to, and when.
 */

const swing: EntityAction = { type: 'attack', direction: 'right' };

function fixture(opts: {
    rounds: number;
    leaderSpeed?: number;
    leader?: EntityAction[];
    allySpeed?: number;
    enemySpeed?: number;
}) {
    let turns = 0;
    const log: string[] = [];
    const store = {
        dungeonActive: () => turns < opts.rounds,
        turnNumber: () => turns,
        advanceTurn: () => {
            log.push(`world:${turns}`);
            turns++;
        },
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        allyTactic: () => 'normal' as const,
        addMessage: pushLog([]),
    };
    const script = [...(opts.leader ?? [])];
    const leader = {
        id: 'player', speciesName: 'Pikachu', pokemonId: '0025',
        position: { x: 1, y: 1 }, direction: 'right' as const,
        stats: { ...createEntityStats('Pikachu', 10), travelSpeed: opts.leaderSpeed ?? 1 },
        moves: ['Thunder Shock'], isPlayer: true, isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        waitForAction: () => {
            log.push(`leader:${turns}`);
            return Promise.resolve<EntityAction>(script.shift() ?? { type: 'wait' });
        },
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
    };
    const grid = new EntityGrid();
    grid.add(leader as never);
    const body = (id: string, at: { x: number; y: number }, speed: number, ally: boolean): DungeonEntity => ({
        id, speciesName: 'Rattata', pokemonId: '0019', position: at,
        direction: 'left',
        stats: { ...createEntityStats('Rattata', 5), travelSpeed: speed, hp: 999, maxHp: 999 },
        moves: ['Tackle'], isPlayer: false, isAlly: ally, statuses: [],
        // Every turn it is given, it swings.
        waitForAction: () => {
            log.push(`${id}:${turns}`);
            return Promise.resolve<EntityAction>({ type: 'attack', direction: 'left', moveName: 'Tackle' });
        },
        executeAction: () => Promise.resolve(),
        destroy: vi.fn(),
    });
    const engine = new TurnEngine(
        store as never, grid, { getTileAt: () => ({ type: 2 }) } as never, leader as never,
        {
            getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [],
            getBuriedItemLocations: () => [], getTileStateAt: () => undefined,
            monsterHouseArmed: () => false,
        } as never,
    );
    // The tile handler reads the real floor; nothing on it matters here.
    vi.spyOn(
        (engine as unknown as { tileHandler: { checkTile(): unknown } }).tileHandler,
        'checkTile',
    ).mockReturnValue({ type: 'none' });
    if (opts.allySpeed !== undefined) grid.add(body('ally', { x: 1, y: 2 }, opts.allySpeed, true));
    if (opts.enemySpeed !== undefined) {
        const enemy = body('foe', { x: 2, y: 1 }, opts.enemySpeed, false);
        grid.add(enemy);
        engine.setEnemies([enemy]);
    }
    const internals = engine as unknown as {
        yieldFrame(): Promise<void>;
        delayMs(ms: number): Promise<void>;
        executeLinkedChain(action: EntityAction): Promise<void>;
        performEntityAttack(entity: DungeonEntity, action: EntityAction): Promise<void>;
        runEnemyAttack(entity: DungeonEntity, action: EntityAction): Promise<boolean>;
    };
    vi.spyOn(internals, 'yieldFrame').mockResolvedValue();
    vi.spyOn(internals, 'delayMs').mockResolvedValue();
    vi.spyOn(internals, 'executeLinkedChain').mockImplementation(async () => void log.push(`leader-swing:${turns}`));
    vi.spyOn(internals, 'performEntityAttack').mockImplementation(async e => void log.push(`${e.id}-swing:${turns}`));
    vi.spyOn(internals, 'runEnemyAttack').mockImplementation(async e => {
        log.push(`${e.id}-swing:${turns}`);
        return true;
    });
    return { engine, log };
}

describe('speed sub-rounds are full actions (EoS, #5790)', () => {
    it('a leader at double speed swings twice in one turn, and the world ticks once', async () => {
        const { engine, log } = fixture({ rounds: 1, leaderSpeed: 2, leader: [swing, swing] });
        await engine.run();
        expect(log).toEqual(['leader:0', 'leader-swing:0', 'leader:0', 'leader-swing:0', 'world:0']);
    });

    it('a step, then a swing: the sub-round step does not cost the attack', async () => {
        const step: EntityAction = { type: 'move', direction: 'down', targetPosition: { x: 1, y: 0 } };
        const { engine, log } = fixture({ rounds: 1, leaderSpeed: 2, leader: [step, swing] });
        await engine.run();
        expect(log.filter(e => e.includes('swing'))).toEqual(['leader-swing:0']);
        expect(log.filter(e => e.startsWith('leader:'))).toEqual(['leader:0', 'leader:0']);
    });

    it('at normal speed the leader is asked once a turn, as before', async () => {
        const { engine, log } = fixture({ rounds: 2, leader: [swing, swing] });
        await engine.run();
        expect(log).toEqual(['leader:0', 'leader-swing:0', 'world:0', 'leader:1', 'leader-swing:1', 'world:1']);
    });

    it('a partner at double speed takes two whole turns, its swing in each', async () => {
        const { engine, log } = fixture({ rounds: 1, allySpeed: 2 });
        await engine.run();
        expect(log.filter(e => e.startsWith('ally'))).toEqual(['ally:0', 'ally-swing:0', 'ally:0', 'ally-swing:0']);
    });

    it('a foe at double speed swings twice, its sub-round first', async () => {
        const { engine, log } = fixture({ rounds: 1, enemySpeed: 2 });
        await engine.run();
        expect(log).toEqual(['foe:0', 'foe-swing:0', 'leader:0', 'foe:0', 'foe-swing:0', 'world:0']);
    });

    it('a sped-up leader and foe trade blows in the sub-round, then again in the normal round', async () => {
        const { engine, log } = fixture({ rounds: 1, leaderSpeed: 2, enemySpeed: 2, leader: [swing, swing] });
        await engine.run();
        expect(log).toEqual([
            'leader:0', 'leader-swing:0', 'foe:0', 'foe-swing:0',
            'leader:0', 'leader-swing:0', 'foe:0', 'foe-swing:0',
            'world:0',
        ]);
    });

    it('at triple speed, three actions: the Double sub-round, the Triple one, then the normal round', async () => {
        const { engine, log } = fixture({ rounds: 1, leaderSpeed: 3, leader: [swing, swing, swing] });
        await engine.run();
        expect(log.filter(e => e === 'leader-swing:0')).toHaveLength(3);
        expect(log.filter(e => e.startsWith('world'))).toEqual(['world:0']);
    });
});
