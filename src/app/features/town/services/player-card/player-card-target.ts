import type { AccessoryFit, PlayerCard } from '@singularity/pmd-contracts';
import type { RosterOrigin } from '../../../../core/services/database/database.service';
import { parseAccessoryLook } from '../../../../shared/config/accessories.config';
import { portraitLooksOf, type PortraitLooks } from '../../../../shared/lib/portraits/species-portrait';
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
    /**
     * The leader's look, spots and (on the own card, off the roster) the form
     * it arrived as, for the portrait. A peer's arrived form is not sent.
     */
    looks?: PortraitLooks;
    /** What they wear, through `parseAccessoryLook` (the wire string never reaches the card). */
    accessories: readonly string[];
    /**
     * The worn slots' nudges (parent #7316), read out of the same string by
     * `parseAccessoryLook`: what the card's figure is drawn wearing them with.
     * Empty for a legacy look, and never a nudge for a slot nothing is worn in.
     */
    fit: AccessoryFit;
    /** Rank badge glyph; an older peer sends only this (`rankBadgeView` reads the tier back out). */
    badge: string;
    /** Rank tier 1..10, or null when their build does not send one. */
    rankTier: number | null;
    /** Leader level, or null when their build does not send one. */
    level: number | null;
    /**
     * They wear the opt-in Helper badge (presence `helper`, #5812): they
     * offered to help newer players. Self-declared, so the card says it and
     * nothing acts on it.
     */
    helper: boolean;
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
    /**
     * They are in our party (a party-room peer), as the map saw them when the
     * card opened. A party-mate's card offers neither Invite nor Mute & hide
     * (doc 50 §7a.2, §10.3): they are in the party already, and hiding never
     * applies to your own party.
     */
    partyMate: boolean;
    presence: PlayerCardPresence;
    /**
     * Their Pokémon facing down in what it wears, as a PNG data URL
     * (`snapshotFigure`), or null until it is drawn, or when it cannot be
     * (the card then shows the species portrait).
     */
    figure: string | null;
    /**
     * Set on the player's OWN card, and only there: the roster member whose
     * look the card's Edit look edits (the leader they are walking as). A
     * peer's card never carries it, so nothing on a peer's card can write a
     * save.
     */
    own?: PlayerCardOwn;
    /**
     * Set on a guildmate's card opened over the Pokémon standing in for them
     * in the hall's Guild corner (doc 102 §4 idea 1): their card as "my
     * guild" answered it. They are not on this map, so there is no peer id
     * to act on; what the card offers goes by this account.
     */
    guildmate?: Readonly<PlayerCard>;
}

/** Whose card it is, when it is the player's own. */
export interface PlayerCardOwn {
    /** The leader's roster id: what `AppearanceService` keys a look on, never the species. */
    rosterId: string;
    /** Its nickname, when the player gave it one (the title of the Wardrobe that Adjust opens). */
    nickname?: string;
    /**
     * Where that Pokémon came from, off the player's own roster entry
     * (`'minecraft'` for one caught in Cobblemon): the own card's origin
     * mark (`playerCardOrigin`), which asks the server nothing. Null when
     * the entry names none.
     */
    origin: RosterOrigin | null;
}

/** The two reads this file makes of `PartySessionService`. */
export interface PlayerCardSessionSource {
    /** A party-room id, i.e. a member of our party. */
    isPartyPeer(peerId: string): boolean;
    inWorld(): boolean;
}

/** A peer's card, figure not drawn yet: the presence row read once, through its parsers. */
export function playerCardTargetOf(session: PlayerCardSessionSource, peer: PeerPresence): PlayerCardTarget {
    const looks = portraitLooksOf({ species: peer.species, lk: peer.lk, sp: peer.sp, gd: peer.gd });
    return {
        peerId: peer.peerId,
        worldPeerId: worldPeerIdOf(session, peer),
        partyMate: session.isPartyPeer(peer.peerId),
        presence: {
            name: peer.name,
            species: peer.species,
            shiny: peer.shiny === 1,
            ...(looks ? { looks } : {}),
            ...lookOf(peer.accessories),
            badge: peer.badge,
            rankTier: wholeOrNull(peer.rankTier),
            level: wholeOrNull(peer.level),
            helper: peer.helper === 1,
        },
        figure: null,
    };
}

/**
 * The player's own card (the card other players see of them), from their
 * own presence row: the name over their walker, their rank and level, and
 * what they wear. `species` and `shiny` are the leader's, read off the
 * roster rather than presence, so the card names the body on screen even
 * before a presence tick has carried a new leader; so are `looks`. No world id: nothing on
 * the server is asked for about yourself, and no friend action is offered.
 */
export function ownCardTargetOf(
    self: PeerPresence,
    leader: { rosterId: string; nickname?: string; species: string; shiny: boolean; looks?: PortraitLooks; origin?: RosterOrigin },
): PlayerCardTarget {
    return {
        peerId: self.peerId,
        worldPeerId: null,
        partyMate: false,
        presence: {
            name: self.name,
            species: leader.species,
            shiny: leader.shiny,
            ...(leader.looks ? { looks: leader.looks } : {}),
            ...lookOf(self.accessories),
            badge: self.badge,
            rankTier: wholeOrNull(self.rankTier),
            level: wholeOrNull(self.level),
            helper: self.helper === 1,
        },
        figure: null,
        own: { rosterId: leader.rosterId, origin: leader.origin ?? null, ...(leader.nickname ? { nickname: leader.nickname } : {}) },
    };
}

/**
 * A guildmate's card, from the Guild's roster (`PlayerCardTarget.guildmate`),
 * under the pseudonym the Guild Roll lists them by. Their Pokémon is its
 * plain form: the roster names a species and nothing it wears.
 */
export function guildmateCardTargetOf(player: Readonly<PlayerCard> & { readonly leaderSpecies: string }): PlayerCardTarget {
    return {
        peerId: `guildmate:${player.userId}`,
        worldPeerId: null,
        partyMate: false,
        presence: {
            name: player.alias,
            species: player.leaderSpecies,
            shiny: false,
            accessories: [],
            fit: {},
            badge: '',
            rankTier: player.rankTier,
            level: null,
            helper: false,
        },
        figure: null,
        guildmate: player,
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

/** A presence look string as the card reads it: the worn ids and their nudges. */
function lookOf(wire: string | undefined): Pick<PlayerCardPresence, 'accessories' | 'fit'> {
    const look = parseAccessoryLook(wire);
    return { accessories: look.ids, fit: look.fit };
}

function wholeOrNull(value: number | undefined): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
