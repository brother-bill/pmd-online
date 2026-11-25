import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, cpSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import process from 'node:process';
import { createRequire } from 'node:module';

const APP = fileURLToPath(new URL('../', import.meta.url));
const ROOT = resolve(APP, '../..');
const require = createRequire(import.meta.url);
const ts = require('typescript');
const read = path => JSON.parse(readFileSync(resolve(APP, path), 'utf8'));
function options(path) {
    const file = resolve(APP, path);
    const parsed = ts.readConfigFile(file, ts.sys.readFile);
    assert.equal(parsed.error, undefined);
    return ts.parseJsonConfigFileContent(parsed.config, ts.sys, dirname(file)).options;
}

/**
 * pmd-online calls api-time through pmd-contracts' and auth-contract's route
 * definitions, never `@singularity/contracts` or its generated client (epic
 * 74), so no project may resolve it: no alias by that name and none pointing
 * into `libs/contracts`. An alias left behind would let an import of it type
 * check again, and `.../generated/...` is what made a build need the SDK.
 */
function assertNoContractsAlias(opts, label) {
    const contracts = join(ROOT, 'libs/contracts');
    for (const [name, targets] of Object.entries(opts.paths ?? {})) {
        assert.doesNotMatch(name, /^@singularity\/contracts(?:\/|$)/, `${label}: ${name}`);
        for (const target of targets) {
            const absolute = resolve(opts.baseUrl ?? APP, target);
            assert.ok(absolute !== contracts && !absolute.startsWith(`${contracts}/`), `${label}: ${name} -> ${target}`);
        }
    }
}

for (const config of ['tsconfig.json', 'tsconfig.app.json', 'tsconfig.spec.json', 'tsconfig.editor.json', 'e2e/tsconfig.json', 'scripts/tsconfig.json']) {
    test(`${config} has no @singularity/contracts alias`, () => {
        assertNoContractsAlias(options(config), config);
    });
}

test('the package does not depend on @singularity/contracts, and the script resolver maps none of it', () => {
    const manifest = read('package.json');
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
        for (const name of Object.keys(manifest[field] ?? {})) {
            assert.doesNotMatch(name, /^@singularity\/contracts(?:\/|$)/, `${field}: ${name}`);
        }
    }
    const resolver = readFileSync(resolve(APP, 'scripts/ts-extension-resolver.mjs'), 'utf8');
    assert.doesNotMatch(resolver, /['"]@singularity\/contracts(?:\/[^'"]*)?['"]/);
    assert.doesNotMatch(resolver, /libs\/contracts\//);
});

for (const config of ['tsconfig.app.json', 'tsconfig.spec.json', 'tsconfig.editor.json', 'e2e/tsconfig.json']) {
    test(`${config} preserves source contract and Angular library aliases`, () => {
        const opts = options(config);
        for (const [name, target] of [
            ['@singularity/pmd-contracts', 'libs/pmd-shared/pmd-contracts/src/index.ts'],
            ['@singularity/auth-contract', 'libs/kit/auth-contract/src/index.ts'],
            ['@singularity/ngx-ui', 'libs/kit/ngx-ui/src/index.ts'],
        ]) {
            assert.equal(resolve(opts.baseUrl, opts.paths[name][0]), join(ROOT, target));
        }
        // Capture is built as ES2022, not imported into the consumer's ES2020 lib.
        assert.equal(opts.paths['@singularity/pmd-capture'], undefined);
        assert.equal(opts.paths['@singularity/pmd-capture/automation'], undefined);
        if (config.startsWith('e2e/')) {
            assert.equal(resolve(opts.baseUrl, opts.paths['@pmd-app/*'][0]), join(APP, 'src/app/*'));
            assert.equal(opts.module, ts.ModuleKind.ESNext);
            assert.equal(opts.moduleResolution, ts.ModuleResolutionKind.Bundler);
        }
    });
}

