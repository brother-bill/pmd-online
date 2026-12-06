/**
 * The per-folder unit test tasks (README.md here): the import graph each
 * folder's inputs come from (graph.mjs), and what generate.mjs writes and
 * checks. Every case runs on a small repository built in a temporary folder,
 * so nothing here depends on today's import graph; `generate.mjs --check`
 * is what holds the committed tasks to the real one.
 *
 * Tests: node --test scripts/test-folders/*.test.mjs (`test:test-folders`)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
    buildPlan,
    compactInputs,
    createGraph,
    EXCLUDED_GLOBS,
    findFolders,
    isInput,
    literalPaths,
    readsFromLiterals,
    resolveSass,
    sassUrls,
    scanCode,
} from './graph.mjs';
import { ALL_SCRIPT, BEGIN, END, folderCommand, folderScripts, main, render, turboBlock, withFolderScripts, withTurboBlock } from './generate.mjs';

const ts = createRequire(import.meta.url)('typescript');

/** A repository in a temporary folder: `{ root, files, write, rm }`. */
function fixture(files) {
    const root = mkdtempSync(join(tmpdir(), 'pmd-test-folders-spec-'));
    const write = (path, text) => {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), text);
    };
    for (const [path, text] of Object.entries(files)) write(path, text);
    return { root, write, files: () => listed(root), rm: () => rmSync(root, { recursive: true, force: true }) };
}

/** Every file under a fixture, as `listFiles` would answer in a git checkout. */
function listed(root) {
    const out = [];
    const walk = dir => {
        for (const entry of readdirSafe(join(root, dir))) {
            const rel = dir ? `${dir}/${entry.name}` : entry.name;
            if (entry.name === 'node_modules') continue;
            if (entry.isDirectory()) walk(rel);
            else out.push(rel);
        }
    };
    walk('');
    return out.sort();
}
const readdirSafe = dir => {
    try {
        return readdirSync(dir, { withFileTypes: true });
    } catch {
        return [];
    }
};

/** The app's shape, cut down: two features, a shared config, a library, the test target. */
const APP_FILES = {
    'angular.json': JSON.stringify({
        projects: {
            app: {
                architect: {
                    test: {
                        builder: '@angular/build:unit-test',
                        options: { runnerConfig: 'vitest.config.ts', setupFiles: ['src/testing/setup.ts'], providersFile: 'src/testing/providers.ts' },
                    },
                },
            },
        },
    }),
    'package.json': `${JSON.stringify({ name: 'app', scripts: { test: 'x', 'test:dir': 'y', lint: 'z' } }, null, 4)}\n`,
    'turbo.json': '{\n    // a comment\n    "tasks": {\n        "//#test:full": {\n            "outputs": []\n        }\n    }\n}\n',
    'tsconfig.json': JSON.stringify({
        compilerOptions: {
            moduleResolution: 'bundler',
            module: 'esnext',
            target: 'es2022',
            baseUrl: '.',
            paths: { '@lib/ui': ['libs/kit/ui/src/index.ts'] },
        },
    }),
    'tsconfig.spec.json': JSON.stringify({ extends: './tsconfig.json', include: ['src/**/*.spec.ts'] }),
    'scripts/tsconfig.json': JSON.stringify({ compilerOptions: { moduleResolution: 'bundler', module: 'esnext', allowImportingTsExtensions: true, noEmit: true } }),
    'vitest.config.ts': "import { workers } from './config/workers.mjs';\nexport default workers;\n",
    'config/workers.mjs': 'export const workers = 1;\n',
    'src/testing/setup.ts': "import { reset } from '../app/shared/lib/reset';\nreset();\n",
    'src/testing/providers.ts': 'export default [];\n',
    'src/app/shared/lib/reset.ts': 'export const reset = () => {};\n',
    'src/app/shared/config/balance.config.ts': 'export const BALANCE = { hp: 1 };\n',
    'src/app/shared/config/unused.config.ts': 'export const UNUSED = 1;\n',
    'src/app/shared/config/balance.config.spec.ts': "import { BALANCE } from './balance.config';\nexpect(BALANCE.hp).toBe(1);\n",
    'src/app/features/home/home.ts': "import { BALANCE } from '../../shared/config/balance.config';\nimport { Button } from '@lib/ui';\nexport const home = [BALANCE, Button];\n",
    'src/app/features/home/home.component.ts':
        "@Component({ templateUrl: './home.component.html', styleUrls: ['./home.component.scss'] })\nexport class HomeComponent {}\n",
    'src/app/features/home/home.component.html': '<p>home</p>\n',
    'src/app/features/home/home.component.scss': "@use 'sass:math';\n@use '../../shared/styles/tokens';\n",
    'src/app/shared/styles/_tokens.scss': "@forward 'colors';\n",
    'src/app/shared/styles/_colors.scss': '$gold: gold;\n',
    'src/app/features/home/home.spec.ts': "import { home } from './home';\nimport { HomeComponent } from './home.component';\nexpect([home, HomeComponent]).toBeTruthy();\n",
    'src/app/features/home/leaf.ts': 'export const leaf = 1;\n',
    'src/app/features/home/uses-leaf.spec.ts': "import { leaf } from './leaf';\nexpect(leaf).toBe(1);\n",
    'src/app/features/wiki/wiki.ts': "export const wiki = 'wiki';\n",
    'src/app/features/wiki/wiki.spec.ts': "import { wiki } from './wiki';\nexpect(wiki).toBe('wiki');\n",
    'src/app/features/empty/no-specs.ts': 'export const nothing = 0;\n',
    'libs/kit/ui/package.json': '{ "name": "@lib/ui" }\n',
    'libs/kit/ui/src/index.ts': "export { Button } from './button';\n",
    'libs/kit/ui/src/button.ts': 'export const Button = 1;\n',
    'libs/kit/ui/src/unrelated.ts': 'export const Unrelated = 1;\n',
    'scripts/tool.ts': "import { readFileSync } from 'node:fs';\nexport const read = () => readFileSync('public/data.json', 'utf8');\n",
    'scripts/tool.spec.ts': "import { read } from './tool.ts';\nimport { test } from 'node:test';\ntest('reads', () => read());\n",
    'public/data.json': '{}\n',
};

