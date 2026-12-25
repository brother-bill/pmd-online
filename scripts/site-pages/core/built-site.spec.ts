import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { shared, type BuiltSite } from './built-site.ts';

const root = mkdtempSync(join(tmpdir(), 'built-site-spec-'));
after(() => rmSync(root, { recursive: true, force: true }));

const site = { outDir: '/x', result: { problems: ['one'] } } as unknown as BuiltSite;

test('the first to ask builds, and everyone else gets that build, its problems included', async () => {
    let builds = 0;
    const make = async () => {
        builds += 1;
        await new Promise(done => setTimeout(done, 50));
        return site;
    };
    const all = await Promise.all([1, 2, 3].map(() => shared(join(root, 'once'), make)));
    assert.equal(builds, 1);
    for (const got of all) assert.deepEqual(got, site);
});

test('a build that throws fails every spec that waited for it', async () => {
    const make = () => Promise.reject(new Error('no pages'));
    const all = await Promise.allSettled([1, 2].map(() => shared(join(root, 'throws'), make)));
    for (const got of all) {
        assert.equal(got.status, 'rejected');
        assert.match(String((got as PromiseRejectedResult).reason), /did not build: .*no pages/);
    }
});

test('a builder that died is an error at once, not a ten-minute wait', async () => {
    const dir = join(root, 'died');
    mkdirSync(dir);
    // Above the highest process number Linux gives out.
    writeFileSync(join(dir, 'builder'), '4194999');
    await assert.rejects(shared(dir, () => Promise.resolve(site)), /ended without a result/);
});
