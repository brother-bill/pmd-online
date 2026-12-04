import { BALANCE } from '../../../../shared/config/balance.config';
import { deltaToDir, isAdjacent } from '../../../../shared/lib/grid/grid-util';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';
import { DungeonPathfinder } from '../turn-system/dungeon-pathfinder';

/**
 * Left-click to walk in a dungeon (#4540): where a click sends the leader,
 * the path there, and when the walk stops. Phaser-free; the scene owns the
 * pointer, the marker and the turns, and asks this for one step per turn.
 *
 * The rules a player can see:
 * - Only explored tiles are walked, and a known trap is never stepped on.
 * - The stairs are never crossed on the way somewhere else while any other
 *   way exists (stepping on them is a prompt, not a walk-through).
 * - A click on a Pokémon walks up beside it and turns to face it; a click
 *   on a known trap walks up beside the trap.
 * - The walk stops the moment a new enemy comes into view, the leader takes
 *   damage, picks something up, a trap is found, the belly reaches a hunger
 *   warning (owner 2026-12-04, with the minimap's walk), or the leader steps
 *   onto a staircase (stepping on one asks "Proceed?", #5511, so a walk that
 *   crossed or ended on them must not walk on after a Cancel).
 *
 * The path is planned as if nobody stood anywhere (bodies move every turn);
 * each step is then checked with bodies, and a body in the way gets one
 * re-plan round it (`BALANCE.dungeonClickWalk.blockedReplans`).
 */

/** What the planner asks of the floor. The scene answers it from its live state. */
export interface ClickWalkGrid {
    /**
     * Would the leader's own step rule allow this move (`DungeonPlayer`'s
     * check: bounds, terrain, the corner-cutting rule, and bodies unless
     * `ignoreBodies`)? The scene passes `DungeonPlayer.canWalkStep`.
     */
    stepLegal(from: GridPosition, dx: number, dy: number, ignoreBodies: boolean): boolean;
    /** The tile has been explored (seen on the map). */
    isKnown(x: number, y: number): boolean;
    /** A trap the player knows about (revealed) stands on the tile. */
    knownTrapAt(x: number, y: number): boolean;
    /** The floor's stairs are on the tile. */
    isStairs(x: number, y: number): boolean;
    /** Somebody other than the leader stands on the tile (an enemy, an ally, an NPC). */
    occupantAt(x: number, y: number): boolean;
}

/** Where a click sends the leader. */
export interface ClickGoal {
    /** The tile the walk ends on. */
    readonly tile: GridPosition;
    /** The tile that was clicked (the Pokémon or trap for those kinds). */
    readonly clicked: GridPosition;
    /** What was clicked: open floor, somebody, or a known trap. */
    readonly kind: 'tile' | 'occupant' | 'trap';
    /** The facing to take on arrival: toward the Pokémon for `occupant`, otherwise null. */
    readonly face: Direction8 | null;
}

/** What the scene reads after each step that lands. */
export interface ClickWalkSnapshot {
    /** Ids of the enemies the leader can see right now. */
    readonly visibleEnemyIds: readonly string[];
    readonly leaderHp: number;
    /** A running count of everything the leader has picked up (any counter that only rises). */
    readonly pickupTally: number;
    /** The leader stands on a staircase (any kind, hidden ones included). */
    readonly onStairs: boolean;
    /**
     * How many traps the floor has given up (the minimap's crosses). A rise
     * is a trap found: stepped on, sensed, or seen by a teammate. The plan
     * was made before it was known, so the walk stops rather than walk on.
     */
    readonly knownTraps: number;
    /** `bellyWarningLevel` of the belly: a rise is a hunger warning. */
    readonly bellyWarning: number;
}

/** Why the scene dropped a walk. */
export type ClickWalkCancelCause =
    /** A key, the stick, a right click or a click elsewhere took over. */
    | 'input'
    /** A menu or dialog took input. */
    | 'menu'
    /** The floor ended under the walk (stairs, a cutscene, a faint, leaving the scene). */
    | 'floor'
    /** `start` was called again while this walk was going. */
    | 'replaced';

