import { ALL_OFFSETS, chebyshev } from '../../../../shared/lib/grid/grid-util';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Where a partner stands (#5608): the tile questions the ally AI asks about
 * the board, kept as pure functions of positions and predicates so a spec
 * can pose them without a floor.
 */

/**
 * A low-HP partner's step back (#5608): one tile from `from` that no foe
 * stands next to and that is still within one tile of the leader, so the
 * partner gets out of the trade without leaving the leader's side. `null`
 * when there is none (cornered), and the caller fights.
 *
 * - `canStep(pos)`: the mover may walk there this turn (walkable, corners
 *   clear, nobody on it).
 * - `foeAt(pos)`: a living foe of the mover stands on that tile.
 * - `leader`: the leader's tile, or undefined when there is no leader on the
 *   floor, which drops the "beside the leader" half of the rule.
 *
 * Among the tiles that pass, the one furthest from the nearest foe wins (a
 * foe two tiles away is better than one that will be two tiles away after
 * it steps), then the one nearest the leader; a remaining tie goes to
 * `ALL_OFFSETS`' order. No RNG, so a replay steps through the same stream.
 */
export function lowHpStepBack(
    from: GridPosition,
    leader: GridPosition | undefined,
    canStep: (pos: GridPosition) => boolean,
    foeAt: (pos: GridPosition) => boolean,
): GridPosition | null {
    const foes = ringOf(from, 2).filter(foeAt);
    let best: GridPosition | null = null;
    let bestFoeGap = -1;
    let bestLeaderGap = Infinity;
    for (const offset of ALL_OFFSETS) {
        const pos = { x: from.x + offset.x, y: from.y + offset.y };
        if (leader && (chebyshev(pos, leader) > 1 || (pos.x === leader.x && pos.y === leader.y))) continue;
        if (ringOf(pos, 1).some(foeAt)) continue;
        if (!canStep(pos)) continue;
        const foeGap = foes.length > 0 ? Math.min(...foes.map(f => chebyshev(pos, f))) : Infinity;
        const leaderGap = leader ? chebyshev(pos, leader) : 0;
        if (foeGap > bestFoeGap || (foeGap === bestFoeGap && leaderGap < bestLeaderGap)) {
            best = pos;
            bestFoeGap = foeGap;
            bestLeaderGap = leaderGap;
        }
    }
    return best;
}

/** Every tile within `radius` of `center` (chebyshev), the center left out. */
function ringOf(center: GridPosition, radius: number): GridPosition[] {
    const out: GridPosition[] = [];
    for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
            if (dx !== 0 || dy !== 0) out.push({ x: center.x + dx, y: center.y + dy });
        }
    }
    return out;
}
