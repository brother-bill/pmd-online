import { shippedBank } from '../../../../testing/colosseum/shipped-bank';
import { BALANCE } from '../../../shared/config/balance.config';
import { armyCard, armyStarterOffer, startDailyRunReceipt } from './colosseum-army-receipt';
import {
    COLOSSEUM_DAILY_KEY,
    EMPTY_DAILY_RECORD,
    betterDaily,
    dailyBoutSeed,
    dailyCardCode,
    dailyRunSeed,
    dailyStatus,
    finishDaily,
    giveBackDaily,
    markDailySent,
    playDaily,
    readDailyRecord,
    unsentDaily,
    writeDailyRecord,
    type DailyAttempt,
    type DailyOutcome,
    type DailyResult,
} from './colosseum-daily';
import { cardSpecies } from './colosseum-opponents';

/**
 * The Daily Card's seeds and its record (doc 64 §16.3), and the sweep that
 * says no day of the next year is dealt a card it cannot play.
 */

const DAY = '2026-12-22';
const C = BALANCE.colosseum;

const outcomes = (letters: string): DailyOutcome[] => [...letters] as DailyOutcome[];
const attempt = (letters = '', dayKey = DAY): DailyAttempt => ({ dayKey, code: 'C661', outcomes: outcomes(letters) });
const result = (letters: string, paid: number, dayKey = DAY): DailyResult => ({ ...attempt(letters, dayKey), end: 'cashOut', paid });
const read = (value: unknown) => readDailyRecord({ [COLOSSEUM_DAILY_KEY]: value });

/** `count` day keys from `first`, each the next calendar day. */
function dayKeys(first: string, count: number): string[] {
    const start = Date.parse(`${first}T00:00:00Z`);
    return Array.from({ length: count }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10));
}

beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});

describe('the day\'s seeds', () => {
    it('are the day key\'s alone: int32s, the same on every call', () => {
        expect(dailyRunSeed(DAY)).toBe(dailyRunSeed(DAY));
        const runs = dayKeys(DAY, 366).map(dailyRunSeed);
        expect(new Set(runs).size).toBe(366);
        const bouts = runs.flatMap(seed => Array.from({ length: C.bouts }, (_, b) => dailyBoutSeed(seed, b)));
        expect(new Set(bouts).size).toBe(366 * C.bouts);
        for (const seed of [...runs, ...bouts]) expect(seed | 0).toBe(seed);
    });

    it('deal a whole card and a full starter offer every day of a year, no species on both sides', () => {
        const bank = shippedBank();
        for (const dayKey of dayKeys(DAY, 366)) {
            const started = startDailyRunReceipt(null, { dayKey, net: 0 }, EMPTY_DAILY_RECORD, bank, C.entryFee);
            if (!started.ok) throw new Error(`${dayKey}: ${started.reason}`);
            const card = armyCard(started.step.receipt, bank);
            expect(card, dayKey).toHaveLength(C.bouts);
            const offers = armyStarterOffer(started.step.receipt, bank).map(o => o.species);
            expect(offers, dayKey).toHaveLength(C.starterOffers);
            expect(new Set(offers).size, dayKey).toBe(C.starterOffers);
            const foes = cardSpecies(card!);
            expect(offers.filter(s => foes.has(s)), dayKey).toEqual([]);
        }
        // A year of draws over the whole bank: a gate runner under load gets a minute.
    }, 60_000);

    it('name the card by the bank it was dealt from', () => {
        expect(dailyCardCode('c661e81d')).toBe('C661');
    });
});

