import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { packageDir } from './package-dir.ts';

/**
 * A lib mounted anywhere (here: a temporary directory symlinked into a
 * consumer's node_modules, as pnpm does for a workspace package or a
 * submodule) is found through the consumer's package resolution, never a
 * path relative to this checkout.
 */
function fixture(t: { after(fn: () => void): void }) {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'package-dir-')));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const put = (path: string, value: unknown) => {
        const file = join(root, path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
        return file;
    };
    const from = pathToFileURL(put('consumer/scripts/probe.ts', '')).href;
    const mount = (lib: string, pkg: Record<string, unknown>, withSrc = true) => {
        put(`elsewhere/${lib}/package.json`, pkg);
        if (withSrc) put(`elsewhere/${lib}/src/index.ts`, '');
        const link = join(root, 'consumer/node_modules', String(pkg['name']));
        mkdirSync(dirname(link), { recursive: true });
        symlinkSync(join(root, 'elsewhere', lib), link, 'dir');
        return join(root, 'elsewhere', lib);
    };
    return { root, from, mount, put };
}

test('a package that does not export package.json is found by its node_modules mount', t => {
    const f = fixture(t);
    const real = f.mount('pmd-shared/contracts', {
        name: '@singularity/pmd-contracts',
        exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
    });
    assert.equal(packageDir('@singularity/pmd-contracts', f.from, { source: true }), real);
});

test('a package that exports package.json resolves through it', t => {
    const f = fixture(t);
    const real = f.mount('capture', {
        name: '@singularity/pmd-capture',
        exports: { '.': './dist/index.js', './package.json': './package.json' },
    });
    assert.equal(packageDir('@singularity/pmd-capture', f.from), real);
});

test('a directory under the right path but with another name is not the package', t => {
    const f = fixture(t);
    f.put('consumer/node_modules/@singularity/pmd-contracts/package.json', {
        name: '@someone/else',
        exports: { '.': './dist/index.js' },
    });
    assert.throws(() => packageDir('@singularity/pmd-contracts', f.from), /is not installed/);
});

test('a missing package names itself and the fix', t => {
    const f = fixture(t);
    assert.throws(() => packageDir('@singularity/pmd-contracts', f.from), /@singularity\/pmd-contracts is not installed.*pnpm install/);
});

test('source: true refuses a build-only install', t => {
    const f = fixture(t);
    f.mount('built', { name: '@singularity/pmd-contracts', exports: { '.': './dist/index.js' } }, false);
    assert.throws(
        () => packageDir('@singularity/pmd-contracts', f.from, { source: true }),
        /has no src\/ to generate into/,
    );
});

test('this app resolves the PMD libs it generates into and captures with', () => {
    const contracts = packageDir('@singularity/pmd-contracts', import.meta.url, { source: true });
    const pkg = JSON.parse(readFileSync(join(contracts, 'package.json'), 'utf8')) as { name: string };
    assert.equal(pkg.name, '@singularity/pmd-contracts');
    assert.ok(packageDir('@singularity/pmd-capture', import.meta.url));
});

test('no generator, validator, capture or probe script reaches a PMD lib by path', () => {
    const scripts = fileURLToPath(new URL('.', import.meta.url));
    const files = readdirSync(scripts).filter(
        name =>
            /^(?:generate-market-items|generate-evolution-edges|validate-dungeon-registry)\.ts$/.test(name) ||
            /^(?:capture|probe)-.*\.cjs$/.test(name),
    );
    assert.ok(files.length > 20, files.join(', '));
    const offenders = files.filter(name => /libs\/pmd-(?:contracts|capture)/.test(readFileSync(join(scripts, name), 'utf8')));
    assert.deepEqual(offenders, [], 'resolve @singularity/pmd-contracts or @singularity/pmd-capture as a package instead');
});
