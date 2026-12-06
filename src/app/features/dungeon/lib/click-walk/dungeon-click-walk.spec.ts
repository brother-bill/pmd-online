import { describe, expect, it } from 'vitest';
import {
    DungeonClickWalk,
    planClickWalk,
    resolveClickGoal,
    resolveMapGoal,
    type ClickGoal,
    type ClickWalkEnd,
    type ClickWalkGrid,
    type ClickWalkSnapshot,
} from './dungeon-click-walk';
import { movementCornersClear } from '../turn-system/movement-corners';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * The dungeon click walk's planner and stop rules, over ASCII floors:
 *
 *   #  wall          .  explored floor     ?  unexplored floor
 *   T  known trap    >  stairs             E  somebody standing (floor)
 *   @  the leader (floor)                  G  a goal marker (floor)
 *
 * `stepLegal` is the leader's rule in miniature: in bounds, not a wall,
 * the corner-cutting rule (`movementCornersClear`), and bodies unless
 * `ignoreBodies`.
 */

interface TestFloor {
    grid: ClickWalkGrid;
    leader: GridPosition;
    marks: Record<string, GridPosition[]>;
    bodies: Set<string>;
    known: Set<string>;
}

const key = (x: number, y: number): string => `${x},${y}`;

function floor(rows: string[]): TestFloor {
    const marks: Record<string, GridPosition[]> = {};
    const bodies = new Set<string>();
    const known = new Set<string>();
    const walls = new Set<string>();
    const traps = new Set<string>();
    const stairs = new Set<string>();
    const height = rows.length;
    const width = Math.max(...rows.map(r => r.length));
    rows.forEach((row, y) => {
        [...row].forEach((ch, x) => {
            (marks[ch] ??= []).push({ x, y });
            if (ch === '#') walls.add(key(x, y));
            if (ch !== '?') known.add(key(x, y));
            if (ch === 'T') traps.add(key(x, y));
            if (ch === '>') stairs.add(key(x, y));
            if (ch === 'E') bodies.add(key(x, y));
        });
    });
    const isWall = (p: GridPosition): boolean =>
        p.x < 0 || p.y < 0 || p.x >= width || p.y >= height || walls.has(key(p.x, p.y));
    const grid: ClickWalkGrid = {
        stepLegal(from, dx, dy, ignoreBodies) {
            const to = { x: from.x + dx, y: from.y + dy };
            if (isWall(to)) return false;
            if (!movementCornersClear(from, to, isWall)) return false;
            return ignoreBodies || !bodies.has(key(to.x, to.y));
        },
        isKnown: (x, y) => known.has(key(x, y)),
        knownTrapAt: (x, y) => traps.has(key(x, y)),
        isStairs: (x, y) => stairs.has(key(x, y)),
        occupantAt: (x, y) => bodies.has(key(x, y)),
    };
    return { grid, leader: marks['@']?.[0] ?? { x: 0, y: 0 }, marks, bodies, known };
}

function only(f: TestFloor, ch: string): GridPosition {
    const at = f.marks[ch];
    if (at?.length !== 1) throw new Error(`expected one '${ch}'`);
    return at[0];
}

const has = (path: readonly GridPosition[], p: GridPosition): boolean => path.some(q => q.x === p.x && q.y === p.y);

/** Every step of `path` from `from` is legal for the leader with nobody about. */
function expectWalkable(f: TestFloor, from: GridPosition, path: readonly GridPosition[]): void {
    let at = from;
    for (const next of path) {
        expect(f.grid.stepLegal(at, next.x - at.x, next.y - at.y, true)).toBe(true);
        at = next;
    }
}

const tileGoal = (tile: GridPosition): ClickGoal => ({ tile, clicked: tile, kind: 'tile', face: null });

const snap = (over: Partial<ClickWalkSnapshot> = {}): ClickWalkSnapshot => ({
    visibleEnemyIds: [],
    leaderHp: 30,
    pickupTally: 0,
    onStairs: false,
    knownTraps: 0,
    bellyWarning: 0,
    ...over,
});

