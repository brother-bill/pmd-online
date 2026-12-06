/**
 * The no-eval guard (scripts/no-eval.mjs, #3714) against small fake builds,
 * plus the wiring that makes the deploy's build run it. Run with
 * node --test scripts/no-eval.test.mjs (also `test:no-eval`, part of
 * `pnpm run test`).
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';

import { ALLOWED, findEvalCalls, main, scanBuild } from './no-eval.mjs';
import { chainedScripts } from './run-scripts.mjs';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** What esbuild made of each allowed call in the build of 2026-11-18. */
const WEBPACK_GLOBAL =
    'ht.g=(function(){if(typeof globalThis=="object")return globalThis;try{return this||new Function("return this")()}catch{if(typeof window=="object")return window}})();';
const LODASH_ROOT =
    'var Vt=typeof global=="object"&&global&&global.Object===Object&&global,Qt=typeof self=="object"&&self&&self.Object===Object&&self,Xt=Vt||Qt||Function("return this")();';
/** ajv's compile, the call the Report-Only CSP reported 619 times. */
const AJV_COMPILE =
    'let P=new Function(`${en.default.self}`,`${en.default.scope}`,h)(this,this.scope.get());';

const refused = text => findEvalCalls(text).filter(hit => !hit.allowedBy);

test('eval, indirect eval, Function and new Function are found', () => {
    for (const code of [
        'eval("1+1")',
        'window.eval(code)',
        '(0,eval)("this")',
        'x=(0, eval)(s)',
        'new Function("a","return a")',
        'Function("return this")()',
        'globalThis.Function(code)',
        AJV_COMPILE,
    ]) {
        assert.equal(refused(code).length, 1, code);
    }
});

test('names that only contain eval or Function are not calls', () => {
    for (const code of [
        'isFunction(x)',
        'retrieval(x)',
        'AsyncFunction(x)',
        'typeof x=="function"',
        'Function.prototype.call',
        'x instanceof Function',
        // Sentry's stack parser: the word in strings and regexes, never called.
        'if(i[2]?.indexOf("eval")===0){}',
        'const Xp=/(\\S+) line (\\d+)(?: > eval line \\d+)* > eval/i;',
    ]) {
        assert.deepEqual(findEvalCalls(code), [], code);
    }
});

test('the allowed fallbacks pass only with their guard around them', () => {
    assert.deepEqual(findEvalCalls(WEBPACK_GLOBAL).map(hit => hit.allowedBy), ['webpack-global-fallback']);
    assert.deepEqual(findEvalCalls(LODASH_ROOT).map(hit => hit.allowedBy), ['lodash-root-fallback']);
    // The same call with its guard gone runs, so it is refused.
    assert.equal(refused('try{return this||new Function("return this")()}catch{}').length, 1);
    assert.equal(refused('var Xt=Vt||Qt||Function("return this")();').length, 1);
    // A different body behind the same guard is not the fallback.
    assert.equal(
        refused(WEBPACK_GLOBAL.replace('"return this"', '"return fetch"')).length,
        1,
    );
    // An allowed span does not cover a second call next to it.
    assert.equal(refused(`${LODASH_ROOT}eval(s);`).length, 1);
});

test('every allowed entry says what it is and why it cannot run', () => {
    for (const entry of ALLOWED) {
        assert.ok(entry.id && entry.source && entry.why.length > 40, entry.id);
        assert.ok(entry.pattern instanceof RegExp);
    }
});

function fakeBuild(files) {
    const dist = mkdtempSync(join(tmpdir(), 'no-eval-'));
    for (const [path, text] of Object.entries(files)) {
        const full = join(dist, 'browser', path);
        mkdirSync(join(full, '..'), { recursive: true });
        writeFileSync(full, text);
    }
    return dist;
}

const sink = () => {
    let text = '';
    return {
        stream: new Writable({ write: (chunk, _enc, done) => ((text += chunk), done()) }),
        text: () => text,
    };
};

test('a build with only guarded fallbacks passes; one eval anywhere fails, named', () => {
    const clean = fakeBuild({ 'main.js': WEBPACK_GLOBAL, 'chunk-A.js': LODASH_ROOT, 'media/x.css': 'eval(' });
    const dirty = fakeBuild({
        'main.js': WEBPACK_GLOBAL,
        'workers/w.mjs': AJV_COMPILE,
    });
    writeFileSync(
        join(dirty, 'stats.json'),
        JSON.stringify({
            outputs: {
                'workers/w.mjs': { bytes: 10, inputs: { '../../node_modules/ajv/dist/core.js': { bytesInOutput: 9 } } },
            },
        }),
    );
    try {
        assert.equal(scanBuild(join(clean, 'browser')).files, 2);
        const out = sink();
        assert.equal(main(['--dist', clean], { out: out.stream, err: out.stream }), 0);
        assert.match(out.text(), /2 scripts, no eval outside the allowlist/);

        const err = sink();
        assert.equal(main(['--dist', dirty], { out: err.stream, err: err.stream }), 1);
        assert.match(err.text(), /workers\/w\.mjs \[Function\(\.\.\.\) \/ new Function\(\.\.\.\)\]/);
        assert.match(err.text(), /largest inputs: ajv\/dist\/core\.js/);
    } finally {
        rmSync(clean, { recursive: true, force: true });
        rmSync(dirty, { recursive: true, force: true });
    }
});

test('no build is a failure, not a pass', () => {
    const dist = mkdtempSync(join(tmpdir(), 'no-eval-'));
    try {
        const err = sink();
        assert.equal(main(['--dist', dist], { out: err.stream, err: err.stream }), 1);
        assert.match(err.text(), /build first/);
    } finally {
        rmSync(dist, { recursive: true, force: true });
    }
});

test('the deploy build runs the guard after ng build, and pnpm run test runs this file', () => {
    const pkg = JSON.parse(readFileSync(join(APP_ROOT, 'package.json'), 'utf8'));
    assert.match(pkg.scripts.build, /\bng build && .*node scripts\/no-eval\.mjs(?: && |$)/);
    assert.ok(chainedScripts(pkg.scripts['test:full']).includes('test:no-eval'));
    assert.equal(pkg.scripts['test:no-eval'], 'node --test scripts/no-eval.test.mjs');
});
