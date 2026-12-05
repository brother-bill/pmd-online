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

/** What `crowdSafeStep` asks the board. */
export interface CrowdStepProbe {
    /** Foes at or above this count beside a tile make it a crowd (`BALANCE.allyCrowdFoes`). */
    crowd: number;
    /**
     * How many living foes could strike a body standing on `pos` (the melee
     * corner rule). The AI leaves out the foes already beside the leader
     * (`EnemyAI.foesBeside`): stepping in beside them is joining his fight.
     */
    foesBeside: (pos: GridPosition) => number;
    /** The mover may walk there this turn (walkable, corners clear, nobody on it). */
    canStep: (pos: GridPosition) => boolean;
    /**
     * What the mover's best RANGED shot would be worth from `pos`: an
     * option of the partner's scorer that catches a foe more than a tile
     * away (in the order's engagement set, when it has one), valued as
     * that scorer values it, so an area move counts every foe it catches.
     * 0 when nothing reaches at range from there.
     */
    rangedValueFrom: (pos: GridPosition) => number;
    /** Standing still keeps the mover beside the leader. */
    holdKeepsLeader: boolean;
    /** Further limits on a replacement step ("Let's go together": stay beside the leader). */
    allows?: (pos: GridPosition) => boolean;
}

/**
 * The crowd rule on a partner's step toward a foe (#5608): a step onto a
 * tile `probe.crowd` or more foes could strike is not taken when
 *
 * 1. another legal step, onto a tile short of a crowd, puts a foe in reach
 *    of a ranged move: that step is taken instead (the best ranged value
 *    wins, ties to `ALL_OFFSETS`' order), or
 * 2. holding keeps the mover beside the leader: it holds (`null`).
 *
 * Otherwise the step stands as given. A step that is no crowd is returned
 * unchanged without a probe of anything else. No RNG, so a replay holds.
 *
 * The caller decides when a step is a step toward a foe the order allows;
 * this never turns a hold into a step for an order that holds.
 */
export function crowdSafeStep(
    from: GridPosition,
    step: GridPosition,
    probe: CrowdStepProbe,
): GridPosition | null {
    if (probe.foesBeside(step) < probe.crowd) return step;
    let best: GridPosition | null = null;
    let bestValue = 0;
    for (const offset of ALL_OFFSETS) {
        const pos = { x: from.x + offset.x, y: from.y + offset.y };
        if (pos.x === step.x && pos.y === step.y) continue;
        if (!probe.canStep(pos)) continue;
        if (probe.allows && !probe.allows(pos)) continue;
        if (probe.foesBeside(pos) >= probe.crowd) continue;
        const value = probe.rangedValueFrom(pos);
        if (value > bestValue) {
            best = pos;
            bestValue = value;
        }
    }
    if (best) return best;
    if (probe.holdKeepsLeader) return null;
    return step;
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
