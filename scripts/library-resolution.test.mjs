/**
 * pmd-online is its own install root (epic 74): its own pnpm-workspace.yaml
 * and lockfile, with the shared libraries mounted inside it as nested
 * submodules (libs/kit, libs/pmd-shared) and read from SOURCE. These tests
 * hold that shape in place, in both layouts (a checkout of its own, or
 * apps/pmd-online inside singularity), because nothing here may reach above
 * this directory:
 *
 *   - every tsconfig resolves each library to libs/<group>/<lib>/src under
 *     this root, with no `..` in the path, so the strings are the same in both
 *     layouts and no project resolves `@singularity/contracts`;
 *   - the e2e project reads pmd-capture from source, so nothing reads a
 *     library's dist (the `check:libraries*` freshness guards are gone);
 *   - the Node scripts' resolver loads current library source, never a stale
 *     compiled package;
 *   - package.json, pnpm-workspace.yaml and .gitmodules describe the root.
 *
 * Tests: node --test scripts/library-resolution.test.mjs
 * (`test:library-resolution`, part of `pnpm run test`).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import process from 'node:process';
import { createRequire } from 'node:module';

import { chainedScripts } from './run-scripts.mjs';

const APP = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const ts = require('typescript');
const text = path => readFileSync(resolve(APP, path), 'utf8');
const read = path => JSON.parse(text(path));
function options(path) {
    const file = resolve(APP, path);
    const parsed = ts.readConfigFile(file, ts.sys.readFile);
    assert.equal(parsed.error, undefined);
    return ts.parseJsonConfigFileContent(parsed.config, ts.sys, dirname(file)).options;
}

/** True when `absolute` is this directory or inside it. */
const insideApp = absolute => {
    const rel = relative(APP, absolute);
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};

const ALL_PROJECTS = ['tsconfig.json', 'tsconfig.app.json', 'tsconfig.spec.json', 'tsconfig.editor.json', 'e2e/tsconfig.json', 'scripts/tsconfig.json'];

/** The libraries every compiling project reads, and where their source is. */
const SOURCES = [
    ['@singularity/pmd-contracts', 'libs/pmd-shared/pmd-contracts/src/index.ts'],
    ['@singularity/auth-contract', 'libs/kit/auth-contract/src/index.ts'],
    ['@singularity/ngx-auth', 'libs/kit/ngx-auth/src/index.ts'],
    ['@singularity/ngx-ui', 'libs/kit/ngx-ui/src/index.ts'],
    ['@singularity/ngx-utils', 'libs/kit/ngx-utils/src/index.ts'],
];

/**
 * pmd-online calls api-time through pmd-contracts' and auth-contract's route
 * definitions, never `@singularity/contracts` or its generated client (epic
 * 74), so no project may resolve it: no alias by that name and none pointing
 * into a `libs/contracts`.
 */
for (const config of ALL_PROJECTS) {
    test(`${config} has no @singularity/contracts alias`, () => {
        const opts = options(config);
        for (const [name, targets] of Object.entries(opts.paths ?? {})) {
            assert.doesNotMatch(name, /^@singularity\/contracts(?:\/|$)/, `${config}: ${name}`);
            for (const target of targets) assert.doesNotMatch(target, /(?:^|\/)libs\/contracts(?:\/|$)/, `${config}: ${name} -> ${target}`);
        }
    });

    test(`${config} resolves every library under this root, by the same string in both layouts`, () => {
        const opts = options(config);
        assert.ok(opts.baseUrl && insideApp(opts.baseUrl), `${config}: baseUrl ${opts.baseUrl}`);
        assert.equal(resolve(opts.baseUrl), resolve(APP), `${config}: baseUrl is the app root`);
        for (const [name, targets] of Object.entries(opts.paths ?? {})) {
            for (const target of targets) {
                assert.doesNotMatch(target, /(?:^|\/)\.\.(?:\/|$)/, `${config}: ${name} -> ${target} climbs`);
                assert.ok(insideApp(resolve(opts.baseUrl, target)), `${config}: ${name} -> ${target}`);
            }
        }
    });
}

