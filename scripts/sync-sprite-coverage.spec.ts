import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MISSING_SPRITE_DEX_NOS } from '../src/app/shared/config/sprite-coverage.ts';
import { COVERAGE_FILE, MAX_SPRITE_ID, parseArgs, renderCoverageFile, run, type SyncDeps } from './sync-sprite-coverage.ts';

/**
 * A tree that serves every sprite manifest but the given dex numbers, on a
 * fake clock (`sleep` moves it). `before` scripts statuses an id answers
 * first, before its real answer.
 */
function fakeTree(missing: ReadonlySet<number>, before: ReadonlyMap<number, readonly number[]> = new Map()) {
    const writes: { path: string; text: string }[] = [];
    const lines: string[] = [];
    const heads: string[] = [];
    const asked = new Map<number, number>();
    let clock = 0;
    const deps: SyncDeps = {
        base: 'http://tree.test',
        fetch: url => {
            heads.push(url);
            const id = Number(/sprites\/(\d{4})\/manifest\.json$/.exec(url)?.[1]);
            const n = asked.get(id) ?? 0;
            asked.set(id, n + 1);
            const scripted = before.get(id)?.[n];
            const status = scripted ?? (missing.has(id) ? 404 : 200);
            return Promise.resolve({ ok: status === 200, status, headers: { get: () => null } });
        },
        write: (path, text) => writes.push({ path, text }),
        log: line => lines.push(line),
        sleep: ms => {
            clock += ms;
            return Promise.resolve();
        },
        now: () => clock,
        today: () => '2026-11-25',
    };
    return { deps, writes, lines, heads, clock: () => clock };
}

test('--dry-run prints the missing set and writes nothing', async () => {
    const tree = fakeTree(new Set([3, 25, 1025]));
    const missing = await run(['--dry-run'], tree.deps);
    assert.deepEqual(missing, [3, 25, 1025]);
    assert.equal(tree.writes.length, 0);
    assert.equal(tree.lines[0], '1022/1025 sprites present; 3 missing:');
    assert.equal(tree.lines[1], '3, 25, 1025');
    assert.match(tree.lines[2], /--dry-run: .*sprite-coverage\.ts left as it is\./);
    // Every dex number asked for once; a 404 is asked again before it counts.
    assert.equal(new Set(tree.heads).size, MAX_SPRITE_ID);
    assert.equal(tree.heads[0], 'http://tree.test/sprites/0001/manifest.json');
});

test('without the flag it rewrites sprite-coverage.ts with the fresh set', async () => {
    const tree = fakeTree(new Set([7]));
    await run([], tree.deps);
    assert.equal(tree.writes.length, 1);
    assert.equal(tree.writes[0].path, COVERAGE_FILE);
    assert.equal(tree.writes[0].text, renderCoverageFile([7], '2026-11-25'));
    assert.match(tree.writes[0].text, /2026-11-25 HEAD audit \(1024 of 1025 present\)/);
});

test('a full tree prints no list', async () => {
    const tree = fakeTree(new Set());
    await run(['--dry-run'], tree.deps);
    assert.deepEqual(tree.lines.slice(0, 1), ['1025/1025 sprites present; 0 missing.']);
    assert.equal(tree.lines.length, 2);
});

test('a 429 is waited out and never counted as missing', async () => {
    // Dex 25 is rate-limited twice before the tree answers; dex 7 is really gone.
    const tree = fakeTree(new Set([7]), new Map([[25, [429, 429]]]));
    const missing = await run([], tree.deps);
    assert.deepEqual(missing, [7]);
    assert.equal(tree.writes.length, 1);
    assert.equal(tree.writes[0].text, renderCoverageFile([7], '2026-11-25'));
    // It waited out two 10 s blocks, not the old 0.5 + 1 s.
    assert.ok(tree.clock() >= 20_000);
    assert.equal(tree.heads.filter(url => url.endsWith('/0025/manifest.json')).length, 3);
    assert.match(tree.lines[0], /CDN rate limit \(429 on http:\/\/tree\.test\/sprites\/0025\/manifest\.json\): pausing 10 s/);
});

test('a sweep that stays rate-limited writes nothing and names what it could not check', async () => {
    const tree = fakeTree(new Set([7]), new Map([[25, Array.from({ length: 50 }, () => 429)]]));
    await assert.rejects(run([], tree.deps), /1 sprite manifest\(s\) could not be checked, so sprite-coverage\.ts was left as it is:\n {2}- 0025: not checked: rate-limited \(429\), not a miss/);
    assert.equal(tree.writes.length, 0);
});

test('a sweep with no answer for an id writes nothing either', async () => {
    const tree = fakeTree(new Set(), new Map([[400, [503, 503, 503]]]));
    await assert.rejects(run([], tree.deps), /0400: not checked: 503 on every try/);
    assert.equal(tree.writes.length, 0);
});

test('a 404 that does not repeat is not missing', async () => {
    const tree = fakeTree(new Set(), new Map([[151, [404]]]));
    assert.deepEqual(await run(['--dry-run'], tree.deps), []);
});

test('only --dry-run is accepted', () => {
    assert.deepEqual(parseArgs([]), { dryRun: false });
    assert.deepEqual(parseArgs(['--dry-run']), { dryRun: true });
    assert.throws(() => parseArgs(['--write']), /Unknown argument: --write/);
});

test('the committed sprite-coverage.ts is what the generator writes for its own set', () => {
    const committed = readFileSync(COVERAGE_FILE, 'utf8');
    const date = /as of the\n \* (\d{4}-\d{2}-\d{2}) HEAD audit/.exec(committed)?.[1];
    assert.ok(date, 'the committed file names its audit date');
    assert.equal(renderCoverageFile([...MISSING_SPRITE_DEX_NOS].sort((a, b) => a - b), date), committed);
});
