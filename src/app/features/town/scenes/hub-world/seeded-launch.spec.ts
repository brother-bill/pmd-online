import { describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import type { SeededAttemptTicket, SeededTodayResponse } from '@singularity/pmd-contracts';

import { HubWorldScene } from './hub-world.scene';
import { GENERATOR_VERSION } from '../../../dungeon/lib/dungeon-generator/generator-version';
import { withoutEarlierFloors, type PmdSeededRecord } from '../../../../shared/lib/records/seeded-records';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import { SEEDED_REFUSAL_KEYS, SEEDED_SERVER_GENERATOR_KEY } from '../../../dungeon/lib/seeded-run';
import type { SeededSource } from '../../../dungeon/services/seeded-attempts.service';

/**
 * The Daily Descent from the gate, on a build whose generator is not the
 * run's (#7345, doc 87 §4.3 and §12): the run as released now is read before
 * an attempt is resumed or `SeededAttemptsService.source()` opens one, and
 * the server's own generator refusal is worded by the same direction rule.
 *
 * Driven through `HubWorldScene.prototype` over a stand-in, as
 * `gate-join-run.spec.ts` does: a real scene needs a Phaser game.
 */

type Method = (this: unknown, ...args: unknown[]) => Promise<unknown>;
const proto = HubWorldScene.prototype as unknown as Record<string, Method>;

const DAY = '2026-12-30';
const WEEK = '2026-W53';

/** Both runs as api-time releases them on `generatorVersion`. */
function released(generatorVersion: number, restartedAt?: string): SeededTodayResponse {
    const more = { generatorVersion, seed: 77, releasedAt: '2026-12-30T07:00:00.000Z', ...(restartedAt ? { restartedAt } : {}) };
    return { daily: { ...more, mode: 'daily', key: DAY }, weekly: { ...more, mode: 'weekly', key: WEEK }, nextDayAt: '2099-01-01T07:00:00.000Z' };
}

function standIn(today: SeededTodayResponse | null, source: SeededSource | SeededSource[] = { kind: 'public' }, answers: (string | undefined)[] = [], record: PmdSeededRecord = {}) {
    const sources = Array.isArray(source) ? [...source] : [source];
    const open = vi.fn((..._args: unknown[]) => ({ closed: of(answers.shift()) }));
    const said: string[] = [];
    const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        storyClock: { gameDay: () => DAY, gameWeek: () => WEEK },
        dialogService: { open },
        crashReports: { reportRejection: () => () => undefined },
        sayStory: vi.fn(async (lines: string[]) => void said.push(...lines)),
        storyText: (key: string, params?: Record<string, string>) =>
            params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key,
        seededAttempts: {
            sendPendingEnds: vi.fn(async () => undefined),
            releasedNow: vi.fn(async () => today),
            release: vi.fn(async (mode: 'daily' | 'weekly') => today?.[mode] ?? null),
            source: vi.fn(async (..._args: unknown[]) => (sources.length > 1 ? sources.shift()! : sources[0])),
            unrecordedSource: vi.fn(() => ({ kind: 'public' })),
            rewardedAttemptSaved: vi.fn(),
            boardOffered: () => false,
        },
        townRecords: { seededNow: vi.fn(async (now: SeededTodayResponse | null, build: number) => withoutEarlierFloors(record, now, build)), beginSeededAttempt: vi.fn(async (_mode: string, _attempt: object) => true) },
        run: { startSeededRun: vi.fn((..._args: unknown[]) => null), contentsSalt: () => 1, endRun: vi.fn() },
        changeScene: vi.fn(async () => undefined),
    }) as Record<string, unknown>;
    const launch = () => proto['launchSeeded'].call(scene, 'daily');
    const launchRewarded = () => proto['launchSeeded'].call(scene, 'weekly', true);
    return { scene, said, launch, launchRewarded, open, source: (scene['seededAttempts'] as { source: ReturnType<typeof vi.fn> }).source };
}