test('standalone scripts preserve their compiler settings and exact Node source exports', () => {
    const config = read('scripts/tsconfig.json').compilerOptions;
    assert.equal(config.target, 'es2023');
    assert.deepEqual(config.lib, ['es2023', 'dom', 'dom.iterable']);
    assert.equal(config.module, 'esnext');
    assert.equal(config.strict, true);
    assert.equal(config.noEmit, true);
    assert.equal(config.experimentalDecorators, true);
    const opts = options('scripts/tsconfig.json');
    assert.equal(resolve(opts.baseUrl, opts.paths['@singularity/pmd-contracts'][0]), join(ROOT, 'libs/pmd-shared/pmd-contracts/src/index.ts'));
    assert.equal(resolve(opts.baseUrl, opts.paths['@singularity/auth-contract'][0]), join(ROOT, 'libs/kit/auth-contract/src/index.ts'));
    assert.equal(opts.paths['@singularity/pmd-capture/automation'], undefined);
});

function fixture(t) {
    const root = mkdtempSync(join(tmpdir(), 'pmd-source-resolution-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const put = (path, value) => {
        const file = join(root, path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
        return file;
    };
    const hook = join(root, 'apps/pmd-online/scripts/ts-extension-resolver.mjs');
    mkdirSync(dirname(hook), { recursive: true });
    cpSync(join(APP, 'scripts/ts-extension-resolver.mjs'), hook);
    put('apps/pmd-online/package.json', { type: 'module' });
    put('apps/pmd-online/node_modules/@singularity/pmd-contracts/package.json', {
        type: 'module', exports: { '.': './dist/index.js', './unknown': './dist/unknown.js' },
    });
    put('apps/pmd-online/node_modules/@singularity/pmd-contracts/dist/index.js', "export const value = 'stale-compiled';");
    put('apps/pmd-online/node_modules/@singularity/pmd-contracts/dist/unknown.js', "export const value = 'ordinary-unknown';");
    const run = code => {
        const script = put('apps/pmd-online/scripts/probe.ts', code);
        return spawnSync(process.execPath, ['--experimental-strip-types', '--import', hook, script], { encoding: 'utf8' });
    };
    return { root, put, run };
}

test('real Node loads current shared source instead of an artificially stale package', t => {
    const f = fixture(t);
    f.put('libs/pmd-shared/pmd-contracts/src/index.ts', "export { value } from './value';");
    f.put('libs/pmd-shared/pmd-contracts/src/value.ts', "export const value = 'current-source';");
    const result = f.run("import { value } from '@singularity/pmd-contracts'; console.log(value);");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'current-source');
});

test('missing workspace source never falls back to stale package exports', t => {
    const f = fixture(t);
    const result = f.run("import { value } from '@singularity/pmd-contracts'; console.log(value);");
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /ERR_MODULE_NOT_FOUND/);
    assert.doesNotMatch(result.stdout, /stale-compiled/);
});

test('unknown subpaths retain ordinary package resolution', t => {
    const f = fixture(t);
    const result = f.run("import { value } from '@singularity/pmd-contracts/unknown'; console.log(value);");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'ordinary-unknown');
});

