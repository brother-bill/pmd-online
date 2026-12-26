import type { SeededBoardRow, SeededPublicBoardRow, SeededReviewState, SeededRunMode, SeededTeamVerdict } from '@singularity/pmd-contracts';
import type { LibIconName } from '@singularity/ngx-ui';
import { SEEDED_END_KEYS, SEEDED_TEAM_KEYS, formatSeededTime, type SeededTranslate } from './seeded-entry';
import { SEEDED_NO_SEAL_ICON, SEEDED_SEAL_ICON, seededSealName } from './seeded-reward-lines';

/**
 * The seeded runs' friends board as the player reads it (doc 87 §5.2, Q7,
 * ticket SR-5). api-time builds the board (`GET /pmd/seeded/board`): the
 * caller's and their friends' ended attempts, one row an account, ranked by
 * the deepest floor and then by the server's time to it. Pure, so what each
 * row says is specified in `seeded-board.spec.ts`.
 *
 * The rows are put in board order here too (`seededBoardOrder`): depth
 * first, then the server's time, then the rank the server gave. That is
 * the server's own order, kept so a board this build reads is never shown
 * shuffled.
 */

/** One row, in words. */
export interface SeededBoardLine {
    /** The account: one row each, so the track key. */
    readonly id: number;
    readonly rank: number;
    /** The player's name, with "(you)" on the caller's own row: the row's own words, never only its color. */
    readonly name: string;
    readonly you: boolean;
    /** "B47F". */
    readonly floor: string;
    /** The server's time to the deepest floor, "38:12". */
    readonly time: string;
    /** How it ended: "Cleared", "Fainted", "Gave up". */
    readonly end: string;
    /**
     * The weekly: the seal the row's rewarded attempt reached (doc 87
     * §10.5), "Seal II" or "No seal", and the icon beside those words. Null
     * where the server sent none: the daily, and a week from before the reward.
     */
    readonly seal: SeededBoardSeal | null;
}

/** A row's seal: its words, which carry the meaning, and an icon beside them. */
export interface SeededBoardSeal {
    readonly text: string;
    readonly icon: LibIconName;
}

function sealOf(t: SeededTranslate, seal: number | undefined): SeededBoardSeal | null {
    if (seal === undefined) return null;
    return { text: seededSealName(t, seal), icon: seal > 0 ? SEEDED_SEAL_ICON : SEEDED_NO_SEAL_ICON };
}

/** The board's rows in board order: deeper first, then faster on the server's clock, then the server's rank. */
export function seededBoardOrder(rows: readonly SeededBoardRow[]): SeededBoardRow[] {
    return [...rows].sort((a, b) => b.floor - a.floor || a.timeMs - b.timeMs || a.rank - b.rank || a.userId - b.userId);
}

/** The board's rows, in board order and in words. */
export function seededBoardLines(t: SeededTranslate, rows: readonly SeededBoardRow[]): SeededBoardLine[] {
    return seededBoardOrder(rows).map(row => ({
        id: row.userId,
        rank: row.rank,
        name: row.you ? t('dungeon.seeded.board.you', { name: row.alias }) : row.alias,
        you: row.you,
        floor: t('dungeon.seeded.result.value.floor', { floor: row.floor }),
        time: formatSeededTime(row.timeMs),
        end: t(SEEDED_END_KEYS[row.outcome].word),
        seal: sealOf(t, row.seal),
    }));
}

/** The board's heading line: which run, on which day or week. */
export function seededBoardRunLine(t: SeededTranslate, mode: SeededRunMode, key: string): string {
    return t(mode === 'daily' ? 'dungeon.seeded.board.run_daily' : 'dungeon.seeded.board.run_weekly', { key });
}

/** What the friends board of `mode` lists: every ended daily, or the week's rewarded attempts. */
export const SEEDED_FRIENDS_BOARD_KEYS: Readonly<Record<SeededRunMode, { readonly about: string; readonly empty: string }>> = {
    daily: { about: 'dungeon.seeded.board.about', empty: 'dungeon.seeded.board.empty' },
    weekly: { about: 'dungeon.seeded.board.about_weekly', empty: 'dungeon.seeded.board.empty_weekly' },
};

// ── the public board (doc 87 §5.3, SR-7) ────────────────────────────────────

/** A public board row, in words. `id` is the row's `entryId`, Report's handle. */
export interface SeededPublicBoardLine extends SeededBoardLine {
    /** Who the row is, for Report's own lines ("Report Misty's result"): the name alone, without "(you)". */
    readonly alias: string;
    readonly review: SeededReviewState | null;
    /** "Pending review", "Reviewed", or nothing: the hold in words, never color alone. */
    readonly reviewText: string;
}

/** What each review state says (`SEEDED_REVIEW_STATES`). */
export const SEEDED_REVIEW_KEYS: Readonly<Record<SeededReviewState, string>> = {
    pending: 'dungeon.seeded.board.public.review.pending',
    cleared: 'dungeon.seeded.board.public.review.cleared',
};

/** The public board's rows in board order: deeper first, then faster, then the server's rank. */
export function seededPublicBoardOrder(rows: readonly SeededPublicBoardRow[]): SeededPublicBoardRow[] {
    return [...rows].sort((a, b) => b.floor - a.floor || a.timeMs - b.timeMs || a.rank - b.rank || a.entryId - b.entryId);
}

/** One public row in words. */
export function seededPublicBoardLine(t: SeededTranslate, row: SeededPublicBoardRow): SeededPublicBoardLine {
    return {
        id: row.entryId,
        rank: row.rank,
        name: row.you ? t('dungeon.seeded.board.you', { name: row.alias }) : row.alias,
        alias: row.alias,
        you: row.you,
        floor: t('dungeon.seeded.result.value.floor', { floor: row.floor }),
        time: formatSeededTime(row.timeMs),
        end: t(SEEDED_END_KEYS[row.outcome].word),
        seal: sealOf(t, row.seal),
        review: row.review,
        reviewText: row.review ? t(SEEDED_REVIEW_KEYS[row.review]) : '',
    };
}

/** The public board's rows, in board order and in words. */
export function seededPublicBoardLines(t: SeededTranslate, rows: readonly SeededPublicBoardRow[]): SeededPublicBoardLine[] {
    return seededPublicBoardOrder(rows).map(row => seededPublicBoardLine(t, row));
}

/** The public board's words that differ by run: what it lists, an empty one, and the own row's heading. */
export const SEEDED_PUBLIC_BOARD_KEYS: Readonly<Record<SeededRunMode, { readonly about: string; readonly empty: string; readonly own: string }>> = {
    daily: {
        about: 'dungeon.seeded.board.public.about_daily',
        empty: 'dungeon.seeded.board.public.empty_daily',
        own: 'dungeon.seeded.board.public.own_daily',
    },
    weekly: {
        about: 'dungeon.seeded.board.public.about',
        empty: 'dungeon.seeded.board.public.empty',
        own: 'dungeon.seeded.board.public.own',
    },
};

/**
 * The public daily board's line on the player's own result (doc 87 §5.3.1,
 * SR-8), from the verdict their attempt was recorded with and whether this
 * read of the board lists them. The server judges a held team again at every
 * read, so a held result can leave the board later: that is said without a
 * reason, because the board does not give one (the team is no longer held,
 * or a moderator removed the result).
 */
export function seededBoardTeamLine(t: SeededTranslate, verdict: SeededTeamVerdict, listed: boolean): string {
    if (verdict !== 'held') return t(SEEDED_TEAM_KEYS[verdict]);
    return t(listed ? 'dungeon.seeded.team.listed' : 'dungeon.seeded.team.unlisted');
}
