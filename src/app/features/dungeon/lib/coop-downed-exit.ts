import { BALANCE } from '../../../shared/config/balance.config';
import type { PresenceLocation } from '../../../shared/config/scene-registry';

/**
 * A downed co-op player's two ways off the floor (doc 10 §5).
 *
 * Down-not-out only works while somebody can come back for you. Discord
 * report 2026-12-04: the leader used an Escape Orb after a teammate fell,
 * and that teammate stayed on the floor for good, a spectator of an empty
 * dungeon with no way out. Two rules close it:
 *
 * 1. **An escape carries the fallen out.** The escaper announces it
 *    (`PartySessionService.announcePartyEscape`), and a teammate lying down
 *    on that floor leaves with them as an ESCAPE: bag, money and the run's
 *    loot kept, exactly what the escaper keeps. Standing teammates are not
 *    pulled out. The orb is one player's, and a friend mid-fight keeps
 *    their own run (`shouldFollowEscape`).
 * 2. **Nobody left standing ends the run as a defeat.** When no teammate
 *    stands in the dungeon for `BALANCE.coopStrandedGraceMs`, the downed
 *    player gets the normal defeat (and its rescue offer). That covers an
 *    escaper on an older build, a last teammate who collapsed, quit or
 *    dropped (`StrandedDownWatch`).
 */

/** The presence fields both rules read. */
export interface DownedExitPeer {
    hp: number;
    location?: PresenceLocation;
}

/**
 * Is a teammate still on their feet somewhere in the dungeon? An absent
 * location is an older peer, which is on a floor (`peersIn('dungeon')`).
 * The one test both `goDownNotOut` (fall as a spectator or collapse) and
 * the strand watch use, so the two cannot disagree about who can help.
 */
export function teammateStillStanding(peers: readonly DownedExitPeer[]): boolean {
    return peers.some(peer => peer.hp > 0 && (peer.location ?? 'dungeon') === 'dungeon');
}

/** What the downed client knows about itself when a `pEscape` arrives. */
export interface EscapeFollowState {
    /** Our leader is at 0 HP on a co-op floor (never a spar seat). */
    downed: boolean;
    /** The run has not already ended here (a defeat, a clear, another escape). */
    runOpen: boolean;
    floor: number;
    dungeon: string;
}

/** Rule 1: does this escape take us with it? */
export function shouldFollowEscape(
    escape: { floor: number; dungeon: string },
    self: EscapeFollowState,
): boolean {
    return (
        self.downed &&
        self.runOpen &&
        escape.floor === self.floor &&
        escape.dungeon === self.dungeon
    );
}

/**
 * Rule 2, sampled on the presence tick. `observe` answers true ONCE, when a
 * downed player has gone `graceMs` with no teammate standing. Standing back
 * up (a revive, a new floor) or a teammate turning up again starts the
 * clock over.
 */
export class StrandedDownWatch {
    private strandedSince: number | null = null;
    private fired = false;

    constructor(private readonly graceMs: number = BALANCE.coopStrandedGraceMs) {}

    observe(now: number, downed: boolean, standing: boolean): boolean {
        if (!downed || standing) {
            this.strandedSince = null;
            this.fired = false;
            return false;
        }
        this.strandedSince ??= now;
        if (this.fired || now - this.strandedSince < this.graceMs) return false;
        this.fired = true;
        return true;
    }

    reset(): void {
        this.strandedSince = null;
        this.fired = false;
    }
}