const plan = root => buildPlan(root, { ts, files: listed(root) });
const byName = (entries, name) => entries.find(entry => entry.name === name);

test('the folders are the features, core and shared children that hold specs, and scripts', () => {
    const folders = findFolders([
        'src/app/features/home/a.spec.ts',
        'src/app/features/home/deep/b.spec.ts',
        'src/app/features/empty/c.ts',
        'src/app/core/services/d.spec.ts',
        'src/app/shared/config/e.spec.ts',
        'src/app/shared/top.spec.ts',
        'src/app/shell/f.spec.ts',
        'scripts/g.spec.ts',
        'scripts/node_modules/x/h.spec.ts',
    ]);
    assert.deepEqual(
        folders.map(folder => [folder.name, folder.dir, folder.kind]),
        [
            ['core-services', 'src/app/core/services', 'ng'],
            ['features-home', 'src/app/features/home', 'ng'],
            ['scripts', 'scripts', 'scripts'],
            ['shared-config', 'src/app/shared/config', 'ng'],
        ],
    );
});

test('a source file names its imports, mocks, resources, asset urls and computed imports', () => {
    const scan = scanCode(
        [
            "/// <reference path='./globals.d.ts' />",
            "import a from './a';",
            "import type { B } from './b';",
            "export * from './c';",
            "const d = await import('./d');",
            "const e = require('./e');",
            "type F = import('./f').F;",
            "vi.mock('./g', async importOriginal => importOriginal());",
            "const h = await vi.importActual('./h');",
            "const worker = new URL('./worker.js', import.meta.url);",
            "const dynamic = await import(name);",
            "@Component({ templateUrl: './x.html', styleUrl: './x.scss', styles: [`@use '../tokens';`] }) class X {}",
            "@Component({ styleUrls: ['./y.scss', './z.css'] }) class Y {}",
            "import { readFileSync } from 'node:fs';",
            'const text = readFileSync(`public/maps/zone-${slug}.json`);',
        ].join('\n'),
        'src/app/x.ts',
        ts,
    );
    assert.deepEqual(scan.imports.sort(), ['./a', './b', './c', './d', './e', './f', './g', './globals.d.ts', './h', 'node:fs'].sort());
    assert.deepEqual(scan.resources, ['./x.html', './x.scss', './y.scss', './z.css']);
    assert.deepEqual(scan.urls, ['./worker.js']);
    assert.equal(scan.dynamic, 1);
    assert.equal(scan.usesNode, true);
    assert.deepEqual(scan.inlineSass, ['../tokens']);
    assert.ok(scan.literals.includes('public/maps/zone-${'), scan.literals.join(', '));
});

