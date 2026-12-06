/**
 * The boot JS guard (scripts/boot-js.mjs, audit PMD-04) against small fake
 * esbuild metafiles and ngsw.json manifests, plus the wiring that makes the
 * deploy's build run it. Run with node --test scripts/boot-js.test.mjs
 * (also `test:boot-js`, part of `pnpm run test`).
 */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';

import {
    BOOT_JS_BUDGET,
    LAZY_SCRIPTS_GROUP,
    RATCHET_SLACK_BYTES,
    SHELL_GROUP,
    bootClosure,
    checkBudget,
    largestChunks,
    main,
    prefetchBootClosure,
} from './boot-js.mjs';
import { chainedScripts } from './run-scripts.mjs';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));

const stat = path => ({ kind: 'import-statement', path });
const dyn = path => ({ kind: 'dynamic-import', path });

/**
 * The shape of today's build: main statically imports a shared chunk and
 * dynamically imports app.config and app.component, which share a vendor
 * chunk. Further down, a lazy route and a 3D view are dynamic imports that
 * are NOT on the boot path, and the 3D view's static vendor is not either.
 */
function fakeMetafile() {
    return {
        outputs: {
            'main-AAAA.js': {
                bytes: 500,
                entryPoint: 'src/main.ts',
                imports: [stat('chunk-SHARED.js'), dyn('chunk-CONFIG.js'), dyn('chunk-APP.js')],
                inputs: { 'src/main.ts': { bytesInOutput: 500 } },
            },
            'chunk-SHARED.js': {
                bytes: 1_000,
                imports: [],
                inputs: { 'node_modules/zod/index.js': { bytesInOutput: 1_000 } },
            },
            'chunk-CONFIG.js': {
                bytes: 2_000,
                entryPoint: 'src/app/app.config.ts',
                imports: [stat('chunk-VENDOR.js'), dyn('chunk-WIKI.js')],
                inputs: {},
            },
            'chunk-APP.js': {
                bytes: 3_000,
                entryPoint: 'src/app/app.component.ts',
                imports: [stat('chunk-VENDOR.js'), stat('chunk-SHARED.js'), dyn('chunk-3D.js')],
                inputs: {},
            },
            'chunk-VENDOR.js': {
                bytes: 40_000,
                imports: [],
                inputs: {
                    '../../node_modules/.pnpm/phaser/node_modules/phaser/dist/phaser.esm.js': {
                        bytesInOutput: 30_000,
                    },
                    'src/app/shared/lib/pokemon-data/pmd-generations.ts': { bytesInOutput: 9_000 },
                    'src/tiny.ts': { bytesInOutput: 1 },
                    'src/tinier.ts': { bytesInOutput: 0 },
                },
            },
            'chunk-WIKI.js': {
                bytes: 5_000,
                entryPoint: 'src/app/features/wiki/wiki.component.ts',
                imports: [stat('chunk-SHARED.js')],
                inputs: {},
            },
            'chunk-3D.js': { bytes: 7_000, imports: [stat('chunk-THREE.js')], inputs: {} },
            'chunk-THREE.js': { bytes: 50_000, imports: [], inputs: {} },
            'styles-XX.css': {
                bytes: 9_999,
                entryPoint: 'src/styles.scss',
                imports: [],
                inputs: {},
            },
        },
    };
}

const BOOT = [
    'chunk-APP.js',
    'chunk-CONFIG.js',
    'chunk-SHARED.js',
    'chunk-VENDOR.js',
    'main-AAAA.js',
];