test('the package does not depend on @singularity/contracts, and the script resolver maps none of it', () => {
    const manifest = read('package.json');
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
        for (const name of Object.keys(manifest[field] ?? {})) {
            assert.doesNotMatch(name, /^@singularity\/contracts(?:\/|$)/, `${field}: ${name}`);
        }
    }
    const resolver = text('scripts/ts-extension-resolver.mjs');
    assert.doesNotMatch(resolver, /['"]@singularity\/contracts(?:\/[^'"]*)?['"]/);
    assert.doesNotMatch(resolver, /libs\/contracts\//);
});

for (const config of ['tsconfig.app.json', 'tsconfig.spec.json', 'tsconfig.editor.json', 'e2e/tsconfig.json', 'scripts/tsconfig.json']) {
    test(`${config} reads the shared libraries from their nested source`, () => {
        const opts = options(config);
        const wanted = config === 'scripts/tsconfig.json' ? SOURCES.slice(0, 2) : SOURCES;
        for (const [name, target] of wanted) {
            assert.equal(resolve(opts.baseUrl, opts.paths[name][0]), join(APP, target), `${config}: ${name}`);
        }
    });
}

test('the e2e project reads pmd-capture from source, so nothing reads a library dist', () => {
    const opts = options('e2e/tsconfig.json');
    assert.equal(resolve(opts.baseUrl, opts.paths['@singularity/pmd-capture'][0]), join(APP, 'libs/pmd-shared/pmd-capture/src/index.ts'));
    assert.equal(
        resolve(opts.baseUrl, opts.paths['@singularity/pmd-capture/automation'][0]),
        join(APP, 'libs/pmd-shared/pmd-capture/src/automation/index.ts'),
    );
    assert.equal(resolve(opts.baseUrl, opts.paths['@pmd-app/*'][0]), join(APP, 'src/app/*'));
    // pmd-capture's source is ES2022 (`new Error(message, { cause })`).
    assert.ok(opts.lib.some(lib => /es2022/i.test(lib)), `e2e lib: ${opts.lib}`);
    assert.equal(opts.module, ts.ModuleKind.ESNext);
    assert.equal(opts.moduleResolution, ts.ModuleResolutionKind.Bundler);
    // The app and spec projects never compile capture.
    for (const config of ['tsconfig.app.json', 'tsconfig.spec.json']) {
        assert.equal(options(config).paths['@singularity/pmd-capture/automation'], undefined, config);
    }
});

test('standalone scripts preserve their compiler settings', () => {
    const config = read('scripts/tsconfig.json').compilerOptions;
    assert.equal(config.target, 'es2023');
    assert.deepEqual(config.lib, ['es2023', 'dom', 'dom.iterable']);
    assert.equal(config.module, 'esnext');
    assert.equal(config.strict, true);
    assert.equal(config.noEmit, true);
    assert.equal(config.experimentalDecorators, true);
    assert.equal(options('scripts/tsconfig.json').paths['@singularity/pmd-capture/automation'], undefined);
});

