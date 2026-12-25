import type { GuildSummary, MyGuildResponse, PlayerCard } from '@singularity/pmd-contracts';
import { isRecord } from '../../../../shared/lib/util/is-record';

/**
 * What the square says about the player's Guild business, once each (doc 102
 * §3): an invite to them, a request to join the Guild they lead or are an
 * officer of, and the answer to a request of their own. Angular-free;
 * `GuildNewsService` keeps the record and shows the line.
 *
 * api-time names what is pending and never what was answered, so an answer is
 * a request this record saw pending that no longer is.
 */

/** A request of the player's own, seen waiting. */
export interface WaitingRequest {
    readonly id: number;
    readonly guildId: number;
    /** The Guild as it was then: one that is off the roll can no longer be asked for its name. */
    readonly name: string;
    readonly tag: string;
}

/** What one account has been told, and what it waits for. */
export interface GuildNewsRecord {
    readonly accountId: number;
    /** Ids of the pending invites to them and requests to their Guild already said. */
    readonly said: readonly number[];
    readonly waiting: readonly WaitingRequest[];
}

export type GuildNews =
    | { readonly kind: 'accepted' | 'declined'; readonly guild: Pick<GuildSummary, 'name' | 'tag'> }
    | { readonly kind: 'invites'; readonly guilds: readonly GuildSummary[] }
    | { readonly kind: 'requests'; readonly players: readonly PlayerCard[] };

const emptyRecord = (accountId: number): GuildNewsRecord => ({ accountId, said: [], waiting: [] });

/**
 * The next line, or null, with the record to keep if it is not shown
 * (`kept`) and if it is (`told`). One line at a time: an answer first, then
 * invites, then requests; the rest keep for the next entry.
 *
 * `hidden` is whom the player blocked or muted. They are left out, and while
 * it is null (not known yet) no request is news.
 */
export function nextGuildNews(
    record: GuildNewsRecord,
    standing: MyGuildResponse,
    hidden: ((player: PlayerCard) => boolean) | null,
): { news: GuildNews | null; kept: GuildNewsRecord; told: GuildNewsRecord } {
    const kept = carried(record, standing);
    const pending = new Set(standing.applications.map(request => request.id));
    const answered = kept.waiting.find(request => !pending.has(request.id));
    if (answered) {
        const guild = standing.membership?.guild;
        return {
            news: guild ? { kind: 'accepted', guild } : { kind: 'declined', guild: answered },
            kept,
            told: { ...kept, waiting: kept.waiting.filter(request => request !== answered) },
        };
    }
    const fresh = (request: { readonly id: number }) => !kept.said.includes(request.id);
    const invites = standing.invites.filter(fresh);
    if (invites.length > 0) {
        return { news: { kind: 'invites', guilds: invites.map(invite => invite.guild) }, kept, told: said(kept, invites) };
    }
    const requests = hidden === null ? [] : (standing.membership?.applications ?? []).filter(request => fresh(request) && !hidden(request.player));
    if (requests.length > 0) {
        return { news: { kind: 'requests', players: requests.map(request => request.player) }, kept, told: said(kept, requests) };
    }
    return { news: null, kept, told: kept };
}

/**
 * The record after the player read their standing at the Guild Roll itself,
 * so the square does not repeat it: the invites with `invites`, the requests
 * to their Guild with `requests`, and always that they are in a Guild. A
 * request turned down only leaves the board, so that one is still to say.
 */
export function seenAtBoard(
    record: GuildNewsRecord,
    standing: MyGuildResponse,
    shown: { readonly invites: boolean; readonly requests: boolean },
): GuildNewsRecord {
    const kept = carried(record, standing);
    const pending = new Set(standing.applications.map(request => request.id));
    return said(
        standing.membership ? { ...kept, waiting: kept.waiting.filter(request => pending.has(request.id)) } : kept,
        [...(shown.invites ? standing.invites : []), ...(shown.requests ? standing.membership?.applications ?? [] : [])],
    );
}

/**
 * The record brought up to `standing` without a word: new requests of the
 * player's own join the waiting ones, and what can no longer be news goes. An
 * answered request is news when it put them in that Guild, or when they are
 * in none; not once they joined another, or were in one and left it.
 */
function carried(record: GuildNewsRecord, standing: MyGuildResponse): GuildNewsRecord {
    const pending = new Set(standing.applications.map(request => request.id));
    const guildId = standing.membership?.guild.id;
    const news = (request: WaitingRequest) =>
        guildId === undefined ? standing.rejoinAvailableAt === null : request.guildId === guildId;
    const open = new Set([...standing.invites, ...(standing.membership?.applications ?? [])].map(request => request.id));
    return {
        accountId: record.accountId,
        said: record.said.filter(id => open.has(id)),
        waiting: [
            ...record.waiting.filter(request => !pending.has(request.id) && news(request)),
            ...standing.applications.map(({ id, guild }) => ({ id, guildId: guild.id, name: guild.name, tag: guild.tag })),
        ],
    };
}

function said(record: GuildNewsRecord, requests: readonly { readonly id: number }[]): GuildNewsRecord {
    return { ...record, said: [...new Set([...record.said, ...requests.map(request => request.id)])] };
}

/** The stored record; an empty one when there is none, it is another account's, or it cannot be read. */
export function parseGuildNews(stored: unknown, accountId: number): GuildNewsRecord {
    const empty = emptyRecord(accountId);
    if (typeof stored !== 'string') return empty;
    try {
        const value = JSON.parse(stored) as Partial<GuildNewsRecord> | null;
        if (value?.accountId !== accountId || !Array.isArray(value.said) || !Array.isArray(value.waiting)) return empty;
        return {
            accountId,
            said: value.said.filter(id => typeof id === 'number'),
            waiting: value.waiting.filter(isWaitingRequest).map(({ id, guildId, name, tag }) => ({ id, guildId, name, tag })),
        };
    } catch {
        return empty;
    }
}

/** What to store; null when there is nothing to remember. */
export function serializeGuildNews(record: GuildNewsRecord): string | null {
    return record.said.length === 0 && record.waiting.length === 0 ? null : JSON.stringify(record);
}

function isWaitingRequest(value: unknown): value is WaitingRequest {
    if (!isRecord(value)) return false;
    return typeof value['id'] === 'number' && typeof value['guildId'] === 'number'
        && typeof value['name'] === 'string' && typeof value['tag'] === 'string';
}