/** Something the walk noticed that a player should stop for. */
export type ClickWalkInterruption = 'enemy-in-view' | 'damaged' | 'picked-up' | 'trap' | 'hungry' | 'stairs';

/** How a walk ended. */
export type ClickWalkEnd =
    /** On the goal tile; `goal.face` is the facing to take. */
    | { readonly reason: 'arrived'; readonly goal: ClickGoal }
    /** No path over explored, trap-free tiles. */
    | { readonly reason: 'unreachable'; readonly goal: ClickGoal }
    /** The next step stayed illegal after the re-plan round bodies. */
    | { readonly reason: 'blocked'; readonly goal: ClickGoal }
    | { readonly reason: 'cancelled'; readonly cause: ClickWalkCancelCause; readonly goal: ClickGoal }
    | { readonly reason: 'interrupted'; readonly cause: ClickWalkInterruption; readonly goal: ClickGoal };

/** One step: the delta the scene hands the leader's move. */
export interface ClickWalkStep {
    readonly dx: number;
    readonly dy: number;
}

type CanStep = (from: GridPosition, to: GridPosition) => boolean;

function samePos(a: GridPosition, b: GridPosition): boolean {
    return a.x === b.x && a.y === b.y;
}

/**
 * Can the leader stand on the tile at all (nobody there)? The grid has no
 * terrain read of its own, so: some neighbour may legally step onto it,
 * ignoring bodies. That is the leader's own rule, so a lake the leader can
 * swim counts and a wall never does.
 */
function standable(tile: GridPosition, grid: ClickWalkGrid): boolean {
    for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            if (grid.stepLegal({ x: tile.x - dx, y: tile.y - dy }, dx, dy, true)) return true;
        }
    }
    return false;
}

interface StepRule {
    /** The stairs may be stepped on mid-path. */
    allowStairs: boolean;
    /** Somebody standing on a tile refuses it (the re-plan round a body). */
    avoidBodies: boolean;
}

/**
 * The step rule a plan searches with: explored, no known trap, the stairs
 * only as the goal unless `allowStairs`, then the leader's own rule
 * ignoring bodies.
 */
function planStep(grid: ClickWalkGrid, goal: GridPosition | null, rule: StepRule): CanStep {
    return (from, to) => {
        if (!grid.isKnown(to.x, to.y)) return false;
        if (grid.knownTrapAt(to.x, to.y)) return false;
        const isGoal = goal !== null && samePos(to, goal);
        if (!isGoal && !rule.allowStairs && grid.isStairs(to.x, to.y)) return false;
        if (rule.avoidBodies && grid.occupantAt(to.x, to.y)) return false;
        return grid.stepLegal(from, to.x - from.x, to.y - from.y, true);
    };
}

/** Search without the stairs first, then with them. */
function searchStairsLast(
    from: GridPosition,
    goal: GridPosition,
    makeStep: (allowStairs: boolean) => CanStep,
): GridPosition[] | null {
    const maxNodes = BALANCE.dungeonClickWalk.maxSearchNodes;
    for (const allowStairs of [false, true]) {
        const path = DungeonPathfinder.findPathBySteps(from, goal, makeStep(allowStairs), maxNodes);
        if (path.length > 0) return path;
    }
    return null;
}

function plan(
    from: GridPosition,
    goal: GridPosition,
    grid: ClickWalkGrid,
    avoidBodies: boolean,
): GridPosition[] | null {
    if (samePos(from, goal)) return [];
    return searchStairsLast(from, goal, allowStairs => planStep(grid, goal, { allowStairs, avoidBodies }));
}

/**
 * The path from `from` to `goal` over explored tiles, never onto a known
 * trap (the goal included), and over the stairs only when they are the goal
 * or no other way exists. Bodies are ignored; `DungeonClickWalk` checks each
 * step with them.
 *
 * @returns The tiles to walk (excluding `from`, ending on `goal`), `[]` when
 *   already there, or null when there is no such path within
 *   `BALANCE.dungeonClickWalk.maxSearchNodes`.
 */