describe('the seeded run from the gate checks which floors it is played on first (#7345, doc 87 §12)', () => {
    const start = (h: ReturnType<typeof standIn>) => (h.scene['run'] as { startSeededRun: ReturnType<typeof vi.fn> }).startSeededRun;
    const lineOf = (line: LogLine) => `${line.key} ${JSON.stringify(Object.fromEntries(Object.entries(line.params ?? {}).map(([name, value]) => [name, String(value)])))}`;

    it('a build ahead of the run says its floors open soon, asks for no attempt, and never says reload', async () => {
        const run = GENERATOR_VERSION - 1;
        const h = standIn(released(run));

        await h.launch();

        expect(h.said).toEqual([lineOf({ key: SEEDED_REFUSAL_KEYS.generatorNewer, params: { build: GENERATOR_VERSION, run } })]);
        expect(h.source).not.toHaveBeenCalled();
        expect(start(h)).not.toHaveBeenCalled();
    });

    it('a build behind the run is told to reload, with an attempt in play too', async () => {
        const run = GENERATOR_VERSION + 1;
        const attempt = { key: DAY, salt: null, startedAt: '', floor: 4, turns: 0, elapsedMs: 0, team: [], seed: 1, generatorVersion: GENERATOR_VERSION };
        for (const record of [{}, { daily: { attempt } }]) {
            const h = standIn(released(run, '2026-12-30T15:00:00.000Z'), undefined, [], record);
            await h.launch();
            expect(h.said).toEqual([lineOf({ key: SEEDED_REFUSAL_KEYS.dailyGenerator, params: { build: GENERATOR_VERSION, run } })]);
            expect(start(h)).not.toHaveBeenCalled();
        }
    });

    it('a day that started again on this build\'s floors opens a fresh attempt, whatever the save held of it', async () => {
        const old = { key: DAY, floor: 9, turns: 1, elapsedMs: 1, team: [], at: 'x', end: 'fainted' as const };
        const attempt = { key: DAY, salt: null, startedAt: '', floor: 4, turns: 0, elapsedMs: 0, team: [], seed: 1, generatorVersion: GENERATOR_VERSION - 1 };
        for (const daily of [{ result: { ...old, generatorVersion: GENERATOR_VERSION - 1 } }, { attempt }]) {
            const h = standIn(released(GENERATOR_VERSION, '2026-12-30T15:00:00.000Z'), { kind: 'public' }, [], { daily });
            await h.launch();
            expect(h.source).toHaveBeenCalledWith('daily');
            expect(start(h).mock.calls[0][2]).toBeUndefined();
            expect(h.scene['changeScene']).toHaveBeenCalled();
        }
    });

    it('a day this build plays, or one nothing is known of, goes on to the server and starts', async () => {
        for (const today of [released(GENERATOR_VERSION), null]) {
            const h = standIn(today);
            await h.launch();
            expect(h.source).toHaveBeenCalledWith('daily');
            expect(h.said).toEqual([]);
            expect(h.scene['changeScene']).toHaveBeenCalled();
        }
    });

    it('the server\'s generator refusal is worded by the run as asked for again', async () => {
        const mismatch: SeededSource = { kind: 'refused', code: 'seeded.generator-mismatch' };
        const h = standIn(null, mismatch);
        await h.launch();
        expect(h.said).toEqual([SEEDED_SERVER_GENERATOR_KEY]);
        expect(h.scene['changeScene']).not.toHaveBeenCalled();

        // It moved between the read and the open.
        const moved = standIn(released(GENERATOR_VERSION), mismatch);
        (moved.scene['seededAttempts'] as { release: ReturnType<typeof vi.fn> }).release.mockResolvedValue(released(GENERATOR_VERSION + 1).daily);
        await moved.launch();
        expect(moved.said).toEqual([lineOf({ key: SEEDED_REFUSAL_KEYS.dailyGenerator, params: { build: GENERATOR_VERSION, run: GENERATOR_VERSION + 1 } })]);
    });

    it('a daily already spent on the account still says so', async () => {
        const h = standIn(null, { kind: 'refused', code: 'seeded.daily-spent' });

        await h.launch();

        expect(h.said).toEqual(['story.hub.seeded.daily_spent_account']);
    });
});

