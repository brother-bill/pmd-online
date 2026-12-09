import { mulberry32 } from '@singularity/pmd-contracts';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * A wild Pokémon picks its move the way Explorers of Sky's `ChooseAiMove`
 * does (owner 2026-12-09, phase 2 of docs/audit/wild-move-variance.md):
 * one weighted draw over its usable moves (a flat `enemyMoveAiWeight` each)
 * and the regular attack (`enemyRegularAttackWeights[n]`), and only then a
 * check that the drawn move reaches. A move that cannot is the regular
 * attack beside the target and no attack at all further off.
 *
 * Before, a wild Pokémon at range fired the FIRST ranged move in slot order
 * every turn and never swung a regular attack, which is how a room move came
 * to take 84-100% of a late-game enemy's turns.
 */

function body(
    id: string,
    pos: GridPosition,
    moves: string[],
    opts: { isPlayer?: boolean; isBoss?: boolean } = {},
): DungeonEntity {
    const species = opts.isBoss ? 'Articuno' : 'Rattata';
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { ...pos },
        direction: 'right',
        stats: createEntityStats(species, opts.isBoss ? 50 : 30),
        moves,
        isPlayer: opts.isPlayer ?? false,
        isAlly: false,
        isBoss: opts.isBoss ?? false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as DungeonEntity;
}

/** An open room, everyone in it; `dl` sets the enemy base-power cap. */
function field(
    entities: DungeonEntity[],
    opts: { dl?: number; usable?: (name: string) => boolean; neutralSides?: boolean } = {},
): TurnEngineContext {
    const grid = new EntityGrid();
    for (const e of entities) grid.add(e);
    return {
        isWalkable: () => true,
        isWalkableFor: () => true,
        getEntityAt: (pos: GridPosition) => grid.getAt(pos),
        getEntitiesById: (id: string) => entities.find(e => e.id === id),
        getDungeonLevel: () => opts.dl ?? 100,
        canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
            const occ = grid.getAt(pos);
            return !occ || occ.id === entity.id;
        },
        canEntityUseMove: (_id: string, name: string) => opts.usable?.(name) ?? true,
        getRoomIndex: () => 0,
        ...(opts.neutralSides ? { neutralSides: true } : {}),
    } as unknown as TurnEngineContext;
}

/** What `turns` decisions add up to, on one seeded stream. */
function tally(decide: () => EntityAction, turns: number, seed = 7): Map<string, number> {
    setGameplayRng(mulberry32(seed));
    const out = new Map<string, number>();
    for (let i = 0; i < turns; i++) {
        const action = decide();
        const key = action.type !== 'attack' ? action.type : (action.moveName ?? 'regular');
        out.set(key, (out.get(key) ?? 0) + 1);
    }
    return out;
}

const FOUR_HITS = ['Tackle', 'Scratch', 'Pound', 'Quick Attack'];

