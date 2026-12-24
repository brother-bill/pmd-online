import { mulberry32 } from '@singularity/pmd-contracts';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { eosMoveAiWeight, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { isMoveImplemented } from './move-support';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { specRooms } from '../../../../../testing/spec-rooms';

/**
 * A wild Pokémon picks its move the way Explorers of Sky's `ChooseAiMove`
 * does (owner 2026-12-09, phase 2 of docs/audit/wild-move-variance.md):
 * one weighted draw over its usable moves (each at its EoS `ai_weight`,
 * `eosMoveAiWeight`, and `enemyMoveAiWeight` for a move EoS does not have)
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
        getRoomIndex: specRooms(0),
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

/** The weight the draw gives `name`: its EoS row, or the fallback. */
function drawWeight(name: string): number {
    const id = pmdGenerations.get(9).moves.get(name)?.id ?? '';
    return eosMoveAiWeight(id) ?? BALANCE.enemyMoveAiWeight;
}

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
        // EoS weighs each of these 25 and the regular attack 50: 17% a move, 33%.
        const total = FOUR_HITS.reduce((sum, move) => sum + drawWeight(move), 0) + BALANCE.enemyRegularAttackWeights[4]!;
        expect((counts.get('regular') ?? 0) / turns).toBeCloseTo(BALANCE.enemyRegularAttackWeights[4]! / total, 1);
        for (const move of FOUR_HITS) {
            expect((counts.get(move) ?? 0) / turns).toBeCloseTo(drawWeight(move) / total, 1);
        }
    });

    it('draws each move by its own EoS weight: two moves share turns in their ratio against the regular attack', () => {
        // Slash weighs 30 and Meteor Mash 10 in EoS's move data; with two
        // moves the regular attack weighs 30. So 3 : 1 : 3 of the turns.
        expect(eosMoveAiWeight('slash')).toBe(30);
        expect(eosMoveAiWeight('meteormash')).toBe(10);
        const wild = body('enemy-0', { x: 5, y: 5 }, ['Slash', 'Meteor Mash']);
        const leader = body('player', { x: 6, y: 5 }, ['Tackle'], { isPlayer: true });
        const ctx = field([wild, leader]);
        const turns = 6000;
        const counts = tally(() => EnemyAI.decide(wild, ctx), turns);
        const slash = counts.get('Slash') ?? 0;
        const mash = counts.get('Meteor Mash') ?? 0;
        const regular = counts.get('regular') ?? 0;
        expect(slash + mash + regular).toBe(turns);
        const total = 30 + 10 + BALANCE.enemyRegularAttackWeights[2]!;
        expect(slash / turns).toBeCloseTo(30 / total, 1);
        expect(mash / turns).toBeCloseTo(10 / total, 1);
        expect(regular / turns).toBeCloseTo(BALANCE.enemyRegularAttackWeights[2]! / total, 1);
        expect(slash / mash).toBeGreaterThan(2.5);
        expect(slash / mash).toBeLessThan(3.5);
    });

    it('gives a move EoS does not have the fallback weight', () => {
        // Moonblast is Generation VI: no EoS row, so it weighs enemyMoveAiWeight.
        expect(eosMoveAiWeight('moonblast')).toBeUndefined();
        const wild = body('enemy-0', { x: 5, y: 5 }, ['Moonblast']);
        const leader = body('player', { x: 6, y: 5 }, ['Tackle'], { isPlayer: true });
        const ctx = field([wild, leader]);
        const turns = 4000;
        const counts = tally(() => EnemyAI.decide(wild, ctx), turns);
        const total = BALANCE.enemyMoveAiWeight + BALANCE.enemyRegularAttackWeights[1]!;
        expect((counts.get('Moonblast') ?? 0) / turns).toBeCloseTo(BALANCE.enemyMoveAiWeight / total, 1);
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
        // Its own EoS weight (30) against the three melee moves' and the
        // regular attack's: about 19% of the turns.
        const moves = ['Silver Wind', 'Tackle', 'Scratch', 'Pound'];
        const total = moves.reduce((sum, move) => sum + drawWeight(move), 0) + BALANCE.enemyRegularAttackWeights[4]!;
        expect(Math.abs(fired - drawWeight('Silver Wind') / total)).toBeLessThan(0.04);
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
        // move is worth its turn, as EoS's AI conditions do; its weight is
        // its EoS row's, like any other move's.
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

describe('the EoS AI weight table covers the moves this game implements', () => {
    /** Every move `isMoveImplemented` passes, by @pkmn id, over the generations `getPMDMove` walks. */
    function implementedMoves(): Map<string, { name: string; num: number }> {
        const out = new Map<string, { name: string; num: number }>();
        for (const g of [9, 8, 7, 6, 5, 4, 3] as const) {
            for (const move of pmdGenerations.get(g).moves) {
                if (out.has(move.id) || !isMoveImplemented(move.name, g)) continue;
                out.set(move.id, { name: move.name, num: move.num });
            }
        }
        return out;
    }

    it('has a weight for every implemented move of Generations I-IV, the moves EoS has', () => {
        const gaps = [...implementedMoves()]
            .filter(([id, move]) => move.num <= 467 && eosMoveAiWeight(id) === undefined)
            .map(([, move]) => move.name);
        expect(gaps).toEqual([]);
    });

    it('leaves exactly the later moves on the fallback weight', () => {
        const fallback = [...implementedMoves()].filter(([id]) => eosMoveAiWeight(id) === undefined);
        expect(fallback.length).toBeGreaterThan(0);
        expect(fallback.filter(([, move]) => move.num <= 467)).toEqual([]);
    });
});