function fakeManifest() {
    return {
        configVersion: 1,
        assetGroups: [
            {
                name: SHELL_GROUP,
                installMode: 'prefetch',
                updateMode: 'prefetch',
                urls: ['/index.html', '/styles-XX.css'],
                patterns: [],
            },
            {
                name: LAZY_SCRIPTS_GROUP,
                installMode: 'lazy',
                updateMode: 'prefetch',
                urls: [
                    '/chunk-3D.js',
                    '/chunk-APP.js',
                    '/chunk-CONFIG.js',
                    '/chunk-SHARED.js',
                    '/chunk-THREE.js',
                    '/chunk-VENDOR.js',
                    '/chunk-WIKI.js',
                    '/main-AAAA.js',
                ],
                patterns: [],
            },
            {
                name: 'local-assets',
                installMode: 'lazy',
                updateMode: 'prefetch',
                urls: ['/maps/a.json'],
                patterns: [],
            },
        ],
        hashTable: { '/index.html': 'x' },
    };
}

function sink() {
    let text = '';
    const stream = new Writable({
        write(chunk, _encoding, done) {
            text += chunk.toString('utf8');
            done();
        },
    });
    return { stream, text: () => text };
}

/** A dist directory holding `stats.json`, the closure's files and (optionally) ngsw.json. */
function fakeDist({ metafile = fakeMetafile(), manifest = fakeManifest() } = {}) {
    const dist = mkdtempSync(join(tmpdir(), 'boot-js-'));
    mkdirSync(join(dist, 'browser'));
    writeFileSync(join(dist, 'stats.json'), JSON.stringify(metafile));
    for (const [file, output] of Object.entries(metafile.outputs))
        writeFileSync(join(dist, 'browser', file), 'x'.repeat(output.bytes));
    if (manifest) writeFileSync(join(dist, 'browser', 'ngsw.json'), JSON.stringify(manifest));
    return dist;
}

test('the boot closure is main, its static imports, the chunks main.ts awaits, and THEIR static imports', () => {
    const closure = bootClosure(fakeMetafile());
    assert.equal(closure.entry, 'main-AAAA.js');
    assert.deepEqual(closure.initialFiles, ['chunk-SHARED.js', 'main-AAAA.js']);
    assert.equal(closure.initialBytes, 1_500);
    assert.deepEqual(closure.files, BOOT);
    // A shared chunk is counted once, however many boot files import it.
    assert.equal(closure.bytes, 500 + 1_000 + 2_000 + 3_000 + 40_000);
    // The lazy route, the 3D view and the 3D view's vendor are off the path;
    // stylesheets are not JavaScript.
    for (const lazy of ['chunk-WIKI.js', 'chunk-3D.js', 'chunk-THREE.js', 'styles-XX.css'])
        assert.ok(!closure.files.includes(lazy));
    assert.equal(closure.allJsFiles, 8);
    assert.equal(closure.allJsBytes, 108_500);
});

test('a dynamic import the builder hoisted into a shared initial chunk still counts as one main.ts awaits', () => {
    const metafile = fakeMetafile();
    metafile.outputs['main-AAAA.js'].imports = [stat('chunk-SHARED.js')];
    metafile.outputs['chunk-SHARED.js'].imports = [dyn('chunk-CONFIG.js'), dyn('chunk-APP.js')];
    assert.deepEqual(bootClosure(metafile).files, BOOT);
});

test('a metafile without exactly one src/main.ts output, or with a dangling import, is an error rather than a pass', () => {
    const none = fakeMetafile();
    delete none.outputs['main-AAAA.js'].entryPoint;
    assert.throws(() => bootClosure(none), /exactly one output built from src\/main\.ts, found 0/);
    const dangling = fakeMetafile();
    dangling.outputs['chunk-APP.js'].imports.push(stat('chunk-GONE.js'));
    assert.throws(() => bootClosure(dangling), /chunk-GONE\.js/);
});

test('the cap fails above it, passes at it, and asks to be lowered a whole slack under it', () => {
    const budget = { maxBytes: 10_000 };
    assert.deepEqual(checkBudget(10_001, budget, 1_000), { ok: false, lower: false });
    assert.deepEqual(checkBudget(10_000, budget, 1_000), { ok: true, lower: false });
    assert.deepEqual(checkBudget(9_000, budget, 1_000), { ok: true, lower: false });
    assert.deepEqual(checkBudget(8_999, budget, 1_000), { ok: true, lower: true });
});

