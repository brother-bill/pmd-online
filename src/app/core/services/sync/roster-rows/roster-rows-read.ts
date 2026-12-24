import type { HttpClient } from '@angular/common/http';
import { ROSTER_ROW_ERRORS, ROSTER_ROWS, RosterPageSchema, pmdRoster, type RosterPage, type RosterRow, type SaveSlotId } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { PmdApiSession } from '../../../../shared/lib/http/pmd-api';
import { pmdRoute } from '../../../../shared/lib/http/pmd-route';
import { isRecord } from '../../../../shared/lib/util/is-record';
import { isSuperseded } from '../save-revision';

/** Whose rows to read, and how. */
export interface RosterSource {
    readonly http: HttpClient;
    readonly session: PmdApiSession;
    readonly account: number;
    readonly slot: SaveSlotId;
    readonly generation: number;
}

/** Why rows were not read. */
export type RosterNotRead =
    /** The slot was replaced: another generation's rows are its roster now. */
    | 'superseded'
    /** 410: tombstones after `since` are gone, so only a read from 0 is whole. */
    | 'too-old'
    /** The answer is about another account. */
    | 'not-ours'
    | 'signed-out'
    /** Offline, a timeout, a rate limit, a 5xx. */
    | 'unanswered'
    /** The server serves no such route, or says something this build cannot read. */
    | 'unreadable';

export type RosterRowsRead =
    | {
          readonly kind: 'read';
          /** By id, each as it was last read; a tombstone's `entry` is null. */
          readonly rows: ReadonlyMap<string, RosterRow>;
          /** The `since` that reads what comes after them. */
          readonly since: number;
      }
    | { readonly kind: RosterNotRead };

/**
 * Every row after `since`, a page at a time (`GET /pmd/roster`, doc 96 §3.3).
 * A read from 0 is the whole roster. A row that changes while the pages are
 * read comes again on a later one, and the later one counts, tombstones
 * included; a page that fails fails the read, so nobody is handed half of it.
 */
export async function pullRosterRows(source: RosterSource, since: number): Promise<RosterRowsRead> {
    const rows = new Map<string, RosterRow>();
    let from = since;
    for (;;) {
        const page = await readPage(source, from);
        if (typeof page === 'string') return { kind: page };
        for (const row of page.rows) rows.set(row.id, row);
        // More to read from the same place would be read for ever.
        if (page.hasMore && page.nextSince <= from) return { kind: 'unreadable' };
        from = page.nextSince;
        if (!page.hasMore) return { kind: 'read', rows, since: from };
    }
}

async function readPage({ http, session, account, slot, generation }: RosterSource, since: number): Promise<RosterPage | RosterNotRead> {
    const res = await pmdRoute(
        pmdRoster.pmdGetRoster,
        { query: { slot: String(slot), generation: String(generation), since: String(since), limit: String(ROSTER_ROWS.maxPage) } },
        { http, schema: RosterPageSchema, timeoutMs: BALANCE.rosterRows.requestTimeoutMs, session },
    );
    if (res.ok) {
        if (res.data.accountId !== account) return 'not-ours';
        return res.data.slot === slot && res.data.generation === generation ? res.data : 'superseded';
    }
    if (res.refusal === 'signed-out') return 'signed-out';
    if (res.refusal === 'malformed') return 'unreadable';
    if (res.refusal !== 'refused' || res.status === 408) return 'unanswered';
    if (res.status === 409 && isSuperseded(res.body)) return 'superseded';
    if (res.status === 410 && isRecord(res.body) && [res.body['code'], res.body['message']].includes(ROSTER_ROW_ERRORS.sinceTooOld)) {
        return 'too-old';
    }
    return 'unreadable';
}

/** Rosters are compared as lists: this is the order the save reads its own in, by primary key. */
export function byRosterId(a: { readonly id: string }, b: { readonly id: string }): number {
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
