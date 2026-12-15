import { DOJO_ID } from '../../../../../../shared/config/dojo/dojo.config';
import type { PresenceLocation } from '../../../../../../shared/config/scene-registry';
import { dungeonNameFor, locationLabelFor } from '../../../../../multiplayer/lib/location-label';
import type { GateTranslate } from '../../dungeon-select-dialog/gate-rows';

/**
 * The gate footer's Join (doc 50 §7a.5, doc 69 §4 [Q], #6463): the party's
 * runs already under way, read off party presence, one Join button each.
 *
 * Pure, so which runs are offered and what each button says are specified
 * here. Pressing one closes the gate with `{ kind: 'join-run', dungeonId }`,
 * and the square asks the party where that run is
 * (`PartyRejoinService.locatePartyRun`) and follows it as a mid-run join.
 */

/** The presence slice a Join reads (`PeerPresence`). */
export interface PartyRunPeer {
    readonly peerId: string;
    readonly name: string;
    readonly location?: PresenceLocation;
    /** Which dungeon; '' or absent on an older peer, or outside a dungeon. */
    readonly dungeonId?: string;
    readonly floor: number;
    readonly inCutscene?: number;
}

/** One run in progress the player can join. */
export interface JoinablePartyRun {
    /** The run's dungeon, or null for peers too old to say which (the square takes the first run it finds). */
    readonly dungeonId: string | null;
    /** The dungeon's name, or null when presence does not say it or this build does not know it. */
    readonly place: string | null;
    /** The deepest floor any member of this run is on. */
    readonly floor: number;
    /** The members' player names, in presence order. */
    readonly members: readonly string[];
    /** The button's words: "Join Ana in Tiny Woods B3F", or "Join your party". */
    readonly label: string;
    /**
     * The button's accessible name: the visible label first (WCAG 2.5.3,
     * label in name), then that it is a run in progress and every member.
     */
    readonly ariaLabel: string;
}

/**
 * Whether a peer stands in a run another player could join. A missing
 * `location` is an older payload and reads as a dungeon (`peerState`'s
 * rule). A dojo bout is a dungeon to presence (its id is `DOJO_ID`) but no
 * run: nobody joins a bout. A peer watching a cutscene is left out, as the
 * ticket asks, so a Join never lands on a member mid-scene.
 */
function inJoinableRun(peer: PartyRunPeer): boolean {
    if ((peer.location ?? 'dungeon') !== 'dungeon') return false;
    if (peer.inCutscene) return false;
    return peer.dungeonId !== DOJO_ID;
}

/**
 * The party's runs in progress, one per dungeon, in the order their first
 * member appears in presence. Peers with no `dungeonId` (an older build)
 * make one entry of their own, `dungeonId` null.
 */
export function joinablePartyRuns(peers: readonly PartyRunPeer[], t: GateTranslate): JoinablePartyRun[] {
    const groups = new Map<string | null, PartyRunPeer[]>();
    for (const peer of peers) {
        if (!inJoinableRun(peer)) continue;
        const key = peer.dungeonId ? peer.dungeonId : null;
        const group = groups.get(key);
        if (group) group.push(peer);
        else groups.set(key, [peer]);
    }
    const separator = t('set_out.footer.join.separator');
    return [...groups].map(([dungeonId, group]) => {
        const floor = Math.max(...group.map(peer => Math.max(0, Math.round(peer.floor))));
        const members = group.map(peer => peer.name);
        const names = members.join(separator);
        if (dungeonId === null) {
            const where = t('story.party.location.floor', { floor });
            const label = t('set_out.footer.join.party');
            return {
                dungeonId,
                place: null,
                floor,
                members,
                label,
                ariaLabel: t('set_out.footer.join.party_aria', { label, floor: where, members: names }),
            };
        }
        // "Tiny Woods B3F", or "B3F" for an id this build does not know.
        const where = locationLabelFor({ location: 'dungeon', dungeonId, floor }, t);
        const label =
            members.length === 1
                ? t('set_out.footer.join.one', { name: members[0], place: where })
                : t('set_out.footer.join.many', { name: members[0], others: members.length - 1, place: where });
        return {
            dungeonId,
            place: dungeonNameFor(dungeonId, t),
            floor,
            members,
            label,
            ariaLabel: t('set_out.footer.join.aria', { label, members: names }),
        };
    });
}
