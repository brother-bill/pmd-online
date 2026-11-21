import type { PlayerProfileStats } from '@singularity/pmd-contracts';
import type { WorldPeerProfileResult } from '../../../multiplayer/services/player-profile.service';
import type { PlayerCardTarget } from '../../services/player-card/player-card-target';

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
}

export type PlayerCardStatKey =
    | 'story.player-card.stat.dungeons-cleared'
    | 'story.player-card.stat.registered'
    | 'story.player-card.stat.joined';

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
        rows.push({ key: 'story.player-card.stat.dungeons-cleared', value: formatCount(stats.dungeonsCleared, lang) });
    }
    if (stats.registered !== null) {
        rows.push({ key: 'story.player-card.stat.registered', value: formatCount(stats.registered, lang) });
    }
    const joined = stats.joinedAt === null ? null : formatJoined(stats.joinedAt, lang);
    if (joined !== null) rows.push({ key: 'story.player-card.stat.joined', value: joined });
    return rows;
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
