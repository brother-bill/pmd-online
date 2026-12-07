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
 * 2. **Nobody left standing ends the run as a defeat.** When the host has
 *    ordered every teammate down, or no teammate stands in the dungeon for
 *    `BALANCE.coopStrandedGraceMs`, the downed player gets the normal
 *    defeat (and its rescue offer). That covers a party that fell together,
 *    an escaper on an older build, and a last teammate who collapsed, quit
 *    or dropped (`partyFooting`, `StrandedDownWatch`).
 */

/** The presence fields both rules read. */
export interface DownedExitPeer {
    peerId: string;
    hp: number;
    location?: PresenceLocation;
}

/**
 * Who is left to come back for a downed player:
 * - `standing`: a teammate is on their feet in the dungeon.
 * - `stranded`: nobody is, by presence (a teammate collapsed, left or
 *   dropped). Presence is a sample on each peer's own clock, so this one
 *   waits out `BALANCE.coopStrandedGraceMs` before it ends anything.
 * - `allDown`: every teammate in the dungeon is down by the HOST's order
 *   (`FloorSyncService.isDownedShared`). That list is the one every client
 *   agrees on, and nobody on it can revive anybody, so it ends the run at once.
 */
export type PartyFooting = 'standing' | 'stranded' | 'allDown';

/**
 * The one reading both `goDownNotOut` (fall as a spectator or collapse) and
 * the strand watch use, so the two cannot disagree about who can help.
 *
 * Party collapse (#5850, reports 2026-12-03 and 12-06): presence alone was
 * the old test, and presence HP lags a faint by a heartbeat. Two players
 * who fell on the same round each saw the other still standing, both went
 * down as spectators, and then sat on the floor waiting for a revive that
 * could not come. A teammate the host has already ordered down is therefore
 * never standing here, whatever their last heartbeat said. An absent
 * location is an older peer, which is on a floor (`peersIn('dungeon')`).
 */
export function partyFooting(
    peers: readonly DownedExitPeer[],
    isDownedShared: (peerId: string) => boolean,
): PartyFooting {
    const inDungeon = peers.filter(peer => (peer.location ?? 'dungeon') === 'dungeon');
    if (inDungeon.some(peer => peer.hp > 0 && !isDownedShared(peer.peerId))) return 'standing';
    if (inDungeon.length > 0 && inDungeon.every(peer => isDownedShared(peer.peerId))) return 'allDown';
    return 'stranded';
}

/** Is a teammate still on their feet somewhere in the dungeon? */
export function teammateStillStanding(
    peers: readonly DownedExitPeer[],
    isDownedShared: (peerId: string) => boolean,
): boolean {
    return partyFooting(peers, isDownedShared) === 'standing';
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
 * downed player has nobody left to come back for them: at once when the
 * host has ordered every teammate down (`allDown`), after `graceMs` when
 * presence alone says nobody stands (`stranded`). Standing back up (a
 * revive, a new floor) or a teammate turning up again starts the clock over.
 */
export class StrandedDownWatch {
    private strandedSince: number | null = null;
    private fired = false;

    constructor(private readonly graceMs: number = BALANCE.coopStrandedGraceMs) {}

    observe(now: number, downed: boolean, footing: PartyFooting): boolean {
        if (!downed || footing === 'standing') {
            this.strandedSince = null;
            this.fired = false;
            return false;
        }
        this.strandedSince ??= now;
        if (this.fired) return false;
        if (footing !== 'allDown' && now - this.strandedSince < this.graceMs) return false;
        this.fired = true;
        return true;
    }

    reset(): void {
        this.strandedSince = null;
        this.fired = false;
    }
}
