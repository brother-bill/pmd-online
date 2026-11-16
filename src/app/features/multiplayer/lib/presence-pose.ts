import type { Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import { headingToDir8, isDirection8, quantizeHeading } from '../../../shared/lib/dungeon/heading';

/**
 * A town walker's pose on the presence wire (doc 73 phase P). Town presence
 * is continuous: scene px on a 1/4-px quantum and a heading `hd` on a 1°
 * quantum (§3), so the relay's equality merge still sends nothing for a peer
 * standing still. `dir` rides beside `hd`, derived from it, because an older
 * `parsePresence` nulls a whole record whose `dir` it cannot read (§4).
 *
 * Town only: dungeon presence stays whole tiles on the same `x`/`y` fields,
 * read as tiles by the grid simulation (§1).
 */
export interface TownPose {
    readonly x: number;
    readonly y: number;
    readonly hd: number;
    readonly dir: Direction8;
}

/** Presence px on the wire's 1/4-px quantum (doc 73 §3). */
export function quarterPx(px: number): number {
    // `+ 0` sends 0, never -0 (which JSON writes as 0 anyway, but specs compare).
    return Math.round(px * 4) / 4 + 0;
}

/** The pose a town scene sends for a walker at scene px `x`, `y` facing `heading`. */
export function townPose(x: number, y: number, heading: number): TownPose {
    const hd = quantizeHeading(heading);
    return { x: quarterPx(x), y: quarterPx(y), hd, dir: headingToDir8(hd) };
}

/**
 * Which way a peer's ghost faces: by `hd` when the peer sends one, by `dir`
 * on a build from before it, and `undefined` when neither says (the caller
 * keeps its own facing).
 */
export function peerFacing(peer: { readonly hd?: number; readonly dir?: string }): Direction8 | undefined {
    if (peer.hd !== undefined) return headingToDir8(peer.hd);
    return peer.dir !== undefined && isDirection8(peer.dir) ? peer.dir : undefined;
}
