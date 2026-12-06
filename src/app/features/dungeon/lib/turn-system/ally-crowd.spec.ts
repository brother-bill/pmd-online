import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { crowdSafeStep, type CrowdStepProbe } from './ally-positioning';
import type { AllyTactic } from './ally-tactics';
import { seedGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * A partner does not walk into a crowd (#5608): when nothing reaches from
 * where it stands and its order lets it step toward a foe, it refuses a
 * tile `BALANCE.allyCrowdFoes` foes could strike if another step gives it
 * a ranged shot or holding keeps it beside the leader
 * (`crowdSafeStep`, `EnemyAI.avoidCrowd`).
 *
 * Boards are ASCII: `#` wall, `.` floor, `@` the leader, `P` the partner,
 * `1`-`9` the foes. Each case that says the rule did something also runs
 * with the rule off (`allyCrowdFoes` out of reach) to show the step it
 * replaced.
 */

function body(
    id: string,
    pos: GridPosition,
    opts: { isPlayer?: boolean; isAlly?: boolean; species: string; moves: string[] },
): DungeonEntity {
    return {
        id,
        speciesName: opts.species,
        pokemonId: '0000',
        position: { ...pos },
        direction: 'right',
        stats: createEntityStats(opts.species, 9),
        moves: opts.moves,
        isPlayer: opts.isPlayer ?? false,
        isAlly: opts.isAlly ?? false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

interface Board {
    ally: DungeonEntity;
    foes: DungeonEntity[];
    grid: EntityGrid;
    decide(): EntityAction;
    /** Move a body on the board (the grid follows). */
    place(entity: DungeonEntity, pos: GridPosition): void;
}

function board(rows: string[], opts: { tactic: AllyTactic; allyMoves: string[]; allySpecies: string }): Board {
    const open = new Set<string>();
    let leaderAt: GridPosition | null = null;
    let allyAt: GridPosition | null = null;
    const foeAt: GridPosition[] = [];
    rows.forEach((row, y) =>
        [...row].forEach((ch, x) => {
            if (ch === '#') return;
            open.add(`${x},${y}`);
            if (ch === '@') leaderAt = { x, y };
            else if (ch === 'P') allyAt = { x, y };
            else if (/[1-9]/.test(ch)) foeAt[Number(ch) - 1] = { x, y };
        }),
    );
    if (!leaderAt || !allyAt) throw new Error('board needs @ and P');
    const leader = body('player', leaderAt, { isPlayer: true, species: 'Machop', moves: ['Karate Chop'] });
    const ally = body('ally-1', allyAt, { isAlly: true, species: opts.allySpecies, moves: opts.allyMoves });
    const foes = foeAt.map((pos, i) => body(`enemy-${i + 1}`, pos, { species: 'Rattata', moves: ['Tackle'] }));
    const entities = [leader, ally, ...foes];
    const grid = new EntityGrid();
    for (const e of entities) grid.add(e);
    const isWalkable = (pos: GridPosition) => open.has(`${pos.x},${pos.y}`);
    const context = {
        isWalkable,
        getEntityAt: (pos: GridPosition) => grid.getAt(pos),
        getEntitiesById: (id: string) => entities.find(e => e.id === id),
        getAllCombatants: () => entities,
        canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
            if (!isWalkable(pos)) return false;
            const occupant = grid.getAt(pos);
            return !occupant || occupant.id === entity.id;
        },
        getAllyTactic: (id: string) => (id === ally.id ? opts.tactic : undefined),
    } as unknown as TurnEngineContext;
    return {
        ally,
        foes,
        grid,
        decide: () => EnemyAI.decide(ally, context),
        place: (entity, pos) => {
            grid.moveEntity(entity, { ...entity.position }, pos);
            entity.position = { ...pos };
        },
    };
}

/** Run `body` with the crowd rule out of reach (the behavior before it). */
function withoutCrowdRule<T>(body: () => T): T {
    const shipped = BALANCE.allyCrowdFoes;
    (BALANCE as { allyCrowdFoes: number }).allyCrowdFoes = Number.POSITIVE_INFINITY;
    try {
        return body();
    } finally {
        (BALANCE as { allyCrowdFoes: number }).allyCrowdFoes = shipped;
    }
}

/**
 * A corridor mouth: the partner stands in it with the leader behind, and
 * three foes wait in the room two tiles off. The one step in, (4,3), is a
 * tile foes 1 and 2 both stand beside. Ember reaches one tile.
 * ```
 *      x: 0 1 2 3 4 5 6 7 8 9
 *   y=1   # # # # . . . . . #
 *   y=2   # # # # . 1 . . . #
 *   y=3   # # @ P . . 3 . . #
 *   y=4   # # # # . 2 . . . #
 *   y=5   # # # # . . . . . #
 * ```
 */
const CORRIDOR_MOUTH = [
    '##########',
    '####.....#',
    '####.1...#',
    '##@P..3..#',
    '####.2...#',
    '####.....#',
    '##########',
];

const EMBER = { allySpecies: 'Charmander', allyMoves: ['Ember', 'Scratch'] };

beforeEach(() => seedGameplayRng(20261204));

describe('a partner at a corridor mouth (#5608)', () => {
    it('holds rather than step into the pocket, then fires Ember at the foe that comes to it', () => {
        const b = board(CORRIDOR_MOUTH, { tactic: 'go-after-foes', ...EMBER });
        expect(b.decide()).toEqual({ type: 'wait' });
        expect(b.ally.position).toEqual({ x: 3, y: 3 });

        b.place(b.foes[2]!, { x: 4, y: 3 });
        const shot = b.decide();
        expect(shot.type).toBe('attack');
        expect(shot.moveName).toBe('Ember');
        expect(shot.direction).toBe('right');
    });

    it('without the rule it stepped into the pocket', () => {
        const b = board(CORRIDOR_MOUTH, { tactic: 'go-after-foes', ...EMBER });
        const step = withoutCrowdRule(() => b.decide());
        expect(step.type).toBe('move');
        expect(step.targetPosition).toEqual({ x: 4, y: 3 });
    });

    it('still approaches a lone foe under "Go after foes"', () => {
        const b = board(
            ['##########', '####.....#', '####.1...#', '##@P.....#', '####.....#', '####.....#', '##########'],
            { tactic: 'go-after-foes', ...EMBER },
        );
        const step = b.decide();
        expect(step.type).toBe('move');
        expect(step.targetPosition).toEqual({ x: 4, y: 3 });
    });

    it('"Wait there" and "Avoid the front" never step, in or out of the pocket', () => {
        for (const tactic of ['wait-there', 'avoid-front'] as const) {
            const b = board(CORRIDOR_MOUTH, { tactic, ...EMBER });
            expect(b.decide(), tactic).toEqual({ type: 'wait' });
        }
    });
});

/**
 * An open room. From (3,3) no line reaches either foe and the pursuit
 * step (4,4) is beside both. Several other steps ((4,3), (3,4), (3,2)) are
 * beside one foe at most and put a foe on a line two or more tiles off,
 * which Bubble (a 10-tile line) reaches.
 * ```
 *      x: 1 2 3 4 5 6 7
 *   y=1   . . . . . . .
 *   y=2   . . . . . . .
 *   y=3   . @ P . . . .
 *   y=4   . . . . 1 . .
 *   y=5   . . . 2 . . .
 *   y=6   . . . . . . .
 * ```
 */
const OPEN_ROOM = [
    '#########',
    '#.......#',
    '#.......#',
    '#.@P....#',
    '#....1..#',
    '#...2...#',
    '#.......#',
    '#########',
];
const BUBBLE = { allySpecies: 'Squirtle', allyMoves: ['Bubble', 'Tackle'] };

describe('a partner with a ranged move and a crowd ahead (#5608)', () => {
    it('takes a step that gives it a shot instead of the step into the crowd', () => {
        const b = board(OPEN_ROOM, { tactic: 'go-after-foes', ...BUBBLE });
        const step = b.decide();
        expect(step.type).toBe('move');
        const to = step.targetPosition!;
        expect(to).not.toEqual({ x: 4, y: 4 });
        // Beside at most one foe there.
        const beside = b.foes.filter(f => Math.max(Math.abs(f.position.x - to.x), Math.abs(f.position.y - to.y)) === 1);
        expect(beside.length).toBeLessThan(BALANCE.allyCrowdFoes);

        // From there the shot is a Bubble along the line it lined up.
        b.place(b.ally, step.targetPosition!);
        const shot = b.decide();
        expect(shot.type).toBe('attack');
        expect(shot.moveName).toBe('Bubble');
    });

    it('without the rule it stepped onto the tile both foes stand beside', () => {
        const b = board(OPEN_ROOM, { tactic: 'go-after-foes', ...BUBBLE });
        const step = withoutCrowdRule(() => b.decide());
        expect(step.targetPosition).toEqual({ x: 4, y: 4 });
    });

    it('fires a ranged move that already reaches rather than close in for a stronger swing', () => {
        const b = board(
            ['#########', '#.......#', '#.@P..1.#', '#.......#', '#########'],
            { tactic: 'go-after-foes', allySpecies: 'Squirtle', allyMoves: ['Bubble', 'Headbutt'] },
        );
        const shot = b.decide();
        expect(shot).toMatchObject({ type: 'attack', moveName: 'Bubble', direction: 'right' });
    });

    it('"Wait there" holds its tile and gains no step from the rule', () => {
        const b = board(OPEN_ROOM, { tactic: 'wait-there', ...BUBBLE });
        expect(b.decide()).toEqual({ type: 'wait' });
    });
});

/**
 * "Let's go together": foe 1 is beside the leader (its engagement set) and
 * the one strike step, (3,4), is beside foes 2 and 3 as well, neither of
 * them beside the leader.
 * ```
 *      x: 1 2 3 4 5
 *   y=2   . . . . .
 *   y=3   . P @ . .
 *   y=4   . . . 1 .
 *   y=5   . 2 3 . .
 * ```
 */
const TOGETHER_ROOM = ['#######', '#.....#', '#.....#', '#.P@..#', '#...1.#', '#.23..#', '#.....#', '#######'];

describe('"Let\'s go together" and the crowd rule (#5608)', () => {
    it('holds beside the leader rather than take its strike step into a crowd', () => {
        const b = board(TOGETHER_ROOM, { tactic: 'together', allySpecies: 'Machop', allyMoves: ['Karate Chop'] });
        expect(b.decide()).toEqual({ type: 'wait' });
        const step = withoutCrowdRule(() => b.decide());
        expect(step.type).toBe('move');
        expect(step.targetPosition).toEqual({ x: 3, y: 4 });
    });
});

describe('"Go after foes" joins a leader already in the fight (#5608)', () => {
    it('steps beside two foes that are both beside the leader', () => {
        // The leader walked up to the pair; the partner one row down.
        //      x: 1 2 3 4 5 6
        //   y=2   . . . @ 1 .
        //   y=3   . . P . 2 .
        const rows = ['########', '#......#', '#...@1.#', '#..P.2.#', '#......#', '########'];
        const b = board(rows, { tactic: 'go-after-foes', ...EMBER });
        const step = b.decide();
        expect(step).toMatchObject({ type: 'move', targetPosition: { x: 4, y: 3 } });
    });
});

describe('crowdSafeStep (ally-positioning.ts)', () => {
    const from = { x: 5, y: 5 };
    const step = { x: 6, y: 5 };
    const probe = (over: Partial<CrowdStepProbe>): CrowdStepProbe => ({
        crowd: 2,
        foesBeside: pos => (pos.x === 6 && pos.y === 5 ? 2 : 0),
        canStep: () => true,
        rangedValueFrom: () => 0,
        holdKeepsLeader: false,
        ...over,
    });

    it('returns a step short of a crowd as given, and probes nothing else', () => {
        let probed = 0;
        const out = crowdSafeStep(from, step, probe({ foesBeside: () => 1, rangedValueFrom: () => (probed++, 1) }));
        expect(out).toBe(step);
        expect(probed).toBe(0);
    });

    it('takes the step with the best ranged shot instead', () => {
        const out = crowdSafeStep(from, step, probe({ rangedValueFrom: pos => (pos.y === 4 ? 0.4 : pos.y === 6 ? 0.9 : 0) }));
        expect(out?.y).toBe(6);
    });

    it('skips a replacement that is a crowd too, or that the order does not allow', () => {
        const crowded = probe({
            foesBeside: pos => (pos.y === 6 || (pos.x === 6 && pos.y === 5) ? 2 : 0),
            rangedValueFrom: pos => (pos.y === 6 ? 0.9 : pos.y === 4 ? 0.2 : 0),
        });
        expect(crowdSafeStep(from, step, crowded)?.y).toBe(4);
        expect(crowdSafeStep(from, step, { ...crowded, allows: pos => pos.y !== 4, holdKeepsLeader: true })).toBeNull();
    });

    it('holds when no step gives a shot and holding keeps it beside the leader', () => {
        expect(crowdSafeStep(from, step, probe({ holdKeepsLeader: true }))).toBeNull();
    });

    it('steps in anyway when neither holds', () => {
        expect(crowdSafeStep(from, step, probe({}))).toBe(step);
    });
});
