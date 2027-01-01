import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { itemThrowPath } from './item-throw-path';
import { RangeResolver, passesWallCorner } from './range-resolver';
import { REGULAR_ATTACK_MOVE } from './regular-attack-move';
import { getItemDef } from '../../../../shared/config/item-registry';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data/pmd-generations';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';
import type { DungeonEntity, TurnEngineContext } from './entity-types';

/**
 * Moves at a wall corner, as Explorers of Sky has them (Discord 2026-12-09:
 * "Quick Attack and other 2-tile range moves fail diagonally around a
 * corner"; owner 2026-12-10: basic attacks keep the corner rule).
 *
 * Read from the game itself (pret/pmd-sky overlay 29, pmdsky-debug's
 * `enum move_range`, pmd-eos-battle-visuals' projectile notes):
 *
 * - The regular attack and a front move without corner cutting take the
 *   one tile in front only through `CanAttackInDirection`, the step's own
 *   corner test: a wall on either side of a diagonal stops them.
 * - A 2-tile move's tiles are read with no corner test at all; only a wall
 *   ON the line stops it. Its AI aims it only where the corner rule allows,
 *   unless the move is EoS's corner-cutting 2-tile range.
 * - A line flies tile by tile and never looks beside a diagonal step, for
 *   the strike and for the AI alike. So does a thrown item.
 *
 * Every case is a user at (5,5) facing down-right, and a corner is a wall at
 * (6,5), at (5,6), or both.
 */

const BOTH_SIDES: GridPosition[] = [
    { x: 6, y: 5 },
    { x: 5, y: 6 },
];
const ONE_SIDE: GridPosition[] = [{ x: 6, y: 5 }];

function body(
    id: string,
    pos: GridPosition,
    side: 'player' | 'enemy' | 'ally',
    moves: string[] = [],
    direction: Direction8 = 'down-right',
): DungeonEntity {
    return {
        id,
        speciesName: 'Rattata',
        pokemonId: '0000',
        position: { ...pos },
        direction,
        stats: createEntityStats('Rattata', 30),
        moves,
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        isBoss: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as DungeonEntity;
}

/** One open room with `walls` in it. */
function board(entities: DungeonEntity[], walls: GridPosition[] = []): TurnEngineContext {
    const grid = new EntityGrid();
    for (const e of entities) grid.add(e);
    const wall = new Set(walls.map(w => `${w.x},${w.y}`));
    const open = (pos: GridPosition) => !wall.has(`${pos.x},${pos.y}`);
    return {
        isWalkable: open,
        isWalkableFor: (_e: DungeonEntity, pos: GridPosition) => open(pos),
        getEntityAt: (pos: GridPosition) => grid.getAt(pos),
        getEntitiesById: (id: string) => entities.find(e => e.id === id),
        getAllEnemies: () => entities.filter(e => !e.isPlayer && !e.isAlly),
        getDungeonLevel: () => 100,
        canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
            if (!open(pos)) return false;
            const occ = grid.getAt(pos);
            return !occ || occ.id === entity.id;
        },
        canEntityUseMove: () => true,
        getRoomIndex: () => 0,
        getTurnNumber: () => 1,
        addMessage: () => undefined,
    } as unknown as TurnEngineContext;
}

/** Who the player's `moveName` hits from (5,5), facing down-right. */
function strike(moveName: string, foeAt: GridPosition, walls: GridPosition[]): string[] {
    const user = body('user', { x: 5, y: 5 }, 'player');
    const foe = body('foe', foeAt, 'enemy');
    return RangeResolver.findTargetsInRange(user, moveName, board([user, foe], walls)).map(t => t.id);
}

/** Who an AI deciding where to aim `moveName` counts it as reaching. */
function aiReach(moveName: string, foeAt: GridPosition, walls: GridPosition[]): string[] {
    const user = body('user', { x: 5, y: 5 }, 'enemy');
    const foe = body('foe', foeAt, 'player');
    return RangeResolver.findAiTargetsInRange(user, moveName, board([user, foe], walls)).map(t => t.id);
}

