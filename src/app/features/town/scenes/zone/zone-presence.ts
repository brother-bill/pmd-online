import type { PeerPresence } from '../../../../core/services/party/party-session.service';

/** A missing zone id is not proof that a peer stands in this painting. */
export function peersInZone<T extends PeerPresence>(peers: readonly T[], slug: string): T[] {
    return peers.filter(peer => peer.location === 'zone' && peer.zoneId === slug);
}
