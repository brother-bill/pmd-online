import { movementCornersClear } from './movement-corners';
import type { GridPosition } from '../../../../shared/types/grid';

const SQRT2 = Math.SQRT2;
const MAX_SEARCH_NODES = 200;

interface AStarNode {
    x: number;
    y: number;
    g: number;
    f: number;
    parent: AStarNode | null;
}

const CARDINAL_OFFSETS: readonly GridPosition[] = [
    { x: 0, y: -1 }, // up
    { x: 1, y: 0 }, // right
    { x: 0, y: 1 }, // down
    { x: -1, y: 0 }, // left
];

const DIAGONAL_OFFSETS: readonly GridPosition[] = [
    { x: 1, y: -1 },
    { x: 1, y: 1 },
    { x: -1, y: 1 },
    { x: -1, y: -1 },
];

function posKey(x: number, y: number): string {
    return `${x},${y}`;
}

/**
 * A* grid pathfinding and line-of-sight for PMD dungeons.
 * Static utility class — no Phaser dependency.
 */
export class DungeonPathfinder {
    /**
     * A* pathfinding with 8-directional movement.
     * PMD corner-cutting rule: diagonal blocked if either adjacent cardinal tile is a wall.
     *
     * @returns Path from start to goal (excluding start, including goal), or empty array if no path.
     */
    static findPath(
        start: GridPosition,
        goal: GridPosition,
        isWalkable: (pos: GridPosition) => boolean,
        blocksWall: (pos: GridPosition) => boolean,
    ): GridPosition[] {
        if (start.x === goal.x && start.y === goal.y) return [];
        if (!isWalkable(goal)) return [];

        const openSet: AStarNode[] = [];
        const closedSet = new Set<string>();
        let nodesExpanded = 0;

        const startNode: AStarNode = {
            x: start.x,
            y: start.y,
            g: 0,
            f: heuristic(start.x, start.y, goal.x, goal.y),
            parent: null,
        };
        openSet.push(startNode);

        while (openSet.length > 0) {
            if (nodesExpanded >= MAX_SEARCH_NODES) return [];

            // Find node with lowest f
            let bestIdx = 0;
            for (let i = 1; i < openSet.length; i++) {
                if (openSet[i].f < openSet[bestIdx].f) bestIdx = i;
            }
            const current = openSet[bestIdx];
            openSet.splice(bestIdx, 1);

            if (current.x === goal.x && current.y === goal.y) {
                return reconstructPath(current);
            }

            const key = posKey(current.x, current.y);
            if (closedSet.has(key)) continue;
            closedSet.add(key);
            nodesExpanded++;

            // Cardinal neighbors
            for (const offset of CARDINAL_OFFSETS) {
                const nx = current.x + offset.x;
                const ny = current.y + offset.y;
                if (closedSet.has(posKey(nx, ny))) continue;
                if (!isWalkable({ x: nx, y: ny })) continue;

                const g = current.g + 1;
                addOrUpdate(openSet, nx, ny, g, g + heuristic(nx, ny, goal.x, goal.y), current);
            }

            // Diagonal neighbors (with corner-cutting check)
            for (const diag of DIAGONAL_OFFSETS) {
                const nx = current.x + diag.x;
                const ny = current.y + diag.y;
                if (closedSet.has(posKey(nx, ny))) continue;
                if (!isWalkable({ x: nx, y: ny })) continue;

                if (!movementCornersClear(current, { x: nx, y: ny }, blocksWall)) continue;

                const g = current.g + SQRT2;
                addOrUpdate(openSet, nx, ny, g, g + heuristic(nx, ny, goal.x, goal.y), current);
            }
        }

        return [];
    }

    /**
     * Convenience: run A* and return just the first step toward the goal.
     */
    static getNextStep(
        start: GridPosition,
        goal: GridPosition,
        isWalkable: (pos: GridPosition) => boolean,
        blocksWall: (pos: GridPosition) => boolean,
    ): GridPosition | null {
        const path = this.findPath(start, goal, isWalkable, blocksWall);
        return path.length > 0 ? path[0] : null;
    }

