import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the shared factory stubs the package.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { pushLog } from '../../../../../testing/log-text';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { RETALIATE, RETALIATE_ATTACK_DELTA, retaliators } from './retaliate';
import { TurnEngine } from './turn-engine';

/**
 * Retaliate in Mystery Dungeon (Gates to Infinity and Super Mystery
 * Dungeon): "The Pokémon's Attack will sharply go up when a teammate faints
 * for Pokémon who know this move." Bulbapedia's Retaliate page.
 */

const NEUTRAL = 10;
const RISEN = NEUTRAL + BALANCE.retaliateAttackStages;

function body(
    id: string,
    side: 'player' | 'ally' | 'enemy',
    moves: string[] = ['Tackle'],
    pos = { x: 1, y: 1 },
): DungeonEntity {
    return {
        id,
        speciesName: 'Bisharp',
        pokemonId: '0625',
        position: { ...pos },
        direction: 'down',
        stats: createEntityStats('Bisharp', 20),
        moves,
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        destroy: () => undefined,
    } as unknown as DungeonEntity;
}

const atk = (entity: DungeonEntity) => entity.stats.statStages.atk;

describe('retaliators', () => {
    it('names every standing teammate that knows Retaliate, in team order', () => {
        const fallen = body('fallen', 'ally');
        fallen.stats.hp = 0;
        const leader = body('leader', 'player', ['Tackle', RETALIATE]);
        const partner = body('partner', 'ally', [RETALIATE]);
        const plain = body('plain', 'ally');

        expect(retaliators(fallen, [leader, fallen, partner, plain])).toEqual([leader, partner]);
    });

    it('names nobody on the other side', () => {
        const fallen = body('wild', 'enemy');
        fallen.stats.hp = 0;
        const leader = body('leader', 'player', [RETALIATE]);
        const foe = body('foe', 'enemy', [RETALIATE]);

        expect(retaliators(fallen, [leader, foe])).toEqual([foe]);
    });

    it('skips the fallen, the fainted, decoys and a peer’s mirror, and a decoy’s fall raises nobody', () => {
        const fallen = body('fallen', 'ally', [RETALIATE]);
        fallen.stats.hp = 0;
        const down = body('down', 'ally', [RETALIATE]);
        down.stats.hp = 0;
        const decoy = body('decoy', 'ally', [RETALIATE]);
        (decoy as { isDecoy?: boolean }).isDecoy = true;
        const mirror = body('peer', 'ally', [RETALIATE]);
        (mirror as { isRemotePeer?: boolean }).isRemotePeer = true;

        expect(retaliators(fallen, [fallen, down, decoy, mirror])).toEqual([]);
        expect(retaliators(decoy, [body('knower', 'ally', [RETALIATE])])).toEqual([]);
    });

    it('is Attack, sharply: +2 on the 0–20 scale, as Swords Dance', () => {
        expect(BALANCE.retaliateAttackStages).toBe(2);
        expect(RETALIATE_ATTACK_DELTA).toEqual({ atk: 2 });
    });
});

/** A bare engine: the leader and a grid, enough for `removeEntity`. */
function makeEngine(leaderMoves: string[] = ['Tackle', RETALIATE]) {
    const messages: string[] = [];
    const store = {
        addMessage: pushLog(messages),
        syncEntities: () => undefined,
        // The raise record's clock (`TurnEngine.noteStatsRose`).
        turnNumber: () => 1,
        setPhase: () => undefined,
    };
    const grid = new EntityGrid();
    const leader = body('player', 'player', leaderMoves);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        leader as never,
        {} as never,
    );
    grid.add(leader);
    const internals = engine as unknown as { enemies: DungeonEntity[] };
    const addEnemy = (enemy: DungeonEntity) => {
        grid.add(enemy);
        internals.enemies = [...internals.enemies, enemy];
    };
    return { engine, grid, leader, messages, addEnemy };
}

describe('a faint leaving the board rallies Retaliate (TurnEngine.removeEntity)', () => {
    it('raises the leader when a partner faints', () => {
        const { engine, grid, leader, messages } = makeEngine();
        const partner = body('ally-1', 'ally', ['Vine Whip'], { x: 2, y: 1 });
        grid.add(partner);
        partner.stats.hp = 0;

        engine.removeEntity(partner);

        expect(atk(leader)).toBe(RISEN);
        expect(messages.join(' ')).toMatch(/Attack rose/);
    });

    it('raises nothing when the body leaves standing (a walk-off, a cleared board)', () => {
        const { engine, grid, leader } = makeEngine();
        const escort = body('ally-1', 'ally', [], { x: 2, y: 1 });
        grid.add(escort);

        engine.removeEntity(escort);

        expect(atk(leader)).toBe(NEUTRAL);
    });

    it('raises nothing when nobody on the side knows the move', () => {
        const { engine, grid, leader } = makeEngine(['Tackle']);
        const partner = body('ally-1', 'ally', ['Vine Whip'], { x: 2, y: 1 });
        grid.add(partner);
        partner.stats.hp = 0;

        engine.removeEntity(partner);

        expect(atk(leader)).toBe(NEUTRAL);
    });

    it('a wild Pokémon fainting raises its own side, never the leader', () => {
        const { engine, leader, addEnemy } = makeEngine();
        const fallen = body('enemy-1', 'enemy', ['Tackle'], { x: 3, y: 1 });
        const avenger = body('enemy-2', 'enemy', [RETALIATE], { x: 4, y: 1 });
        addEnemy(fallen);
        addEnemy(avenger);
        fallen.stats.hp = 0;

        engine.removeEntity(fallen);

        expect(atk(avenger)).toBe(RISEN);
        expect(atk(leader)).toBe(NEUTRAL);
    });

    it('one faint reported twice rallies once', () => {
        const { engine, addEnemy } = makeEngine();
        const fallen = body('enemy-1', 'enemy', ['Tackle'], { x: 3, y: 1 });
        const avenger = body('enemy-2', 'enemy', [RETALIATE], { x: 4, y: 1 });
        addEnemy(fallen);
        addEnemy(avenger);
        fallen.stats.hp = 0;

        engine.removeEntity(fallen);
        engine.removeEntity(fallen);

        expect(atk(avenger)).toBe(RISEN);
    });

    it('stops at the top of the scale', () => {
        const { engine, addEnemy } = makeEngine();
        const fallen = body('enemy-1', 'enemy', ['Tackle'], { x: 3, y: 1 });
        const avenger = body('enemy-2', 'enemy', [RETALIATE], { x: 4, y: 1 });
        avenger.stats.statStages.atk = 19;
        addEnemy(fallen);
        addEnemy(avenger);
        fallen.stats.hp = 0;

        engine.removeEntity(fallen);

        expect(atk(avenger)).toBe(20);
    });

    it('a puppet leaves enemy stages to the floor host', () => {
        const { engine, addEnemy } = makeEngine();
        engine.puppetEnemyPhase = () => true;
        const fallen = body('enemy-1', 'enemy', ['Tackle'], { x: 3, y: 1 });
        const avenger = body('enemy-2', 'enemy', [RETALIATE], { x: 4, y: 1 });
        addEnemy(fallen);
        addEnemy(avenger);
        fallen.stats.hp = 0;

        engine.removeEntity(fallen);

        expect(atk(avenger)).toBe(NEUTRAL);
    });
});
