import type Phaser from 'phaser';
import {
    peerPresenceStatStages,
    peerPresenceStatuses,
} from '../turn-system/remote-peer-entity';
import { showsSleepPose } from '../turn-system/status-engine';
import { StatusBadgeRig, type BadgeAnchor } from './status-badge-rig';

/**
 * The status badge row over a party GHOST (doc 10 §2.1 bucket 2).
 *
 * A teammate's conditions cross the wire on presence (`st`, `stg`) and always
 * have. What did not cross was the DRAWING of them: your own statuses were
 * the real animated `icon/` badges, and a teammate's were an 8px Phaser
 * `Text` of `STATUS_META.glyph` — a row of emoji, at a size the tileset
 * swallows, in a font (`Pokemon-MD`) that contains none of them. On a machine
 * whose fallback face has no `😮‍💨` or `🕸️` it drew nothing at all, which is
 * the owner's "status condition symbols are not synced" (2026-09-21): the
 * state was synced, the picture of it was not.
 *
 * So a ghost gets the same `StatusBadgeRig` the leader and every enemy get,
 * and this is the whole of the difference between them:
 *
 * - **Presence is the only input.** The rig is reconciled from what the OWNER
 *   last reported and never from a local tick — that is the two-clocks rule
 *   (doc 10 §2.1), and it is why `peerPresenceStatuses` stamps `turnsLeft:
 *   -1`. A burn we counted down ourselves would clear on our screen while the
 *   owner was still carrying it.
 * - **There is no `stats` sampler.** The rig polls a live entity for its
 *   stat stages; a ghost has no entity (a downed teammate, or one waiting on
 *   the stairs, has no grid mirror at all), so the stages are pushed here
 *   from the same presence field instead.
 * - **A hidden ghost hides its row** rather than dropping it: a boss intro
 *   stages stand-ins over the live ghosts, and a row still floating there
 *   would be the one thing insisting the teammate is in two places.
 *
 * The ghost's BODY follows the same row: a sleeping teammate lies in its
 * sleep pose on every screen (`PMDAnimationDriver.setAsleep`), taken from the
 * row the badges are drawn from, so the two cannot disagree here either.
 *
 * Idempotent and cheap: it runs on the presence frame, and reconciling to the
 * same statuses twice touches nothing (`StatusBadgeRig.setStatuses` diffs,
 * and `setAsleep` returns at once when nothing changed).
 */

/** The slice of a ghost this needs: something to hang badges on, and its body. */
export interface GhostAnchor {
    sprite: BadgeAnchor & { visible: boolean };
    driver?: { setAsleep?(asleep: boolean): void };
}

/** The slice of a peer's presence that decides the row. */
export interface PeerStatusPresence {
    peerId: string;
    /** Comma-joined StatusType names ('' / absent = none). */
    st?: string;
    /** Non-neutral stat stages, 'key:value' comma-joined ('' / absent = none). */
    stg?: string;
}

export function reconcilePeerStatusRigs(
    scene: Phaser.Scene,
    ghosts: ReadonlyMap<string, GhostAnchor>,
    peers: readonly PeerStatusPresence[],
    rigs: Map<string, StatusBadgeRig>,
    /** Seam for specs; production always builds the real rig. */
    makeRig: (scene: Phaser.Scene, anchor: BadgeAnchor) => StatusBadgeRig = (s, anchor) =>
        new StatusBadgeRig(s, anchor, { arrivalFlash: false }),
): void {
    for (const [peerId, ghost] of ghosts) {
        const peer = peers.find(p => p.peerId === peerId);
        let rig = rigs.get(peerId);
        // A ghost is REBUILT (not moved) when presence catches up with a
        // peer's real species or they mega-evolve, so the id staying the same
        // does not mean the sprite did — a rig left glued to the destroyed one
        // would draw a row at wherever that sprite last stood.
        if (rig && rig.anchor !== ghost.sprite) {
            rig.destroy();
            rig = undefined;
        }
        if (!rig) {
            rig = makeRig(scene, ghost.sprite);
            rigs.set(peerId, rig);
        }
        const statuses = peerPresenceStatuses(peer?.st);
        rig.setStatuses(statuses);
        ghost.driver?.setAsleep?.(showsSleepPose(statuses));
        rig.setStatStages({ statStages: peerPresenceStatStages(peer?.stg) });
        rig.setVisible(ghost.sprite.visible);
    }
    for (const peerId of [...rigs.keys()]) {
        if (!ghosts.has(peerId)) {
            rigs.get(peerId)?.destroy();
            rigs.delete(peerId);
        }
    }
}
