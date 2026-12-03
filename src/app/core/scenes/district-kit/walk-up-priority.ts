import { nearestWithin, type MapPoint } from './district-map';

/**
 * Which walk-up an interaction means, on every town map and for every input:
 * `[E]`, Space, the pad's X and the touch deck's X read `pickWalkUpTarget`
 * (through `DistrictScene.updatePrompt`, the prompt the player sees), and a
 * click or a tap reads `pickPointerTarget`.
 *
 * One rule (owner 2026-12-03, after #2167): the map comes before the players
 * on it. A keeper, a townsfolk, a sign, a board, a station or a road ALWAYS
 * wins over a player's Pokémon, and a player is the target only when no
 * world walk-up would be.
 */

/** A walk-up the prompt can offer: a point, and its own reach where it is smaller than the map's. */
export type WalkUpCandidate = MapPoint & { readonly key: string; readonly reachPx?: number };

/**
 * What the walk-up press from (`x`, `y`) reaches, or null.
 *
 * 1. The nearest world walk-up inside its own reach (`nearestWithin`).
 * 2. Else, when a player is in reach, the nearest world walk-up inside the
 *    map's normal radius, its own smaller reach set aside: a player standing
 *    at the bulletin board (24 px) or a keeper sized to their counter
 *    (38..40 px) is in reach from 56, and by step 3 alone they took the key
 *    from the thing the walker had come to (owner report 2026-12-03). Only
 *    when a player would otherwise have it, so an empty square keeps every
 *    reach exactly as the owner sized it (the board is not offered from the
 *    gate's strip, playtest 2026-11-22).
 * 3. Else the nearest player in reach.
 */
export function pickWalkUpTarget<T extends WalkUpCandidate>(
    x: number,
    y: number,
    radius: number,
    world: readonly T[],
    players: readonly T[],
): T | null {
    const reached = nearestWithin(x, y, radius, world);
    if (reached) return reached;
    const player = nearestWithin(x, y, radius, players);
    if (!player) return null;
    return nearestWithinRadius(x, y, radius, world) ?? player;
}

/** The nearest item within `radius` itself, whatever reach of its own it carries. */
function nearestWithinRadius<T extends MapPoint>(x: number, y: number, radius: number, items: readonly T[]): T | null {
    let nearest: T | null = null;
    let nearestDist = radius;
    for (const item of items) {
        const dist = Math.hypot(item.x - x, item.y - y);
        if (dist < nearestDist) {
            nearest = item;
            nearestDist = dist;
        }
    }
    return nearest;
}

/** What a click or a tap is on, in the order it counts. */
export type PointerTarget<W> =
    | { readonly kind: 'walk-up'; readonly target: W }
    | { readonly kind: 'own' }
    | { readonly kind: 'peer'; readonly peerId: string }
    | null;

/** The three hit tests a map answers for a point (world px). */
export interface PointerHitTests<W> {
    /** The station, townsfolk or sign drawn (or standing) there. */
    walkUpAt(at: MapPoint): W | null;
    /** The walker's own body is there, and its card is on here. */
    ownAt(at: MapPoint): boolean;
    /** The peer whose body is there, where cards are on. */
    peerAt(at: MapPoint): string | null;
}

/**
 * What a click or a tap at `at` means: a world walk-up under it first, the
 * walker's own body or a peer's only when none is. A walker drawn across a
 * keeper or a board never takes the press from it. Null: bare ground (or a
 * road), which the click walks to.
 */
export function pickPointerTarget<W>(at: MapPoint, hits: PointerHitTests<W>): PointerTarget<W> {
    const walkUp = hits.walkUpAt(at);
    if (walkUp) return { kind: 'walk-up', target: walkUp };
    if (hits.ownAt(at)) return { kind: 'own' };
    const peerId = hits.peerAt(at);
    return peerId !== null ? { kind: 'peer', peerId } : null;
}
