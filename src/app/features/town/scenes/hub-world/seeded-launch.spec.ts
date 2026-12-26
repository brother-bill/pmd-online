import { describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import { SEEDED_GENERATOR_PINS, gameWeekKey, type SeededAttemptTicket } from '@singularity/pmd-contracts';

import { HubWorldScene } from './hub-world.scene';
import { GENERATOR_VERSION } from '../../../dungeon/lib/dungeon-generator/generator-version';
import { seededRunForKey } from '../../../dungeon/lib/seeded-entry';
import { SEEDED_REFUSAL_KEYS, SEEDED_SERVER_GENERATOR_KEY, seededRunRefusal } from '../../../dungeon/lib/seeded-run';
import type { SeededSource } from '../../../dungeon/services/seeded-attempts.service';

/**
 * The Daily Descent from the gate, on a build whose generator is not the
 * day's (#7345, doc 87 §4.3): the pin is checked on this device before
 * `SeededAttemptsService.source()` opens anything on the server, and the
 * server's own generator refusal is worded by the same direction rule.
 *
 * Driven through `HubWorldScene.prototype` over a stand-in, as
 * `gate-join-run.spec.ts` does: a real scene needs a Phaser game.
 */

type Method = (this: unknown, ...args: unknown[]) => Promise<unknown>;
const proto = HubWorldScene.prototype as unknown as Record<string, Method>;

/** A day pinned to an older generator than this build's: the first pin row's, whatever the rows are. */
const OLD_DAY = SEEDED_GENERATOR_PINS[0].fromDay;
/** A day this build plays: the first day of the row naming its generator. */
const OWN_DAY = SEEDED_GENERATOR_PINS.find(pin => pin.version === GENERATOR_VERSION)!.fromDay;
/** A game week this build plays: the one a week after that day, so its Monday is past the pin's first day. */
const OWN_WEEK = gameWeekKey(new Date(Date.parse(`${OWN_DAY}T17:00:00Z`) + 7 * 24 * 60 * 60 * 1000));

function standIn(day: string, source: SeededSource | SeededSource[] = { kind: 'public' }, answers: (string | undefined)[] = [], record: object = {}) {
    const sources = Array.isArray(source) ? [...source] : [source];
    const open = vi.fn((..._args: unknown[]) => ({ closed: of(answers.shift()) }));
    const said: string[] = [];
    const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        storyClock: { gameDay: () => day, gameWeek: () => OWN_WEEK },
        dialogService: { open },
        crashReports: { reportRejection: () => () => undefined },
        sayStory: vi.fn(async (lines: string[]) => void said.push(...lines)),
        storyText: (key: string, params?: Record<string, string>) =>
            params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key,
        seededAttempts: {
            sendPendingEnds: vi.fn(async () => undefined),
            source: vi.fn(async (..._args: unknown[]) => (sources.length > 1 ? sources.shift()! : sources[0])),
            unrecordedSource: vi.fn(() => ({ kind: 'public' })),
            rewardedAttemptSaved: vi.fn(),
            boardOffered: () => false,
        },
        townRecords: { seeded: vi.fn(async () => record), beginSeededAttempt: vi.fn(async (_mode: string, _attempt: object) => true) },
        run: { startSeededRun: vi.fn((..._args: unknown[]) => null), contentsSalt: () => 1, endRun: vi.fn() },
        changeScene: vi.fn(async () => undefined),
    }) as Record<string, unknown>;
    const launch = () => proto['launchSeeded'].call(scene, 'daily');
    const launchRewarded = () => proto['launchSeeded'].call(scene, 'weekly', true);
    return { scene, said, launch, launchRewarded, open, source: (scene['seededAttempts'] as { source: ReturnType<typeof vi.fn> }).source };
}

describe('the seeded run from the gate checks the generator pin first (#7345)', () => {
    it('a build ahead of the day\'s pin names the day its floors start, asks the server nothing, and never says reload', async () => {
        const run = seededRunForKey('daily', OLD_DAY)!;
        expect(run.generatorVersion).toBeLessThan(GENERATOR_VERSION);
        const line = seededRunRefusal(run, GENERATOR_VERSION)!;
        expect(line.key).toBe(SEEDED_REFUSAL_KEYS.dailyGeneratorNewer);
        const h = standIn(OLD_DAY);

        await h.launch();

        const params = Object.fromEntries(Object.entries(line.params ?? {}).map(([name, value]) => [name, String(value)]));
        expect(h.said).toEqual([`${line.key} ${JSON.stringify(params)}`]);
        expect(params['date']).toBe(OWN_DAY);
        expect(h.source).not.toHaveBeenCalled();
        expect((h.scene['run'] as { startSeededRun: ReturnType<typeof vi.fn> }).startSeededRun).not.toHaveBeenCalled();
    });

    it('a day this build plays goes on to the server, and starts', async () => {
        const h = standIn(OWN_DAY);

        await h.launch();

        expect(h.source).toHaveBeenCalledWith('daily');
        expect(h.said).toEqual([]);
        expect(h.scene['changeScene']).toHaveBeenCalled();
    });

    it('the server\'s generator refusal on a day this build plays keeps "reload for the update"', async () => {
        const h = standIn(OWN_DAY, { kind: 'refused', code: 'seeded.generator-mismatch' });

        await h.launch();

        expect(h.said).toEqual([SEEDED_SERVER_GENERATOR_KEY]);
        expect(h.scene['changeScene']).not.toHaveBeenCalled();
    });

    it('a daily already spent on the account still says so', async () => {
        const h = standIn(OWN_DAY, { kind: 'refused', code: 'seeded.daily-spent' });

        await h.launch();

        expect(h.said).toEqual(['story.hub.seeded.daily_spent_account']);
    });
});