test('a stylesheet resolves partials, index files and a package export', () => {
    const repo = fixture({
        'src/a.scss': "@use 'sass:math';\n@use 'parts/b';\n@import 'c', 'd';\n// @use 'commented';\n@use '@lib/ui/styles';\n",
        'src/parts/_b.scss': '',
        'src/c.scss': '',
        'src/d/_index.scss': '',
        'libs/kit/ui/package.json': JSON.stringify({ name: '@lib/ui', exports: { './styles': { sass: './src/styles/index.scss' } } }),
        'libs/kit/ui/src/styles/index.scss': '',
    });
    try {
        mkdirSync(join(repo.root, 'node_modules/@lib'), { recursive: true });
        symlinkSync('../../libs/kit/ui', join(repo.root, 'node_modules/@lib/ui'));
        assert.deepEqual(sassUrls(readFileSync(join(repo.root, 'src/a.scss'), 'utf8')), ['sass:math', 'parts/b', 'c', 'd', '@lib/ui/styles']);
        assert.deepEqual(resolveSass(repo.root, 'sass:math', 'src/a.scss'), { external: true });
        assert.deepEqual(resolveSass(repo.root, 'parts/b', 'src/a.scss'), { file: 'src/parts/_b.scss' });
        assert.deepEqual(resolveSass(repo.root, 'c', 'src/a.scss'), { file: 'src/c.scss' });
        assert.deepEqual(resolveSass(repo.root, 'd', 'src/a.scss'), { file: 'src/d/_index.scss' });
        assert.deepEqual(resolveSass(repo.root, '@lib/ui/styles', 'src/a.scss'), { file: 'libs/kit/ui/src/styles/index.scss' });
        assert.deepEqual(resolveSass(repo.root, 'missing', 'src/a.scss'), { unresolved: true });
        assert.deepEqual(resolveSass(repo.root, '../nowhere/b', 'src/a.scss'), { unresolved: true }, 'a relative url is never a package');
    } finally {
        repo.rm();
    }
});

test('a folder closure follows imports, tsconfig paths into a library, templates and Sass, and stops at what it does not load', () => {
    const repo = fixture(APP_FILES);
    try {
        const home = byName(plan(repo.root), 'features-home');
        for (const file of [
            'src/app/features/home/home.ts',
            'src/app/features/home/home.component.html',
            'src/app/features/home/home.component.scss',
            'src/app/shared/styles/_tokens.scss',
            'src/app/shared/styles/_colors.scss',
            'src/app/shared/config/balance.config.ts',
            'libs/kit/ui/src/index.ts',
            'libs/kit/ui/src/button.ts',
        ]) {
            assert.ok(home.files.includes(file), `${file} is in the home closure`);
        }
        for (const file of ['libs/kit/ui/src/unrelated.ts', 'src/app/shared/config/unused.config.ts', 'src/app/features/wiki/wiki.ts']) {
            assert.ok(!home.files.includes(file), `${file} is not`);
            assert.ok(!isInput(home.inputs, file), `${file} is not an input`);
        }
        assert.deepEqual(home.wide, []);
    } finally {
        repo.rm();
    }
});