/** Walk the leader along the walk until it stops, observing `observeAt(step)` after each. */
function walkOut(
    f: TestFloor,
    walk: DungeonClickWalk,
    observeAt: (stepIndex: number) => ClickWalkSnapshot = () => snap(),
    maxSteps = 500,
): GridPosition[] {
    const trail: GridPosition[] = [];
    let at = f.leader;
    for (let i = 0; i < maxSteps; i++) {
        const step = walk.nextStep(at, f.grid);
        if (!step) break;
        at = { x: at.x + step.dx, y: at.y + step.dy };
        trail.push(at);
        walk.observe(observeAt(i));
        if (!walk.active) break;
    }
    f.leader = at;
    return trail;
}

function recordingWalk(): { walk: DungeonClickWalk; ends: ClickWalkEnd[] } {
    const ends: ClickWalkEnd[] = [];
    return { walk: new DungeonClickWalk(end => ends.push(end)), ends };
}

describe('planClickWalk: path choice', () => {
    it('walks round a wall, ending on the goal', () => {
        const f = floor([
            '.....', //
            '.@#G.',
            '.....',
        ]);
        const goal = only(f, 'G');
        const path = planClickWalk(f.leader, goal, f.grid);
        expect(path).not.toBeNull();
        expect(path?.at(-1)).toEqual(goal);
        expect(has(path ?? [], { x: 2, y: 1 })).toBe(false);
        expectWalkable(f, f.leader, path ?? []);
        // The wall's corners forbid both diagonals past it: four steps, not two.
        expect(path).toHaveLength(4);
    });

    it('never cuts a wall corner on a diagonal', () => {
        const f = floor([
            '@#', //
            '.G',
        ]);
        expect(planClickWalk(f.leader, only(f, 'G'), f.grid)).toEqual([
            { x: 0, y: 1 },
            { x: 1, y: 1 },
        ]);
    });

    it('is empty when the leader already stands on the goal', () => {
        const f = floor(['@..']);
        expect(planClickWalk(f.leader, f.leader, f.grid)).toEqual([]);
    });

    it('refuses unexplored tiles, taking the long way over explored ones', () => {
        const f = floor([
            '@?G', //
            '#?#',
            '...',
        ]);
        expect(planClickWalk(f.leader, only(f, 'G'), f.grid)).toBeNull();

        const detour = floor([
            '@?G', //
            '.#.',
            '...',
        ]);
        const path = planClickWalk(detour.leader, only(detour, 'G'), detour.grid);
        expect(path).not.toBeNull();
        expect(path?.some(p => p.y === 0 && p.x === 1)).toBe(false);
        // Down, along the bottom and up: the wall's corners forbid both diagonals.
        expect(path).toHaveLength(6);
    });

    it('never steps on a known trap, as a detour or as the goal', () => {
        const detour = floor([
            '@T.G', //
            '.##.',
            '....',
        ]);
        const path = planClickWalk(detour.leader, only(detour, 'G'), detour.grid);
        expect(path).not.toBeNull();
        expect(has(path ?? [], only(detour, 'T'))).toBe(false);

        const corridor = floor(['@T.G']);
        expect(planClickWalk(corridor.leader, only(corridor, 'G'), corridor.grid)).toBeNull();
        expect(planClickWalk(corridor.leader, only(corridor, 'T'), corridor.grid)).toBeNull();
    });

    it('goes round the stairs when there is another way', () => {
        const f = floor([
            '@>G', //
            '...',
        ]);
        const path = planClickWalk(f.leader, only(f, 'G'), f.grid);
        expect(path).not.toBeNull();
        expect(has(path ?? [], only(f, '>'))).toBe(false);
    });

    it('walks onto the stairs when they are the goal', () => {
        const f = floor([
            '@.>', //
            '...',
        ]);
        expect(planClickWalk(f.leader, only(f, '>'), f.grid)).toEqual([
            { x: 1, y: 0 },
            { x: 2, y: 0 },
        ]);
    });

    it('crosses the stairs when they are the only way through', () => {
        const f = floor(['@.>.G']);
        const path = planClickWalk(f.leader, only(f, 'G'), f.grid);
        expect(path).toEqual([
            { x: 1, y: 0 },
            { x: 2, y: 0 },
            { x: 3, y: 0 },
            { x: 4, y: 0 },
        ]);
    });

    it('ignores bodies when planning (each step is checked later)', () => {
        const f = floor(['@E.G']);
        expect(planClickWalk(f.leader, only(f, 'G'), f.grid)).toHaveLength(3);
    });

    it('crosses a whole floor of switchbacks inside maxSearchNodes', () => {
        // 56 x 32, the original floor size: rows of wall with one gap,
        // alternating ends, so the path snakes the full width every two rows.
        const rows: string[] = [];
        for (let y = 0; y < 32; y++) {
            if (y % 2 === 0) {
                rows.push('.'.repeat(56));
            } else {
                const gapAtEnd = y % 4 === 1;
                rows.push(gapAtEnd ? '#'.repeat(55) + '.' : '.' + '#'.repeat(55));
            }
        }
        const f = floor(rows);
        const start = { x: 0, y: 0 };
        const goal = { x: 0, y: 30 };
        const path = planClickWalk(start, goal, f.grid);
        expect(path).not.toBeNull();
        expect(path?.at(-1)).toEqual(goal);
        // Far past the enemy AI's 200-node cap.
        expect(path?.length).toBeGreaterThan(400);
        expect(BALANCE.dungeonClickWalk.maxSearchNodes).toBeGreaterThanOrEqual(56 * 32);
        expectWalkable(f, start, path ?? []);
    });
});

