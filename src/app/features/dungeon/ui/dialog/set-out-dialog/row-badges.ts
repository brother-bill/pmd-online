import type { GateTranslate } from '../dungeon-select-dialog/gate-rows';
import { requestCountsSpoken, type PlaceRequestCounts } from './detail/place-requests';

/**
 * A Set Out row's badges (doc 69 §4 [O], owner 2026-12-12, #6365 item 2):
 * at most TWO per row, picked in this order.
 *
 * 1. **Next** (⚑ Next): the one entry the story needs next (#6270).
 * 2. **Story waits** (✦): a story scene waits here (the beacon).
 * 3. **Requests** (▤ N): story quests, board notices and requests taken,
 *    as ONE number. Its words list the parts ("3 requests: 1 side quest(s),
 *    1 on the board, 1 taken"); the detail's Requests section tells them
 *    apart.
 * 4. **Cleared** (✓, the detail's own mark for it: ★ is the row's favorite
 *    star, owner 2026-12-24).
 *
 * Each badge is a glyph (and, for Next, a short word) with its words for a
 * screen reader, so color is never the only cue (1.4.1). The ones past the
 * cap are not lost: `more` carries their words, which the row keeps in its
 * accessible name, and the detail says each in full.
 *
 * Pure: the component hands in what it read, so the order and the cap are
 * a table in `row-badges.spec.ts`.
 */
export type RowBadgeKey = 'next' | 'story' | 'requests' | 'cleared';

/** The order badges are picked in. */
export const ROW_BADGE_ORDER: readonly RowBadgeKey[] = ['next', 'story', 'requests', 'cleared'];

/** How many badges a row shows at most. */
export const ROW_BADGE_CAP = 2;

export interface RowBadge {
    readonly key: RowBadgeKey;
    /** The drawn glyph (decorative: `spoken` carries the meaning). */
    readonly glyph: string;
    /** A short visible word or number beside the glyph ("Next", "3"), or ''. */
    readonly text: string;
    /** Its words for a screen reader. */
    readonly spoken: string;
}

export interface RowBadgeState {
    /** The row carries the story's Next marker. */
    readonly next: boolean;
    /** The marker's words ("Next for the story. …"), read only when `next`. */
    readonly nextSpoken: string;
    /** A story scene waits here. */
    readonly storyWaits: boolean;
    /** This place's requests, or null for none (a special row has none). */
    readonly requests: PlaceRequestCounts | null;
    readonly cleared: boolean;
}

export interface RowBadges {
    /** Drawn, in order: at most `ROW_BADGE_CAP`. */
    readonly shown: readonly RowBadge[];
    /** The rest, said in words only. */
    readonly more: readonly RowBadge[];
}

export function requestTotal(counts: PlaceRequestCounts | null | undefined): number {
    return counts ? counts.story + counts.board + counts.taken : 0;
}

/**
 * The requests in words, the total then its parts: "1 request: 1 on the
 * board", "3 requests: 1 side quest(s), 2 taken". '' for none.
 */
export function requestsSpoken(t: GateTranslate, counts: PlaceRequestCounts | null | undefined): string {
    const count = requestTotal(counts);
    if (count === 0) return '';
    const parts = requestCountsSpoken(t, counts);
    return count === 1
        ? t('set_out.row.requests_one', { parts })
        : t('set_out.row.requests_many', { count, parts });
}

export function rowBadges(t: GateTranslate, state: RowBadgeState): RowBadges {
    const all: RowBadge[] = [];
    if (state.next) {
        all.push({ key: 'next', glyph: '⚑', text: t('set_out.row.story_next_short'), spoken: state.nextSpoken });
    }
    if (state.storyWaits) {
        all.push({ key: 'story', glyph: '✦', text: '', spoken: t('set_out.row.beacon') });
    }
    const total = requestTotal(state.requests);
    if (total > 0) {
        all.push({ key: 'requests', glyph: '▤', text: String(total), spoken: requestsSpoken(t, state.requests) });
    }
    if (state.cleared) {
        all.push({ key: 'cleared', glyph: '✓', text: '', spoken: t('set_out.row.cleared') });
    }
    return { shown: all.slice(0, ROW_BADGE_CAP), more: all.slice(ROW_BADGE_CAP) };
}
