import type { WorldDirectoryEntry } from '@singularity/pmd-contracts';

/**
 * A world is FULL at its cap, whatever `open` says: the relay reports a full
 * world as `open: false` (`WorldRegistry.directoryWith` in apps/pmd-world
 * sets `open` to "a hello naming it would be let in right now", which a
 * full world fails), so `open` alone cannot tell full from closed.
 */
export function worldFull(world: WorldDirectoryEntry): boolean {
    return world.population >= world.capacity;
}

/** CLOSED: not taking players for a reason other than being full (`WORLD_OPEN=false`). */
export function worldClosed(world: WorldDirectoryEntry): boolean {
    return !world.open && !worldFull(world);
}

/**
 * A world that would let a player in now: below its cap and not closed (doc
 * 50 §7a.2's "has room"). The Zosma row's offer and the town's prompt
 * (`PartyWorldOfferService`) both read this one.
 */
export function worldHasRoom(world: WorldDirectoryEntry): boolean {
    return world.population < world.capacity && !worldClosed(world);
}