describe('resolveClickGoal', () => {
    it('is null for a wall, an unexplored tile and the leader’s own tile', () => {
        const f = floor([
            '@.#', //
            '..?',
        ]);
        expect(resolveClickGoal(f.leader, { x: 2, y: 0 }, f.grid)).toBeNull();
        expect(resolveClickGoal(f.leader, { x: 2, y: 1 }, f.grid)).toBeNull();
        expect(resolveClickGoal(f.leader, f.leader, f.grid)).toBeNull();
    });

    it('sends the leader to an open tile itself', () => {
        const f = floor(['@..G']);
        expect(resolveClickGoal(f.leader, only(f, 'G'), f.grid)).toEqual({
            tile: only(f, 'G'),
            clicked: only(f, 'G'),
            kind: 'tile',
            face: null,
        });
    });

    it('walks up beside somebody and faces them', () => {
        const f = floor([
            '@....', //
            '.....',
            '.....',
            '...E.',
        ]);
        const goal = resolveClickGoal(f.leader, only(f, 'E'), f.grid);
        expect(goal?.kind).toBe('occupant');
        expect(goal?.clicked).toEqual({ x: 3, y: 3 });
        // Straight down the diagonal is the nearest tile beside them.
        expect(goal?.tile).toEqual({ x: 2, y: 2 });
        expect(goal?.face).toBe('down-right');
    });

    it('stays put and turns when already beside them', () => {
        const f = floor(['@E.']);
        const goal = resolveClickGoal(f.leader, only(f, 'E'), f.grid);
        expect(goal?.tile).toEqual(f.leader);
        expect(goal?.face).toBe('right');
    });

    it('prefers a side the leader could face them from over a wall corner', () => {
        // (1,1) is one step nearer, but diagonal to E past the wall at (2,1).
        const f = floor([
            '.@#.', //
            '..#.',
            '..E.',
        ]);
        const goal = resolveClickGoal(f.leader, only(f, 'E'), f.grid);
        expect(goal?.tile).toEqual({ x: 1, y: 2 });
        expect(goal?.face).toBe('right');
    });

    it('is null when nobody can get beside them', () => {
        const f = floor([
            '@.#E', //
            '..#.',
        ]);
        expect(resolveClickGoal(f.leader, only(f, 'E'), f.grid)).toBeNull();
    });

    it('walks up beside a known trap without a facing', () => {
        const f = floor(['@..T.']);
        expect(resolveClickGoal(f.leader, only(f, 'T'), f.grid)).toEqual({
            tile: { x: 2, y: 0 },
            clicked: { x: 3, y: 0 },
            kind: 'trap',
            face: null,
        });
    });
});