test("every folder carries the run's configuration: angular.json's test files and their closures, the tsconfigs, the lockfile", () => {
    const repo = fixture(APP_FILES);
    try {
        const wiki = byName(plan(repo.root), 'features-wiki');
        for (const file of [
            'angular.json',
            'package.json',
            'pnpm-lock.yaml',
            'tsconfig.json',
            'tsconfig.spec.json',
            'vitest.config.ts',
            'config/workers.mjs',
            'src/testing/setup.ts',
            'src/testing/providers.ts',
            'src/app/shared/lib/reset.ts',
            'scripts/ng-test.mjs',
            'patches/x.patch',
            'src/app/any/ambient.d.ts',
        ]) {
            assert.ok(isInput(wiki.inputs, file), `${file} is an input`);
        }
        // A new spec in the folder changes the hash before anyone regenerates.
        assert.ok(isInput(wiki.inputs, 'src/app/features/wiki/deep/new.spec.ts'));
        for (const excluded of EXCLUDED_GLOBS) assert.ok(wiki.inputs.includes(excluded), excluded);
        assert.ok(!isInput(wiki.inputs, 'src/app/features/wiki/node_modules/x.ts'));
    } finally {
        repo.rm();
    }
});

test('editing one leaf file misses only the folders whose closure holds it', () => {
    const repo = fixture(APP_FILES);
    try {
        const entries = plan(repo.root);
        const missed = file => entries.filter(folder => isInput(folder.inputs, file)).map(folder => folder.name);
        assert.deepEqual(missed('src/app/features/home/leaf.ts'), ['features-home']);
        assert.deepEqual(missed('src/app/features/wiki/wiki.ts'), ['features-wiki']);
        assert.deepEqual(missed('src/app/shared/config/balance.config.ts'), ['features-home', 'shared-config']);
        assert.deepEqual(missed('src/app/shared/config/unused.config.ts'), []);
        assert.deepEqual(missed('docs/notes.md'), []);
        assert.deepEqual(missed('src/app/shared/lib/reset.ts'), ['features-home', 'features-wiki', 'shared-config'], 'a setup file reaches every ng folder');
    } finally {
        repo.rm();
    }
});

test('the scripts folder resolves with its own tsconfig and reads what its literals name', () => {
    const repo = fixture(APP_FILES);
    try {
        const scripts = byName(plan(repo.root), 'scripts');
        assert.equal(folderCommand(scripts), "node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs --test 'scripts/**/*.spec.ts'");
        assert.ok(isInput(scripts.inputs, 'scripts/tool.ts'));
        assert.ok(isInput(scripts.inputs, 'public/data.json'), 'a file a literal names');
        assert.ok(!isInput(scripts.inputs, 'angular.json'), "ng's configuration is not the node runner's");
    } finally {
        repo.rm();
    }
});

test('a literal in a file that reads the filesystem names a file, a directory, or the directory of its fixed prefix', () => {
    const repo = fixture({
        'public/i18n/en.json': '{}',
        'public/maps/zone-a.json': '{}',
        'src/app/features/x/x.ts': '',
        'src/app/features/x/x.spec.ts': '',
    });
    try {
        const at = 'src/app/features/x/x.spec.ts';
        assert.deepEqual(literalPaths(repo.root, 'public/i18n/en.json', at).files, ['public/i18n/en.json']);
        assert.deepEqual(literalPaths(repo.root, 'i18n/en.json', at).files, ['public/i18n/en.json'], 'relative to public/');
        assert.deepEqual(literalPaths(repo.root, 'features/x/x.ts', at).files, ['src/app/features/x/x.ts'], 'relative to src/app');
        assert.deepEqual(literalPaths(repo.root, './x.ts', at).files, ['src/app/features/x/x.ts'], 'relative to the file');
        assert.deepEqual(literalPaths(repo.root, 'public/maps/zone-${', at), { files: [], dirs: ['public/maps'], partial: true, word: false });
        assert.deepEqual(literalPaths(repo.root, 'public/**/*.json', at).dirs, ['public']);
        assert.deepEqual(literalPaths(repo.root, 'utf8', at), { files: [], dirs: [], partial: false, word: true });
        assert.deepEqual(literalPaths(repo.root, 'node_modules/x', at).dirs, []);
    } finally {
        repo.rm();
    }
});

