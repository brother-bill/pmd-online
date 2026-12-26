import {
    PLAYER_REPORT_REASONS,
    type Friend,
    type PlayerProfileStats,
    type PlayerReportReason,
    type WorldPlayerRelation,
    type WorldPlayerWalker,
    type GuildMark,
} from '@singularity/pmd-contracts';
import type { LibIconName } from '@singularity/ngx-ui';
import { ACCESSORIES, canWearAccessory, selectAccessories, wardrobeKey } from '../../../../shared/config/accessories.config';
import { ACCESSORY_SLOTS, type AccessorySlot } from '../../../../shared/lib/sprites/accessory-pose';
import { accessoryPreview, type AccessoryPreview } from '../../../../shared/lib/wardrobe/accessory-preview';
import type { WorldPeerProfile, WorldPeerProfileResult } from '../../../multiplayer/services/player-profile.service';
import type { PlayerCardTarget } from '../../services/player-card/player-card-target';
import type { PlayerReportOutcome } from '../../services/player-card/player-report.service';

/**
 * What the player card (parent #4541) says, from what it was handed: the
 * presence snapshot the map took (`PlayerCardTarget`) and, for a world peer,
 * the card api-time answered (`PlayerProfileService.load`). Angular-free, so
 * a spec reads the rules straight off it.
 */

/** One line of the card's records: a label key and the value already in the player's language. */
export interface PlayerCardStatRow {
    /** A `story.player-card.stat.*` key. */
    readonly key: PlayerCardStatKey;
    readonly value: string;
    /** Its tile's icon (decorative: the label says the same in words). */
    readonly icon: LibIconName;
}

export type PlayerCardStatKey =
    | 'story.player-card.stat.dungeons-cleared'
    | 'story.player-card.stat.registered'
    | 'story.player-card.stat.joined';

/** Each record's icon from lib-icon's set: a cleared flag, the Pokédex, the calendar. */
export const PLAYER_CARD_STAT_ICONS: Readonly<Record<PlayerCardStatKey, LibIconName>> = {
    'story.player-card.stat.dungeons-cleared': 'flag',
    'story.player-card.stat.registered': 'menu_book',
    'story.player-card.stat.joined': 'calendar_month',
};

/**
 * The records the server has, in a fixed order, a null one left out: the
 * card shows only what api-time could say, never a 0 or a dash for a number
 * it does not have. The leader's level is not here; the card's heading
 * carries it (`playerCardLevel`).
 */
export function playerCardStatRows(stats: PlayerProfileStats | null, lang: string): PlayerCardStatRow[] {
    if (!stats) return [];
    const rows: PlayerCardStatRow[] = [];
    if (stats.dungeonsCleared !== null) {
        rows.push(statRow('story.player-card.stat.dungeons-cleared', formatCount(stats.dungeonsCleared, lang)));
    }
    if (stats.registered !== null) {
        rows.push(statRow('story.player-card.stat.registered', formatCount(stats.registered, lang)));
    }
    const joined = stats.joinedAt === null ? null : formatJoined(stats.joinedAt, lang);
    if (joined !== null) rows.push(statRow('story.player-card.stat.joined', joined));
    return rows;
}

function statRow(key: PlayerCardStatKey, value: string): PlayerCardStatRow {
    return { key, value, icon: PLAYER_CARD_STAT_ICONS[key] };
}

// ─── The figure (the card's hero) ───

/** The figure is never drawn smaller than three screen px a sprite px: it is the card's hero. */
export const PLAYER_CARD_FIGURE_MIN_SCALE = 3;
/** Nor larger than this, for a tiny sprite on a large font. */
export const PLAYER_CARD_FIGURE_MAX_SCALE = 8;
/** The stage the figure fills, in the card's em: the scale is the largest whole one that fits. */
export const PLAYER_CARD_FIGURE_STAGE_EM = 7;

/**
 * The whole-number scale the figure (or the portrait in its place) is drawn
 * at, nearest-neighbor, so every sprite pixel is the same square of screen
 * pixels: the largest that fits `stagePx` on its longer side, never below
 * `PLAYER_CARD_FIGURE_MIN_SCALE` (a large species overflows the stage, which
 * grows, rather than shrinking to a blur) and never above the max.
 */
export function playerCardFigureScale(width: number, height: number, stagePx: number): number {
    const longest = Math.max(width, height);
    if (!(longest > 0) || !(stagePx > 0)) return PLAYER_CARD_FIGURE_MIN_SCALE;
    const fit = Math.floor(stagePx / longest);
    return Math.min(PLAYER_CARD_FIGURE_MAX_SCALE, Math.max(PLAYER_CARD_FIGURE_MIN_SCALE, fit));
}

