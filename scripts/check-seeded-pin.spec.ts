/**
 * `check-seeded-pin.ts`, the build's deploy-rule guard (doc 87 §4.3, #7345).
 *
 * The pin cases run on a table of their own, so moving a live row's date
 * (21's may move from 2026-12-23 to 2026-12-21) never turns them. The last
 * cases read pmd-contracts' real table on days it can never re-pin: game
 * days up to 2026-12-20 were served on generator 19.
 *
 * Node's runner: `pnpm run test:dir scripts/check-seeded-pin.spec.ts`, and
 * `test:seeded-pin` in `pnpm run test`.
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { checkSeededPin, parseArgs } from './check-seeded-pin.ts';

/** Generator 7 until 2026-12-21, generator 8 from 2026-12-22. */
const PINS = [
    { fromDay: '2026-12-01', version: 7 },
    { fromDay: '2026-12-22', version: 8 },
];
const versionFor = (dayKey: string): number | null => {
    let version: number | null = null;
    for (const pin of PINS) if (pin.fromDay <= dayKey) version = pin.version;
    return version;
};

/** Noon New York time (17:00Z in December) on a calendar date. */
const noon = (day: string) => new Date(`${day}T17:00:00Z`);

test('a pin that starts today passes', () => {
    const verdict = checkSeededPin({ now: noon('2026-12-22'), version: 8, versionFor });
    assert.equal(verdict.ok, true);
    assert.equal(verdict.today, '2026-12-22');
    assert.equal(verdict.todayVersion, 8);
});

test('a pin that starts tomorrow passes', () => {
    const verdict = checkSeededPin({ now: noon('2026-12-21'), version: 8, versionFor });
    assert.equal(verdict.ok, true);
    assert.equal(verdict.tomorrow, '2026-12-22');
    assert.equal(verdict.todayVersion, 7);
    assert.equal(verdict.tomorrowVersion, 8);
});

test('a pin that starts in two days fails and names tomorrow as the fix', () => {
    const verdict = checkSeededPin({ now: noon('2026-12-20'), version: 8, versionFor });
    assert.equal(verdict.ok, false);
    assert.equal(verdict.today, '2026-12-20');
    assert.equal(verdict.tomorrow, '2026-12-21');
    assert.match(verdict.message, /fromDay is tomorrow's game day, 2026-12-21/);
    assert.match(verdict.message, /pmd-shared/);
    assert.match(verdict.message, /Never move it onto a day api-time has already released: today \(2026-12-20\)/);
});

test('a build older than the day it ships on fails and says the build is behind', () => {
    const verdict = checkSeededPin({ now: noon('2026-12-23'), version: 7, versionFor });
    assert.equal(verdict.ok, false);
    assert.equal(verdict.todayVersion, 8);
    assert.match(verdict.message, /older than the pin table/);
});

test('the day turns at 02:00 New York time, not at midnight or 00:00 UTC', () => {
    // 2026-12-21 01:59:59 EST is still game day 2026-12-20: tomorrow is the
    // 21st, which plays 7.
    const before = checkSeededPin({ now: new Date('2026-12-21T06:59:59Z'), version: 8, versionFor });
    assert.equal(before.today, '2026-12-20');
    assert.equal(before.ok, false);
    // 02:00 EST: game day 2026-12-21, and tomorrow (the 22nd) plays 8.
    const after = checkSeededPin({ now: new Date('2026-12-21T07:00:00Z'), version: 8, versionFor });
    assert.equal(after.today, '2026-12-21');
    assert.equal(after.ok, true);
});

test('a version with no pin at all fails', () => {
    const verdict = checkSeededPin({ now: noon('2026-12-22'), version: 9, versionFor });
    assert.equal(verdict.ok, false);
    assert.match(verdict.message, /move generator 9's pin/);
});

test("pmd-contracts' real table: a released day keeps the generator it was served on", () => {
    // 2026-12-17 to 2026-12-20 were released on 19 (doc 87 §4.3).
    assert.equal(checkSeededPin({ now: noon('2026-12-18'), version: 19 }).ok, true);
    // 21 can never play a day before 2026-12-21, so a 21 build on the 18th
    // fails whatever the newest row's date becomes.
    assert.equal(checkSeededPin({ now: noon('2026-12-18'), version: 21 }).ok, false);
});

test('--now fixes the clock and anything else is refused', () => {
    assert.deepEqual(parseArgs([]), {});
    assert.equal(parseArgs(['--now', '2026-12-21T12:00:00Z']).now?.toISOString(), '2026-12-21T12:00:00.000Z');
    assert.throws(() => parseArgs(['--now', 'yesterday']), /not an instant/);
    assert.throws(() => parseArgs(['--later']), /Usage/);
});

test('the production build runs the guard after ng build, and the e2e build does not', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
        scripts: Record<string, string>;
    };
    assert.match(pkg.scripts['build'], /\bng build && .*scripts\/check-seeded-pin\.ts(?: && |$)/);
    assert.doesNotMatch(pkg.scripts['e2e:build'], /check-seeded-pin/);
    assert.match(pkg.scripts['test'], /\btest:seeded-pin\b/);
});