    /**
     * A* over a caller's own step rule, for searches wider than the enemy
     * AI's (the dungeon click walk, `lib/click-walk/`). `canStep(from, to)`
     * answers for one move between neighbouring tiles, so the caller's rule
     * owns corner cutting, standability and anything it refuses (unexplored
     * tiles, known traps). Same octile heuristic and neighbour order as
     * `findPath`; the open set is a heap here because `maxNodes` is sized to
     * a whole floor, where `findPath`'s linear scan would not keep up.
     *
     * `findPath` and its 200-node cap are deliberately NOT built on this:
     * enemy AI and the combat golden depend on its exact expansion order.
     *
     * @returns Path from start to goal (excluding start, including goal), or
     *   an empty array when start is the goal, no path exists, or the search
     *   expanded `maxNodes` tiles without reaching it.
     */
    static findPathBySteps(
        start: GridPosition,
        goal: GridPosition,
        canStep: (from: GridPosition, to: GridPosition) => boolean,
        maxNodes: number,
    ): GridPosition[] {
        if (start.x === goal.x && start.y === goal.y) return [];

        const open = new NodeHeap();
        const bestG = new Map<string, number>();
        const closedSet = new Set<string>();
        let nodesExpanded = 0;

        open.push({ x: start.x, y: start.y, g: 0, f: heuristic(start.x, start.y, goal.x, goal.y), parent: null });
        bestG.set(posKey(start.x, start.y), 0);

        for (let current = open.pop(); current; current = open.pop()) {
            if (current.x === goal.x && current.y === goal.y) return reconstructPath(current);

            const key = posKey(current.x, current.y);
            if (closedSet.has(key)) continue;
            if (nodesExpanded >= maxNodes) return [];
            closedSet.add(key);
            nodesExpanded++;

            for (const offset of CARDINAL_OFFSETS) {
                stepTo(current, offset, 1);
            }
            for (const offset of DIAGONAL_OFFSETS) {
                stepTo(current, offset, SQRT2);
            }
        }
        return [];

        function stepTo(from: AStarNode, offset: GridPosition, cost: number): void {
            const nx = from.x + offset.x;
            const ny = from.y + offset.y;
            const nKey = posKey(nx, ny);
            if (closedSet.has(nKey)) return;
            const g = from.g + cost;
            const known = bestG.get(nKey);
            if (known !== undefined && known <= g) return;
            if (!canStep(from, { x: nx, y: ny })) return;
            bestG.set(nKey, g);
            open.push({ x: nx, y: ny, g, f: g + heuristic(nx, ny, goal.x, goal.y), parent: from });
        }
    }

    /**
     * Bresenham line-of-sight check.
     * Returns false if any tile along the line from start to end is not walkable.
     */
    static hasLineOfSight(
        start: GridPosition,
        end: GridPosition,
        isWalkable: (pos: GridPosition) => boolean,
    ): boolean {
        let x0 = start.x;
        let y0 = start.y;
        const x1 = end.x;
        const y1 = end.y;

        const dx = Math.abs(x1 - x0);
        const dy = Math.abs(y1 - y0);
        const sx = x0 < x1 ? 1 : -1;
        const sy = y0 < y1 ? 1 : -1;
        let err = dx - dy;

        while (true) {
            // Don't check start/end tiles themselves
            if ((x0 !== start.x || y0 !== start.y) && (x0 !== end.x || y0 !== end.y)) {
                if (!isWalkable({ x: x0, y: y0 })) return false;
            }

            if (x0 === x1 && y0 === y1) break;

            const e2 = 2 * err;
            if (e2 > -dy) {
                err -= dy;
                x0 += sx;
            }
            if (e2 < dx) {
                err += dx;
                y0 += sy;
            }
        }

        return true;
    }
}

function heuristic(x: number, y: number, gx: number, gy: number): number {
    // Chebyshev distance (8-directional)
    const dx = Math.abs(x - gx);
    const dy = Math.abs(y - gy);
    return Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy);
}

function reconstructPath(node: AStarNode): GridPosition[] {
    const path: GridPosition[] = [];
    let current: AStarNode | null = node;
    while (current?.parent) {
        path.push({ x: current.x, y: current.y });
        current = current.parent;
    }
    path.reverse();
    return path;
}

function addOrUpdate(
    openSet: AStarNode[],
    x: number,
    y: number,
    g: number,
    f: number,
    parent: AStarNode,
): void {
    // Check if already in open set with better g
    for (const node of openSet) {
        if (node.x === x && node.y === y) {
            if (g < node.g) {
                node.g = g;
                node.f = f;
                node.parent = parent;
            }
            return;
        }
    }
    openSet.push({ x, y, g, f, parent });
}

/**
 * A binary min-heap on `f` for `findPathBySteps`, ties broken by insertion
 * order so a path is the same on every client. Stale entries (a tile pushed
 * again at a lower `g`) are skipped by the caller's closed set.
 */
class NodeHeap {
    private readonly items: { node: AStarNode; seq: number }[] = [];
    private seq = 0;

    push(node: AStarNode): void {
        const items = this.items;
        items.push({ node, seq: this.seq++ });
        let i = items.length - 1;
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (!this.less(i, parent)) break;
            [items[i], items[parent]] = [items[parent], items[i]];
            i = parent;
        }
    }

    pop(): AStarNode | undefined {
        const items = this.items;
        const top = items[0];
        if (!top) return undefined;
        const last = items.pop();
        if (last && items.length > 0) {
            items[0] = last;
            let i = 0;
            for (;;) {
                const left = 2 * i + 1;
                const right = left + 1;
                let smallest = i;
                if (left < items.length && this.less(left, smallest)) smallest = left;
                if (right < items.length && this.less(right, smallest)) smallest = right;
                if (smallest === i) break;
                [items[i], items[smallest]] = [items[smallest], items[i]];
                i = smallest;
            }
        }
        return top.node;
    }

    private less(a: number, b: number): boolean {
        const x = this.items[a];
        const y = this.items[b];
        return x.node.f < y.node.f || (x.node.f === y.node.f && x.seq < y.seq);
    }
}
