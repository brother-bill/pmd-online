import type { WorldRosterEntry } from '@singularity/pmd-contracts';
import { dungeonNameById, type DungeonNameTranslate } from '../../../../../shared/config/dungeon-registry';
import { getRegion } from '../../../../../shared/config/regions/regions.config';
import { storyPlaceNameKey } from '../../../../../shared/config/regions/story-places';
import { locationKeyFor, PRESENCE_LOCATIONS } from '../../../../../shared/config/scene-registry';
import { partyTagMark, type PartyTagMark } from '../../../config/party-tag.config';

/** Where a roster row says someone is (doc 50 §13 `roster`, §7a.5). */
export type WorldRosterWhere =
    /**
     * A relay room: a town room or a region room (`region:<id>`). `string`,
     * not `WorldRoomKey`: a newer relay may name a room this build's
     * contract does not list yet, and the label (`worldRoomLabelKey`)
     * resolves or falls back on its own.
     */
    | { kind: 'room'; room: string }
    /** `dungeonName` is null for an id this build's registry does not know. */
    | { kind: 'away'; dungeonName: string | null }
    /**
     * In no room and not away, but known (through our own presence or a
     * party-mate's) to stand in a zone: the relay puts every zone but a
     * region map (the guild hall, a friend area) in no room, so its roster
     * entry alone reads like a plot. `placeKey` names the place when known.
     */
    | { kind: 'zone'; placeKey: string | null }
    /** In no room and not away: on their plot. */
    | { kind: 'home' };

/**
 * The slice of a peer's party presence the roster reads: where they stand (to
 * tell a zone from home) and, for a party-mate, the team name they publish to
 * the party.
 */
export interface WorldRosterPresence {
    readonly location?: string;
    readonly placeKey?: string;
    readonly name?: string;
}

export interface WorldRosterRow {
    /** The world peer id: the key an Invite targets. */
    id: string;
    /**
     * The pseudonym (§9), from the relay's roster, which never carries a team
     * name. Mute keys on it: strangers are the only rows that offer Mute.
     */
    alias: string;
    /**
     * The name this row shows (owner, 2026-12-04): a party-mate's team name,
     * read off their party presence, because the party screen, their ghost
     * and the chat already call them that; the pseudonym for everyone else,
     * ourselves included, since that is the name the world knows us by.
     */
    name: string;
    /**
     * The name the world knows a party-mate by (their display name, or the
     * pseudonym), shown as a second line under the team name `name` shows,
     * and null when the row already shows it (ourselves, strangers, a
     * party-mate with no team name or one that reads the same). The relay
     * stamps it from their world ticket, so a display name they change
     * reaches this line when their session renews (Discord, 2026-12-19:
     * a party friend otherwise never saw it in this list).
     */
    displayName: string | null;
    where: WorldRosterWhere;
    tag: PartyTagMark | null;
    /**
     * They wear the opt-in Helper badge (#5812): the relay copies presence
     * `helper` into their roster entry, so it shows for every room. Ours is
     * read off the same entry, so the row says what others see.
     */
    helper: boolean;
    isSelf: boolean;
    /** A member of OUR party, known through their `wid`, never through `pt` (§7a.3). */
    yourParty: boolean;
    muted: boolean;
    /**
     * Whether this row offers Mute & hide: strangers only. Ourselves never,
     * and a party-mate never — hiding never applies to your own party
     * (§10.3), and there you hear them by their team name, which the
     * party's own mute already covers.
     */
    canMute: boolean;
    /**
     * Whether this row offers Invite (doc 50 §7a.2): not ourselves, not our
     * own party, and not a muted pseudonym — a mute is an invite block both
     * ways (§10.3). An away row keeps it; they answer "is busy".
     */
    canInvite: boolean;
}

export interface WorldRosterInput {
    roster: readonly WorldRosterEntry[];
    /** `worldSelfId()`. */
    selfId: string | null;
    /** Every party member's `wid` (their world peer id). */
    partyWorldIds: ReadonlySet<string>;
    isMuted: (alias: string) => boolean;
    /**
     * What we know of a world peer's party presence, by world id: our own
     * and our party's (through `wid`). Strangers are unknown, so a stranger
     * in a friend area still reads as home until the relay names zone rooms.
     */
    presenceOf?: (worldId: string) => WorldRosterPresence | undefined;
    /** The pack, for an away row's dungeon name (`dungeonName`); English without it. */
    translate?: DungeonNameTranslate;
}

/**
 * The roster as rows: ourselves first, then our party by team name, then
 * everyone else by pseudonym, so the list does not reshuffle as the relay's
 * deltas land.
 */
export function buildWorldRosterRows(input: WorldRosterInput): WorldRosterRow[] {
    const rows = input.roster.map((entry): WorldRosterRow => {
        const isSelf = entry.id === input.selfId;
        const yourParty = !isSelf && input.partyWorldIds.has(entry.id);
        const muted = !isSelf && input.isMuted(entry.alias);
        const presence = input.presenceOf?.(entry.id);
        const teamName = yourParty ? presence?.name?.trim() : '';
        return {
            id: entry.id,
            alias: entry.alias,
            name: teamName || entry.alias,
            displayName: teamName && teamName !== entry.alias ? entry.alias : null,
            where: whereOf(entry, presence, input.translate ?? (key => key)),
            tag: partyTagMark(entry.pt),
            helper: entry.helper === 1,
            isSelf,
            yourParty,
            muted,
            canMute: !isSelf && !yourParty,
            canInvite: !isSelf && !yourParty && !muted,
        };
    });
    const rank = (row: WorldRosterRow): number => (row.isSelf ? 0 : row.yourParty ? 1 : 2);
    return rows.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

function whereOf(entry: WorldRosterEntry, presence: WorldRosterPresence | undefined, translate: DungeonNameTranslate): WorldRosterWhere {
    // Read as a plain string so a wider `WorldRoomKey` (`region:<id>`) needs no edit here.
    const room: string | null = entry.room;
    if (room !== null) return { kind: 'room', room };
    if (entry.away !== undefined) {
        return { kind: 'away', dungeonName: dungeonNameById(translate, entry.away) };
    }
    if (presence?.location === 'zone') return { kind: 'zone', placeKey: presence.placeKey || null };
    return { kind: 'home' };
}

/** The prefix a region map's relay room carries (`region:<regionId>`). */
const REGION_ROOM_PREFIX = 'region:';

/**
 * The i18n key naming a relay room, for any room string: a town room by its
 * scene's location key, `region:<id>` by the region's name (or the story
 * place's, `region:evensong`), and anything this
 * build cannot name as "out exploring" rather than the raw key.
 */
export function worldRoomLabelKey(room: string): string {
    if (room.startsWith(REGION_ROOM_PREFIX)) {
        const id = room.slice(REGION_ROOM_PREFIX.length);
        const region = getRegion(id);
        if (region) return `${region.keyBase}.name`;
        return storyPlaceNameKey(id) ?? ROOM_FALLBACK_KEY;
    }
    const location = PRESENCE_LOCATIONS.find(candidate => candidate === room);
    return (location && locationKeyFor(location)) || ROOM_FALLBACK_KEY;
}

/** A room or region this build does not know. */
export const ROOM_FALLBACK_KEY = 'story.zosma.roster.exploring';
