import { parseAccessoryIds } from '../../../../shared/config/accessories.config';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';

/**
 * Who a player card is about (parent #4541), as the town map saw them the
 * moment it opened: a presence snapshot, not a live row. The card reads
 * this and nothing else, so what it says cannot drift from the body the
 * player clicked.
 *
 * Phaser-free and Angular-free, so a spec builds one from a plain record.
 */
export interface PlayerCardPresence {
    /** The name shown over their ghost: a team name for a party-mate, a pseudonym for a stranger. */
    name: string;
    species: string;
    shiny: boolean;
    /** What they wear, through `parseAccessoryIds` (the wire string never reaches the card). */
    accessories: readonly string[];
    /** Rank badge glyph; an older peer sends only this (`rankBadgeView` reads the tier back out). */
    badge: string;
    /** Rank tier 1..10, or null when their build does not send one. */
    rankTier: number | null;
    /** Leader level, or null when their build does not send one. */
    level: number | null;
}

export interface PlayerCardTarget {
    /** The id their ghost is keyed on here: a party-room id for a party-mate, a world id for a stranger. */
    peerId: string;
    /**
     * Their world peer id (doc 50 §7.2), the one a world action (a report,
     * a targeted invite) is addressed to: a party-mate's presence `wid`, or a
     * stranger's own id. Null when there is no world between us.
     */
    worldPeerId: string | null;
    presence: PlayerCardPresence;
    /**
     * Their Pokémon facing down in what it wears, as a PNG data URL
     * (`snapshotFigure`), or null until it is drawn, or when it cannot be
     * (the card then shows the species portrait).
     */
    figure: string | null;
}

/** The two reads this file makes of `PartySessionService`. */
export interface PlayerCardSessionSource {
    /** A party-room id, i.e. a member of our party. */
    isPartyPeer(peerId: string): boolean;
    inWorld(): boolean;
}

/** A peer's card, figure not drawn yet: the presence row read once, through its parsers. */
export function playerCardTargetOf(session: PlayerCardSessionSource, peer: PeerPresence): PlayerCardTarget {
    return {
        peerId: peer.peerId,
        worldPeerId: worldPeerIdOf(session, peer),
        presence: {
            name: peer.name,
            species: peer.species,
            shiny: peer.shiny === 1,
            accessories: parseAccessoryIds(peer.accessories),
            badge: peer.badge,
            rankTier: wholeOrNull(peer.rankTier),
            level: wholeOrNull(peer.level),
        },
        figure: null,
    };
}

/**
 * A party-mate is known by their party-room id here, and their world id is
 * the `wid` they publish to the party ('' outside a world). A stranger only
 * ever reaches a town map through the world room, so their id IS their
 * world id — while we are in that world.
 */
function worldPeerIdOf(session: PlayerCardSessionSource, peer: PeerPresence): string | null {
    if (session.isPartyPeer(peer.peerId)) return peer.wid ? peer.wid : null;
    return session.inWorld() ? peer.peerId : null;
}

function wholeOrNull(value: number | undefined): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