/** Their leader's level: what their presence said, else what the server has, else none. */
export function playerCardLevel(target: PlayerCardTarget, stats: PlayerProfileStats | null): number | null {
    return target.presence.level ?? stats?.leaderLevel ?? null;
}

/**
 * Their rescue team's name as a second line, from the server's card, only
 * when it says something the heading does not: a stranger's heading is their
 * pseudonym, and a party-mate's is already their team name.
 */
export function playerCardTeamLine(target: PlayerCardTarget, teamName: string | null): string | null {
    const team = teamName?.trim() ?? '';
    return team !== '' && team !== target.presence.name.trim() ? team : null;
}

/**
 * Where the Pokémon on the card came from, for its origin mark beside the
 * species (`registerOriginBadge`: "Caught in Cobblemon", "From Twitch"),
 * owner 2026-12-06. Never a guess:
 *
 *  - The player's own card: their roster entry's origin, which they hold.
 *  - A world peer's: the register's, from api-time's card (`walker`), only
 *    while its species is the one the card shows. Their last sync may
 *    predate a leader swap or a Town look their presence already carries,
 *    and a row about another Pokémon says nothing about this one.
 *  - A party peer with no server card, a guest, an outage, or an api-time
 *    that predates `walker`: null.
 */
export function playerCardOrigin(target: PlayerCardTarget, walker: WorldPlayerWalker | null | undefined): string | null {
    if (target.own) return target.own.origin;
    if (!walker || walker.species !== target.presence.species) return null;
    return walker.origin;
}

/**
 * The player Guild the card names (doc 87 §6): its emblem, name and tag.
 *
 *  - The player's own card: their Guild as the Guild Roll last read it
 *    (`GuildRollService.myGuild`); none when they belong to none, are a
 *    guest, or it has not been read yet.
 *  - A guildmate's card (the hall's Guild corner): the same Guild, which is
 *    where the card came from.
 *  - A peer's card: the Guild api-time's card says they wear
 *    (`WorldPlayerCardResponseSchema`, doc 102 §4 idea 5); none when
 *    they are in none or hide it, and none before the card is in. Never
 *    anything the peer's own game says.
 */
export function playerCardGuild(target: PlayerCardTarget, myGuild: GuildMark | null, theirs: GuildMark | null): GuildMark | null {
    return target.own || target.guildmate ? myGuild : theirs;
}

/**
 * What the card offers a stranger in the world beside the server's half: the
 * world roster row's own two (doc 50 §7a.2, §10.3, #6461). Neither waits on
 * api-time's card, since an invite and a mute go through the world and the
 * chat mute list, not the server.
 */
export interface PlayerCardWorldActions {
    /** Invite to party: a stranger we have a world with, not muted (a mute is an invite block both ways). */
    readonly invite: boolean;
    /**
     * Mute & hide: a stranger we have a world with. Never our own card, and
     * never a party-mate: hiding never applies to your own party, and there
     * you hear them by their team name, which the party's own mute covers.
     */
    readonly mute: boolean;
}

/**
 * `relation` is the server card's, once it is in (null before, or with no
 * card): a world peer api-time says is our own account (`self`, another of
 * our sessions) gets neither, as it gets no Add friend or Report.
 */
export function playerCardWorldActions(
    target: PlayerCardTarget,
    muted: boolean,
    relation: WorldPlayerRelation | null,
): PlayerCardWorldActions {
    const stranger = !target.own && !target.partyMate && target.worldPeerId !== null && relation !== 'self';
    return { invite: stranger && !muted, mute: stranger };
}

/**
 * Which friend this card is, by account id. The server's card leaves the id
 * out for everyone (a stranger's never reaches the client), so a friend is
 * found on the friends list by the name and pseudonym portrait both carry.
 * Null for anyone else, with no list yet, and unless exactly one friend
 * fits: a message must never open on the wrong one.
 */
export function playerCardFriendId(card: WorldPeerProfile | null, friends: readonly Friend[] | null): number | null {
    if (card?.relation !== 'friend') return null;
    const { alias, aliasAvatar } = card.card;
    const matches = (friends ?? []).filter(friend => friend.alias === alias && friend.aliasAvatar === aliasAvatar);
    return matches.length === 1 ? matches[0].userId : null;
}

/** The profile, when it is a card (a guest, a pure-P2P peer, an outage: none). */
export function loadedCard(result: WorldPeerProfileResult | null) {
    return result?.ok ? result : null;
}

function formatCount(value: number, lang: string): string {
    try {
        return value.toLocaleString(lang);
    } catch {
        return String(value);
    }
}

/** "November 2026": month and year, the most a card needs to say about an account's age. */
function formatJoined(iso: string, lang: string): string | null {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    try {
        return new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long' }).format(date);
    } catch {
        return new Intl.DateTimeFormat('en', { year: 'numeric', month: 'long' }).format(date);
    }
}