test('the committed cap passes the measured closure by less than the ratchet slack, on a half-MiB step', () => {
    const halfMib = 512 * 1024;
    const { maxBytes, measured } = BOOT_JS_BUDGET;
    assert.equal(maxBytes % halfMib, 0);
    assert.ok(measured.bytes <= maxBytes, 'the cap must pass the build it was measured on');
    // Within the slack, so the build it was measured on does not already ask
    // for a lower cap.
    assert.equal(checkBudget(measured.bytes).lower, false);
    assert.ok(
        maxBytes - measured.bytes < RATCHET_SLACK_BYTES,
        'more headroom lets a regression through unseen',
    );
});

test('a failure names the largest boot chunks and their largest inputs, without the path noise', () => {
    const metafile = fakeMetafile();
    const [first, second] = largestChunks(metafile, bootClosure(metafile).files, 2);
    assert.equal(first.file, 'chunk-VENDOR.js');
    assert.deepEqual(first.inputs, [
        { path: 'phaser/dist/phaser.esm.js', bytes: 30_000 },
        { path: 'src/app/shared/lib/pokemon-data/pmd-generations.ts', bytes: 9_000 },
        { path: 'src/tiny.ts', bytes: 1 },
    ]);
    assert.equal(second.file, 'chunk-APP.js');
});

test('the worker manifest prefetches the boot closure and leaves every other script lazy', () => {
    const before = fakeManifest();
    const after = prefetchBootClosure(before, BOOT);
    const group = name => after.assetGroups.find(g => g.name === name);
    assert.deepEqual(group(SHELL_GROUP).urls, [
        '/index.html',
        '/styles-XX.css',
        '/chunk-APP.js',
        '/chunk-CONFIG.js',
        '/chunk-SHARED.js',
        '/chunk-VENDOR.js',
        '/main-AAAA.js',
    ]);
    assert.equal(group(SHELL_GROUP).installMode, 'prefetch');
    assert.deepEqual(group(LAZY_SCRIPTS_GROUP).urls, [
        '/chunk-3D.js',
        '/chunk-THREE.js',
        '/chunk-WIKI.js',
    ]);
    assert.equal(group(LAZY_SCRIPTS_GROUP).installMode, 'lazy');
    // Nothing else moves, and the input is not mutated.
    assert.deepEqual(group('local-assets'), before.assetGroups[2]);
    assert.deepEqual(after.hashTable, before.hashTable);
    assert.equal(before.assetGroups[1].urls.length, 8);
    // Running twice changes nothing more.
    assert.deepEqual(prefetchBootClosure(after, BOOT), after);
});

test('a manifest without the lazy scripts group, or missing a boot file, is refused', () => {
    const noScripts = fakeManifest();
    noScripts.assetGroups.splice(1, 1);
    assert.throws(() => prefetchBootClosure(noScripts, BOOT), /no lazy "scripts" group/);
    const prefetchedScripts = fakeManifest();
    prefetchedScripts.assetGroups[1].installMode = 'prefetch';
    assert.throws(() => prefetchBootClosure(prefetchedScripts, BOOT), /no lazy "scripts" group/);
    const noShell = fakeManifest();
    noShell.assetGroups.shift();
    assert.throws(() => prefetchBootClosure(noShell, BOOT), /no prefetched "shell" group/);
    assert.throws(
        () => prefetchBootClosure(fakeManifest(), [...BOOT, 'chunk-NEW.js']),
        /1 boot file\(s\): \/chunk-NEW\.js/,
    );
});