describe('the week\'s one rewarded attempt from the gate (doc 87 §10.3)', () => {
    const TICKET: SeededAttemptTicket = {
        attemptKey: 'k', mode: 'weekly', key: OWN_WEEK, generatorVersion: GENERATOR_VERSION, seed: 5,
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
        const h = standIn(OWN_DAY, recorded);
        const { run, records, attempts } = parts(h);
        await h.launchRewarded();
        expect(h.source).toHaveBeenCalledWith('weekly', { rewarded: OWN_WEEK });
        expect(run.startSeededRun.mock.calls[0][2]).toEqual({ salt: null, attemptKey: 'k', rewarded: true });
        expect(records.beginSeededAttempt).toHaveBeenCalledWith('weekly', expect.objectContaining({ rewarded: true, recording: { attemptKey: 'k' } }));
        expect(attempts.rewardedAttemptSaved).toHaveBeenCalledOnce();
        expect(h.scene['changeScene']).toHaveBeenCalled();
    });

    it('keeps the key when the save would not take the attempt, so the next ask gets it back', async () => {
        const h = standIn(OWN_DAY, recorded);
        const { records, attempts } = parts(h);
        records.beginSeededAttempt.mockResolvedValueOnce(false);
        await h.launchRewarded();
        expect(attempts.rewardedAttemptSaved).not.toHaveBeenCalled();
        expect(h.scene['changeScene']).not.toHaveBeenCalled();
    });

    it('no answer starts nothing until the player says: Try again asks for the reward again', async () => {
        const h = standIn(OWN_DAY, [{ kind: 'no-answer' }, recorded], ['retry']);
        await h.launchRewarded();
        const data = (h.open.mock.calls[0][1] as { data: { choices: { id: string }[] } }).data;
        expect(data.choices.map(choice => choice.id)).toEqual(['retry', 'practice']);
        expect(h.source.mock.calls).toEqual([
            ['weekly', { rewarded: OWN_WEEK }],
            ['weekly', { rewarded: OWN_WEEK }],
        ]);
        expect(parts(h).run.startSeededRun.mock.calls[0][2]).toMatchObject({ rewarded: true });
    });

    it('Practice offline plays unrecorded and unmarked, and waits on no server', async () => {
        const h = standIn(OWN_DAY, { kind: 'no-answer' }, ['practice']);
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
            const h = standIn(OWN_DAY, source, [undefined]);
            await h.launchRewarded();
            expect(h.open).toHaveBeenCalledOnce();
            expect(parts(h).run.startSeededRun).not.toHaveBeenCalled();
            expect(h.scene['changeScene']).not.toHaveBeenCalled();
        }
    });

    it('a reward spent on another device offers practice, opened as any practice is', async () => {
        const h = standIn(OWN_DAY, [spent, { kind: 'recorded', ticket: { ...TICKET, rewarded: false } }], ['practice']);
        await h.launchRewarded();
        const data = (h.open.mock.calls[0][1] as { data: { choices: { id: string }[] } }).data;
        expect(data.choices.map(choice => choice.id)).toEqual(['practice']);
        expect(h.source.mock.calls[1]).toEqual(['weekly']);
        expect(parts(h).run.startSeededRun.mock.calls[0][2]).toEqual({ salt: null, attemptKey: 'k', rewarded: false });
    });

    it('a reload resumes it as the rewarded one, with no second open', async () => {
        const attempt = { key: OWN_WEEK, salt: null, startedAt: '', floor: 1, turns: 0, elapsedMs: 0, team: [], recording: { attemptKey: 'k' }, rewarded: true };
        const h = standIn(OWN_DAY, recorded, [], { weekly: { attempt } });
        await proto['launchSeeded'].call(h.scene, 'weekly');
        expect(h.source).not.toHaveBeenCalled();
        expect(parts(h).run.startSeededRun.mock.calls[0][2]).toMatchObject({ attemptKey: 'k', rewarded: true });
    });
});