// ─── Edit look (the player's own card) ───

/** One choice in a slot of Edit look: a piece the player may wear, or the slot's "none". */
export interface LookOption {
    /** The piece's id; '' is the slot's "none". */
    readonly id: string;
    /** Its name's key (`wardrobeKey`): `story.wardrobe.<id>`, or `story.wardrobe.none_<slot>`. */
    readonly key: string;
    /** The piece's own pixels for a swatch (`accessoryPreview`); null for "none". */
    readonly preview: AccessoryPreview | null;
}

/** One slot of Edit look, as a radio group: its choices and which one is worn. */
export interface LookSlot {
    readonly slot: AccessorySlot;
    /** The slot's name key: `story.wardrobe.hat` / `.face` / `.neck`. */
    readonly key: string;
    /** "None" first, then every piece the player owns for this slot, in catalogue order. */
    readonly options: readonly LookOption[];
    /** The id worn in this slot now, or '' for none. */
    readonly worn: string;
}

/**
 * Edit look's slots: for each slot, "none" and every piece the player may
 * wear there (a free piece, or an earned one in `owned`, the rule
 * `AppearanceService.set` saves by). A piece the player does not own is not
 * listed at all, not even locked: the card is a dressing-up mirror, and the
 * Wardrobe dialog (its Adjust button, or Chansey's desk) is where locked
 * pieces say how they are earned.
 */
export function ownLookSlots(owned: ReadonlySet<string>, worn: readonly string[]): LookSlot[] {
    const wearing = selectAccessories(worn);
    return ACCESSORY_SLOTS.map(slot => ({
        slot,
        key: wardrobeKey(slot),
        options: [
            { id: '', key: wardrobeKey(`none_${slot}`), preview: null },
            ...ACCESSORIES.filter(def => def.slot === slot && canWearAccessory(def, owned)).map(def => ({
                id: def.id,
                key: wardrobeKey(def.id),
                preview: accessoryPreview(def),
            })),
        ],
        worn: wearing.find(def => def.slot === slot)?.id ?? '',
    }));
}

/** `worn` with `slot` holding `id` instead ('' takes the slot's piece off), one piece a slot, catalogue order. */
export function wearInSlot(worn: readonly string[], slot: AccessorySlot, id: string): string[] {
    const others = selectAccessories(worn).filter(def => def.slot !== slot).map(def => def.id);
    return selectAccessories(id ? [...others, id] : others).map(def => def.id);
}

// ─── Report player (a peer's card, #5820) ───

/** One reason in Report player's picker: the contract's reason and its label's key. */
export interface ReportReasonOption {
    readonly reason: PlayerReportReason;
    /** A `story.player-card.report.reason.*` key. */
    readonly key: string;
}

/**
 * The reasons the card offers: every one the server takes but `story`, which
 * is reported from the story itself (doc 90 §9: a guest's Report after a
 * party member's story), where the story's hash is known for the note.
 */
export type CardReportReason = Exclude<PlayerReportReason, 'story'>;

/**
 * Each reason's label, in the contract's order (`PLAYER_REPORT_REASONS`). The
 * mailbox reads it too, for the reply to a report (`gifts-dialog`).
 */
export const REPORT_REASON_KEYS: Readonly<Record<CardReportReason, string>> = {
    chat: 'story.player-card.report.reason.chat',
    name: 'story.player-card.report.reason.name',
    harassment: 'story.player-card.report.reason.harassment',
    cheating: 'story.player-card.report.reason.cheating',
    guild: 'story.player-card.report.reason.guild',
    other: 'story.player-card.report.reason.other',
};

/** Report player's short picker: every reason the server takes but `story`, in its order. */
export const REPORT_REASON_OPTIONS: readonly ReportReasonOption[] = PLAYER_REPORT_REASONS.filter(
    (reason): reason is CardReportReason => reason !== 'story',
).map(reason => ({
    reason,
    key: REPORT_REASON_KEYS[reason],
}));

/** What the live region says after a report, by outcome. */
export const REPORT_OUTCOME_KEYS: Readonly<Record<PlayerReportOutcome, string>> = {
    sent: 'story.player-card.report.outcome.sent',
    'already-reported': 'story.player-card.report.outcome.already-reported',
    'report-limit': 'story.player-card.report.outcome.report-limit',
    'rate-limited': 'story.player-card.report.outcome.rate-limited',
    'player-gone': 'story.player-card.report.outcome.player-gone',
    'signed-out': 'story.player-card.report.outcome.signed-out',
    offline: 'story.player-card.report.outcome.offline',
    unavailable: 'story.player-card.report.outcome.unavailable',
};