test('the CLI passes a build within the cap and rewrites its ngsw.json', () => {
    const dist = fakeDist();
    try {
        const out = sink();
        const err = sink();
        assert.equal(main(['--dist', dist], { out: out.stream, err: err.stream, env: {} }), 0);
        assert.equal(err.text(), '');
        assert.match(out.text(), /Boot closure: 5 files, 45 KB raw, \d+ KB gzip/);
        assert.match(out.text(), /under its cap: lower BOOT_JS_BUDGET\.maxBytes/);
        assert.match(out.text(), /ngsw\.json: 5 boot scripts prefetched, 3 left lazy/);
        const written = JSON.parse(readFileSync(join(dist, 'browser', 'ngsw.json'), 'utf8'));
        assert.deepEqual(written, prefetchBootClosure(fakeManifest(), BOOT));
    } finally {
        rmSync(dist, { recursive: true, force: true });
    }
});

test('the CLI fails a build over the cap, names what is in it, and leaves ngsw.json alone', () => {
    const metafile = fakeMetafile();
    metafile.outputs['chunk-VENDOR.js'].bytes = BOOT_JS_BUDGET.maxBytes;
    const dist = fakeDist({ metafile });
    try {
        const out = sink();
        const err = sink();
        const summary = join(dist, 'summary.md');
        assert.equal(
            main(['--dist', dist], {
                out: out.stream,
                err: err.stream,
                env: { GITHUB_STEP_SUMMARY: summary },
            }),
            1,
        );
        assert.match(err.text(), /The boot path is 6 KB over its cap/);
        assert.match(err.text(), /chunk-VENDOR\.js .*phaser\/dist\/phaser\.esm\.js/);
        assert.match(readFileSync(summary, 'utf8'), /\*\*over\*\*/);
        assert.deepEqual(
            JSON.parse(readFileSync(join(dist, 'browser', 'ngsw.json'), 'utf8')),
            fakeManifest(),
        );
    } finally {
        rmSync(dist, { recursive: true, force: true });
    }
});

test('the CLI skips the worker step for a build without one, and refuses a dist without stats.json', () => {
    const dist = fakeDist({ manifest: null });
    try {
        const out = sink();
        assert.equal(main(['--dist', dist], { out: out.stream, err: sink().stream, env: {} }), 0);
        assert.match(out.text(), /No ngsw\.json/);
        rmSync(join(dist, 'stats.json'));
        const err = sink();
        assert.equal(main(['--dist', dist], { out: sink().stream, err: err.stream, env: {} }), 1);
        assert.match(err.text(), /No .*stats\.json.*pnpm run build/);
        assert.equal(
            main(['--configuration', 'development'], {
                out: sink().stream,
                err: sink().stream,
                env: {},
            }),
            2,
        );
    } finally {
        rmSync(dist, { recursive: true, force: true });
    }
});

test('the deploy build writes stats.json and runs the guard after ng build', () => {
    const pkg = JSON.parse(readFileSync(join(APP_ROOT, 'package.json'), 'utf8'));
    assert.match(pkg.scripts.build, /\bng build && node scripts\/boot-js\.mjs(?: && |$)/);
    assert.ok(chainedScripts(pkg.scripts['test:full']).includes('test:boot-js'));
    const angular = JSON.parse(readFileSync(join(APP_ROOT, 'angular.json'), 'utf8'));
    const build = angular.projects['pmd-online'].architect.build;
    assert.equal(build.defaultConfiguration, 'production');
    assert.equal(build.configurations.production.statsJson, true);
    // The production output the guard reads by default.
    assert.equal(build.options.outputPath, 'dist/apps/pmd-online');
});

test('ngsw-config.json lists every script in the lazy group and none in the shell', () => {
    const config = JSON.parse(readFileSync(join(APP_ROOT, 'ngsw-config.json'), 'utf8'));
    const shell = config.assetGroups.find(group => group.name === SHELL_GROUP);
    const scripts = config.assetGroups.find(group => group.name === LAZY_SCRIPTS_GROUP);
    assert.equal(shell.installMode, 'prefetch');
    assert.ok(!shell.resources.files.some(file => file.endsWith('.js')));
    assert.equal(scripts.installMode, 'lazy');
    assert.deepEqual(scripts.resources.files, ['/*.js']);
});
