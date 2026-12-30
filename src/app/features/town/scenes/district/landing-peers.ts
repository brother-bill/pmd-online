import type { StageGround } from '../../../../shared/lib/cutscene-stage/stage-ground';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { isLakeOpen } from '../../../fishing/lib/pier/pier-anglers';
import { PIER_FISHING } from './landing-stations';

/** The pier's twelve places, the nearest to the middle first and a side in turn, the right one first (doc 108 §3). */
export const PIER_SPOTS: readonly { readonly x: number; readonly y: number }[] = PIER_FISHING.right.flatMap((x, index) => [
    { x, y: PIER_FISHING.y },
    { x: PIER_FISHING.left[index], y: PIER_FISHING.y },
]);

/**
 * Where the Landing draws the other players.
 *
 * - **Fishing.** The lake is open over a player's screen while their walker
 *   stands by Whiscash, so everyone fishing would stand in one heap. They
 *   have the pier's places instead, facing the water, and keep the one they
 *   got for as long as their lake is open. The thirteenth stays where they are.
 * - **A build from before this map** (2026-12-30) walks the old, smaller
 *   beach and sends its positions, which can be a tree or open water here.
 *   They are drawn on the nearest ground.
 *
 * Only the picture moves: nothing is sent, and a peer whose place is good is
 * passed on as it is.
 */
export class LandingPeers {
    private ground?: StageGround;
    private readonly spots = new Map<string, number>();
    private memo?: { readonly from: readonly PeerPresence[]; readonly placed: PeerPresence[] };

    /** `readGround` is asked once, at the first peer: the map's solids do not change while it is up. */
    constructor(private readonly readGround: () => StageGround | undefined) {}

    /** `from`, placed. The same list back while the same one is asked for. */
    place(from: PeerPresence[]): PeerPresence[] {
        if (this.memo?.from === from) return this.memo.placed;
        const fishing = from.filter(isLakeOpen);
        const here = new Set(fishing.map(peer => peer.peerId));
        for (const id of this.spots.keys()) if (!here.has(id)) this.spots.delete(id);
        for (const peer of fishing) {
            if (this.spots.has(peer.peerId)) continue;
            const taken = new Set(this.spots.values());
            const free = PIER_SPOTS.findIndex((_, index) => !taken.has(index));
            if (free >= 0) this.spots.set(peer.peerId, free);
        }
        const placed = from.map(peer => {
            const spot = PIER_SPOTS[this.spots.get(peer.peerId) ?? -1];
            return spot ? { ...peer, ...spot, dir: 'down', hd: 0, mv: 0 } : this.onGround(peer);
        });
        this.memo = { from, placed };
        return placed;
    }

    private onGround(peer: PeerPresence): PeerPresence {
        if (!Number.isFinite(peer.x) || !Number.isFinite(peer.y)) return peer;
        const ground = (this.ground ??= this.readGround());
        if (!ground || ground.standable(peer)) return peer;
        const { x, y } = ground.nearest(peer);
        // A walker's own box is a little smaller than a stage's, so someone
        // brushing a wall is a pixel or two off, and stays where they are.
        return Math.hypot(x - peer.x, y - peer.y) <= 8 ? peer : { ...peer, x, y };
    }
}
