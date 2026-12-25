import type { ColosseumDailyResult, FriendBoardRow } from '@singularity/pmd-contracts';
import type { AccountHold } from '../../../shared/lib/http/account-hold';
import type { DailyDayResult, DailyResult } from './colosseum-daily';

/**
 * The Daily Card's friends ranking (doc 64 §16.7), pure: what is sent, where
 * the player's own result stands, and how the ranking api-time answers is
 * laid out. The words are the dialog's and the card's.
 */

/** The result as the ranking takes it; null for an end that is never sent. */
export function dailyBoardResult(result: DailyResult): ColosseumDailyResult | null {
    const { code, outcomes, end, paid } = result;
    // A called-off card is given back, so no record holds one.
    return end === 'calledOff' ? null : { code, outcomes: [...outcomes], end, paid };
}

/**
 * Where a finished day's result stands (§16.7.7): what the server answered,
 * or why it has not: `waiting` for a save push, `guest` with no account, or
 * the account's hold.
 */
export type DailyStanding = 'counted' | 'other' | 'late' | 'waiting' | 'guest' | AccountHold;

export function dailyStanding(result: DailyDayResult, signedIn: boolean, hold: AccountHold | null): DailyStanding {
    return result.sent ?? (signedIn ? (hold ?? 'waiting') : 'guest');
}

/** The results on one card, best first, each with its rank on that card. */
export interface DailyBoardGroup {
    readonly code: string;
    /** Not the player's own card, so its results do not compare with theirs. */
    readonly other: boolean;
    readonly rows: readonly FriendBoardRow[];
}

/**
 * Why the ranking has something to say above its rows:
 *
 *  - `noFriends`: the friends list is empty.
 *  - `nobody`: nobody has played, the player included.
 *  - `noFriendPlayed`: no friend is on the player's own card.
 *  - `unfinished`: friends have played, and the player's own run has not
 *    ended, so only their names are shown (Q-F2).
 */
export type DailyBoardNote = 'noFriends' | 'nobody' | 'noFriendPlayed' | 'unfinished';

export interface DailyBoardView {
    /** The player's own card first, then every other card played. Empty while `names` is what there is. */
    readonly groups: readonly DailyBoardGroup[];
    /** The friends who have played today's card, before the player has finished it. */
    readonly names: readonly FriendBoardRow[];
    readonly note: DailyBoardNote | null;
}

/**
 * Lay the ranking out. `finished` is the player's own result for that day in
 * this save, `today` whether the day is still today's, and `buildCode` the
 * card this build deals, which is the player's until they have a result.
 */
export function dailyBoardView(
    board: { readonly rows: readonly FriendBoardRow[]; readonly friends: number },
    { finished, today, buildCode }: { finished: DailyResult | null; today: boolean; buildCode: string },
): DailyBoardView {
    const own = board.rows.find(row => row.you);
    const others = board.rows.filter(row => !row.you);
    // A result from another save slot or device is on the ranking and not in
    // this save: the card has been finished all the same.
    if (today && !finished && !own) {
        const note = board.friends === 0 ? 'noFriends' : others.length === 0 ? 'nobody' : 'unfinished';
        return { groups: [], names: others, note };
    }
    const code = own?.code ?? finished?.code ?? buildCode;
    const codes = [...new Set([code, ...board.rows.map(row => row.code)])];
    const groups = codes
        .map(c => ({ code: c, other: c !== code, rows: board.rows.filter(row => row.code === c) }))
        .filter(group => group.rows.length > 0);
    const note = board.friends === 0 ? 'noFriends'
        : board.rows.length === 0 && !finished ? 'nobody'
        : others.some(row => row.code === code) ? null
        : 'noFriendPlayed';
    return { groups, names: [], note };
}