test('a directory literal is read whole unless it is only the base the file joins its other literals onto', () => {
    const hits = {
        'src/app': { files: [], dirs: ['src/app'], partial: false, word: false },
        'features/x/x.ts': { files: ['src/app/features/x/x.ts'], dirs: [], partial: false, word: false },
        'public/maps': { files: [], dirs: ['public/maps'], partial: false, word: false },
        'public/zone-${': { files: [], dirs: ['public'], partial: true, word: false },
        src: { files: [], dirs: ['src'], partial: false, word: true },
    };
    const resolve = literal => hits[literal];
    const base = readsFromLiterals(['src/app', 'features/x/x.ts', 'public/maps', 'src'], resolve, false);
    assert.deepEqual([...base.files], ['src/app/features/x/x.ts']);
    assert.deepEqual([...base.dirs], ['public/maps'], 'src/app is a base; a bare word is not a read');
    const partial = readsFromLiterals(['public/zone-${', 'public/maps'], resolve, false);
    assert.deepEqual([...partial.dirs].sort(), ['public', 'public/maps'], 'a template prefix is read whole (the inputs fold public/maps into it)');
    const scanning = readsFromLiterals(['src/app', 'features/x/x.ts', 'src'], resolve, true);
    assert.deepEqual([...scanning.dirs].sort(), ['src', 'src/app'], 'a file that lists directories reads them all');
});

test('a URL naming a folder is a base to join onto, never the folder (or the app root) as an input', () => {
    const repo = fixture({
        'tsconfig.spec.json': JSON.stringify({ compilerOptions: { moduleResolution: 'bundler', module: 'esnext' } }),
        'scripts/a.spec.ts': "import { readFileSync } from 'node:fs';\nconst APP = new URL('../', import.meta.url);\nreadFileSync(new URL('public/data.json', APP));\n",
        'public/data.json': '{}',
        'public/other.json': '{}',
    });
    try {
        const closure = createGraph(repo.root, ts, 'tsconfig.spec.json').closure(['scripts/a.spec.ts']);
        assert.deepEqual([...closure.files].sort(), ['public/data.json', 'scripts/a.spec.ts']);
        assert.deepEqual([...closure.dirs], []);
        const inputs = compactInputs(closure.files, closure.dirs, ['public/data.json', 'public/other.json', 'scripts/a.spec.ts']);
        assert.ok(!inputs.some(input => input === '.' || input === './' || input.startsWith('/')), inputs.join(', '));
        assert.ok(EXCLUDED_GLOBS.includes('!.turbo/**'), "a task's own log never enters its hash");
    } finally {
        repo.rm();
    }
});

test('a module read as text is an input, but its own imports are not', () => {
    const repo = fixture({
        'tsconfig.spec.json': JSON.stringify({ compilerOptions: { moduleResolution: 'bundler', module: 'esnext' } }),
        'src/a.spec.ts': "import { readFileSync } from 'node:fs';\nconst source = readFileSync('src/b.ts', 'utf8');\n",
        'src/b.ts': "import { c } from './c';\nexport const b = c;\n",
        'src/c.ts': 'export const c = 1;\n',
    });
    try {
        const closure = createGraph(repo.root, ts, 'tsconfig.spec.json').closure(['src/a.spec.ts']);
        assert.deepEqual([...closure.files].sort(), ['src/a.spec.ts', 'src/b.ts']);
    } finally {
        repo.rm();
    }
});

test('a computed import() or an import that resolves to nothing widens the folder to all of src', () => {
    const repo = fixture({
        ...APP_FILES,
        'src/app/features/wiki/loader.ts': 'export const load = (name: string) => import(name);\n',
        'src/app/features/wiki/wiki.spec.ts': "import { load } from './loader';\nexpect(load).toBeTruthy();\n",
        'src/app/features/home/uses-leaf.spec.ts': "import { leaf } from './missing-leaf';\nexpect(leaf).toBe(1);\n",
    });
    try {
        const entries = plan(repo.root);
        const wiki = byName(entries, 'features-wiki');
        assert.deepEqual(wiki.wide, ['src/app/features/wiki/loader.ts: 1 import() of a computed path']);
        assert.ok(wiki.inputs.includes('src/**'));
        assert.ok(isInput(wiki.inputs, 'src/app/features/home/leaf.ts'));
        const home = byName(entries, 'features-home');
        assert.deepEqual(home.wide, ["src/app/features/home/uses-leaf.spec.ts: cannot resolve './missing-leaf'"]);
        assert.ok(home.inputs.includes('src/**'));
        assert.deepEqual(byName(entries, 'shared-config').wide, []);
    } finally {
        repo.rm();
    }
});

