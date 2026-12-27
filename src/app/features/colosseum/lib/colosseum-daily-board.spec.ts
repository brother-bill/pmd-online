import {
    COLOSSEUM_DAILY_ENDS,
    COLOSSEUM_DAILY_RULES,
    ColosseumDailyResultSchema,
    FriendBoardResponseSchema,
    colosseumDailyResultFits,
    type FriendBoardRow,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    ARMY_END_REASONS,
    armyStallOpen,
    cashOutArmy,
    finalBetStake,
    runCeiling,
    settleArmyRun,
    startArmyRun,
    type ArmyRun,
    type BoutOutcome,
} from './colosseum-army-run';
import { COLOSSEUM_DAILY_KEY, dailyOutcome, readDailyRecord, type DailyDayResult, type DailyOutcome, type DailyResult } from './colosseum-daily';
import { dailyBoardResult, dailyBoardView, dailyStanding } from './colosseum-daily-board';

/**
 * The friends ranking's pure half (doc 64 §16.7): the server's copy of the
 * rules against the reducer that plays them, and how the ranking is laid out.
 */

const C = BALANCE.colosseum;

/** Every way a run can end on the real reducer: each outcome, the bet or not, and what the stall may take. */
function everyEnd(): DailyResult[] {
    const ended = new Map<string, DailyResult>();
    const seen = new Set<string>();
    const keep = (run: ArmyRun, outcomes: readonly DailyOutcome[]) => {
        const result: DailyResult = { dayKey: '2026-12-22', code: 'C661', outcomes, end: run.endReason!, paid: run.payout! };
        ended.set(`${outcomes.join('')}:${result.end}:${result.paid}`, result);
    };
    const visit = (run: ArmyRun, outcomes: readonly DailyOutcome[]): void => {
        if (run.over) return keep(run, outcomes);
        const key = `${outcomes.join('')}:${run.purse}`;
        if (seen.has(key)) return;
        seen.add(key);
        keep(cashOutArmy(run), outcomes);
        if (armyStallOpen(run)) {
            // From one Poké to the whole purse.
            for (const spent of new Set([1, Math.floor(run.purse / 3), Math.ceil(run.purse / 2), run.purse - 1, run.purse])) {
                if (spent > 0 && spent <= run.purse) fight({ ...run, purse: run.purse - spent, stallSpent: run.stallSpent + spent }, outcomes);
            }
        }
        fight(run, outcomes);
    };
    const fight = (run: ArmyRun, outcomes: readonly DailyOutcome[]): void => {
        for (const outcome of ['win', 'lose', 'draw'] satisfies BoutOutcome[]) {
            for (const bet of finalBetStake(run) === null ? [false] : [false, true]) {
                visit(settleArmyRun(run, outcome, bet), [...outcomes, dailyOutcome(outcome)]);
            }
        }
    };
    visit(startArmyRun(null), []);
    return [...ended.values()];
}

describe('the rules the server holds a result to (doc 64 §16.7.4)', () => {
    it('are BALANCE.colosseum\'s: raise a prize there and the server ships first', () => {
        expect(COLOSSEUM_DAILY_RULES).toEqual({
            bouts: C.bouts,
            hearts: C.hearts,
            prizes: [...C.prizes],
            finalPrize: C.finalPrize,
            finalBetMultiple: C.finalBetMultiple,
            bustKeepShare: C.bustKeepShare,
        });
        // A called-off card is given back, never sent.
        expect([...COLOSSEUM_DAILY_ENDS].sort()).toEqual(ARMY_END_REASONS.filter(end => end !== 'calledOff').sort());
    });

    it('accept every result the real reducer can end on', () => {
        const ends = everyEnd();
        expect(new Set(ends.map(result => result.end))).toEqual(new Set(COLOSSEUM_DAILY_ENDS));
        expect(Math.max(...ends.map(result => result.paid))).toBe(runCeiling());
        const refused = ends.filter(result => {
            const body = dailyBoardResult(result);
            return !body || !ColosseumDailyResultSchema.safeParse(body).success || !colosseumDailyResultFits(body);
        });
        expect(refused).toEqual([]);
    });

    it('hold a card to its six bouts: more are refused in the save, on the way out and on the way in', () => {
        const outcomes = Array<DailyOutcome>(100).fill('W');
        expect(C.bouts).toBe(6);
        for (const n of [C.bouts + 1, 100]) {
            const result = { code: 'C661', outcomes: outcomes.slice(0, n), end: 'champion' as const, paid: 5400 };
            const settings = { [COLOSSEUM_DAILY_KEY]: JSON.stringify({ day: { dayKey: '2026-12-22', ...result }, best: null }) };
            expect(readDailyRecord(settings).day, `${n} in the save`).toBeNull();
            expect(ColosseumDailyResultSchema.safeParse(result).success, `${n} sent`).toBe(false);
            expect(colosseumDailyResultFits(result)).toBe(false);
            const board = { board: 'colosseum-daily', key: '2026-12-22', friends: 1, rows: [{ rank: 1, userId: 1, you: false, alias: 'Misty', aliasAvatar: 'staryu', ...result }] };
            expect(FriendBoardResponseSchema.safeParse(board).success, `${n} received`).toBe(false);
        }
    });

    it('never send a card that was called off', () => {
        expect(dailyBoardResult({ dayKey: '2026-12-22', code: 'C661', outcomes: ['W'], end: 'calledOff', paid: 150 })).toBeNull();
    });
});

