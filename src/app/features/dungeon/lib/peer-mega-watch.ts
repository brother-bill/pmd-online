import { megaFormeByName } from '../../../shared/lib/pokemon-data';

/** The slice of a teammate's presence the watch reads. */
export interface PeerMegaSample {
    readonly peerId: string;
    readonly species: string;
    /** Presence `mega`: the forme suffix, '' for the base forme, absent from a build that never sends it. */
    readonly mega?: string;
}

/** A teammate's Mega that just ended, for the log line. */
export interface PeerMegaEnd {
    readonly peerId: string;
    /** The ended forme's display name ("Mega Charizard X"), or the suffix when this build does not know it. */
    readonly forme: string;
    /** Its suffix as presence sent it ('Mega-X', 'Primal'), for the line's words. */
    readonly suffix: string;
}

/**
 * A teammate's Mega ending, told on every screen (owner 2026-12-21, "make
 * sure mega evolutions are syncing in multiplayer"). The owner's own screen
 * prints `dungeon.log.combat.mega-ended` when the stone comes off
 * (`endMegaIfStoneGone`) and sends no cue for it: a new cue kind would stall
 * an older host, whose parse drops a cue it does not know without acking it
 * (ticket #3111). Presence already says it, so each teammate reads it there:
 * a Mega in one sample and the base forme in the next, on our floor, is a
 * Mega that ended.
 *
 * What is never an end: a teammate who left our floor (the stairs, a
 * reload, a dropped link) is forgotten, so coming back in the base forme
 * says nothing; another species (a teammate whose identity arrived late);
 * and a sample with no `mega` at all (a build that never sends it).
 */
export class PeerMegaWatch {
    /** Peer id → the species and Mega suffix last seen on our floor. */
    private readonly seen = new Map<string, { species: string; mega: string }>();

    /** Fold one presence read of the teammates on our floor; returns the Megas that ended. */
    observe(onFloor: readonly PeerMegaSample[]): PeerMegaEnd[] {
        const ended: PeerMegaEnd[] = [];
        const present = new Set<string>();
        for (const peer of onFloor) {
            present.add(peer.peerId);
            if (peer.mega === undefined) continue;
            const before = this.seen.get(peer.peerId);
            if (before && before.species === peer.species && before.mega && !peer.mega) {
                const forme = megaFormeByName(peer.species, before.mega);
                ended.push({ peerId: peer.peerId, forme: forme?.displayName ?? before.mega, suffix: before.mega });
            }
            this.seen.set(peer.peerId, { species: peer.species, mega: peer.mega });
        }
        for (const peerId of this.seen.keys()) {
            if (!present.has(peerId)) this.seen.delete(peerId);
        }
        return ended;
    }

    /** Forget everyone (a new run, or the floor torn down). */
    clear(): void {
        this.seen.clear();
    }
}
