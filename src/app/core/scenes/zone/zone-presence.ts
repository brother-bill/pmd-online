import type { PeerPresence } from '../../services/party/party-session.service';
import type { ZonePresenceFields } from '../../../shared/lib/multiplayer/protocol';

/** A missing zone id is not proof that a peer stands in this painting. */
export function peersInZone<T extends PeerPresence & ZonePresenceFields>(peers: readonly T[], slug: string): T[] {
    return peers.filter(peer => peer.location === 'zone' && peer.zoneId === slug);
}