describe('where the player\'s own result stands', () => {
    const result: DailyDayResult = { dayKey: '2026-12-22', code: 'C661', outcomes: ['W'], end: 'cashOut', paid: 50 };

    it('is the server\'s answer once there is one, else why there is none', () => {
        expect(dailyStanding(result, true, null)).toBe('waiting');
        expect(dailyStanding(result, true, 'banned')).toBe('banned');
        expect(dailyStanding(result, true, 'frozen')).toBe('frozen');
        expect(dailyStanding(result, false, null)).toBe('guest');
        for (const sent of ['counted', 'other', 'late'] as const) expect(dailyStanding({ ...result, sent }, true, 'banned')).toBe(sent);
    });
});

describe('the ranking laid out (doc 64 §16.7.3, §16.7.7)', () => {
    let id = 0;
    const row = (over: Partial<FriendBoardRow> = {}): FriendBoardRow => ({
        rank: 1, userId: ++id, you: false, alias: 'Misty', aliasAvatar: 'staryu', code: 'C661', outcomes: ['W'], end: 'cashOut', paid: 50, ...over,
    });
    const mine: DailyResult = { dayKey: '2026-12-22', code: 'C661', outcomes: ['W'], end: 'cashOut', paid: 50 };
    const today = { finished: null, today: true, buildCode: 'C661' };

    it('puts the player\'s own card first, and every other card after it with its own ranks', () => {
        const rows = [row({ code: 'AAAA' }), row({ rank: 1 }), row({ rank: 2, you: true }), row({ code: 'AAAA', rank: 2 }), row({ code: 'BBBB' })];
        const view = dailyBoardView({ rows, friends: 4 }, { ...today, finished: mine });
        expect(view.groups).toEqual([
            { code: 'C661', other: false, rows: [rows[1], rows[2]] },
            { code: 'AAAA', other: true, rows: [rows[0], rows[3]] },
            { code: 'BBBB', other: true, rows: [rows[4]] },
        ]);
        expect(view).toMatchObject({ names: [], note: null });
    });

    it('goes by the row the server has, then this save\'s result, then the card this build deals', () => {
        const rows = [row({ code: 'AAAA' }), row({ code: 'BBBB' }), row({ code: 'CCCC' })];
        const first = (over: Partial<Parameters<typeof dailyBoardView>[1]>, more: FriendBoardRow[] = []) =>
            dailyBoardView({ rows: [...rows, ...more], friends: 3 }, { finished: null, today: false, buildCode: 'BBBB', ...over }).groups[0]!.code;
        expect(first({})).toBe('BBBB');
        expect(first({ finished: { ...mine, code: 'CCCC' } })).toBe('CCCC');
        expect(first({ finished: { ...mine, code: 'CCCC' } }, [row({ you: true, code: 'AAAA' })])).toBe('AAAA');
    });

    it('shows only the names of who has played until the player\'s own run has ended', () => {
        const friend = row();
        expect(dailyBoardView({ rows: [friend], friends: 2 }, today)).toEqual({ groups: [], names: [friend], note: 'unfinished' });
        // Ended in this save, or in another one of the account's.
        expect(dailyBoardView({ rows: [friend], friends: 2 }, { ...today, finished: mine }).groups).toHaveLength(1);
        expect(dailyBoardView({ rows: [friend, row({ you: true })], friends: 2 }, today).groups).toHaveLength(1);
        // Yesterday is always open.
        expect(dailyBoardView({ rows: [friend], friends: 2 }, { ...today, today: false })).toMatchObject({ names: [], note: null });
    });

    it('says who is missing: no friends, nobody at all, or no friend on this card', () => {
        const note = (rows: FriendBoardRow[], friends: number, over = {}) => dailyBoardView({ rows, friends }, { ...today, ...over }).note;
        const you = row({ you: true });
        expect(note([], 0)).toBe('noFriends');
        expect(note([you], 0, { finished: mine })).toBe('noFriends');
        expect(note([], 3)).toBe('nobody');
        expect(note([], 3, { today: false })).toBe('nobody');
        expect(note([you], 3, { finished: mine })).toBe('noFriendPlayed');
        // The player has played, though their result is not on the ranking.
        expect(note([], 3, { finished: mine })).toBe('noFriendPlayed');
        // A friend on another card has not played this one.
        expect(note([you, row({ code: 'AAAA' })], 3, { finished: mine })).toBe('noFriendPlayed');
        expect(note([you, row()], 3, { finished: mine })).toBeNull();
    });
});
