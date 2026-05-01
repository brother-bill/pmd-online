import type { GridPosition } from './entity-types';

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

const DIAGONAL_OFFSETS: readonly {
    offset: GridPosition;
    cardinals: [GridPosition, GridPosition];
}[] = [
    {
        offset: { x: 1, y: -1 },
        cardinals: [
            { x: 1, y: 0 },
            { x: 0, y: -1 },
        ],
    }, // up-right
    {
        offset: { x: 1, y: 1 },
        cardinals: [
            { x: 1, y: 0 },
            { x: 0, y: 1 },
        ],
    }, // down-right
    {
        offset: { x: -1, y: 1 },
        cardinals: [
            { x: -1, y: 0 },
            { x: 0, y: 1 },
        ],
    }, // down-left
    {
        offset: { x: -1, y: -1 },
        cardinals: [
            { x: -1, y: 0 },
            { x: 0, y: -1 },
        ],
    }, // up-left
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
                const nx = current.x + diag.offset.x;
                const ny = current.y + diag.offset.y;
                if (closedSet.has(posKey(nx, ny))) continue;
                if (!isWalkable({ x: nx, y: ny })) continue;

                // PMD corner-cutting rule: both adjacent cardinals must be walkable
                const c1 = {
                    x: current.x + diag.cardinals[0].x,
                    y: current.y + diag.cardinals[0].y,
                };
                const c2 = {
                    x: current.x + diag.cardinals[1].x,
                    y: current.y + diag.cardinals[1].y,
                };
                if (!isWalkable(c1) || !isWalkable(c2)) continue;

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
    ): GridPosition | null {
        const path = this.findPath(start, goal, isWalkable);
        return path.length > 0 ? path[0] : null;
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
