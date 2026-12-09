import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { ReplicatedHit } from '../../../multiplayer/lib/protocol';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * A wild Pokémon's regular attack (owner 2026-12-09: EoS's draw puts it beside
 * the moves, `EnemyAI.eosMoveDraw`). An attack with no move named used to be
 * read as the enemy's FIRST move, on the host and on every puppet; now it is
 * the typeless regular attack everywhere: it spends no PP, it is announced
 * with no move name, and it never casts the first move's side effects (a
 * Rain Dance in slot one must not change the sky).
 */

function entity(id: string, isPlayer: boolean, moves: string[]): DungeonEntity {
    return {
        id, isPlayer, isAlly: false, speciesName: 'Spearow', pokemonId: '0021',
        position: { x: isPlayer ? 1 : 2, y: 1 },
        direction: isPlayer ? 'right' : 'left',
        stats: { ...createEntityStats('Spearow', 10), hp: 1000, maxHp: 1000 },
        moves,
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: vi.fn(() => Promise.resolve()),
        playDamageFlash: vi.fn(() => Promise.resolve()),
        destroy: vi.fn(),
    };
}

function harness() {
    const player = entity('player', true, ['Peck']);
    const enemy = entity('enemy', false, ['Rain Dance', 'Peck']);
    const grid = new EntityGrid();
    grid.add(player);
    grid.add(enemy);
    const store = {
        inventory: () => [], currentWeather: () => null, turnNumber: () => 1,
        phase: () => 'enemy', addMessage: vi.fn(), addDamageTrace: vi.fn(),
        syncEntities: vi.fn(), setWeather: vi.fn(), clearWeather: vi.fn(),
    };
    const engine = new TurnEngine(store as never, grid, {} as never, player as never, {} as never);
    vi.spyOn(engine, 'isWalkable').mockReturnValue(true);
    engine.setEnemies([enemy]);
    engine.localPeerId = () => 'self';
    const internal = engine as unknown as {
        ppTracker: PPTracker;
        runEnemyAttack(enemy: DungeonEntity, action: EntityAction): Promise<boolean>;
    };
    internal.ppTracker.initEntity(enemy.id, enemy.moves);
    return { engine, internal, player, enemy, store };
}

const REGULAR: EntityAction = { type: 'attack', direction: 'left', moveName: undefined };

describe('a wild Pokémon regular attack', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
    });

    it('lands on the host, spends no PP, casts nothing and is announced with no move name', async () => {
        const { engine, internal, player, enemy, store } = harness();
        const ppBefore = engine.getPpSnapshot(enemy.id);
        const announced: (string | undefined)[] = [];
        engine.onEnemyActed = (_e, action) => void announced.push(action.moveName);

        await internal.runEnemyAttack(enemy, REGULAR);

        expect(player.stats.hp).toBeLessThan(1000);
        expect(engine.getPpSnapshot(enemy.id)).toEqual(ppBefore);
        expect(store.setWeather).not.toHaveBeenCalled();
        expect(announced).toEqual([undefined]);
    });

    it('replays on a puppet as the regular attack, not as the first move', async () => {
        const host = harness();
        const packets: ReplicatedHit[][] = [];
        host.engine.onEnemyActed = (_e, _a, hits) => void packets.push(hits ?? []);
        await host.internal.runEnemyAttack(host.enemy, REGULAR);
        expect(packets).toHaveLength(1);

        const puppet = harness();
        await puppet.engine.applyReplicatedEnemyAttack('enemy', 'left', undefined, packets[0]);

        expect(puppet.player.stats.hp).toBe(host.player.stats.hp);
        expect(puppet.store.setWeather).not.toHaveBeenCalled();
    });
});