describe('the regular attack and front moves keep the corner rule (CanAttackInDirection)', () => {
    it('the regular attack does not reach a foe diagonally past a wall corner', () => {
        expect(REGULAR_ATTACK_MOVE).toBe('Tackle');
        expect(strike(REGULAR_ATTACK_MOVE, { x: 6, y: 6 }, BOTH_SIDES)).toEqual([]);
        expect(strike(REGULAR_ATTACK_MOVE, { x: 6, y: 6 }, ONE_SIDE)).toEqual([]);
        expect(strike(REGULAR_ATTACK_MOVE, { x: 6, y: 6 }, [])).toEqual(['foe']);
    });

    it('a front move without corner cutting (Rock Slide) is stopped by one wall beside the diagonal', () => {
        expect(getPMDMove('Rock Slide').cutsCorners).toBe(false);
        expect(strike('Rock Slide', { x: 6, y: 6 }, ONE_SIDE)).toEqual([]);
        expect(aiReach('Rock Slide', { x: 6, y: 6 }, ONE_SIDE)).toEqual([]);
    });

    it('a front move that cuts corners (Ember) connects past one', () => {
        expect(strike('Ember', { x: 6, y: 6 }, BOTH_SIDES)).toEqual(['foe']);
        expect(aiReach('Ember', { x: 6, y: 6 }, BOTH_SIDES)).toEqual(['foe']);
    });
});

describe('the corner rows corrected against the games (owner 2026-12-31)', () => {
    it.each([
        'Dream Eater', 'Thrash', "Forest's Curse", 'Topsy-Turvy', 'Baby-Doll Eyes', 'Clear Smog', 'Draining Kiss',
        'Final Gambit', 'Hex', 'Icicle Crash', 'Infestation', 'Leaf Tornado', 'Play Nice', 'Quash', 'Smack Down',
        'Stored Power', 'Tearful Look', 'Venoshock',
    ])('%s stops at a wall corner, for the strike and the AI', moveName => {
        expect(strike(moveName, { x: 6, y: 6 }, [])).toEqual(['foe']);
        expect(strike(moveName, { x: 6, y: 6 }, ONE_SIDE)).toEqual([]);
        expect(aiReach(moveName, { x: 6, y: 6 }, ONE_SIDE)).toEqual([]);
    });

    it('Mimic passes one', () => {
        expect(strike('Mimic', { x: 6, y: 6 }, BOTH_SIDES)).toEqual(['foe']);
        expect(aiReach('Mimic', { x: 6, y: 6 }, BOTH_SIDES)).toEqual(['foe']);
    });

    it('an AI aims Ice Shard round one, as it aims Vine Whip', () => {
        expect(aiReach('Ice Shard', { x: 7, y: 7 }, BOTH_SIDES)).toEqual(['foe']);
        expect(strike('Ice Shard', { x: 7, y: 7 }, BOTH_SIDES)).toEqual(['foe']);
    });
});

