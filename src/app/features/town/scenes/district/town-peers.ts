import type { GuildEmblem } from '@singularity/pmd-contracts';
import type { PresenceLocation } from '../../../../shared/config/scene-registry';
import { partyTagMark } from '../../../multiplayer/config/party-tag.config';
import { PMD_INFO } from '../../../../shared/config/ui-colours.config';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';

/**
 * Who a town room draws, and what their label says (doc 50 §7.1, §7a.3,
 * §10.3) — one answer for the districts, the square, the café sign and the
 * Stadium, so no two rooms disagree about who is standing in town.
 *
 * Deliberately free of Phaser and of Angular: each function takes the few
 * reads it needs, so a spec drives the rule against plain records.
 */

/** The reads this file makes of `PartySessionService`. */
export interface TownPeerSource {
    readonly selfId: string;
    /** The §7.2 union: the party's copy of each member, then the strangers. */
    townPeersIn(location: PresenceLocation): PeerPresence[];
    /** A party-room id, i.e. a member of our party — never judged by `pt`. */
    isPartyPeer(peerId: string): boolean;
    inWorld(): boolean;
    /** Our own party's tag, or null outside a party. */
    partyTag(): string | null;
}

/**
 * Everyone to draw in one town location: the §7.2 union less ourselves and
 * less every stranger whose name is muted ("mute & hide", §10.3).
 *
 * A party member is never hidden. Mute is keyed on the name the viewer sees,
 * so muting a stranger's pseudonym does not reach the team name the same
 * player shows once they are in your party — accepting their invite was a
 * choice to see them. The world copy of a party-mate the dedupe has not
 * caught yet (up to one heartbeat) is a stranger here, and may be hidden: the
 * party copy stands beside it regardless.
 */
export function visibleTownPeers(
    session: TownPeerSource,
    location: PresenceLocation,
    isMuted: (name: string) => boolean,
): PeerPresence[] {
    return session
        .townPeersIn(location)
        .filter(
            peer =>
                peer.peerId !== session.selfId &&
                (session.isPartyPeer(peer.peerId) || !isMuted(peer.name)),
        );
}

/** A ghost's floating label: its words, its canvas colour, and its Guild's emblem before them. */
export interface GhostLabelView {
    text: string;
    colour: string;
    emblem?: GuildEmblem;
}

/** The Guild a peer wears by their name (doc 102 §4 idea 5, `GuildMarkService.of`). */
export interface GhostGuild {
    readonly tag: string;
    readonly emblem: GuildEmblem;
    /** "Guildmate" in the player's language, for one in their own Guild; else ''. */
    readonly note: string;
}

/** The words a Guild adds to a label: its tag after the name, and the note at the end. */
export function ghostGuildWords(guild: GhostGuild | null): { tag: string; note: string } {
    return { tag: guild ? ` [${guild.tag}]` : '', note: guild?.note ? ` · ${guild.note}` : '' };
}

/**
 * The prefix and colour a town ghost's label wears (§7a.3):
 *
 *  - a stranger in a party: their tag's glyph, in their tag's colour;
 *  - a member of OUR party, while we are in a world: our tag's glyph and
 *    colour AND the words "your party" — so a stranger whose tag collides
 *    with ours still reads apart, by words rather than by colour;
 *  - anyone else — a stranger in no party, or any party-mate while there is
 *    no world to tell them apart from — unmarked, in `PMD_INFO`, exactly as
 *    party ghosts have always been drawn.
 *
 * `yourParty` is the translated suffix; the caller owns the i18n.
 */
export function townPeerLabelMark(
    session: TownPeerSource,
    peer: PeerPresence,
    yourParty: string,
): { prefix: string; suffix: string; colour: string } {
    if (session.isPartyPeer(peer.peerId)) {
        if (!session.inWorld()) return { prefix: '', suffix: '', colour: PMD_INFO };
        const ours = partyTagMark(session.partyTag() ?? undefined);
        return {
            prefix: ours ? `${ours.glyph} ` : '',
            suffix: ` · ${yourParty}`,
            colour: ours?.colour ?? PMD_INFO,
        };
    }
    const theirs = partyTagMark(peer.pt);
    if (!theirs) return { prefix: '', suffix: '', colour: PMD_INFO };
    return { prefix: `${theirs.glyph} `, suffix: '', colour: theirs.colour };
}

/** A district / Stadium ghost's label: the name, marked (`townPeerLabelMark`), and their Guild. */
export function townGhostLabel(
    session: TownPeerSource,
    peer: PeerPresence,
    yourParty: string,
    guild: GhostGuild | null = null,
): GhostLabelView {
    const mark = townPeerLabelMark(session, peer, yourParty);
    const { tag, note } = ghostGuildWords(guild);
    return {
        text: `${mark.prefix}${peer.name}${tag}${mark.suffix}${note}`,
        colour: mark.colour,
        ...(guild ? { emblem: guild.emblem } : {}),
    };
}