export function planClickWalk(from: GridPosition, goal: GridPosition, grid: ClickWalkGrid): GridPosition[] | null {
    return plan(from, goal, grid, false);
}

/**
 * The tile beside `target` the leader reaches first, or null when none is
 * reachable. One search to `target` itself, whose last step is let onto it
 * whatever stands there; the tile before that step is the answer. So
 * "nearest" is the walk's own length, plus one more step onto the target,
 * which prefers a side over a corner on a tie. A side the leader could not
 * step from onto the target (a diagonal round a wall's corner, where a move
 * would not land either) is taken only when nothing else is reachable.
 */
function nearestBeside(from: GridPosition, target: GridPosition, grid: ClickWalkGrid): GridPosition | null {
    if (isAdjacent(from, target)) {
        const dx = target.x - from.x;
        const dy = target.y - from.y;
        if (grid.stepLegal(from, dx, dy, true)) return from;
    }
    for (const approachMustBeLegal of [true, false]) {
        const path = searchStairsLast(from, target, allowStairs => {
            const walk = planStep(grid, null, { allowStairs, avoidBodies: false });
            return (a, b) => {
                if (samePos(b, target)) {
                    return !approachMustBeLegal || grid.stepLegal(a, b.x - a.x, b.y - a.y, true);
                }
                return walk(a, b);
            };
        });
        if (path) return path.length >= 2 ? path[path.length - 2] : from;
    }
    return null;
}

/**
 * A walk to the nearest reachable tile beside `target`, facing it: what a
 * click on a Pokémon starts, for somebody the planner's grid does not count
 * as a body (a mission client, a Secret Bazaar keeper: tile state, never an
 * entity). The walk-up prompt's Talk walks the last step this way. Null when
 * no tile beside it can be reached.
 */
export function besideGoal(from: GridPosition, target: GridPosition, grid: ClickWalkGrid): ClickGoal | null {
    const tile = nearestBeside(from, target, grid);
    if (!tile) return null;
    return { tile, clicked: { x: target.x, y: target.y }, kind: 'occupant', face: deltaToDir(target.x - tile.x, target.y - tile.y) };
}

/**
 * Where a click on `clicked` sends a leader standing on `from`.
 *
 * - An unexplored tile, a wall (or water the leader cannot cross), or the
 *   leader's own tile: null, nothing to walk to.
 * - Somebody on it: the nearest reachable tile beside them, facing them.
 *   Null when no tile beside them can be reached.
 * - A known trap: the nearest reachable tile beside it.
 * - Anything else: the tile itself. Whether it can be reached is the walk's
 *   to find out (`unreachable`).
 */
export function resolveClickGoal(from: GridPosition, clicked: GridPosition, grid: ClickWalkGrid): ClickGoal | null {
    if (samePos(from, clicked)) return null;
    if (!grid.isKnown(clicked.x, clicked.y)) return null;
    const target = { x: clicked.x, y: clicked.y };

    if (grid.occupantAt(clicked.x, clicked.y)) {
        const tile = nearestBeside(from, target, grid);
        if (!tile) return null;
        const face = deltaToDir(target.x - tile.x, target.y - tile.y);
        return { tile, clicked: target, kind: 'occupant', face };
    }
    if (!standable(target, grid)) return null;
    if (grid.knownTrapAt(clicked.x, clicked.y)) {
        const tile = nearestBeside(from, target, grid);
        if (!tile) return null;
        return { tile, clicked: target, kind: 'trap', face: null };
    }
    return { tile: target, clicked: target, kind: 'tile', face: null };
}

/**
 * Where a press on the MINIMAP at `pressed` sends a leader on `from` (owner
 * 2026-12-04: tap or click a spot on the map, or put the map's cursor on one
 * and press Enter or Ⓐ). A map tile is a few pixels under a finger, so a
 * press that `resolveClickGoal` refuses (a wall, the unexplored) takes the
 * nearest tile within `snapTiles` that it accepts, nearest by distance from
 * the press, then by row. The leader's own tile is nothing to walk to, and
 * never snaps to a neighbor.
 */