test('no script runs a library freshness guard or reaches above this root', () => {
    const { scripts } = read('package.json');
    for (const [name, command] of Object.entries(scripts)) {
        assert.doesNotMatch(name, /^check:libraries/, name);
        assert.doesNotMatch(command, /check:libraries|check-library-freshness/, name);
        assert.doesNotMatch(command, /(?:^|[\s'"=])\.\.\/\.\.\//, name);
    }
    // ng build itself runs under scripts/e2e-build.mjs's exit watchdog (#3563).
    assert.match(scripts['e2e:build'], /^(NODE_OPTIONS="[^"]*" )?node scripts\/e2e-build\.mjs$/);
    // `test` is turbo over `test:full` (turbo.json), one task at a time; `test:full` is the chain.
    assert.equal(scripts['test'], 'node scripts/turbo-run.mjs test:full --concurrency=1 --');
    assert.ok(chainedScripts(scripts['test:full']).includes('test:library-resolution'));
});

test('angular.json writes and reads only under this root', () => {
    const angular = read('angular.json');
    const build = angular.projects['pmd-online'].architect.build;
    const outputs = [build.options.outputPath, ...Object.values(build.configurations).map(c => c.outputPath).filter(Boolean)];
    assert.deepEqual(outputs, [
        'dist/apps/pmd-online',
        'dist/apps/pmd-online-e2e',
        'dist/apps/pmd-online-community',
        'dist/apps/pmd-online-community-e2e',
    ]);
    // Every builder is @angular/build's: build-angular is not installed here.
    for (const [target, { builder }] of Object.entries(angular.projects['pmd-online'].architect)) {
        assert.match(builder, /^@angular\/build:/, target);
    }
    assert.equal(angular.$schema, './node_modules/@angular/cli/lib/config/schema.json');
});

test('package.json pins the toolchain it installs itself', () => {
    const manifest = read('package.json');
    assert.match(manifest.packageManager, /^pnpm@\d+\.\d+\.\d+$/);
    const nvmrc = text('.nvmrc').trim();
    assert.equal(manifest.engines.node, `^${nvmrc}`);
    for (const name of [
        '@angular/build', '@angular/cli', '@angular/compiler-cli', '@angular/language-service', 'typescript', 'vitest',
        '@vitest/coverage-v8', 'jsdom', 'eslint', '@eslint/js', 'typescript-eslint', 'angular-eslint', 'eslint-config-prettier',
        '@playwright/test', 'playwright', 'http-server', 'tslib', '@types/node', 'prettier', 'turbo',
    ]) {
        assert.ok(manifest.devDependencies[name], `devDependencies: ${name}`);
    }
    // The app imports zod itself; the workspace hoists it as a singleton.
    assert.equal(manifest.dependencies.zod, 'catalog:');
});

test('pnpm-workspace.yaml is this root, over the nested libraries it compiles', () => {
    const workspace = text('pnpm-workspace.yaml');
    const packages = [...workspace.split(/^packages:\n/m)[1].matchAll(/^\s+- '([^']+)'/gm)].map(m => m[1]);
    // The root is pnpm's without being listed; listed, turbo sees it twice.
    assert.deepEqual(packages, [
        'libs/kit/ngx-ui',
        'libs/kit/ngx-utils',
        'libs/kit/ngx-auth',
        'libs/kit/http-contract',
        'libs/kit/auth-contract',
        'libs/kit/eslint-config',
        'libs/pmd-shared/pmd-contracts',
        'libs/pmd-shared/pmd-capture',
    ]);
    assert.match(workspace, /^frozenLockfile: true$/m);
    assert.match(workspace, /^publicHoistPattern:\n {2}- zod$/m);
    assert.match(workspace, /^ {2}'@angular\/build@\^21\.2\.0': 21\.2\.13$/m);
    for (const override of ["'rxdb>firebase': '-'", "'rxdb>ajv'", "'ws@^8'", "'zod@^4': $zod"]) {
        assert.ok(workspace.includes(override), override);
    }
});

test('.gitmodules mounts the two library groups inside this root', () => {
    const gitmodules = text('.gitmodules');
    assert.match(gitmodules, /path = libs\/kit\n\s*url = \S+\/kit\.git/);
    assert.match(gitmodules, /path = libs\/pmd-shared\n\s*url = \S+\/pmd-shared\.git/);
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
    // The app root, with its nested libraries under it: the layout in both cases.
    const hook = join(root, 'scripts/ts-extension-resolver.mjs');
    mkdirSync(dirname(hook), { recursive: true });
    cpSync(join(APP, 'scripts/ts-extension-resolver.mjs'), hook);
    put('package.json', { type: 'module' });
    put('node_modules/@singularity/pmd-contracts/package.json', {
        type: 'module', exports: { '.': './dist/index.js', './unknown': './dist/unknown.js' },
    });
    put('node_modules/@singularity/pmd-contracts/dist/index.js', "export const value = 'stale-compiled';");
    put('node_modules/@singularity/pmd-contracts/dist/unknown.js', "export const value = 'ordinary-unknown';");
    const run = code => {
        const script = put('scripts/probe.ts', code);
        return spawnSync(process.execPath, ['--experimental-strip-types', '--import', hook, script], { encoding: 'utf8' });
    };
    return { root, put, run };
}

test('real Node loads current nested library source instead of an artificially stale package', t => {
    const f = fixture(t);
    f.put('libs/pmd-shared/pmd-contracts/src/index.ts', "export { value } from './value';");
    f.put('libs/pmd-shared/pmd-contracts/src/value.ts', "export const value = 'current-source';");
    const result = f.run("import { value } from '@singularity/pmd-contracts'; console.log(value);");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'current-source');
});

test('missing library source never falls back to stale package exports', t => {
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

/** The resolver's SOURCES map, read from its text (importing it would register its hooks here). */
function resolverSources() {
    const body = text('scripts/ts-extension-resolver.mjs').split('const SOURCES = new Map([')[1].split('].map(')[0];
    return new Map([...body.matchAll(/\['(@singularity\/[^']+)', '\.\.\/([^']+)'\]/g)].map(m => [m[1], m[2]]));
}

/** Every package name pnpm-workspace.yaml installs from this root. */
function workspacePackages() {
    const workspace = text('pnpm-workspace.yaml');
    const dirs = [...workspace.split(/^packages:\n/m)[1].matchAll(/^\s+- '([^']+)'/gm)].map(m => m[1]);
    return new Set(dirs.map(dir => read(join(dir, 'package.json')).name));
}

/**
 * The bare specifiers a module graph loads AT RUN TIME, starting from `entry`
 * and following relative imports. Node's type stripping drops only a whole
 * `import type` / `export type` declaration (`import { type X }` still loads
 * its module), so those are the only ones skipped.
 */
function runtimeBareImports(entry) {
    const bare = new Map();
    const seen = new Set();
    const visit = file => {
        if (seen.has(file)) return;
        seen.add(file);
        const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
        const specifiers = [];
        const walk = node => {
            if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) specifiers.push(node.moduleSpecifier.text);
            else if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) specifiers.push(node.moduleSpecifier.text);
            else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
                specifiers.push(node.arguments[0].text);
            }
            ts.forEachChild(node, walk);
        };
        walk(source);
        for (const specifier of specifiers) {
            if (!/^\.{1,2}\//.test(specifier)) {
                if (!bare.has(specifier)) bare.set(specifier, relative(APP, file));
                continue;
            }
            const base = resolve(dirname(file), specifier);
            const target = [base, `${base}.ts`, join(base, 'index.ts')].find(candidate => ts.sys.fileExists(candidate));
            if (target && /\.ts$/.test(target)) visit(target);
        }
    };
    visit(entry);
    return bare;
}

/**
 * pmd-online's own root builds no library dist, so a workspace package a
 * mapped library imports must be mapped to source as well: otherwise Node
 * follows its `exports` to a dist that is not there (bump run 45795480266:
 * pmd-contracts -> @singularity/http-contract/dist/index.js, in
 * validate:content). A new import in pmd-contracts (or any mapped library)
 * of an unmapped workspace package fails here, before the bump gate.
 */
test('the script resolver maps every workspace package its mapped libraries load', () => {
    const sources = resolverSources();
    const workspace = workspacePackages();
    assert.ok(sources.has('@singularity/pmd-contracts'), 'pmd-contracts is mapped');
    const packageOf = specifier => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
    const reached = new Map();
    for (const [name, path] of sources) {
        const entry = join(APP, path);
        assert.ok(ts.sys.fileExists(entry), `${name} -> ${path} is on disk`);
        for (const [specifier, from] of runtimeBareImports(entry)) {
            if (workspace.has(packageOf(specifier)) && !reached.has(specifier)) reached.set(specifier, from);
        }
    }
    // pmd-contracts' routes are built with http-contract: the case that held the bump.
    assert.ok(reached.has('@singularity/http-contract'), [...reached.keys()].join(', '));
    for (const [specifier, from] of reached) {
        assert.ok(sources.has(specifier), `${from} imports ${specifier}, which ts-extension-resolver.mjs's SOURCES does not map to source`);
    }
});

test('a mapped library loads a mapped dependency from source when its dist was never built', t => {
    const f = fixture(t);
    f.put('node_modules/@singularity/http-contract/package.json', { type: 'module', exports: { '.': './dist/index.js' } });
    f.put('libs/pmd-shared/pmd-contracts/src/index.ts', "import { route } from '@singularity/http-contract'; export const value = route;");
    f.put('libs/kit/http-contract/src/index.ts', "export { route } from './route';");
    f.put('libs/kit/http-contract/src/route.ts', "export const route = 'http-contract-source';");
    const result = f.run("import { value } from '@singularity/pmd-contracts'; console.log(value);");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), 'http-contract-source');
});