test('retained compiled capture rejects stale JavaScript with the genuine shared guard', t => {
    const f = fixture(t);
    // What the receipt wrapper needs from a checkout: pinned pnpm and Node, and a lockfile-resolved tsc.
    f.put('package.json', { name: 'fixture', packageManager: 'pnpm@11.5.1' });
    f.put('.nvmrc', '22.15.0\n');
    f.put('pnpm-lock.yaml', "lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    devDependencies:\n"
        + '      typescript:\n        specifier: ^5.9.3\n        version: 5.9.3\n');
    f.put('libs/pmd-shared/pmd-capture/package.json', { name: '@singularity/pmd-capture', scripts: { build: 'tsc -p tsconfig.json' }, exports: {
        '.': { types: './dist/index.d.ts', default: './dist/index.js' },
    } });
    f.put('libs/pmd-shared/pmd-capture/tsconfig.json', { compilerOptions: { outDir: './dist' }, include: ['src/**/*'] });
    f.put('libs/pmd-shared/pmd-capture/src/index.ts', 'export const value = 1;');
    f.put('apps/pmd-online/package.json', { devDependencies: { '@singularity/pmd-capture': 'workspace:*' } });
    f.put('apps/pmd-online/e2e/tsconfig.json', { compilerOptions: { paths: { '@pmd-app/*': ['../src/app/*'] } } });
    const emitted = { 'libs/pmd-shared/pmd-capture/dist/index.d.ts': 'export declare const value: number;', 'libs/pmd-shared/pmd-capture/dist/index.js': 'exports.value = 1;' };
    const build = () => {
        const result = spawnSync(process.execPath, [join(ROOT, 'scripts/library-build-receipt.mjs'), 'build', '--root', f.root,
            '--package', '@singularity/pmd-capture', '--', process.execPath, '-e',
            `for (const [file, text] of Object.entries(${JSON.stringify(emitted)})) require('node:fs').writeFileSync(file, text);`,
        ], { cwd: f.root, encoding: 'utf8' });
        assert.equal(result.status, 0, result.stderr);
        assert.match(readFileSync(join(f.root, 'libs/pmd-shared/pmd-capture/dist/.build-receipt.json'), 'utf8'), /"package": "@singularity\/pmd-capture"/);
    };
    const check = () => spawnSync(process.execPath, [join(ROOT, 'scripts/check-library-freshness.mjs'),
        '--root', f.root, '--consumer', 'apps/pmd-online', '--tsconfig', 'e2e/tsconfig.json'], { encoding: 'utf8' });
    mkdirSync(join(f.root, 'libs/pmd-shared/pmd-capture/dist'));
    build();
    // Different JavaScript AND older than its sources: an mtime guard and a receipt guard both reject it.
    const compiled = f.put('libs/pmd-shared/pmd-capture/dist/index.js', 'exports.value = 0;');
    utimesSync(compiled, 1000, 1000);
    const result = check();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /(?:stale|changed|missing|invalid) compiled output: libs\/pmd-shared\/pmd-capture\/dist\/index\.js/);
    assert.match(result.stderr, /--filter=@singularity\/pmd-capture(?:\s|$)/m);
    assert.doesNotMatch(result.stderr, /compiled output: .*index\.d\.ts/);
    build();
    const fresh = check();
    assert.equal(fresh.status, 0, fresh.stderr);
});

test('normal package entry points retain source/compiled freshness prerequisites', () => {
    const { scripts, devDependencies } = read('package.json');
    assert.equal(devDependencies['@singularity/pmd-capture'], 'workspace:*');
    for (const name of ['build', 'test', 'typecheck', 'test:coverage', 'test:watch', 'test:goldens:update']) assert.match(scripts[name], /^pnpm run check:libraries &&/);
    // The heap is the build's own (V8's default, a quarter of an 8 GB box, is too small); the guard still runs first.
    // ng build itself runs under scripts/e2e-build.mjs's exit watchdog (#3563).
    assert.match(scripts['e2e:build'], /^pnpm run check:libraries:e2e && (NODE_OPTIONS="[^"]*" )?node scripts\/e2e-build\.mjs$/);
    assert.match(scripts['test'], /pnpm run test:library-resolution/);
    for (const [name, command] of Object.entries(scripts)) {
        if (command.includes('--import ./scripts/ts-extension-resolver.mjs')) {
            assert.match(command, /^pnpm run check:libraries:scripts &&/, name);
        }
    }
    assert.deepEqual(JSON.parse(readFileSync(join(ROOT, 'turbo.json'), 'utf8')).tasks['@singularity/pmd-online#build'].dependsOn, ['^build']);
});