describe('2-tile moves cut corners (EoS RANGE_FRONT_2)', () => {
    it('Quick Attack hits the foe on the first tile past a wall corner', () => {
        expect(strike('Quick Attack', { x: 6, y: 6 }, BOTH_SIDES)).toEqual(['foe']);
        expect(strike('Quick Attack', { x: 6, y: 6 }, ONE_SIDE)).toEqual(['foe']);
    });

    it('Quick Attack hits the foe on the second tile past a wall corner', () => {
        expect(strike('Quick Attack', { x: 7, y: 7 }, BOTH_SIDES)).toEqual(['foe']);
        expect(strike('Quick Attack', { x: 7, y: 7 }, ONE_SIDE)).toEqual(['foe']);
    });

    it('a wall ON the line still stops it before the second tile', () => {
        expect(strike('Quick Attack', { x: 7, y: 7 }, [{ x: 6, y: 6 }])).toEqual([]);
        expect(strike('Quick Attack', { x: 7, y: 5 }, [{ x: 6, y: 5 }])).toEqual([]);
    });

    it('every 2-tile move in the game reaches past a corner when used', () => {
        const dashes = Array.from(pmdGenerations.get(9).moves, m => m.name)
            .filter(name => {
                try {
                    return getPMDMove(name).range === 'front-2';
                } catch {
                    return false;
                }
            });
        // Quick Attack, Extreme Speed, Vine Whip, Water Shuriken and the rest.
        expect(dashes.length).toBeGreaterThan(10);
        expect(dashes).toContain('Quick Attack');
        for (const name of dashes) {
            expect(passesWallCorner(getPMDMove(name)), name).toBe(true);
        }
    });

    describe("the AI's aim (AiConsiderMove)", () => {
        it('does not count a plain 2-tile move as reaching past a corner', () => {
            expect(getPMDMove('Quick Attack').cutsCorners).toBe(false);
            expect(aiReach('Quick Attack', { x: 6, y: 6 }, BOTH_SIDES)).toEqual([]);
            expect(aiReach('Quick Attack', { x: 7, y: 7 }, ONE_SIDE)).toEqual([]);
            // In the open it reaches both tiles, as the strike does.
            expect(aiReach('Quick Attack', { x: 7, y: 7 }, [])).toEqual(['foe']);
        });

        it('counts a corner-cutting 2-tile move (Vine Whip) as reaching past one', () => {
            const vineWhip = getPMDMove('Vine Whip');
            expect(vineWhip.range).toBe('front-2');
            expect(vineWhip.cutsCorners).toBe(true);
            expect(aiReach('Vine Whip', { x: 7, y: 7 }, BOTH_SIDES)).toEqual(['foe']);
        });

        afterEach(() => resetGameplayRng());

        function wildTurn(moves: string[], walls: GridPosition[]) {
            const wild = body('enemy-0', { x: 5, y: 5 }, 'enemy', moves, 'right');
            const leader = body('player', { x: 7, y: 7 }, 'player', ['Tackle']);
            // The draw lands on the first move (EoS's ChooseAiMove).
            setGameplayRng(() => 0);
            return EnemyAI.decide(wild, board([wild, leader], walls));
        }

        it('a wild Pokémon never aims its Quick Attack round a corner', () => {
            const action = wildTurn(['Quick Attack'], BOTH_SIDES);
            expect(action.type === 'attack' && action.moveName === 'Quick Attack').toBe(false);
            // With the corner gone, the same draw is the dash.
            expect(wildTurn(['Quick Attack'], [])).toEqual({
                type: 'attack',
                direction: 'down-right',
                moveName: 'Quick Attack',
            });
        });

        it('a wild Pokémon aims a corner-cutting dash round one', () => {
            expect(wildTurn(['Vine Whip'], BOTH_SIDES)).toEqual({
                type: 'attack',
                direction: 'down-right',
                moveName: 'Vine Whip',
            });
        });
    });
});

describe('lines and thrown items fly past wall corners', () => {
    it('a line (Flamethrower) reaches past a corner on its first step, for the strike and the AI', () => {
        expect(getPMDMove('Flamethrower').range).toBe('front-10');
        expect(strike('Flamethrower', { x: 6, y: 6 }, BOTH_SIDES)).toEqual(['foe']);
        expect(strike('Flamethrower', { x: 9, y: 9 }, BOTH_SIDES)).toEqual(['foe']);
        expect(aiReach('Flamethrower', { x: 9, y: 9 }, BOTH_SIDES)).toEqual(['foe']);
    });

    it('a line passes a corner further along, and stops at a wall on its path', () => {
        // The corner beside its third step.
        const further = [
            { x: 8, y: 7 },
            { x: 7, y: 8 },
        ];
        expect(strike('Flamethrower', { x: 9, y: 9 }, further)).toEqual(['foe']);
        expect(strike('Flamethrower', { x: 9, y: 9 }, [{ x: 8, y: 8 }])).toEqual([]);
    });

    it('a piercing line (Bonemerang) does too', () => {
        expect(getPMDMove('Bonemerang').range).toBe('front-10-piercing');
        expect(strike('Bonemerang', { x: 7, y: 7 }, BOTH_SIDES)).toEqual(['foe']);
    });

    it('a line passes whatever its row says about corners', () => {
        expect(passesWallCorner({ range: 'front-10', cutsCorners: false })).toBe(true);
        expect(passesWallCorner({ range: 'front-10-piercing', cutsCorners: false }, 'ai')).toBe(true);
        expect(passesWallCorner({ range: 'front-endlessly', cutsCorners: false })).toBe(true);
        expect(passesWallCorner({ range: 'front-1', cutsCorners: false })).toBe(false);
        expect(passesWallCorner({ range: 'front-2', cutsCorners: false }, 'ai')).toBe(false);
    });

    it('a thrown item flies past a corner to the foe beyond', () => {
        const thrower = body('user', { x: 5, y: 5 }, 'player');
        const foe = body('foe', { x: 7, y: 7 }, 'enemy');
        const stick = getItemDef('stick');
        expect(stick).toBeDefined();
        const { targets } = itemThrowPath(stick!, thrower.position, 'down-right', thrower.id, board([thrower, foe], BOTH_SIDES));
        expect(targets.map(t => t.id)).toEqual(['foe']);
    });
});