export function resolveMapGoal(
    from: GridPosition,
    pressed: GridPosition,
    grid: ClickWalkGrid,
    snapTiles: number,
): ClickGoal | null {
    if (samePos(from, pressed)) return null;
    const exact = resolveClickGoal(from, pressed, grid);
    if (exact) return exact;
    const near: GridPosition[] = [];
    for (let dy = -snapTiles; dy <= snapTiles; dy++) {
        for (let dx = -snapTiles; dx <= snapTiles; dx++) {
            if (dx === 0 && dy === 0) continue;
            near.push({ x: pressed.x + dx, y: pressed.y + dy });
        }
    }
    const distance = (tile: GridPosition) => (tile.x - pressed.x) ** 2 + (tile.y - pressed.y) ** 2;
    near.sort((a, b) => distance(a) - distance(b) || a.y - b.y || a.x - b.x);
    for (const tile of near) {
        if (samePos(tile, from)) continue;
        const goal = resolveClickGoal(from, tile, grid);
        if (goal) return goal;
    }
    return null;
}

/**
 * One click walk at a time. The scene calls `nextStep` when the leader may
 * take a turn, makes the move it returns, then `observe`s the result.
 */
export class DungeonClickWalk {
    /** Called once when a walk ends, however it ends. */
    onEnd: ((end: ClickWalkEnd) => void) | null;

    private current: ClickGoal | null = null;
    /** Tiles still to walk, null when the next `nextStep` must plan. */
    private path: GridPosition[] | null = null;
    private replansLeft = 0;
    /** Enemies in view when the walk began: they never stop it. */
    private seenAtStart = new Set<string>();
    private last: ClickWalkSnapshot | null = null;

    constructor(onEnd: ((end: ClickWalkEnd) => void) | null = null) {
        this.onEnd = onEnd;
    }

    /** A walk is under way. */
    get active(): boolean {
        return this.current !== null;
    }

    /** Where the walk is going (the marker goes on `goal.tile`), or null. */
    get goal(): ClickGoal | null {
        return this.current;
    }

    /** The tiles still planned, for a path preview. Empty before the first plan. */
    get plannedPath(): readonly GridPosition[] {
        return this.path ?? [];
    }

    /**
     * Begin a walk to `goal`. `snapshot` is the state as the walk begins: an
     * enemy already in view then never stops this walk. A walk already
     * going ends `cancelled` / `replaced` first.
     */
    start(goal: ClickGoal, snapshot: ClickWalkSnapshot): void {
        if (this.current) this.cancel('replaced');
        this.current = goal;
        this.path = null;
        this.replansLeft = BALANCE.dungeonClickWalk.blockedReplans;
        this.seenAtStart = new Set(snapshot.visibleEnemyIds);
        this.last = snapshot;
    }

    /**
     * Point the walk going at a new goal (the left button held and dragged).
     * The walk carries on: its start snapshot stands, and it plans afresh
     * from wherever the leader is. Does nothing when no walk is going, so a
     * held button never restarts a walk that stopped for an enemy.
     *
     * @returns Whether a walk took the new goal.
     */
    retarget(goal: ClickGoal): boolean {
        if (!this.current) return false;
        if (samePos(goal.tile, this.current.tile) && goal.kind === this.current.kind && this.path) {
            this.current = goal;
            return true;
        }
        this.current = goal;
        this.path = null;
        this.replansLeft = BALANCE.dungeonClickWalk.blockedReplans;
        return true;
    }