describe('resolveMapGoal: a press on the minimap (owner 2026-12-04)', () => {
    const snapTiles = BALANCE.dungeonClickWalk.mapSnapTiles;

    it('takes the pressed tile when a click would', () => {
        const f = floor(['@..G']);
        expect(resolveMapGoal(f.leader, only(f, 'G'), f.grid, snapTiles)?.tile).toEqual(only(f, 'G'));
    });

    it('takes the nearest open tile off a wall a finger landed on', () => {
        const f = floor([
            '#####', //
            '#@..#',
            '#####',
        ]);
        // (3,0) is the wall right over (3,1).
        expect(resolveMapGoal(f.leader, { x: 3, y: 0 }, f.grid, snapTiles)?.tile).toEqual({ x: 3, y: 1 });
    });

    it('takes the nearest explored tile off the unexplored', () => {
        const f = floor(['@...??']);
        expect(resolveMapGoal(f.leader, { x: 5, y: 0 }, f.grid, snapTiles)?.tile).toEqual({ x: 3, y: 0 });
    });

    it('walks up beside somebody pressed, as a click does', () => {
        const f = floor(['@...E']);
        const goal = resolveMapGoal(f.leader, only(f, 'E'), f.grid, snapTiles);
        expect(goal?.kind).toBe('occupant');
        expect(goal?.tile).toEqual({ x: 3, y: 0 });
    });

    it('is nothing on the leader’s own tile, and never snaps to a neighbor of it', () => {
        const f = floor(['.@.']);
        expect(resolveMapGoal(f.leader, f.leader, f.grid, snapTiles)).toBeNull();
    });

    it('is nothing when no tile within the snap is a goal', () => {
        const f = floor([
            '@.#####', //
            '..#####',
        ]);
        expect(resolveMapGoal(f.leader, { x: 6, y: 0 }, f.grid, snapTiles)).toBeNull();
    });
});

