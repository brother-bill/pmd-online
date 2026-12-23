/**
 * The seeded runs' deploy rule, checked at build time (doc 87 §4.3, #7345).
 *
 * A client plays the Daily Descent and the Weekly Trial only on its own
 * `GENERATOR_VERSION`, and a day plays the version pmd-contracts'
 * `SEEDED_GENERATOR_PINS` names for it. A bump plays from the NEXT game day,
 * so a build that reaches players today has to carry the generator that
 * today's or tomorrow's game day plays. On 2026-12-19 a generator-20 build
 * shipped while its row said 2026-12-23, and every live client turned away
 * from both runs for the days still pinned to 19. Nothing checked the rule.
 *
 * `pnpm run build` (the production build the deploy publishes) runs this
 * after `ng build`, beside `boot-js.mjs`; the e2e build does not. It fails
 * when neither today's nor tomorrow's game day (pmd-contracts' 02:00 New
 * York rollover) plays this build's `GENERATOR_VERSION`.
 *
 * What it cannot close: a pin set for tomorrow and a deploy that slips past
 * tomorrow's start still has the OLD live build refuse that day. That is
 * doc 87's Open items, not something a build can see.
 *
 * Run it by hand: `node --experimental-transform-types --import
 * ./scripts/ts-extension-resolver.mjs scripts/check-seeded-pin.ts
 * [--now <ISO instant>]`. Its spec, `check-seeded-pin.spec.ts`, runs in
 * `pnpm run test` (`test:seeded-pin`).
 */
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

import { gameDayKey, nextGameDayRollover, seededGeneratorVersionFor } from '@singularity/pmd-contracts';

import { GENERATOR_VERSION } from '../src/app/features/dungeon/lib/dungeon-generator/generator-version.ts';

export interface SeededPinCheckOptions {
    /** The instant the build runs at. Defaults to the clock. */
    now?: Date;
    /** The build's floor generator. Defaults to `GENERATOR_VERSION`. */
    version?: number;
    /** A game day's pinned generator. Defaults to pmd-contracts' table. */
    versionFor?: (dayKey: string) => number | null;
}

export interface SeededPinVerdict {
    ok: boolean;
    version: number;
    today: string;
    tomorrow: string;
    todayVersion: number | null;
    tomorrowVersion: number | null;
    /** One line on a pass; the failure and its fix on a fail. */
    message: string;
}

/** Whether a build carrying `version` may ship at `now`. */
export function checkSeededPin(options: SeededPinCheckOptions = {}): SeededPinVerdict {
    const now = options.now ?? new Date();
    const version = options.version ?? GENERATOR_VERSION;
    const versionFor = options.versionFor ?? seededGeneratorVersionFor;
    const today = gameDayKey(now);
    const tomorrow = gameDayKey(nextGameDayRollover(now));
    const todayVersion = versionFor(today);
    const tomorrowVersion = versionFor(tomorrow);
    const facts = { version, today, tomorrow, todayVersion, tomorrowVersion };
    if (todayVersion === version || tomorrowVersion === version) {
        const day = todayVersion === version ? `today's game day (${today})` : `tomorrow's game day (${tomorrow})`;
        return { ok: true, ...facts, message: `[check-seeded-pin] generator ${version} plays ${day}: ok` };
    }
    return { ok: false, ...facts, message: failureMessage(facts) };
}

function failureMessage(facts: Omit<SeededPinVerdict, 'ok' | 'message'>): string {
    const { version, today, tomorrow, todayVersion, tomorrowVersion } = facts;
    const lines = [
        `[check-seeded-pin] This build carries floor generator ${version}, but today's game day (${today}) plays ` +
            `generator ${todayVersion ?? '(none)'} and tomorrow's (${tomorrow}) plays generator ${tomorrowVersion ?? '(none)'}.`,
        'A client plays the Daily Descent and the Weekly Trial only on its own generator, so every player on this build ' +
            'would be turned away from both runs (doc 87 §4.3, #7345).',
    ];
    if (todayVersion !== null && todayVersion > version) {
        lines.push(
            `Fix: this build is older than the pin table, which already plays generator ${todayVersion}. ` +
                'Build from a commit whose GENERATOR_VERSION matches the pin, or bring libs/pmd-shared back in step with it.',
        );
    } else {
        lines.push(
            `Fix: move generator ${version}'s pin (SEEDED_GENERATOR_PINS in pmd-shared's pmd-contracts/src/seeded-gen.ts) ` +
                `so its fromDay is tomorrow's game day, ${tomorrow}, and point libs/pmd-shared at that commit. ` +
                `Never move it onto a day api-time has already released: today (${today}) and every day before it ` +
                `are served on generator ${todayVersion ?? '(none)'}.`,
        );
    }
    return lines.join('\n');
}

/** `--now <ISO instant>` fixes the clock; nothing else is accepted. */
export function parseArgs(argv: readonly string[]): { now?: Date } {
    if (argv.length === 0) return {};
    if (argv.length === 2 && argv[0] === '--now') {
        const now = new Date(argv[1]);
        if (Number.isNaN(now.getTime())) throw new Error(`--now: not an instant: ${argv[1]}`);
        return { now };
    }
    throw new Error('Usage: check-seeded-pin.ts [--now <ISO instant>]');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    try {
        const verdict = checkSeededPin(parseArgs(process.argv.slice(2)));
        if (verdict.ok) {
            console.log(verdict.message);
        } else {
            console.error(verdict.message);
            process.exitCode = 1;
        }
    } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 2;
    }
}
