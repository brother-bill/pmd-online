import { BALANCE } from '../../../../shared/config/balance.config';
import { isThrowOnlyItem } from '../../../../shared/config/item-registry';
import type { ItemDef } from '../../../../shared/config/item-registry';
import type { Direction8 } from '../../../../shared/types/grid';
import { chebyshev, DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

type ThrowContext = Pick<TurnEngineContext, 'isWalkable' | 'getEntityAt' | 'getAllEnemies'>;

/** Shared by the owner and peer visuals; no RNG draws or entity mutations. */
export function itemThrowPath(
    def: ItemDef,
    from: GridPosition,
    direction: Direction8,
    throwerId: string,
    context: ThrowContext,
    pierce = def.throwable?.pierce ?? false,
    gapProber = false,
): { path: GridPosition[]; targets: DungeonEntity[]; landing: GridPosition } {
    const range = def.throwable?.range ?? BALANCE.throwRange;
    const arc = def.throwable?.arc ?? false;
    // Peer directions arrive as strings; preserve the replay fallback.
    const facing = DIRECTION_OFFSETS[direction] ?? DIRECTION_OFFSETS.down;
    let aim = facing;
    if (isThrowOnlyItem(def)) {
        const candidates = (context.getAllEnemies?.() ?? []).filter(enemy => {
            if (enemy.id === throwerId || enemy.isPlayer || enemy.isAlly ||
                enemy.isRemotePeer || enemy.isPassive || enemy.stats.hp <= 0) return false;
            const dx = enemy.position.x - from.x;
            const dy = enemy.position.y - from.y;
            const forward = dx * facing.x + dy * facing.y;
            const sideways = Math.abs(dx * facing.y - dy * facing.x);
            return forward > 0 && sideways <= forward * BALANCE.throwAimConeSlope &&
                chebyshev(from, enemy.position) <= range;
        }).sort((a, b) => chebyshev(from, a.position) - chebyshev(from, b.position) ||
            (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        for (const enemy of candidates) {
            const distance = chebyshev(from, enemy.position);
            const delta = {
                x: (enemy.position.x - from.x) / distance,
                y: (enemy.position.y - from.y) / distance,
            };
            // Straight ammunition cannot lock through a wall. A lob can.
            if (!arc && Array.from({ length: distance }, (_, i) => tileAt(delta, i + 1))
                .some(pos => !context.isWalkable(pos))) continue;
            aim = delta;
            break;
        }
    }

    const path: GridPosition[] = [{ ...from }];
    const targets: DungeonEntity[] = [];
    for (let step = 1; step <= range; step++) {
        const pos = tileAt(aim, step);
        // A thrown ITEM is not its thrower: it stops at the first wall
        // whoever throws it, a Ghost inside the rock included (EoS drops an
        // item that hits a wall, pmdsky-debug's overlay29). So it never
        // reaches a body inside a wall. A move does when its user could
        // stand there (`reachFor`); an item has no traversal to lend it.
        if (!context.isWalkable(pos)) {
            if (!arc) break;
            continue;
        }
        path.push(pos);
        const target = context.getEntityAt(pos);
        if (!target || target.id === throwerId) continue;
        if (gapProber && (target.isAlly || target.isPlayer)) continue;
        targets.push(target);
        if (!pierce) break;
    }
    return { path, targets, landing: path[path.length - 1] };

    function tileAt(delta: GridPosition, step: number): GridPosition {
        return { x: from.x + Math.round(delta.x * step), y: from.y + Math.round(delta.y * step) };
    }
}

/** Find the actual resting tile before animating, including occupied-tile backtracking. */
export function thrownItemRest(
    path: readonly GridPosition[],
    occupied: (pos: GridPosition) => boolean,
): GridPosition | undefined {
    return [...path].reverse().find(pos => !occupied(pos));
}
