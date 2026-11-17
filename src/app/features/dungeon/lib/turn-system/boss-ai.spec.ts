import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { setGameplayRng, resetGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Boss approach-vs-snipe AI (doc 03 §1, 2026-07-15): a legendary that can
 * snipe from range but also carries a move it can't use yet (melee) must
 * sometimes CLOSE THE GAP instead of spamming the same ranged attack —
 * unless every move already reaches, in which case it just fires.
 */

function makeEntity(
    id: string,
    pos: GridPosition,
    moves: string[],
    opts: { isPlayer?: boolean; isBoss?: boolean } = {},
): DungeonEntity {
    return {
        id,
        speciesName: opts.isBoss ? 'Articuno' : 'Rattata',
        pokemonId: '0000',
        position: { ...pos },
        direction: 'right',
        stats: createEntityStats(opts.isBoss ? 'Articuno' : 'Rattata', opts.isBoss ? 50 : 5),
        moves,
        isPlayer: opts.isPlayer ?? false,
        isAlly: false,
        isBoss: opts.isBoss ?? false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as DungeonEntity;
}

/** Wide-open walkable field so room detection + LOS pass trivially. */
function makeFieldContext(entities: DungeonEntity[]): TurnEngineContext {
    const grid = new EntityGrid();
    for (const e of entities) grid.add(e);
    const isWalkable = () => true;
    return {
        isWalkable,
        isWalkableFor: () => true,
        getEntityAt: (pos: GridPosition) => grid.getAt(pos),
        getEntitiesById: (id: string) => entities.find(e => e.id === id),
        getDungeonLevel: () => 60, // high DL so no BP cap filters the kit
        canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
            const occ = grid.getAt(pos);
            return !occ || occ.id === entity.id;
        },
        canEntityUseMove: () => true,
        getRoomIndex: () => 0, // everyone shares one room (room moves resolve)
    } as unknown as TurnEngineContext;
}

describe('boss approach-vs-snipe AI', () => {
    afterEach(() => resetGameplayRng());

    // Boss at range 2 with a ranged move (Quick Attack, front-2, hits) AND a
    // melee move (Tackle, front-1, out of range) → the mixed kit is the case
    // that should sometimes approach.
    const mixedKit = () => {
        const boss = makeEntity('e', { x: 5, y: 5 }, ['Quick Attack', 'Tackle'], { isBoss: true });
        const player = makeEntity('player', { x: 7, y: 5 }, ['Tackle'], { isPlayer: true });
        return { boss, player, ctx: makeFieldContext([boss, player]) };
    };

    it('snipes when the approach roll fails (rng high)', () => {
        setGameplayRng(() => 0.99); // >= bossApproachChance → do not approach
        const { boss, ctx } = mixedKit();
        const action = EnemyAI.decide(boss, ctx);
        expect(action.type).toBe('attack');
        expect(action.moveName).toBe('Quick Attack');
    });

    it('closes the gap when the approach roll passes (rng low)', () => {
        setGameplayRng(() => 0); // < bossApproachChance → approach
        const { boss, ctx } = mixedKit();
        const action = EnemyAI.decide(boss, ctx);
        expect(action.type).toBe('move');
        // Moving east, toward the player
        expect(action.targetPosition!.x).toBeGreaterThan(boss.position.x);
    });

    it('never approaches when EVERY move already reaches (nothing to gain)', () => {
        // Only ranged moves in range → hasUnreachableMove is false, so even a
        // guaranteed-pass roll must NOT approach (the "unless all their moves
        // are within range" clause). Quick Attack (front-2) hits at range 2.
        setGameplayRng(() => 0); // would approach IF an out-of-range move existed
        const boss = makeEntity('e', { x: 5, y: 5 }, ['Quick Attack'], { isBoss: true });
        const player = makeEntity('player', { x: 7, y: 5 }, ['Tackle'], { isPlayer: true });
        const action = EnemyAI.decide(boss, makeFieldContext([boss, player]));
        expect(action.type).toBe('attack');
        expect(action.moveName).toBe('Quick Attack');
    });

    it('non-boss enemies still snipe unconditionally (behavior unchanged)', () => {
        setGameplayRng(() => 0); // a boss WOULD approach here
        const mob = makeEntity('e', { x: 5, y: 5 }, ['Quick Attack', 'Tackle'], { isBoss: false });
        const player = makeEntity('player', { x: 7, y: 5 }, ['Tackle'], { isPlayer: true });
        const action = EnemyAI.decide(mob, makeFieldContext([mob, player]));
        expect(action.type).toBe('attack');
        expect(action.moveName).toBe('Quick Attack');
    });

    it('a full snipe/approach mix emerges over many turns (bossApproachChance)', () => {
        const { boss, ctx } = mixedKit();
        let approaches = 0;
        let snipes = 0;
        // Sweep the rng across [0,1); the split lands near bossApproachChance
        for (let i = 0; i < 100; i++) {
            setGameplayRng(() => i / 100);
            const a = EnemyAI.decide(boss, ctx);
            if (a.type === 'move') approaches++;
            else if (a.type === 'attack') snipes++;
        }
        expect(approaches).toBe(Math.round(BALANCE.bossApproachChance * 100));
        expect(snipes).toBe(100 - approaches);
    });
});