describe('the week\'s one rewarded attempt from the gate (doc 87 §10.3)', () => {
    const TICKET: SeededAttemptTicket = {
        attemptKey: 'k', mode: 'weekly', key: WEEK, generatorVersion: GENERATOR_VERSION, seed: 5,
        startedAt: '', closesAt: '', team: null, rewarded: true,
    };
    const recorded: SeededSource = { kind: 'recorded', ticket: TICKET };
    const spent: SeededSource = { kind: 'refused', code: 'seeded.reward-spent' };
    const parts = (h: ReturnType<typeof standIn>) => ({
        run: h.scene['run'] as { startSeededRun: ReturnType<typeof vi.fn> },
        records: h.scene['townRecords'] as { beginSeededAttempt: ReturnType<typeof vi.fn> },
        attempts: h.scene['seededAttempts'] as Record<'rewardedAttemptSaved' | 'unrecordedSource', ReturnType<typeof vi.fn>>,
    });

    it('opens it for the clock\'s week, starts it marked, and lets go of its key once it is in the save', async () => {
        const h = standIn(null, recorded);
        const { run, records, attempts } = parts(h);
        await h.launchRewarded();
        expect(h.source).toHaveBeenCalledWith('weekly', { rewarded: WEEK });
        expect(run.startSeededRun.mock.calls[0][2]).toEqual({ salt: null, attemptKey: 'k', rewarded: true, paidBefore: false });
        expect(records.beginSeededAttempt).toHaveBeenCalledWith('weekly', expect.objectContaining({ rewarded: true, recording: { attemptKey: 'k' } }));
        expect(attempts.rewardedAttemptSaved).toHaveBeenCalledOnce();
        expect(h.scene['changeScene']).toHaveBeenCalled();
    });

    it('keeps the key when the save would not take the attempt, so the next ask gets it back', async () => {
        const h = standIn(null, recorded);
        const { records, attempts } = parts(h);
        records.beginSeededAttempt.mockResolvedValueOnce(false);
        await h.launchRewarded();
        expect(attempts.rewardedAttemptSaved).not.toHaveBeenCalled();
        expect(h.scene['changeScene']).not.toHaveBeenCalled();
    });

    it('no answer starts nothing until the player says: Try again asks for the reward again', async () => {
        const h = standIn(null, [{ kind: 'no-answer' }, recorded], ['retry']);
        await h.launchRewarded();
        const data = (h.open.mock.calls[0][1] as { data: { choices: { id: string }[] } }).data;
        expect(data.choices.map(choice => choice.id)).toEqual(['retry', 'practice']);
        expect(h.source.mock.calls).toEqual([
            ['weekly', { rewarded: WEEK }],
            ['weekly', { rewarded: WEEK }],
        ]);
        expect(parts(h).run.startSeededRun.mock.calls[0][2]).toMatchObject({ rewarded: true });
    });

    it('Practice offline plays unrecorded and unmarked, and waits on no server', async () => {
        const h = standIn(null, { kind: 'no-answer' }, ['practice']);
        const { run, records, attempts } = parts(h);
        await h.launchRewarded();
        expect(h.source).toHaveBeenCalledOnce();
        expect(attempts.unrecordedSource).toHaveBeenCalledWith('weekly');
        expect(run.startSeededRun.mock.calls[0][2]).toBeUndefined();
        expect(records.beginSeededAttempt.mock.calls[0][1]).not.toHaveProperty('rewarded');
        // The open may have landed: its key stays.
        expect(attempts.rewardedAttemptSaved).not.toHaveBeenCalled();
    });

    it('leaving the question starts nothing', async () => {
        for (const source of [{ kind: 'no-answer' } as const, spent]) {
            const h = standIn(null, source, [undefined]);
            await h.launchRewarded();
            expect(h.open).toHaveBeenCalledOnce();
            expect(parts(h).run.startSeededRun).not.toHaveBeenCalled();
            expect(h.scene['changeScene']).not.toHaveBeenCalled();
        }
    });

    it('a reward spent on another device offers practice, opened as any practice is', async () => {
        const h = standIn(null, [spent, { kind: 'recorded', ticket: { ...TICKET, rewarded: false } }], ['practice']);
        await h.launchRewarded();
        const data = (h.open.mock.calls[0][1] as { data: { choices: { id: string }[] } }).data;
        expect(data.choices.map(choice => choice.id)).toEqual(['practice']);
        expect(h.source.mock.calls[1]).toEqual(['weekly']);
        expect(parts(h).run.startSeededRun.mock.calls[0][2]).toEqual({ salt: null, attemptKey: 'k', rewarded: false, paidBefore: false });
    });

    it('a reload resumes it as the rewarded one, with no second open', async () => {
        const attempt = { key: WEEK, salt: null, startedAt: '', floor: 1, turns: 0, elapsedMs: 0, team: [], recording: { attemptKey: 'k' }, rewarded: true as const };
        const h = standIn(null, recorded, [], { weekly: { attempt } });
        await proto['launchSeeded'].call(h.scene, 'weekly');
        expect(h.source).not.toHaveBeenCalled();
        expect(parts(h).run.startSeededRun.mock.calls[0][2]).toMatchObject({ attemptKey: 'k', rewarded: true });
    });
});
