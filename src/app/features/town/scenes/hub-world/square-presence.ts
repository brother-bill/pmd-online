import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';

/**
 * Where a peer on one Pokémon Square stands on the other (owner 2026-10-21).
 *
 * Presence on the wire is ALWAYS in the shipped square's px (`5327.png`,
 * 944×704). Every client that has ever shipped reads it that way, and a
 * client that could not load square v5 still stands on 5327.png, so the wire
 * cannot move. v5 (first v3, the square this was written for) is not a
 * scaled copy of that square: its counters stand elsewhere, so no single
 * affine map puts a v5 player at the counter a 5327 player sees them at.
 *
 * The mapping is an anchored displacement field instead. Each anchor is one
 * named place on both squares — every station, every road mouth and its
 * landing, the four corners — and a point is moved by the
 * inverse-distance-weighted average of the anchors' moves:
 *
 *     p' = p + Σ wᵢ (Bᵢ − Aᵢ) / Σ wᵢ,   wᵢ = 1 / |p − Aᵢ|^POWER
 *
 * so it is EXACT at every anchor (a player at Kecleon's counter on one square
 * is at Kecleon's counter on the other), continuous everywhere (a peer
 * walking never jumps), and near an anchor it is a translation, so a peer
 * pacing in front of a counter paces in front of the same counter. Between
 * two anchors that moved in different directions a walking peer bends; that
 * is the price of two squares with different streets, and it is only ever
 * seen across the two paintings, never on one.
 *
 * Both directions are the same rule with the pairs swapped. They are not
 * exact inverses of each other between anchors (nothing that is exact at
 * every anchor and continuous can be, for two layouts that are not
 * homeomorphic street plans), so the wire never round-trips a v5 point: a v5
 * client sends `toWire`, a v5 client draws `fromWire`, and a 5327 client
 * draws the wire as it is.
 */
export interface SquarePresenceMap {
    /** This square's world px → the wire's (the shipped square's) px. */
    toWire(point: MapPoint): MapPoint;
    /** The wire's px → this square's world px. */
    fromWire(point: MapPoint): MapPoint;
}

/** One named place, on the wire square (`wire`) and on this one (`here`). */
export interface PresenceAnchor {
    readonly name: string;
    readonly wire: MapPoint;
    readonly here: MapPoint;
}

/** The shipped square: the wire IS its world. */
export const IDENTITY_PRESENCE: SquarePresenceMap = {
    toWire: point => ({ x: point.x, y: point.y }),
    fromWire: point => ({ x: point.x, y: point.y }),
};

/**
 * How local an anchor's pull is. 2 is Shepard's classic; 3 keeps a counter's
 * neighbourhood closer to a plain translation (on v3's table a point 16 px in
 * front of any keeper moves within 5 px of that keeper's own move,
 * `square-layout.spec.ts`), without the flat plateaus and steep seams 4+
 * draws between anchors.
 */
export const PRESENCE_IDW_POWER = 3;

/** Within this of an anchor, the anchor's own move, exactly (and no 1/0). */
const SNAP_PX = 0.5;

function displace(
    point: MapPoint,
    pairs: readonly { from: MapPoint; to: MapPoint }[],
    bounds: { width: number; height: number },
): MapPoint {
    let weight = 0;
    let dx = 0;
    let dy = 0;
    for (const { from, to } of pairs) {
        const distance = Math.hypot(point.x - from.x, point.y - from.y);
        if (distance < SNAP_PX) return clampTo({ x: to.x + point.x - from.x, y: to.y + point.y - from.y }, bounds);
        const w = 1 / distance ** PRESENCE_IDW_POWER;
        weight += w;
        dx += w * (to.x - from.x);
        dy += w * (to.y - from.y);
    }
    if (weight === 0) return clampTo(point, bounds);
    return clampTo({ x: point.x + dx / weight, y: point.y + dy / weight }, bounds);
}

function clampTo(point: MapPoint, bounds: { width: number; height: number }): MapPoint {
    return {
        x: Math.min(bounds.width, Math.max(0, point.x)),
        y: Math.min(bounds.height, Math.max(0, point.y)),
    };
}

/** The displacement field over a table of anchors (see the file's note). */
export function anchoredPresence(
    anchors: readonly PresenceAnchor[],
    sizes: { wire: { width: number; height: number }; here: { width: number; height: number } },
): SquarePresenceMap {
    const out = anchors.map(anchor => ({ from: anchor.here, to: anchor.wire }));
    const into = anchors.map(anchor => ({ from: anchor.wire, to: anchor.here }));
    return {
        toWire: point => displace(point, out, sizes.wire),
        fromWire: point => displace(point, into, sizes.here),
    };
}
