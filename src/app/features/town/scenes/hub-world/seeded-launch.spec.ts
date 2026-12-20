import { describe, expect, it, vi } from 'vitest';
import { SEEDED_GENERATOR_PINS } from '@singularity/pmd-contracts';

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

function standIn(day: string, source: SeededSource = { kind: 'public' }) {
    const said: string[] = [];
    const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        storyClock: { gameDay: () => day, gameWeek: () => '2026-W45' },
        crashReports: { reportRejection: () => () => undefined },
        sayStory: vi.fn(async (lines: string[]) => void said.push(...lines)),
        storyText: (key: string, params?: Record<string, string>) =>
            params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key,
        seededAttempts: {
            sendPendingEnds: vi.fn(async () => undefined),
            source: vi.fn(async () => source),
            boardOffered: () => false,
        },
        townRecords: { seeded: vi.fn(async () => ({})), beginSeededAttempt: vi.fn(async () => true) },
        run: { startSeededRun: vi.fn(() => null), contentsSalt: () => 1, endRun: vi.fn() },
        changeScene: vi.fn(async () => undefined),
    }) as Record<string, unknown>;
    const launch = () => proto['launchSeeded'].call(scene, 'daily');
    return { scene, said, launch, source: (scene['seededAttempts'] as { source: ReturnType<typeof vi.fn> }).source };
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