describe('the day\'s record', () => {
    it('is open, then in play, then done, for its own day only', () => {
        expect(dailyStatus(EMPTY_DAILY_RECORD, DAY)).toBe('open');
        const playing = playDaily(EMPTY_DAILY_RECORD, attempt());
        expect(dailyStatus(playing, DAY)).toBe('playing');
        expect(dailyStatus(playDaily(playing, attempt('WL')), DAY)).toBe('playing');
        const done = finishDaily(playing, result('WL', 0));
        expect(dailyStatus(done, DAY)).toBe('done');
        expect(dailyStatus(done, '2026-12-23')).toBe('open');
    });

    it('keeps the best day: more bouts won, then more Poké, the earlier on a tie', () => {
        expect(betterDaily(result('WWL', 0), result('WL', 5_000))).toBe(true);
        expect(betterDaily(result('WW', 300), result('WDLW', 200))).toBe(true);
        expect(betterDaily(result('WW', 200), result('WW', 200))).toBe(false);
        const first = result('WW', 300);
        let record = finishDaily(EMPTY_DAILY_RECORD, first);
        expect(record).toEqual({ day: first, best: first });
        for (const lesser of [result('WW', 300, '2026-12-23'), result('W', 900, '2026-12-24')]) {
            record = finishDaily(playDaily(record, attempt('', lesser.dayKey)), lesser);
            expect(record).toEqual({ day: lesser, best: first });
        }
        const better = result('WWW', 0, '2026-12-25');
        expect(finishDaily(record, better)).toEqual({ day: better, best: better });
    });

    it('gives the attempt back without touching the best day, nor another day\'s attempt', () => {
        const best = result('WWW', 700, '2026-12-01');
        const playing = playDaily({ day: null, best }, attempt('W'));
        expect(giveBackDaily(playing, DAY)).toEqual({ day: null, best });
        expect(giveBackDaily(playing, '2026-12-21')).toEqual(playing);
    });

    it('round-trips, inside a setting\'s size', () => {
        const record = { day: attempt('WLD'), best: result('WWWWWW', 5_400, '2026-12-01') };
        const text = writeDailyRecord(record);
        expect(read(text)).toEqual(record);
        expect(text.length).toBeLessThan(4_096);
    });

    it('reads as no record when it cannot be read, and never throws', () => {
        expect(readDailyRecord(undefined)).toEqual(EMPTY_DAILY_RECORD);
        for (const value of [undefined, 42, null, '', 'not json', 'null', '[]', '7', '{}', '{"day":7,"best":[]}']) {
            expect(read(value), String(value)).toEqual(EMPTY_DAILY_RECORD);
        }
        const bad: object[] = [
            { ...attempt(), dayKey: 'yesterday' },
            { ...attempt(), code: 'c661 or so' },
            { ...attempt(), outcomes: 'WW' },
            { ...attempt(), outcomes: ['win'] },
            attempt('WWWWWWW'),
            { ...attempt(), end: 'cashOut' },
            { ...attempt(), paid: 5 },
            { ...result('W', 5), end: 'bored' },
            { ...result('W', 5), end: 'calledOff' },
            { ...result('W', 5), paid: -1 },
        ];
        const best = result('WW', 300);
        for (const day of bad) {
            // The half that reads is kept.
            expect(read(JSON.stringify({ day, best })), JSON.stringify(day)).toEqual({ day: null, best });
        }
        // A best day is a finished one.
        expect(read(JSON.stringify({ day: null, best: attempt('W') }))).toEqual(EMPTY_DAILY_RECORD);
    });
});

describe('what the friends ranking answered (doc 64 §16.7.7)', () => {
    const done = result('WWL', 250);
    const record = finishDaily(EMPTY_DAILY_RECORD, done);

    it('is owed for a finished day, and no more once an answer is kept', () => {
        expect(unsentDaily(EMPTY_DAILY_RECORD)).toBeNull();
        expect(unsentDaily(playDaily(EMPTY_DAILY_RECORD, attempt('WW')))).toBeNull();
        expect(unsentDaily(record)).toEqual(done);
        for (const sent of ['counted', 'other', 'late'] as const) {
            const kept = markDailySent(record, done, sent)!;
            expect(kept).toEqual({ day: { ...done, sent }, best: done });
            expect(unsentDaily(kept)).toBeNull();
            expect(read(writeDailyRecord(kept))).toEqual(kept);
        }
    });

    it('is kept only on the result it is about', () => {
        const next = playDaily(record, attempt('', '2026-12-23'));
        expect(markDailySent(next, done, 'counted')).toBeNull();
        expect(markDailySent(EMPTY_DAILY_RECORD, done, 'counted')).toBeNull();
        for (const other of [result('WLW', 250), result('WWL', 200), result('WWL', 250, '2026-12-21'), { ...done, code: 'C662' }, { ...done, end: 'hearts' as const }]) {
            expect(markDailySent(record, other, 'counted'), JSON.stringify(other)).toBeNull();
        }
    });

    it('leaves with the next card', () => {
        const kept = markDailySent(record, done, 'counted')!;
        expect(playDaily(kept, attempt('', '2026-12-23')).day).not.toHaveProperty('sent');
    });

    it('is left out when it cannot be read, or stands on a day in play: the row itself is kept', () => {
        for (const sent of ['yes', 1, null, {}]) {
            expect(read(JSON.stringify({ day: { ...done, sent }, best: null })).day, String(sent)).toEqual(done);
        }
        expect(read(JSON.stringify({ day: { ...attempt('W'), sent: 'counted' }, best: null })).day).toEqual(attempt('W'));
    });
});
