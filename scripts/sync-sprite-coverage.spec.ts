import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MISSING_SPRITE_DEX_NOS } from '../src/app/shared/config/sprite-coverage.ts';
import { COVERAGE_FILE, MAX_SPRITE_ID, parseArgs, renderCoverageFile, run, type SyncDeps } from './sync-sprite-coverage.ts';

/** A tree that serves every sprite manifest but the given dex numbers. */
function fakeTree(missing: ReadonlySet<number>) {
    const writes: { path: string; text: string }[] = [];
    const lines: string[] = [];
    const heads: string[] = [];
    const deps: SyncDeps = {
        base: 'http://tree.test',
        fetch: url => {
            heads.push(url);
            const id = Number(/sprites\/(\d{4})\/manifest\.json$/.exec(url)?.[1]);
            return Promise.resolve(missing.has(id) ? { ok: false, status: 404 } : { ok: true, status: 200 });
        },
        write: (path, text) => writes.push({ path, text }),
        log: line => lines.push(line),
        sleep: () => Promise.resolve(),
        today: () => '2026-11-25',
    };
    return { deps, writes, lines, heads };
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
