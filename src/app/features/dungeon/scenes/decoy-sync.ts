import type { DecoyState } from '../../multiplayer/lib/protocol';
import { DecoyEntity } from '../lib/turn-system/decoy-entity';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { EntityGrid } from '../lib/turn-system/entity-grid';

/**
 * Decoys on a co-op floor (doc 55 §4.12, doc 30 §1.1). On a host-combat floor
 * the floor host's engine is the only one that stands a decoy up — its own
 * Substitute, a teammate's (the host resolves every strike) and a foe's (the
 * host runs every enemy turn) — so before this, only the host's board ever
 * had one. The host now sends the list of decoys standing on its board
 * (`DecoyState`), and every other client makes its board match it with the
 * two functions here, so every screen draws the same decoy on the same tile
 * and a teammate's step and aim meet the body the host's enemies are hitting.
 */

/** The decoys standing on this board, as the host sends them. */
export function standingDecoys(grid: Pick<EntityGrid, 'getAllDecoys'> | undefined): DecoyState[] {
    return (grid?.getAllDecoys() ?? [])
        .filter(decoy => decoy.stats.hp > 0)
        .map(decoy => ({
            id: decoy.id,
            at: { x: decoy.position.x, y: decoy.position.y },
            ally: decoy.isAlly === true,
            hp: decoy.stats.hp,
            level: decoy.stats.level,
        }));
}

/** What `reconcileDecoys` changed on the board. */
export interface DecoyReconcile {
    /** Stood up from the host's list; each still wants its sprite. */
    spawned: DecoyEntity[];
    /** Gone from the host's list: off the grid and destroyed. */
    removed: DungeonEntity[];
}

/**
 * Make this board's decoys the host's `list`: stand up the ones it lacks
 * (same id, same tile, the host's HP), take the HP of the ones it has, and
 * take down the ones the host no longer has. A decoy whose tile is held here
 * (a teammate's ghost a step behind its presence, say) is left for the next
 * list rather than stacked; the host sends one with every action and every
 * round while a decoy stands, so the gap closes on its own.
 */
export function reconcileDecoys(
    grid: Pick<EntityGrid, 'getAllDecoys' | 'getById' | 'getAt' | 'add' | 'remove'>,
    list: readonly DecoyState[],
): DecoyReconcile {
    const spawned: DecoyEntity[] = [];
    const removed: DungeonEntity[] = [];
    const named = new Set(list.map(decoy => decoy.id));
    for (const decoy of grid.getAllDecoys()) {
        if (named.has(decoy.id)) continue;
        grid.remove(decoy);
        decoy.destroy();
        removed.push(decoy);
    }
    for (const state of list) {
        const standing = grid.getById(state.id);
        if (standing) {
            if (standing.isDecoy) standing.stats.hp = Math.min(state.hp, standing.stats.maxHp);
            continue;
        }
        if (grid.getAt(state.at)) continue;
        const decoy = new DecoyEntity(state.id, state.ally, { ...state.at }, state.level);
        decoy.stats.hp = Math.min(state.hp, decoy.stats.maxHp);
        if (!grid.add(decoy)) {
            decoy.destroy();
            continue;
        }
        spawned.push(decoy);
    }
    return { spawned, removed };
}
