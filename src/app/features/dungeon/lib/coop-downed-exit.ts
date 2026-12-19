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
 *    an escaper on an older build, and a last teammate who collapsed or
 *    quit (`partyFooting`, `StrandedDownWatch`).
 * 3. **A teammate who DROPPED gets time to come back** (Discord report
 *    2026-12-15, megaw4tt in the Pit of 104 Trials: "party partner got
 *    disconnected in pit as I died and then game refused to let me back in
 *    with my items"; owner 2026-12-16: a grace timer of about 5 minutes).
 *    A teammate who was last seen on their feet in the dungeon and then
 *    vanished from the session lost their link; they did not choose to
 *    leave (a chosen exit is an escape, which carries the fallen out at
 *    once, or a walk to town, which their presence reports). So while one
 *    of them is inside `BALANCE.coopReconnectGraceMs` of their drop, the
 *    run is held (`awaitingReturn`) instead of ending, and a teammate
 *    standing in the dungeon again (the same link back, the gate's Join
 *    for a run in progress, a Pit reload-resume) ends the hold. When the
 *    grace runs out with nobody back, the run ends exactly as before
 *    (`PartyDropMemory`).
 */

/** The presence fields both rules read. */
export interface DownedExitPeer {
    peerId: string;
    hp: number;
    location?: PresenceLocation;
    /** For the hold's log line (`PartyDropMemory.lastDroppedName`). */
    name?: string;
}

/** On their feet in the dungeon: presence HP above 0, and not on the host's ordered-down list. */
function standingInDungeon(peer: DownedExitPeer, isDownedShared: (peerId: string) => boolean): boolean {
    return (peer.location ?? 'dungeon') === 'dungeon' && peer.hp > 0 && !isDownedShared(peer.peerId);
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
 * - `awaitingReturn`: nobody stands, but a teammate who was standing
 *   dropped from the session less than `BALANCE.coopReconnectGraceMs` ago
 *   (`PartyDropMemory.awaitingReturn`). The run is held for them; this
 *   outranks `stranded` and `allDown`, since the one who dropped can still
 *   come back and revive.
 */
export type PartyFooting = 'standing' | 'stranded' | 'allDown' | 'awaitingReturn';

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
    awaitingReturn = false,
): PartyFooting {
    const inDungeon = peers.filter(peer => (peer.location ?? 'dungeon') === 'dungeon');
    if (inDungeon.some(peer => standingInDungeon(peer, isDownedShared))) return 'standing';
    if (awaitingReturn) return 'awaitingReturn';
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
 *
 * Rule 3: `awaitingReturn` never fires. Its time counts toward the strand,
 * so when the reconnect grace (far longer than `graceMs`) runs out with
 * nobody back, the next `stranded` or `allDown` sample ends the run at
 * once, as it would have at the drop.
 */
export class StrandedDownWatch {
    private strandedSince: number | null = null;
    private fired = false;
    private holdNoticed = false;

    constructor(private readonly graceMs: number = BALANCE.coopStrandedGraceMs) {}

    observe(now: number, downed: boolean, footing: PartyFooting): boolean {
        if (!downed || footing === 'standing') {
            this.strandedSince = null;
            this.fired = false;
            this.holdNoticed = false;
            return false;
        }
        this.strandedSince ??= now;
        if (this.fired || footing === 'awaitingReturn') return false;
        if (footing !== 'allDown' && now - this.strandedSince < this.graceMs) return false;
        this.fired = true;
        return true;
    }

    /**
     * True once per hold: the first time `observe` saw a downed player held
     * for a dropped teammate, for the scene's one log line. Standing back up
     * or a teammate back on their feet clears it.
     */
    takeHoldNotice(downed: boolean, footing: PartyFooting): boolean {
        if (!downed || footing !== 'awaitingReturn' || this.holdNoticed) return false;
        this.holdNoticed = true;
        return true;
    }

    reset(): void {
        this.strandedSince = null;
        this.fired = false;
        this.holdNoticed = false;
    }
}

/**
 * Rule 3's memory: which teammates dropped from the session while on their
 * feet in the dungeon, and when. Sampled on every presence tick, standing
 * or down, because the drop that matters can come before our own faint
 * (the teammate's link went, then we fell) as well as after it.
 *
 * - A teammate counts as dropped when the previous sample had them
 *   standing in the dungeon and this one does not have them at all (and
 *   the host has not ordered them down meanwhile). One
 *   whose last sample said town, 0 HP or ordered down was not standing,
 *   so their leaving is not a drop and the run ends as it did before.
 * - Their entry lasts `graceMs` from the drop, and goes as soon as a peer
 *   with that id is back in the session (a link that recovered). A reload
 *   comes back under a new id; it ends the hold by standing in the dungeon
 *   (`partyFooting` answers `standing` before it reads this).
 * - The memory belongs to one run: a sample with another `runKey` (the
 *   run's instance id) starts it empty, so a drop in an earlier run never
 *   holds a later one. It is NOT cleared per floor; an entry ages out.
 *
 * A teammate who leaves the party on purpose mid-run also vanishes from
 * the session, with no goodbye to tell it from a lost link, so it is held
 * for too. A chosen exit from the DUNGEON (an escape, a Leave after a
 * request) is not: it carries the fallen out first.
 */
export class PartyDropMemory {
    private runKey: string | null = null;
    /** Teammates standing in the dungeon at the last sample, id to name. */
    private standing = new Map<string, string | undefined>();
    /** Dropped teammates: id to the drop's time and their name. */
    private readonly dropped = new Map<string, { at: number; name?: string }>();

    constructor(private readonly graceMs: number = BALANCE.coopReconnectGraceMs) {}

    observe(
        now: number,
        runKey: string,
        peers: readonly DownedExitPeer[],
        isDownedShared: (peerId: string) => boolean,
    ): void {
        if (runKey !== this.runKey) {
            this.runKey = runKey;
            this.standing.clear();
            this.dropped.clear();
        }
        const present = new Set(peers.map(peer => peer.peerId));
        for (const [peerId, name] of this.standing) {
            // An ordered faint that landed in the same tick as the vanish
            // (the sweep has not taken them off the floor yet) means they
            // fell, then left: not standing, so not a drop.
            if (present.has(peerId) || isDownedShared(peerId)) continue;
            this.dropped.set(peerId, name === undefined ? { at: now } : { at: now, name });
        }
        for (const peerId of present) this.dropped.delete(peerId);
        this.standing = new Map(
            peers.filter(peer => standingInDungeon(peer, isDownedShared)).map(peer => [peer.peerId, peer.name]),
        );
    }

    /** A teammate who dropped standing is still inside the grace to come back. */
    awaitingReturn(now: number): boolean {
        for (const [peerId, drop] of this.dropped) {
            if (now - drop.at < this.graceMs) return true;
            this.dropped.delete(peerId);
        }
        return false;
    }

    /** The name the latest drop inside the grace carried, if it had one. */
    lastDroppedName(now: number): string | undefined {
        let latest: { at: number; name?: string } | undefined;
        for (const drop of this.dropped.values()) {
            if (now - drop.at < this.graceMs && (!latest || drop.at >= latest.at)) latest = drop;
        }
        return latest?.name;
    }
}
