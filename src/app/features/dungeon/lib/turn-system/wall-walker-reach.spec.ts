import { vi } from 'vitest';
// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { DEFAULT_ALLY_TACTIC } from './ally-tactics';
import { CombatResolver } from './combat-resolver';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { RangeResolver } from './range-resolver';
import { TurnEngine } from './turn-engine';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from './entity-types';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';
import { pushLog } from '../../../../../testing/log-text';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Two wall-walkers side by side INSIDE the rock (owner report 2026-12-04:
 * a Ghost's Psywave on a foe also in the wall "hit nothing").
 *
 * The rule (EoS's `CanAttackInDirection`, pmdsky-debug overlay29): a swing
 * or a line reaches a tile when the ATTACKER could stand there, so a Ghost
 * in a wall hits the Ghost in the next wall tile and a grounded Pokémon's
 * swing never reaches into a wall. A line from a wall-walker goes on through
 * the tiles it could walk, walls included, and stops at the first it could
 * not. An AREA (nearby, front-and-sides, the room, the floor) has no terrain
 * test in EoS's `BuildMoveTargetList`, so it takes in a body in the rock
 * whoever uses it (dec7 pass, owner-approved 2026-12-06).
 *
 * Everything here runs over a REAL TurnEngine and its own context, so the
 * traversal (`isWalkableFor`: Ghost types, Exposed) and the room indices are
 * the shipped ones, not a stub's opinion of them.
 */

const HALLWAY = 0xff;

function key(p: GridPosition): string {
    return `${p.x},${p.y}`;
}

function mon(
    id: string,
    speciesName: string,
    position: GridPosition,
    side: 'player' | 'ally' | 'enemy',
    direction: Direction8 = 'right',
): DungeonEntity {
    return {
        id,
        pokemonId: '0000',
        speciesName,
        position: { ...position },
        direction,
        stats: createEntityStats(speciesName, 20),
        moves: ['Tackle'],
        statuses: [],
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as DungeonEntity;
}

/**
 * A 12×8 floor, every tile one room except the listed walls (room index
 * 0xff, which is what a wall carries on a generated floor).
 */
function board(walls: GridPosition[], player: DungeonEntity, others: DungeonEntity[]) {
    const wallKeys = new Set(walls.map(key));
    const messages: string[] = [];
    const store = {
        inventory: () => [],
        addMessage: pushLog(messages),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
        addDamageTrace: vi.fn(),
        allyTacticFor: () => DEFAULT_ALLY_TACTIC,
        isAllyMoveOff: () => false,
        turnNumber: () => 1,
        floorDarkness: () => 'none',
        floorLit: () => true,
        terrainData: () => Array.from({ length: 8 }, () => new Array(12).fill(2)),
    };
    const grid = new EntityGrid();
    grid.add(player);
    for (const other of others) grid.add(other);
    const engine = new TurnEngine(
        store as never,
        grid,
        {
            getTileAt: (x: number, y: number) =>
                x < 0 || y < 0 || x >= 12 || y >= 8
                    ? null
                    : wallKeys.has(`${x},${y}`)
                      ? { type: 0, roomIndex: HALLWAY }
                      : { type: 2, roomIndex: 1 },
        } as never,
        player as never,
        { getTileStateAt: () => null } as never,
    );
    engine.setEnemies(others.filter(o => !o.isAlly && !o.isPlayer));
    const context = (
        engine as never as { withClaimedPositions(c: Set<string>): TurnEngineContext }
    ).withClaimedPositions(new Set());
    return { engine, context, messages };
}

function targetIds(attacker: DungeonEntity, move: string, context: TurnEngineContext): string[] {
    return RangeResolver.findTargetsInRange(attacker, move, context).map(t => t.id);
}

// Two wall tiles side by side on row 1, floor everywhere else.
const PAIR = [
    { x: 3, y: 1 },
    { x: 4, y: 1 },
];

describe('two wall-walkers inside walls (owner report 2026-12-04)', () => {
    it('a Ghost in a wall hits the Ghost in the next wall tile: front, line, around and room', () => {
        const user = mon('player', 'Gastly', { x: 3, y: 1 }, 'player');
        const foe = mon('foe', 'Gastly', { x: 4, y: 1 }, 'enemy');
        const { context } = board(PAIR, user, [foe]);

        // The regular attack (Tackle's front-1).
        expect(targetIds(user, 'Tackle', context)).toEqual(['foe']);
        // Psywave, the report's move: a 10-tile line.
        expect(targetIds(user, 'Psywave', context)).toEqual(['foe']);
        // Night Shade: enemies within 1 tile.
        expect(targetIds(user, 'Night Shade', context)).toEqual(['foe']);
        // Growl: the room, which from inside a wall is the 2-tile pocket a
        // hallway gets (a wall is in no room).
        expect(targetIds(user, 'Growl', context)).toEqual(['foe']);
    });

    it("the report's Psywave lands: a hit, not 'used the move, but nothing happened'", () => {
        const user = mon('player', 'Gastly', { x: 3, y: 1 }, 'player');
        const foe = mon('foe', 'Gastly', { x: 4, y: 1 }, 'enemy');
        const { context, messages } = board(PAIR, user, [foe]);
        const before = foe.stats.hp;

        setGameplayRng(() => 0.5);
        try {
            const results = CombatResolver.resolve(
                user,
                { type: 'attack', direction: 'right', moveName: 'Psywave' },
                context,
            );
            expect(results.some(r => r.hit && r.damage > 0)).toBe(true);
        } finally {
            resetGameplayRng();
        }
        expect(foe.stats.hp).toBeLessThan(before);
        expect(messages.join('\n')).not.toMatch(/nothing/i);
    });

    it('reaches diagonally through the rock, where a grounded swing could not turn the corner', () => {
        // A 2×2 block of wall: the two Ghosts on its diagonal, both corners
        // of the step solid rock too.
        const block = [...PAIR, { x: 3, y: 2 }, { x: 4, y: 2 }];
        const user = mon('player', 'Gastly', { x: 3, y: 1 }, 'player', 'down-right');
        const foe = mon('foe', 'Gastly', { x: 4, y: 2 }, 'enemy');
        const { context } = board(block, user, [foe]);
        expect(targetIds(user, 'Tackle', context)).toEqual(['foe']);
    });

    it('a line from inside a wall travels on through the rock and out onto the floor', () => {
        const walls = [
            { x: 3, y: 1 },
            { x: 4, y: 1 },
            { x: 5, y: 1 },
        ];
        const user = mon('player', 'Gastly', { x: 3, y: 1 }, 'player');
        const foe = mon('foe', 'Machop', { x: 7, y: 1 }, 'enemy');
        const { context } = board(walls, user, [foe]);
        expect(targetIds(user, 'Psywave', context)).toEqual(['foe']);
    });

    it('a grounded attacker at the wall face swings and fires at nothing inside it', () => {
        const user = mon('player', 'Machop', { x: 2, y: 1 }, 'player');
        const foe = mon('foe', 'Gastly', { x: 3, y: 1 }, 'enemy');
        const { context } = board(PAIR, user, [foe]);
        // The front tile, a dash and a line: EoS asks whether the ATTACKER could
        // attack into the tile (`CanAttackInDirection`).
        for (const move of ['Tackle', 'Psywave', 'Thunderclap']) {
            expect(targetIds(user, move, context), move).toEqual([]);
        }
    });

    it('…but an area takes it in: nearby, front-and-sides, the room and the floor (dec7 pass)', () => {
        // EoS's `BuildMoveTargetList` picks an area's bodies with no terrain
        // test, so this is how a grounded team gets at a Ghost in the rock.
        const user = mon('player', 'Machop', { x: 2, y: 1 }, 'player');
        const foe = mon('foe', 'Gastly', { x: 3, y: 1 }, 'enemy');
        const { context } = board(PAIR, user, [foe]);
        // Thunderbolt is "enemies within 1 tile" in EoS, Fusion Bolt the
        // front-and-sides cone, Growl the room, Perish Song the floor.
        for (const move of ['Thunderbolt', 'Fusion Bolt', 'Growl', 'Perish Song']) {
            expect(targetIds(user, move, context), move).toEqual(['foe']);
        }
    });

    it('a grounded line stops at the first wall: nobody behind the rock is hit', () => {
        const user = mon('player', 'Machop', { x: 2, y: 1 }, 'player');
        const foe = mon('foe', 'Machop', { x: 6, y: 1 }, 'enemy');
        const { context } = board(PAIR, user, [foe]);
        expect(targetIds(user, 'Psywave', context)).toEqual([]);
    });

    it('an Exposed Ghost has lost its walls, and with them its reach into one', () => {
        const user = mon('player', 'Gastly', { x: 2, y: 1 }, 'player');
        user.statuses = [{ type: 'exposed', turnsLeft: -1 } as EntityStatus];
        const foe = mon('foe', 'Gastly', { x: 3, y: 1 }, 'enemy');
        const { context } = board(PAIR, user, [foe]);
        expect(targetIds(user, 'Tackle', context)).toEqual([]);
        expect(targetIds(user, 'Psywave', context)).toEqual([]);
    });
});

describe('allies inside walls', () => {
    it('a foe in the rock hits a teammate in the next wall tile', () => {
        const leader = mon('player', 'Machop', { x: 8, y: 5 }, 'player');
        const ally = mon('ally', 'Gastly', { x: 3, y: 1 }, 'ally');
        const foe = mon('foe', 'Gastly', { x: 4, y: 1 }, 'enemy', 'left');
        const { context } = board(PAIR, leader, [ally, foe]);
        expect(targetIds(foe, 'Tackle', context)).toEqual(['ally']);
        expect(targetIds(foe, 'Psywave', context)).toEqual(['ally']);
    });

    it("a wall-walker's team move takes in the teammate beside it in the rock", () => {
        const leader = mon('player', 'Gastly', { x: 3, y: 1 }, 'player');
        const ally = mon('ally', 'Gastly', { x: 4, y: 1 }, 'ally');
        const { context } = board(PAIR, leader, [ally]);
        // Heal Bell: room / party, so the user comes first.
        expect(targetIds(leader, 'Heal Bell', context)).toEqual(['player', 'ally']);
    });

    it("a grounded leader's team move reaches a teammate inside the room's wall", () => {
        const leader = mon('player', 'Machop', { x: 2, y: 1 }, 'player');
        const ally = mon('ally', 'Gastly', { x: 3, y: 1 }, 'ally');
        const { context } = board(PAIR, leader, [ally]);
        expect(targetIds(leader, 'Heal Bell', context)).toEqual(['player', 'ally']);
    });
});

describe('the AI hunts what it can reach in a wall', () => {
    it('an enemy Ghost in the rock attacks the player Ghost beside it', () => {
        const player = mon('player', 'Gastly', { x: 3, y: 1 }, 'player');
        const foe = mon('foe', 'Gastly', { x: 4, y: 1 }, 'enemy', 'left');
        foe.moves = ['Lick'];
        const { context } = board(PAIR, player, [foe]);

        const action = EnemyAI.decide(foe, context);
        expect(action.type).toBe('attack');
        expect(action.direction).toBe('left');
    });

    it('an ally Ghost in the rock attacks the enemy Ghost beside it', () => {
        const leader = mon('player', 'Machop', { x: 6, y: 4 }, 'player');
        const ally = mon('ally', 'Gastly', { x: 3, y: 1 }, 'ally');
        ally.moves = ['Lick'];
        const foe = mon('foe', 'Gastly', { x: 4, y: 1 }, 'enemy', 'left');
        const { context } = board(PAIR, leader, [ally, foe]);

        const action = EnemyAI.decide(ally, context);
        expect(action.type).toBe('attack');
        expect(action.direction).toBe('right');
    });

    it('a grounded enemy beside the wall does not swing at the Ghost inside it', () => {
        const player = mon('player', 'Gastly', { x: 3, y: 1 }, 'player');
        const foe = mon('foe', 'Machop', { x: 2, y: 1 }, 'enemy');
        const { context } = board(PAIR, player, [foe]);
        expect(EnemyAI.decide(foe, context).type).not.toBe('attack');
    });
});