describe('DungeonClickWalk', () => {
    it('walks to the goal and ends arrived, once', () => {
        const f = floor([
            '.....', //
            '.@#G.',
            '.....',
        ]);
        const { walk, ends } = recordingWalk();
        const goal = tileGoal(only(f, 'G'));
        walk.start(goal, snap());
        expect(walk.active).toBe(true);
        expect(walk.goal).toBe(goal);
        const trail = walkOut(f, walk);
        expect(trail.at(-1)).toEqual(goal.tile);
        expect(trail).toHaveLength(4);
        expect(walk.active).toBe(false);
        expect(ends).toEqual([{ reason: 'arrived', goal }]);
        expect(walk.nextStep(f.leader, f.grid)).toBeNull();
        expect(ends).toHaveLength(1);
    });

    it('ends arrived at once for a goal it already stands on, keeping the facing', () => {
        const f = floor(['@E.']);
        const goal = resolveClickGoal(f.leader, only(f, 'E'), f.grid);
        expect(goal).not.toBeNull();
        if (!goal) return;
        const { walk, ends } = recordingWalk();
        walk.start(goal, snap());
        expect(walk.nextStep(f.leader, f.grid)).toBeNull();
        expect(ends).toEqual([{ reason: 'arrived', goal }]);
        expect(goal.face).toBe('right');
    });

    it('ends unreachable when no explored, trap-free path exists', () => {
        const f = floor(['@T.G']);
        const { walk, ends } = recordingWalk();
        const goal = tileGoal(only(f, 'G'));
        walk.start(goal, snap());
        expect(walk.nextStep(f.leader, f.grid)).toBeNull();
        expect(ends).toEqual([{ reason: 'unreachable', goal }]);
    });

    describe('observe', () => {
        const corridor = (): TestFloor => floor(['@......G']);

        it('stops for an enemy that comes into view', () => {
            const f = corridor();
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap());
            const trail = walkOut(f, walk, i => snap({ visibleEnemyIds: i >= 1 ? ['e1'] : [] }));
            expect(trail).toHaveLength(2);
            expect(ends).toEqual([expect.objectContaining({ reason: 'interrupted', cause: 'enemy-in-view' })]);
        });

        it('never stops for an enemy already in view at the start', () => {
            const f = corridor();
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap({ visibleEnemyIds: ['e1'] }));
            // e1 drops out of sight and back in: still not a reason to stop.
            const trail = walkOut(f, walk, i => snap({ visibleEnemyIds: i === 2 ? [] : ['e1'] }));
            expect(trail.at(-1)).toEqual(only(f, 'G'));
            expect(ends).toEqual([expect.objectContaining({ reason: 'arrived' })]);
        });

        it('still stops for a second enemy while the first stays in view', () => {
            const f = corridor();
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap({ visibleEnemyIds: ['e1'] }));
            walkOut(f, walk, i => snap({ visibleEnemyIds: i >= 3 ? ['e1', 'e2'] : ['e1'] }));
            expect(f.leader).toEqual({ x: 4, y: 0 });
            expect(ends).toEqual([expect.objectContaining({ reason: 'interrupted', cause: 'enemy-in-view' })]);
        });

        it('stops when the leader takes damage', () => {
            const f = corridor();
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap());
            walkOut(f, walk, i => snap({ leaderHp: i >= 2 ? 27 : 30 }));
            expect(f.leader).toEqual({ x: 3, y: 0 });
            expect(ends).toEqual([expect.objectContaining({ reason: 'interrupted', cause: 'damaged' })]);
        });

        it('does not stop when HP rises (regeneration)', () => {
            const f = corridor();
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap({ leaderHp: 20 }));
            walkOut(f, walk, i => snap({ leaderHp: 20 + i }));
            expect(ends).toEqual([expect.objectContaining({ reason: 'arrived' })]);
        });

        it('stops when the leader picks something up', () => {
            const f = corridor();
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap({ pickupTally: 4 }));
            walkOut(f, walk, i => snap({ pickupTally: i >= 0 ? 5 : 4 }));
            expect(f.leader).toEqual({ x: 1, y: 0 });
            expect(ends).toEqual([expect.objectContaining({ reason: 'interrupted', cause: 'picked-up' })]);
        });

        it('stops when a trap is found (owner 2026-12-04)', () => {
            const f = corridor();
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap({ knownTraps: 2 }));
            walkOut(f, walk, i => snap({ knownTraps: i >= 1 ? 3 : 2 }));
            expect(f.leader).toEqual({ x: 2, y: 0 });
            expect(ends).toEqual([expect.objectContaining({ reason: 'interrupted', cause: 'trap' })]);
        });

        it('stops at a hunger warning, and not for a belly that is only lower (owner 2026-12-04)', () => {
            const f = corridor();
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap({ bellyWarning: 1 }));
            walkOut(f, walk, i => snap({ bellyWarning: i >= 2 ? 2 : 1 }));
            expect(f.leader).toEqual({ x: 3, y: 0 });
            expect(ends).toEqual([expect.objectContaining({ reason: 'interrupted', cause: 'hungry' })]);
        });

        it('notices nothing the second time it is told the same state', () => {
            const f = corridor();
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap());
            walk.observe(snap());
            walk.observe(snap());
            expect(walk.active).toBe(true);
            expect(ends).toEqual([]);
        });

        it('does nothing when no walk is going', () => {
            const { walk, ends } = recordingWalk();
            walk.observe(snap({ leaderHp: 1 }));
            expect(ends).toEqual([]);
        });
    });

    /**
     * Stepping onto a staircase asks "Proceed?" (#5511). The step lands, the
     * scene observes it, and the walk is over BEFORE the engine opens the
     * prompt, so a Cancel leaves the leader on the stairs with nothing left
     * to walk: the next `nextStep` has no walk to give a step from.
     */
    describe('the stairs', () => {
        /** `walkOut`, with the snapshot's `onStairs` read off the leader's tile. */
        function walkOverStairs(f: TestFloor, walk: DungeonClickWalk): GridPosition[] {
            const onStairs = (p: GridPosition) => f.grid.isStairs(p.x, p.y);
            const trail: GridPosition[] = [];
            let at = f.leader;
            for (let i = 0; i < 50; i++) {
                const step = walk.nextStep(at, f.grid);
                if (!step) break;
                at = { x: at.x + step.dx, y: at.y + step.dy };
                trail.push(at);
                walk.observe(snap({ onStairs: onStairs(at) }));
                if (!walk.active) break;
            }
            f.leader = at;
            return trail;
        }

        it('stops ON the stairs a walk has to cross, and walks no further after a Cancel', () => {
            const f = floor(['@.>.G']);
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap());
            walkOverStairs(f, walk);
            expect(f.leader).toEqual(only(f, '>'));
            expect(ends).toEqual([expect.objectContaining({ reason: 'interrupted', cause: 'stairs' })]);
            // The prompt was answered Cancel: the leader is still on the
            // stairs, and the walk that brought them there is gone.
            expect(walk.active).toBe(false);
            expect(walk.nextStep(f.leader, f.grid)).toBeNull();
            expect(ends).toHaveLength(1);
        });

        it('stops on the stairs when they are the goal', () => {
            const f = floor(['@.>']);
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, '>')), snap());
            walkOverStairs(f, walk);
            expect(f.leader).toEqual(only(f, '>'));
            expect(ends).toEqual([expect.objectContaining({ reason: 'interrupted', cause: 'stairs' })]);
        });

        it('walks a leader who stayed on the stairs off them without stopping', () => {
            const f = floor(['..>..G']);
            f.leader = only(f, '>');
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap({ onStairs: true }));
            walkOverStairs(f, walk);
            expect(f.leader).toEqual(only(f, 'G'));
            expect(ends).toEqual([expect.objectContaining({ reason: 'arrived' })]);
        });
    });

    describe('retarget and cancel', () => {
        it('turns a walk under way toward a new goal, keeping its start snapshot', () => {
            const f = floor([
                '@......A', //
                '........',
                '.......B',
            ]);
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'A')), snap({ visibleEnemyIds: ['e1'] }));
            walkOut(f, walk, () => snap({ visibleEnemyIds: ['e1'] }), 2);
            expect(f.leader).toEqual({ x: 2, y: 0 });
            expect(walk.retarget(tileGoal(only(f, 'B')))).toBe(true);
            const trail = walkOut(f, walk, () => snap({ visibleEnemyIds: ['e1'] }));
            expect(trail.at(-1)).toEqual(only(f, 'B'));
            expect(ends).toEqual([{ reason: 'arrived', goal: tileGoal(only(f, 'B')) }]);
        });

        it('does not restart a walk that has ended', () => {
            const f = floor(['@...G']);
            const { walk } = recordingWalk();
            expect(walk.retarget(tileGoal(only(f, 'G')))).toBe(false);
            expect(walk.active).toBe(false);
        });

        it('cancels with its cause, once', () => {
            const f = floor(['@...G']);
            const { walk, ends } = recordingWalk();
            const goal = tileGoal(only(f, 'G'));
            walk.start(goal, snap());
            expect(walk.nextStep(f.leader, f.grid)).toEqual({ dx: 1, dy: 0 });
            walk.cancel('input');
            walk.cancel('input');
            expect(walk.active).toBe(false);
            expect(walk.nextStep(f.leader, f.grid)).toBeNull();
            expect(ends).toEqual([{ reason: 'cancelled', cause: 'input', goal }]);
        });

        it('ends the old walk as replaced when a new one starts', () => {
            const f = floor(['@..A.B']);
            const { walk, ends } = recordingWalk();
            const first = tileGoal(only(f, 'A'));
            walk.start(first, snap());
            walk.start(tileGoal(only(f, 'B')), snap());
            expect(ends).toEqual([{ reason: 'cancelled', cause: 'replaced', goal: first }]);
            expect(walk.goal?.tile).toEqual(only(f, 'B'));
        });

        it('re-plans from wherever the leader is after being moved off the path', () => {
            const f = floor([
                '@.....G', //
                '.......',
                '.......',
            ]);
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap());
            walkOut(f, walk, () => snap(), 1);
            f.leader = { x: 3, y: 2 }; // knocked back / swapped
            const trail = walkOut(f, walk);
            expect(trail.at(-1)).toEqual(only(f, 'G'));
            expectWalkable(f, { x: 3, y: 2 }, trail);
            expect(ends).toEqual([expect.objectContaining({ reason: 'arrived' })]);
        });
    });

    describe('bodies', () => {
        it('re-plans once round a body on the next tile', () => {
            const f = floor([
                '.....', //
                '@...G',
                '.....',
            ]);
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap());
            f.bodies.add(key(1, 1));
            const step = walk.nextStep(f.leader, f.grid);
            expect(step).not.toBeNull();
            expect(step?.dx).toBe(1);
            expect(step?.dy).not.toBe(0);
            const trail = walkOut(f, walk);
            expect(has(trail, { x: 1, y: 1 })).toBe(false);
            expect(ends).toEqual([expect.objectContaining({ reason: 'arrived' })]);
        });

        it('ends blocked when a body fills a one-tile corridor', () => {
            const f = floor(['@.E.G']);
            const { walk, ends } = recordingWalk();
            const goal = tileGoal(only(f, 'G'));
            walk.start(goal, snap());
            walkOut(f, walk);
            expect(f.leader).toEqual({ x: 1, y: 0 });
            expect(ends).toEqual([{ reason: 'blocked', goal }]);
        });

        it('ends blocked on the second body after its one re-plan', () => {
            const f = floor([
                '......', //
                '@....G',
                '......',
            ]);
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap());
            f.bodies.add(key(1, 1));
            const first = walk.nextStep(f.leader, f.grid);
            expect(first).not.toBeNull();
            f.bodies.clear();
            f.leader = { x: 1, y: 1 + (first?.dy ?? 0) };
            const next = walk.plannedPath[1];
            f.bodies.add(key(next.x, next.y));
            expect(walk.nextStep(f.leader, f.grid)).toBeNull();
            expect(ends).toEqual([expect.objectContaining({ reason: 'blocked' })]);
        });

        it('walks on once the body moves aside before the next turn', () => {
            const f = floor(['@.E.G']);
            const { walk, ends } = recordingWalk();
            walk.start(tileGoal(only(f, 'G')), snap());
            expect(walk.nextStep(f.leader, f.grid)).toEqual({ dx: 1, dy: 0 });
            f.leader = { x: 1, y: 0 };
            walk.observe(snap());
            f.bodies.clear();
            const trail = walkOut(f, walk);
            expect(trail.at(-1)).toEqual(only(f, 'G'));
            expect(ends).toEqual([expect.objectContaining({ reason: 'arrived' })]);
        });
    });

    it('a new walk after one ends starts clean', () => {
        const f = floor(['@.E.G']);
        const { walk, ends } = recordingWalk();
        walk.start(tileGoal(only(f, 'G')), snap());
        walkOut(f, walk);
        expect(ends.at(-1)?.reason).toBe('blocked');
        f.bodies.clear();
        walk.start(tileGoal(only(f, 'G')), snap());
        walkOut(f, walk);
        expect(ends.at(-1)?.reason).toBe('arrived');
    });

    it('lets onEnd start the next walk', () => {
        const f = floor(['@.A.B']);
        const goals = [tileGoal(only(f, 'B'))];
        const ends: ClickWalkEnd[] = [];
        const walk = new DungeonClickWalk(end => {
            ends.push(end);
            const next = goals.shift();
            if (next) walk.start(next, snap());
        });
        walk.start(tileGoal(only(f, 'A')), snap());
        walkOut(f, walk);
        expect(walk.active).toBe(true);
        walkOut(f, walk);
        expect(f.leader).toEqual(only(f, 'B'));
        expect(ends.map(e => e.reason)).toEqual(['arrived', 'arrived']);
    });
});
