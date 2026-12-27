import { vi } from 'vitest';

// The engine bridge case below builds a real TurnEngine, whose EventBus wraps
// a Phaser emitter the real bundle can't boot under jsdom — so the package
// comes from the ONE shared factory (`src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { EnemyAI } from './enemy-ai';
import { TurnEngine } from './turn-engine';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { layWildSleep } from './status-engine';
import { seedGameplayRng } from '../../../../shared/lib/util/rng';
import { ALLY_TACTICS, DEFAULT_ALLY_TACTIC, allyTacticRules, isAllyTactic } from './ally-tactics';
import type { AllyTactic } from './ally-tactics';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Ally tactics (doc 30 §1.5) — one case per order.
 *
 * Each case walks the SAME seeded floor for the same number of turns and
 * asserts where the ally ended up, because that is what the order actually
 * promises a player: "Wait there" means the tile does not change, "Go after
 * foes" means it closed on the Rattata, "Group safety" means it is back
 * beside you. A per-order weights table would pass with the gates wired to
 * nothing; a final tile would not.
 *
 * The floor is one open room, so nothing here depends on a generator:
 * ```
 *      x: 0 1 2 3 4 5 6 7 8 9 10 11 12
 *   y=1    . . . . . . . . . .  .  .
 *   y=2    . . . . . . . . . .  .  .
 *   y=3    . . . . . . . . . .  .  .
 * ```
 * Leader at (2,2), ally at (3,2), and one foe placed per case. The
 * engagement-set cases ("Let's go together", #5608) open the room further
 * west (`minX`) so the leader has six tiles to walk away in.
 */

const FLOOR_MIN_X = 1;
const FLOOR_MAX_X = 12;
const FLOOR_MIN_Y = 1;
const FLOOR_MAX_Y = 3;
/** Well outside "Let's go together"'s engagement set, and still in sight. */
const FAR_FOE_X = 10;

const chebyshev = (a: GridPosition, b: GridPosition) =>
    Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

function makeEntity(
    id: string,
    pos: GridPosition,
    opts: { isPlayer?: boolean; isAlly?: boolean; species?: string } = {},
): DungeonEntity {
    return {
        id,
        speciesName: opts.species ?? id,
        pokemonId: '0000',
        position: { ...pos },
        direction: 'down',
        // Tackle only: every case is about MOVEMENT, and a ranged move would
        // let "Avoid the front" answer with an attack where the tile is the
        // thing being asserted.
        stats: createEntityStats(opts.species ?? 'Rattata', 5),
        moves: ['Tackle'],
        isPlayer: opts.isPlayer ?? false,
        isAlly: opts.isAlly ?? false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

interface Board {
    context: TurnEngineContext;
    grid: EntityGrid;
    leader: DungeonEntity;
    ally: DungeonEntity;
    foe: DungeonEntity;
    /** Run `turns` ally decisions, committing each move to the grid. */
    run(turns: number): EntityAction;
    /**
     * One turn of the leader walking west a tile (setting the tile he left
     * as the one to trail onto), then the ally's decision, then — when
     * `foeFollows` — the foe stepping a tile toward the leader.
     */
    walkWest(opts?: { foeFollows?: boolean }): EntityAction;
}

function makeBoard(opts: {
    tactic: AllyTactic;
    allyAt: GridPosition;
    foeAt: GridPosition;
    leaderAt?: GridPosition;
    /** West edge of the open room (default FLOOR_MIN_X). */
    minX?: number;
    /** More foes, beyond the one every case has. */
    moreFoesAt?: GridPosition[];
}): Board {
    const leader = makeEntity('player', opts.leaderAt ?? { x: 2, y: 2 }, { isPlayer: true });
    const ally = makeEntity('ally-1', opts.allyAt, { isAlly: true, species: 'Bulbasaur' });
    const foe = makeEntity('enemy-1', opts.foeAt, { species: 'Rattata' });
    const more = (opts.moreFoesAt ?? []).map((pos, i) => makeEntity(`enemy-${i + 2}`, pos, { species: 'Rattata' }));
    const entities = [leader, ally, foe, ...more];
    const minX = opts.minX ?? FLOOR_MIN_X;
    let vacated: GridPosition | null = null;

    const grid = new EntityGrid();
    for (const e of entities) grid.add(e);

    const isWalkable = (pos: GridPosition) =>
        pos.x >= minX &&
        pos.x <= FLOOR_MAX_X &&
        pos.y >= FLOOR_MIN_Y &&
        pos.y <= FLOOR_MAX_Y;

    const context = {
        isWalkable,
        getEntityAt: (pos: GridPosition) => grid.getAt(pos),
        getEntitiesById: (id: string) => entities.find(e => e.id === id),
        canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
            if (!isWalkable(pos)) return false;
            const occupant = grid.getAt(pos);
            return !occupant || occupant.id === entity.id;
        },
        getAllyTactic: (entityId: string) => (entityId === ally.id ? opts.tactic : undefined),
        leaderVacatedTile: () => vacated,
        leaderWalked: () => vacated !== null,
    } as unknown as TurnEngineContext;

    const run = (turns: number): EntityAction => {
        let last: EntityAction = { type: 'wait' };
        for (let i = 0; i < turns; i++) {
            last = EnemyAI.decide(ally, context);
            if (last.type === 'move' && last.targetPosition) {
                const from = { ...ally.position };
                grid.moveEntity(ally, from, last.targetPosition);
            }
        }
        return last;
    };

    const walkWest = (walk: { foeFollows?: boolean } = {}): EntityAction => {
        const from = { ...leader.position };
        const to = { x: from.x - 1, y: from.y };
        expect(context.canMoveTo(leader, to)).toBe(true);
        grid.moveEntity(leader, from, to);
        vacated = from;
        const action = run(1);
        vacated = null;
        if (walk.foeFollows) {
            const step = { x: foe.position.x - Math.sign(foe.position.x - leader.position.x), y: foe.position.y };
            if (context.canMoveTo(foe, step)) grid.moveEntity(foe, { ...foe.position }, step);
        }
        return action;
    };

    return { context, grid, leader, ally, foe, run, walkWest };
}

/** Seeded before every case: move choice is a weighted RNG draw. */
beforeEach(() => seedGameplayRng(20260914));

describe('ally tactics — where the ally ends up after four turns', () => {
    it("'Let's go together' leaves a foe across a gap alone and stays at your side", () => {
        // Foe three tiles off with two empty tiles between: in plain sight,
        // beside neither the ally nor the leader, so outside the engagement
        // set. The ally does not close on it (owner report 2026-12-04: it
        // used to, then fought there).
        const board = makeBoard({
            tactic: 'together',
            allyAt: { x: 3, y: 2 },
            foeAt: { x: 6, y: 2 },
        });
        const last = board.run(4);
        expect(board.ally.position).toEqual({ x: 3, y: 2 });
        expect(last.type).toBe('wait');
    });

    it("'Let's go together' walks back to you past a far foe", () => {
        const board = makeBoard({
            tactic: 'together',
            allyAt: { x: 6, y: 2 },
            foeAt: { x: FAR_FOE_X, y: 2 },
        });
        board.run(4);
        expect(board.ally.position).toEqual({ x: 3, y: 2 });
    });

    it("'Go after foes' chases the same far foe 'Let's go together' leaves alone", () => {
        const board = makeBoard({
            tactic: 'go-after-foes',
            allyAt: { x: 6, y: 2 },
            foeAt: { x: FAR_FOE_X, y: 2 },
        });
        const last = board.run(4);
        expect(board.ally.position).toEqual({ x: FAR_FOE_X - 1, y: 2 });
        expect(last.type).toBe('attack');
    });

    it("'Avoid the front' backs out of melee instead of trading blows", () => {
        // Standing next to the foe with nothing but Tackle: it gives ground
        // rather than swinging, and never walks back in.
        const board = makeBoard({
            tactic: 'avoid-front',
            allyAt: { x: 5, y: 2 },
            foeAt: { x: 6, y: 2 },
        });
        const last = board.run(4);
        expect(board.ally.position.x).toBeLessThan(5);
        expect(last.type).not.toBe('attack');
    });

    it("'Get away from here' runs from a foe it could reach", () => {
        const board = makeBoard({
            tactic: 'get-away',
            allyAt: { x: 5, y: 2 },
            foeAt: { x: 7, y: 2 },
        });
        board.run(4);
        // Strictly further from the foe than it started (started 2 apart).
        expect(board.foe.position.x - board.ally.position.x).toBeGreaterThan(2);
    });

    it("'Wait there' does not move — for a foe, for the leader, for anything", () => {
        const board = makeBoard({
            tactic: 'wait-there',
            allyAt: { x: 8, y: 3 },
            foeAt: { x: 5, y: 1 },
        });
        const last = board.run(4);
        expect(board.ally.position).toEqual({ x: 8, y: 3 });
        expect(last.type).toBe('wait');
    });

    it("'Wait there' still swings at whatever walks into reach", () => {
        const board = makeBoard({
            tactic: 'wait-there',
            allyAt: { x: 8, y: 2 },
            foeAt: { x: 9, y: 2 },
        });
        const last = board.run(1);
        expect(last.type).toBe('attack');
        expect(board.ally.position).toEqual({ x: 8, y: 2 });
    });

    it("'Avoid trouble' walks back to the leader past a foe it refuses to fight", () => {
        const board = makeBoard({
            tactic: 'avoid-trouble',
            allyAt: { x: 6, y: 2 },
            foeAt: { x: 7, y: 2 },
        });
        const last = board.run(4);
        expect(last.type).not.toBe('attack');
        expect(board.ally.position).toEqual({ x: 3, y: 2 });
    });

    it("'Group safety' rejoins the leader before it looks at the foe", () => {
        // Adjacent to a foe AND far from the leader: regrouping wins.
        const board = makeBoard({
            tactic: 'group-safety',
            allyAt: { x: 8, y: 2 },
            foeAt: { x: 9, y: 2 },
        });
        board.run(4);
        expect(board.ally.position).toEqual({ x: 4, y: 2 });
    });

    it("'Group safety' fights once it is back at the leader's side", () => {
        const board = makeBoard({
            tactic: 'group-safety',
            allyAt: { x: 3, y: 2 },
            foeAt: { x: 4, y: 2 },
        });
        const last = board.run(1);
        expect(last.type).toBe('attack');
    });
});

/**
 * The one shot "Let's go together" takes at a foe outside its engagement set
 * (owner 2026-12-24, docs/audit/partner-physical-special.md §5.2): while the
 * leader stands, at a foe a move already reaches from the partner's own tile.
 */
describe("ally tactics — 'Let's go together' shoots while the leader stands", () => {
    /** The partner beside the leader with a ten-tile line, the foe seven tiles down it. */
    const lineBoard = (over: Partial<Parameters<typeof makeBoard>[0]> = {}) => {
        const board = makeBoard({ tactic: 'together', allyAt: { x: 3, y: 2 }, foeAt: { x: FAR_FOE_X, y: 2 }, ...over });
        board.ally.moves = ['Tackle', 'Water Pulse'];
        return board;
    };
    const SHOT = { type: 'attack', moveName: 'Water Pulse', direction: 'right' };

    it('uses a move that reaches from its own tile, and does not leave it', () => {
        const board = lineBoard();
        expect(board.run(3)).toMatchObject(SHOT);
        expect(board.ally.position).toEqual({ x: 3, y: 2 });
    });

    it('follows a leader who walks, and shoots again once he stands', () => {
        const board = lineBoard({ leaderAt: { x: 4, y: 2 }, allyAt: { x: 5, y: 2 }, minX: -3 });
        for (let turn = 0; turn < 2; turn++) {
            const action = board.walkWest();
            expect(action.type).toBe('move');
            expect(chebyshev(board.ally.position, board.leader.position)).toBe(1);
        }
        expect(board.run(1)).toMatchObject(SHOT);
    });

    it('takes no step to line a shot up', () => {
        const board = lineBoard({ foeAt: { x: FAR_FOE_X, y: 3 } });
        expect(board.run(3).type).toBe('wait');
        expect(board.ally.position).toEqual({ x: 3, y: 2 });
    });

    it('fights what is beside it first', () => {
        const board = lineBoard({ foeAt: { x: 3, y: 3 }, moreFoesAt: [{ x: FAR_FOE_X, y: 2 }] });
        expect(board.run(1)).toMatchObject({ type: 'attack', direction: 'down' });
    });

    it('does not shoot through the leader without Gap Prober, and does with it', () => {
        const at = { leaderAt: { x: 4, y: 2 } };
        expect(lineBoard(at).run(1).type).toBe('wait');
        const prober = lineBoard(at);
        prober.ally.stats.iqSkills = ['Gap Prober'];
        expect(prober.run(1)).toMatchObject(SHOT);
    });

    it('leaves a wild Pokémon asleep since the floor began to sleep, and shoots one a move put to sleep', () => {
        const board = lineBoard();
        expect(layWildSleep(board.foe)).toBe(true);
        expect(board.run(1).type).toBe('wait');
        board.foe.statuses = [{ type: 'sleep', turnsLeft: 3 }];
        expect(board.run(1)).toMatchObject(SHOT);
    });

    it('holds where the board cannot say whether he walked', () => {
        const board = lineBoard();
        delete (board.context as { leaderWalked?: unknown }).leaderWalked;
        expect(board.run(1).type).toBe('wait');
    });

    it('an escort following a teammate, whose steps nobody reports here, holds too', () => {
        const board = lineBoard();
        const mate = makeEntity('peer', { x: 2, y: 3 }, { isAlly: true });
        (board.context as { followTargetFor?: unknown }).followTargetFor = () => mate;
        expect(board.run(1).type).not.toBe('attack');
    });

    it('no other order changes: "Avoid trouble" still never attacks', () => {
        expect(lineBoard({ tactic: 'avoid-trouble' }).run(1).type).toBe('wait');
    });
});

/**
 * "Let's go together" (#5608, owner report 2026-12-04): the partner fights
 * only its ENGAGEMENT SET, the foes adjacent to it or to the leader, and
 * otherwise walks with the leader. Before, the order pursued anything within
 * six tiles of the leader, so a leader walking away from a foe a tile or two
 * off lost the partner to it.
 */
describe("ally tactics — 'Let's go together' fights only what is beside you or it", () => {
    const walkAway = (foeX: number, foeFollows: boolean) => {
        const board = makeBoard({
            tactic: 'together',
            leaderAt: { x: 4, y: 2 },
            allyAt: { x: 5, y: 2 },
            foeAt: { x: foeX, y: 2 },
            minX: -3,
        });
        for (let turn = 0; turn < 6; turn++) {
            const before = board.ally.position.x;
            const action = board.walkWest({ foeFollows });
            expect(action.type, `turn ${turn + 1}`).not.toBe('attack');
            expect(board.ally.position.x, `turn ${turn + 1}: stepped east`).toBeLessThanOrEqual(before);
            expect(
                chebyshev(board.ally.position, board.leader.position),
                `turn ${turn + 1}: left the leader`,
            ).toBeLessThanOrEqual(1);
        }
        return board;
    };

    it('the leader walks away from a foe across a one-tile gap: the partner comes along', () => {
        const board = walkAway(7, false);
        expect(board.leader.position).toEqual({ x: -2, y: 2 });
    });

    it('…across a two-tile gap', () => {
        walkAway(8, false);
    });

    it('…with the foe following the leader', () => {
        const board = walkAway(7, true);
        // The foe kept pace (one tile a turn), so it was in sight throughout.
        expect(board.foe.position.x).toBe(1);
    });

    it('a foe beside the leader but not beside the partner is struck within 2 turns', () => {
        // Foe directly behind the leader: two tiles from the partner. One
        // step puts the partner beside both, and the next turn it swings.
        const board = makeBoard({
            tactic: 'together',
            leaderAt: { x: 4, y: 2 },
            allyAt: { x: 5, y: 2 },
            foeAt: { x: 3, y: 2 },
        });
        const actions = [board.run(1), board.run(1)];
        expect(actions.map(a => a.type)).toContain('attack');
        expect(chebyshev(board.ally.position, board.foe.position)).toBe(1);
        expect(chebyshev(board.ally.position, board.leader.position)).toBe(1);
    });

    it('a foe beside the partner is attacked, not walked away from', () => {
        const board = makeBoard({
            tactic: 'together',
            leaderAt: { x: 4, y: 2 },
            allyAt: { x: 5, y: 2 },
            foeAt: { x: 6, y: 2 },
            minX: -3,
        });
        const action = board.walkWest();
        expect(action.type).toBe('attack');
        expect(action.direction).toBe('right');
        expect(board.ally.position).toEqual({ x: 5, y: 2 });
    });

    it('a foe beside the leader outranks a nearer one beside neither', () => {
        // Partner two tiles behind the leader; one foe at the leader's far
        // side (three tiles off), one two tiles off the other way. The
        // nearer is outside the set, so the partner heads for the leader
        // rather than for it.
        const board = makeBoard({
            tactic: 'together',
            leaderAt: { x: 3, y: 2 },
            allyAt: { x: 5, y: 2 },
            foeAt: { x: 2, y: 2 },
            moreFoesAt: [{ x: 7, y: 2 }],
        });
        board.run(1);
        expect(board.ally.position.x).toBe(4);
    });

    it('a remembered foe out of sight is not chased', () => {
        const remembered = (tactic: AllyTactic) => {
            seedGameplayRng(20260914);
            const board = makeBoard({ tactic, allyAt: { x: 3, y: 2 }, foeAt: { x: 7, y: 2 } });
            board.run(1);
            // Seen, so remembered — then gone from view.
            expect((board.ally as { lastKnownPlayerPos?: GridPosition }).lastKnownPlayerPos).toBeDefined();
            board.grid.remove(board.foe);
            board.run(3);
            return board.ally.position;
        };
        expect(remembered('together')).toEqual({ x: 3, y: 2 });
        // The same memory IS chased under "Go after foes" — the case has teeth.
        expect(remembered('go-after-foes').x).toBeGreaterThan(3);
    });
});

describe('ally tactics — the default and the table', () => {
    it('an ally with no order given behaves as "Let\'s go together"', () => {
        const ordered = makeBoard({
            tactic: DEFAULT_ALLY_TACTIC,
            allyAt: { x: 6, y: 2 },
            foeAt: { x: FAR_FOE_X, y: 2 },
        });
        ordered.run(4);
        const orderedTile = { ...ordered.ally.position };

        seedGameplayRng(20260914);
        const unordered = makeBoard({
            // The context answers `undefined` for any other id, which is the
            // "no order given" path the store's default backs.
            tactic: 'together',
            allyAt: { x: 6, y: 2 },
            foeAt: { x: FAR_FOE_X, y: 2 },
        });
        (unordered.context as { getAllyTactic?: unknown }).getAllyTactic = () => undefined;
        unordered.run(4);

        expect(unordered.ally.position).toEqual(orderedTile);
    });

    it('every declared tactic has a rules row (no silent fall-through)', () => {
        for (const tactic of ALLY_TACTICS) {
            expect(allyTacticRules(tactic)).toBeDefined();
        }
        // An unknown order is the default, never an undefined table row.
        expect(allyTacticRules(undefined)).toEqual(allyTacticRules(DEFAULT_ALLY_TACTIC));
    });

    it('enemies carry no orders — their decisions are untouched', () => {
        // The tactic gate is `entity.isAlly`; a wild mon asked the same
        // question must chase regardless of what the context would answer.
        const board = makeBoard({
            tactic: 'wait-there',
            allyAt: { x: 3, y: 2 },
            foeAt: { x: 8, y: 2 },
        });
        const action = EnemyAI.decide(board.foe, board.context);
        expect(action.type).toBe('move');
    });
});

/**
 * The chain `e2e/tests/ally-tactics.spec.ts` used to walk on a real floor:
 * the order is written to the STORE, the engine hands the store's answer to
 * the AI, and the ally's TILE is what changes — rooted while the leader walks
 * off, following again the moment the order is lifted. The e2e's point was
 * that the flag already existed and nothing read it, so both halves of the
 * read are pinned here: the engine's context, and a walk that swaps the order
 * mid-way.
 */
describe('ally tactics — the order reaches the AI, and lifting it lets go', () => {
    it("the engine's AI context answers with the store's order, per ally", () => {
        const store = TestBed.configureTestingModule({}).inject(DungeonTurnStore);
        store.startDungeon();
        const player = {
            id: 'player',
            speciesName: 'Squirtle',
            pokemonId: '0007',
            position: { x: 1, y: 1 },
            direction: 'down' as const,
            stats: createEntityStats('Squirtle', 5),
            moves: ['Tackle'],
            isPlayer: true,
            isAlly: false,
            statuses: [],
        };
        const engine = new TurnEngine(
            store,
            new EntityGrid(),
            { getTileAt: () => null } as never,
            player as never,
            {} as never,
        );
        const context = (
            engine as never as { withClaimedPositions(c: Set<string>): TurnEngineContext }
        ).withClaimedPositions(new Set());

        // Nothing ordered yet: the default is what the store hands the AI.
        expect(context.getAllyTactic?.('roster-partner')).toBe('together');

        store.setAllyTactic('roster-partner', 'wait-there');
        expect(context.getAllyTactic?.('roster-partner')).toBe('wait-there');
        // …and only that ally is under it.
        expect(context.getAllyTactic?.('roster-third')).toBe(DEFAULT_ALLY_TACTIC);
    });

    it("'Wait there' holds while the leader walks four tiles off; 'together' brings it back", () => {
        // Ally BESIDE the leader, the way a partner spawns. The one foe is
        // parked away from where the leader ends up, outside "together"'s
        // engagement set, so the release half reads as following rather
        // than as a fight.
        const board = makeBoard({
            tactic: 'wait-there',
            leaderAt: { x: 6, y: 2 },
            allyAt: { x: 7, y: 2 },
            foeAt: { x: FLOOR_MAX_X, y: 3 },
        });
        const rooted = { ...board.ally.position };

        // The leader walks west one tile a turn; the ally decides after each.
        while (chebyshev(board.leader.position, rooted) < 4) {
            const from = { ...board.leader.position };
            board.grid.moveEntity(board.leader, from, { x: from.x - 1, y: from.y });
            board.run(1);
        }
        expect(chebyshev(board.leader.position, rooted)).toBe(4);
        expect(board.ally.position).toEqual(rooted);
        expect(chebyshev(board.foe.position, board.leader.position)).toBeGreaterThan(1);

        // Lift the order. The leader stands still; the partner closes.
        (board.context as { getAllyTactic?: unknown }).getAllyTactic = () => 'together';
        for (let turn = 0; turn < 8; turn++) {
            if (chebyshev(board.ally.position, board.leader.position) <= 1) break;
            board.run(1);
        }
        expect(board.ally.position).not.toEqual(rooted);
        expect(chebyshev(board.ally.position, board.leader.position)).toBeLessThanOrEqual(1);
    });

    it('an order that does not exist is refused, never read as the default', () => {
        // `__pmdTestApi.setAllyTactic` guards the store with exactly this, so
        // junk is rejected rather than silently becoming "together".
        expect(isAllyTactic('sit-and-spin')).toBe(false);
        expect(isAllyTactic(undefined)).toBe(false);
        expect(isAllyTactic('')).toBe(false);
        for (const tactic of ALLY_TACTICS) expect(isAllyTactic(tactic)).toBe(true);
    });
});