describe('a wild Pokémon draws its move as Explorers of Sky does', () => {
    afterEach(() => resetGameplayRng());

    it('swings the regular attack when the draw lands on it', () => {
        const wild = body('enemy-0', { x: 5, y: 5 }, FOUR_HITS);
        const leader = body('player', { x: 6, y: 5 }, ['Tackle'], { isPlayer: true });
        setGameplayRng(() => 0.99);
        const action = EnemyAI.decide(wild, field([wild, leader]));
        expect(action).toEqual({ type: 'attack', direction: 'right', moveName: undefined });
    });

    it('uses the move the draw lands on', () => {
        const wild = body('enemy-0', { x: 5, y: 5 }, FOUR_HITS);
        const leader = body('player', { x: 6, y: 5 }, ['Tackle'], { isPlayer: true });
        setGameplayRng(() => 0);
        expect(EnemyAI.decide(wild, field([wild, leader])).moveName).toBe('Tackle');
    });

    it('beside the target, spreads its turns over every move and the regular attack', () => {
        const wild = body('enemy-0', { x: 5, y: 5 }, FOUR_HITS);
        const leader = body('player', { x: 6, y: 5 }, ['Tackle'], { isPlayer: true });
        const ctx = field([wild, leader]);
        const turns = 4000;
        const counts = tally(() => EnemyAI.decide(wild, ctx), turns);
        // 20 a move and 50 for the regular attack: 15% each, 38%.
        const total = 4 * BALANCE.enemyMoveAiWeight + BALANCE.enemyRegularAttackWeights[4]!;
        expect((counts.get('regular') ?? 0) / turns).toBeCloseTo(BALANCE.enemyRegularAttackWeights[4]! / total, 1);
        for (const move of FOUR_HITS) {
            expect((counts.get(move) ?? 0) / turns).toBeCloseTo(BALANCE.enemyMoveAiWeight / total, 1);
        }
    });

    it('at range, fires its room move only on the turns the draw lands on it, and otherwise walks on', () => {
        // Silver Wind reaches across the room; the other three are melee.
        const wild = body('enemy-0', { x: 5, y: 5 }, ['Silver Wind', 'Tackle', 'Scratch', 'Pound']);
        const leader = body('player', { x: 8, y: 5 }, ['Tackle'], { isPlayer: true });
        const ctx = field([wild, leader]);
        const turns = 2000;
        const counts = tally(() => {
            wild.position = { x: 5, y: 5 };
            return EnemyAI.decide(wild, ctx);
        }, turns);
        const fired = (counts.get('Silver Wind') ?? 0) / turns;
        expect(fired).toBeGreaterThan(0.1);
        expect(fired).toBeLessThan(0.2);
        // No melee move and no regular attack can land from three tiles off.
        expect(counts.get('Tackle') ?? 0).toBe(0);
        expect(counts.get('regular') ?? 0).toBe(0);
        expect(counts.get('move') ?? 0).toBe(turns - (counts.get('Silver Wind') ?? 0));
    });

    it('swings the regular attack when every move is over the base-power cap', () => {
        const wild = body('enemy-0', { x: 5, y: 5 }, ['Hyper Beam', 'Giga Impact']);
        const leader = body('player', { x: 6, y: 5 }, ['Tackle'], { isPlayer: true });
        const ctx = field([wild, leader], { dl: 1 });
        const counts = tally(() => EnemyAI.decide(wild, ctx), 200);
        expect(counts.get('regular')).toBe(200);
    });

    it('swings the regular attack when no move has PP left (the engine makes it Struggle)', () => {
        const wild = body('enemy-0', { x: 5, y: 5 }, FOUR_HITS);
        const leader = body('player', { x: 6, y: 5 }, ['Tackle'], { isPlayer: true });
        const ctx = field([wild, leader], { usable: () => false });
        expect(tally(() => EnemyAI.decide(wild, ctx), 50).get('regular')).toBe(50);
    });

    it('casts a drawn screen across the room only against the category it answers', () => {
        // The tuned picker's situation rows decide whether a drawn status
        // move is worth its turn, as EoS's AI conditions do; its weight stays
        // the flat one.
        const wild = body('enemy-0', { x: 5, y: 5 }, ['Reflect', 'Tackle']);
        setGameplayRng(() => 0); // the draw lands on Reflect
        const puncher = body('player', { x: 8, y: 5 }, ['Karate Chop'], { isPlayer: true });
        expect(EnemyAI.decide(wild, field([wild, puncher]))).toMatchObject({ type: 'attack', moveName: 'Reflect' });
        const burner = body('player', { x: 8, y: 5 }, ['Ember'], { isPlayer: true });
        expect(EnemyAI.decide(wild, field([wild, burner])).type).toBe('move');
    });

    it('a drawn move with nothing to do beside the target becomes the regular attack', () => {
        const wild = body('enemy-0', { x: 5, y: 5 }, ['Reflect', 'Tackle']);
        const burner = body('player', { x: 6, y: 5 }, ['Ember'], { isPlayer: true });
        setGameplayRng(() => 0); // Reflect again, wasted on a special-only foe
        expect(EnemyAI.decide(wild, field([wild, burner]))).toEqual({
            type: 'attack',
            direction: 'right',
            moveName: undefined,
        });
    });

    it('a boss keeps its own picker: it always names a move', () => {
        const boss = body('boss', { x: 5, y: 5 }, ['Tackle', 'Peck'], { isBoss: true });
        const leader = body('player', { x: 6, y: 5 }, ['Tackle'], { isPlayer: true });
        const ctx = field([boss, leader]);
        const counts = tally(() => EnemyAI.decide(boss, ctx), 200);
        expect(counts.get('regular') ?? 0).toBe(0);
    });

    it('a Colosseum fighter keeps its own picker too', () => {
        const fighter = body('b0', { x: 5, y: 5 }, FOUR_HITS);
        const foe = body('a0', { x: 6, y: 5 }, ['Tackle'], { isPlayer: true });
        const ctx = field([fighter, foe], { neutralSides: true });
        const counts = tally(() => EnemyAI.decide(fighter, ctx), 200);
        expect(counts.get('regular') ?? 0).toBe(0);
    });
});