    /**
     * The next step from `at`, or null when the walk is over (in which case
     * it has just ended, and `onEnd` has been told why) or none is going.
     */
    nextStep(at: GridPosition, grid: ClickWalkGrid): ClickWalkStep | null {
        const goal = this.current;
        if (!goal) return null;
        if (samePos(at, goal.tile)) {
            this.end({ reason: 'arrived', goal });
            return null;
        }

        let path = this.pathFrom(at);
        if (!path) {
            path = plan(at, goal.tile, grid, false);
            if (!path) {
                this.end({ reason: 'unreachable', goal });
                return null;
            }
            this.path = path;
        }

        const step = this.legalStep(at, path, grid);
        if (step) return step;

        // Somebody (or something new) is on the next tile: plan round bodies once.
        if (this.replansLeft > 0) {
            this.replansLeft--;
            const around = plan(at, goal.tile, grid, true);
            if (around) {
                this.path = around;
                const retry = this.legalStep(at, around, grid);
                if (retry) return retry;
            }
        }
        this.end({ reason: 'blocked', goal });
        return null;
    }

    /**
     * The state after a step landed. Ends the walk `interrupted` when an
     * enemy that was not in view last time (nor when the walk began) is in
     * view now (`enemy-in-view`), the leader's HP dropped (`damaged`), the
     * pickup tally rose (`picked-up`), a trap was found (`trap`), the belly
     * crossed a warning line (`hungry`), or the step landed on a staircase
     * the leader was not already standing on (`stairs`: the step there opens
     * the stairs prompt, and the walk must be over before it is answered),
     * checked in that order. The scene calls it when a step lands and again
     * before the next one, once the turn has played out, so what the turn
     * did (a hit, a pickup, a trap) stops the walk before another step.
     * Called twice on one state it notices nothing the second time.
     */
    observe(snapshot: ClickWalkSnapshot): void {
        const goal = this.current;
        const last = this.last;
        this.last = snapshot;
        if (!goal || !last) return;

        const before = new Set(last.visibleEnemyIds);
        const newcomer = snapshot.visibleEnemyIds.some(id => !before.has(id) && !this.seenAtStart.has(id));
        if (newcomer) {
            this.end({ reason: 'interrupted', cause: 'enemy-in-view', goal });
        } else if (snapshot.leaderHp < last.leaderHp) {
            this.end({ reason: 'interrupted', cause: 'damaged', goal });
        } else if (snapshot.pickupTally > last.pickupTally) {
            this.end({ reason: 'interrupted', cause: 'picked-up', goal });
        } else if (snapshot.knownTraps > last.knownTraps) {
            this.end({ reason: 'interrupted', cause: 'trap', goal });
        } else if (snapshot.bellyWarning > last.bellyWarning) {
            this.end({ reason: 'interrupted', cause: 'hungry', goal });
        } else if (snapshot.onStairs && !last.onStairs) {
            this.end({ reason: 'interrupted', cause: 'stairs', goal });
        }
    }

    /** Drop the walk. Does nothing when none is going. */
    cancel(cause: ClickWalkCancelCause): void {
        const goal = this.current;
        if (goal) this.end({ reason: 'cancelled', cause, goal });
    }

    /**
     * The planned tiles still ahead of `at`, or null when the plan is gone
     * or the leader is off it (pushed, warped, swapped): then it is planned
     * again from where the leader stands.
     */
    private pathFrom(at: GridPosition): GridPosition[] | null {
        const path = this.path;
        if (!path || path.length === 0) return null;
        const here = path.findIndex(p => samePos(p, at));
        const ahead = here >= 0 ? path.slice(here + 1) : path;
        if (ahead.length === 0 || !isAdjacent(at, ahead[0])) return null;
        this.path = ahead;
        return ahead;
    }

    private legalStep(at: GridPosition, path: readonly GridPosition[], grid: ClickWalkGrid): ClickWalkStep | null {
        const next = path[0];
        const dx = next.x - at.x;
        const dy = next.y - at.y;
        return grid.stepLegal(at, dx, dy, false) ? { dx, dy } : null;
    }

    private end(end: ClickWalkEnd): void {
        this.current = null;
        this.path = null;
        this.last = null;
        this.seenAtStart = new Set();
        this.onEnd?.(end);
    }
}
