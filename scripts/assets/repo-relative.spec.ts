import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { repoRelativeStamp } from './repo-relative.ts';

test('the stamp root and paths under it become relative; nothing else changes', () => {
    const stamp = {
        generated_at: '2026-07-16T07:36:27+00:00',
        root: '/home/someone/pokemon-assets/',
        report: '/home/someone/pokemon-assets/pipeline/reports/x.json',
        repos: { SpriteCollab: { remote: 'git@github.com:PMDCollab/SpriteCollab.git', dirty: false, n: 3 } },
    };
    assert.deepEqual(repoRelativeStamp(stamp), {
        generated_at: '2026-07-16T07:36:27+00:00',
        root: '.',
        report: 'pipeline/reports/x.json',
        repos: { SpriteCollab: { remote: 'git@github.com:PMDCollab/SpriteCollab.git', dirty: false, n: 3 } },
    });
});

test('an absolute path outside the root fails the capture instead of shipping', () => {
    for (const path of ['/tmp/elsewhere', 'C:\\Users\\someone\\x', '~/x']) {
        assert.throws(() => repoRelativeStamp({ root: '/home/someone/pokemon-assets', repos: { A: { path } } }),
            /Absolute path outside the stamp root at \$\.repos\.A\.path/);
    }
    // URLs and scp-style remotes are not filesystem paths.
    assert.doesNotThrow(() => repoRelativeStamp({ remote: 'https://github.com/x/y.git', ssh: 'git@github.com:x/y.git' }));
});
