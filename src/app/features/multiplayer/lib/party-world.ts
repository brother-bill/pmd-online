import { WORLD_NAMES_DEFAULT } from '@singularity/pmd-contracts';

/**
 * Which Zosma world a party is in (doc 50 §7a.2, #6464): the world holding
 * the most of its members, and how many.
 */
export interface PartyWorld {
    /** The world's id (`'zosma'`). */
    worldId: string;
    /** Party members seated there, ourselves included when we are. */
    members: number;
}

export interface PartyWorldInput {
    /** The world `welcome` put us in, or null outside one (`PartySessionService.worldId`). */
    self: string | null;
    /**
     * Each admitted party-mate's presence `wld`: the world they are seated in,
     * '' or absent outside one (an older build never sends it).
     */
    mates: readonly (string | undefined)[];
    /**
     * World ids in the directory's fill order (`GET /worlds`), or empty when
     * no directory has loaded.
     */
    order: readonly string[];
}

/** The default worlds' ids, in fill order: a world's id is its name in lower case. */
const DEFAULT_ORDER: readonly string[] = WORLD_NAMES_DEFAULT.map(name => name.toLowerCase());

/**
 * Where a world stands in fill order: the directory's place first, then the
 * default list's, then nowhere (ranked after both, by id).
 */
function rank(worldId: string, order: readonly string[]): [number, number] {
    const listed = order.indexOf(worldId);
    const named = DEFAULT_ORDER.indexOf(worldId);
    return [listed < 0 ? Infinity : listed, named < 0 ? Infinity : named];
}

/** Negative when `a` fills before `b`. Total: two different ids never tie. */
function fillOrder(a: string, b: string, order: readonly string[]): number {
    const [listedA, namedA] = rank(a, order);
    const [listedB, namedB] = rank(b, order);
    if (listedA !== listedB) return listedA < listedB ? -1 : 1;
    if (namedA !== namedB) return namedA < namedB ? -1 : 1;
    return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The party's world: count the members seated in each world, ourselves
 * included, and take the one with the most. A member away in a dungeon still
 * counts, since they keep their seat (§5.1); a member in no world counts for
 * nothing.
 *
 * A tie goes to fill order (the directory's, so Zosma first), then the
 * default names' order, then id order. That is load-bearing: in a 1–1 split
 * both sides must pick the SAME world, or each is offered the other's. The
 * order is total, so two clients that count the same seats agree.
 *
 * Null when no party-mate is in any world: our own seat alone is no party's
 * world.
 */
export function partyWorld(input: PartyWorldInput): PartyWorld | null {
    const counts = new Map<string, number>();
    let matesSeated = 0;
    for (const wld of input.mates) {
        if (!wld) continue;
        matesSeated += 1;
        counts.set(wld, (counts.get(wld) ?? 0) + 1);
    }
    if (matesSeated === 0) return null;
    if (input.self) counts.set(input.self, (counts.get(input.self) ?? 0) + 1);
    let best: PartyWorld | null = null;
    for (const [worldId, members] of counts) {
        if (
            best === null
            || members > best.members
            || (members === best.members && fillOrder(worldId, best.worldId, input.order) < 0)
        ) {
            best = { worldId, members };
        }
    }
    return best;
}