test('a file listed as loading only installed packages keeps its folder narrow while its count holds', () => {
    const files = {
        'tsconfig.spec.json': JSON.stringify({ compilerOptions: { moduleResolution: 'bundler', module: 'esnext' } }),
        'src/testing/installed-trystero.ts': 'export const a = (p: string) => import(p);\nexport const b = (p: string) => import(p);\n',
    };
    const repo = fixture(files);
    try {
        const graph = () => createGraph(repo.root, ts, 'tsconfig.spec.json').closure(['src/testing/installed-trystero.ts']);
        assert.deepEqual(graph().wide, []);
        repo.write('src/testing/installed-trystero.ts', `${files['src/testing/installed-trystero.ts']}export const c = (p: string) => import(p);\n`);
        assert.deepEqual(graph().wide, ['src/testing/installed-trystero.ts: 3 import() of a computed path']);
    } finally {
        repo.rm();
    }
});

test('inputs collapse a fully covered directory to one glob and list the rest', () => {
    const universe = ['a/x.ts', 'a/y.ts', 'a/deep/z.ts', 'b/x.ts', 'b/y.ts', 'c/[id].ts', 'root.json'];
    assert.deepEqual(compactInputs(new Set(['a/x.ts', 'a/y.ts', 'a/deep/z.ts', 'b/x.ts', 'root.json']), new Set(), universe), ['a/**', 'b/x.ts', 'root.json']);
    assert.deepEqual(compactInputs(new Set(['c/[id].ts']), new Set(), universe), ['c/**'], 'a path a glob would misread becomes its folder');
    assert.deepEqual(compactInputs(new Set(['b/x.ts']), new Set(['a/deep']), universe), ['a/deep/**', 'b/x.ts']);
    assert.deepEqual(compactInputs(new Set(['b/x.ts', 'root.json']), new Set(), universe, 'dir'), ['b/**', 'root.json'], 'directory granularity');
});

test('input patterns match as turbo matches them, negations last', () => {
    assert.ok(isInput(['src/**'], 'src/a/b.ts'));
    assert.ok(!isInput(['src/**'], 'srcx/a.ts'));
    assert.ok(isInput(['a/*'], 'a/b.ts'));
    assert.ok(!isInput(['a/*'], 'a/b/c.ts'));
    assert.ok(isInput(['a/**/*.spec.ts'], 'a/b/c.spec.ts'));
    assert.ok(!isInput(['a/**/*.spec.ts'], 'a/b/c.ts'));
    assert.ok(!isInput(['src/**', '!**/node_modules/**'], 'src/node_modules/x.ts'));
    assert.ok(!isInput(['public/**', '!public/assets/**'], 'public/assets/x.png'));
});

test('each folder script is ng test over a directory glob, and test:folders checks before it runs them all', () => {
    const command = folderCommand({ kind: 'ng', dir: 'src/app/features/home' });
    assert.match(command, /node scripts\/ng-test\.mjs --watch=false --include='src\/app\/features\/home\/\*\*\/\*\.spec\.ts'$/);
    assert.match(command, /--max-old-space-size=6144/);
    const scripts = folderScripts([
        { name: 'features-home', kind: 'ng', dir: 'src/app/features/home' },
        { name: 'scripts', kind: 'scripts', dir: 'scripts' },
    ]);
    assert.deepEqual(Object.keys(scripts), ['test:folder:features-home', 'test:folder:scripts', ALL_SCRIPT]);
    assert.equal(
        scripts[ALL_SCRIPT],
        'node scripts/test-folders/generate.mjs --check && node scripts/turbo-run.mjs test:folder:features-home test:folder:scripts --concurrency=1 --continue',
    );
});

test('the turbo.json block goes first under tasks, replaces itself, and leaves the rest of the file alone', () => {
    const entries = [{ name: 'features-home', kind: 'ng', dir: 'src/app/features/home', inputs: ['a.ts', 'b/**'] }];
    const blockFor = list => last => turboBlock(list, last);
    const parse = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
    const original = APP_FILES['turbo.json'];
    const once = withTurboBlock(original, blockFor(entries));
    assert.ok(once.includes(BEGIN) && once.includes(END));
    assert.equal(withTurboBlock(once, blockFor(entries)), once, 'regenerating is a no-op');
    const parsed = parse(once);
    assert.deepEqual(Object.keys(parsed.tasks), ['//#test:folder:features-home', '//#test:full']);
    assert.deepEqual(parsed.tasks['//#test:folder:features-home'], { env: ['UPDATE_GOLDENS'], inputs: ['a.ts', 'b/**'], outputs: [] });
    const changed = withTurboBlock(once, blockFor([{ ...entries[0], inputs: ['c.ts'] }]));
    assert.deepEqual(parse(changed).tasks['//#test:folder:features-home'].inputs, ['c.ts']);
    assert.ok(once.includes('// a comment'));
});

test('a block that is all of tasks ends without a comma, so the file stays JSON', () => {
    const entries = [
        { name: 'features-home', kind: 'ng', dir: 'src/app/features/home', inputs: ['a.ts'] },
        { name: 'scripts', kind: 'scripts', dir: 'scripts', inputs: ['b.ts'] },
    ];
    const empty = '{\n    "tasks": {\n    }\n}\n';
    const once = withTurboBlock(empty, last => turboBlock(entries, last));
    const parsed = JSON.parse(once.replace(/^\s*\/\/.*$/gm, ''));
    assert.deepEqual(Object.keys(parsed.tasks), ['//#test:folder:features-home', '//#test:folder:scripts']);
    assert.equal(parsed.tasks['//#test:folder:scripts'].env, undefined, 'the node runner reads no goldens');
    assert.equal(withTurboBlock(once, last => turboBlock(entries, last)), once);
});

test('the folder scripts go right after test:dir, replacing any from before', () => {
    const entries = [{ name: 'features-home', kind: 'ng', dir: 'src/app/features/home' }];
    const once = withFolderScripts(APP_FILES['package.json'], entries);
    assert.deepEqual(Object.keys(JSON.parse(once).scripts), ['test', 'test:dir', 'test:folder:features-home', ALL_SCRIPT, 'lint']);
    assert.equal(withFolderScripts(once, entries), once);
    const fewer = withFolderScripts(once, []);
    assert.deepEqual(Object.keys(JSON.parse(fewer).scripts), ['test', 'test:dir', ALL_SCRIPT, 'lint']);
});

test('--check passes on what it wrote and fails once the graph moves', () => {
    const repo = fixture(APP_FILES);
    const log = console.log;
    const error = console.error;
    const errors = [];
    console.log = () => {};
    console.error = line => errors.push(line);
    try {
        const run = (...argv) => main(argv, repo.root, plan);
        assert.equal(run('--check'), 1, 'nothing written yet');
        assert.match(errors.at(-1), /turbo\.json and package\.json no longer match the import graph/);
        assert.equal(run(), 0);
        assert.equal(run('--check'), 0);
        repo.write('src/app/features/wiki/wiki.ts', "import { leaf } from '../home/leaf';\nexport const wiki = leaf;\n");
        assert.equal(run('--check'), 1, 'a new import edge');
        assert.match(errors.at(-1), /^\[test-folders\] turbo\.json no longer matches|turbo\.json no longer match/);
        run();
        assert.equal(run('--check'), 0);
        repo.write('src/app/features/wiki/bare.spec.ts', 'expect(1).toBe(1);\n');
        assert.equal(run('--check'), 0, "a spec that imports nothing is already under the folder's spec glob");
        repo.write('src/app/features/wiki/more.spec.ts', "import { UNUSED } from '../../shared/config/unused.config';\nexpect(UNUSED).toBe(1);\n");
        assert.equal(run('--check'), 1, 'a new spec reaching a new file');
        run();
        repo.write('src/app/features/rhythm/r.spec.ts', 'expect(1).toBe(1);\n');
        assert.equal(run('--check'), 1, 'a new folder');
        assert.match(errors.at(-1), /turbo\.json and package\.json/, 'a new folder is a new script too');
    } finally {
        console.log = log;
        console.error = error;
        repo.rm();
    }
});
