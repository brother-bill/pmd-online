// No eval in the shipped JavaScript (#3714).
//
// The site's Content-Security-Policy (the superproject's
// `deploy/pages/pmd-online/_headers`) allows `'wasm-unsafe-eval'` and never
// `'unsafe-eval'`, so once it is enforced any `eval(...)`, `new Function(...)`
// or `Function(...)` that runs is refused (and throws). Its Report-Only week
// in November 2026 logged 619 "Blocked unsafe eval()" reports from one: ajv,
// which rxdb's `validate-ajv` plugin used to compile every save schema into a
// function. The save is validated by z-schema now (`save-validation.ts`), which
// interprets the schema.
//
// This script runs after the production `ng build` (package.json's `build`,
// which the deploy runs) and reads every `.js` / `.mjs` under the build's
// `browser/`. A call of `eval`, an indirect `(0, eval)`, or a call of
// `Function` (with or without `new`) fails the build, unless it sits inside a
// span of the ALLOWED list below. Each entry there is a pattern of the code
// AROUND the call, guard included, not a file name: chunk names change every
// build. A failure names the chunk, the text around the hit and the chunk's
// largest inputs from `stats.json`, which is how to find the library.
//
// What may go on the list: a call that cannot run in a browser that enforces
// CSP, because of a guard in the same span. Never a call that runs; fix that
// one (another library, an option that avoids codegen, precompiling).
//
// Usage (from apps/pmd-online/, after `ng build`):
//   node scripts/no-eval.mjs                    # the production build's dist
//   node scripts/no-eval.mjs --dist <dir>       # another build
// Tests: node --test scripts/no-eval.test.mjs (`test:no-eval`, part of `pnpm run test`).

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { DIST, largestChunks } from './boot-js.mjs';

/** What counts as evaluating a string. `(?<![\w$])` keeps `isFunction(` and `myeval(` out. */
export const EVAL_CALLS = [
    { name: 'eval(...)', pattern: /(?<![\w$])eval\s*\(/g },
    { name: 'indirect eval, (0, eval)', pattern: /[,(]\s*eval\s*\)/g },
    { name: 'Function(...) / new Function(...)', pattern: /(?<![\w$])Function\s*\(/g },
];

/**
 * The calls that may stay, each with the guard that keeps it from running in
 * any browser that enforces a CSP. `pattern` must cover the call itself.
 */
export const ALLOWED = [
    {
        id: 'webpack-global-fallback',
        source: "phaser (dist/phaser.esm.js): webpack's runtime `__webpack_require__.g`",
        why:
            'Reached only when `typeof globalThis` is not "object". Every browser that implements CSP3 ' +
            '(and so ever reports or blocks an eval) has globalThis, so the Function is never built.',
        pattern:
            /typeof globalThis\s*==\s*["']object["']\s*\)\s*return globalThis;\s*try\s*\{\s*return this\s*\|\|\s*new Function\(\s*["']return this["']\s*\)\(\)/g,
    },
    {
        id: 'lodash-root-fallback',
        source: "lodash.get and lodash.isequal (z-schema's dependencies): lodash's `root`",
        why:
            '`freeGlobal || freeSelf || Function("return this")()`, where freeSelf is `self` whenever ' +
            '`self.Object === Object`: true on a page and in a worker, so the Function is never built.',
        pattern:
            /typeof self\s*==\s*["']object["']\s*&&\s*self\s*&&\s*self\.Object\s*===\s*Object\s*&&\s*self\s*,\s*[\w$]+\s*=\s*[\w$]+\s*\|\|\s*[\w$]+\s*\|\|\s*Function\(\s*["']return this["']\s*\)\(\)/g,
    },
];

/** Every allowed span in `text`, as [start, end, id]. */
function allowedSpans(text, allowed) {
    const spans = [];
    for (const entry of allowed) {
        for (const match of text.matchAll(new RegExp(entry.pattern.source, 'g'))) {
            spans.push([match.index, match.index + match[0].length, entry.id]);
        }
    }
    return spans;
}

/**
 * The eval calls in one file's text: `{ index, call, context, allowedBy }`,
 * `allowedBy` the id of the ALLOWED entry whose span holds it, or null.
 */
export function findEvalCalls(text, allowed = ALLOWED) {
    const spans = allowedSpans(text, allowed);
    const hits = [];
    for (const { name, pattern } of EVAL_CALLS) {
        for (const match of text.matchAll(new RegExp(pattern.source, 'g'))) {
            const index = match.index;
            const span = spans.find(([start, end]) => index >= start && index < end);
            hits.push({
                index,
                call: name,
                context: text.slice(Math.max(0, index - 120), index + 120).replace(/\s+/g, ' '),
                allowedBy: span ? span[2] : null,
            });
        }
    }
    return hits.sort((a, b) => a.index - b.index);
}

function scriptsUnder(dir) {
    const files = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) files.push(...scriptsUnder(path));
        else if (/\.m?js$/.test(entry.name)) files.push(path);
    }
    return files;
}

/** Every eval call in a build's `browser/`: `{ files, hits: [{ file, ...hit }] }`. */
export function scanBuild(browserDir, allowed = ALLOWED) {
    const files = scriptsUnder(browserDir);
    const hits = files.flatMap(path =>
        findEvalCalls(readFileSync(path, 'utf8'), allowed).map(hit => ({
            file: relative(browserDir, path),
            ...hit,
        })),
    );
    return { files: files.length, hits };
}

export function main(argv, { out = process.stdout, err = process.stderr } = {}) {
    let dist = DIST;
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--dist' && argv[i + 1]) dist = argv[++i];
        else {
            err.write(`[no-eval] Unknown argument ${argv[i]}. Usage: node scripts/no-eval.mjs [--dist <dir>]\n`);
            return 2;
        }
    }
    const browserDir = join(dist, 'browser');
    if (!existsSync(browserDir)) {
        err.write(`[no-eval] No ${browserDir}; build first, from apps/pmd-online/: pnpm run build\n`);
        return 1;
    }
    const { files, hits } = scanBuild(browserDir);
    const refused = hits.filter(hit => !hit.allowedBy);
    const allowed = hits.length - refused.length;
    if (refused.length === 0) {
        out.write(
            `[no-eval] ${files} scripts, no eval outside the allowlist ` +
                `(${allowed} guarded global-object fallback${allowed === 1 ? '' : 's'}, scripts/no-eval.mjs ALLOWED).\n`,
        );
        return 0;
    }
    const statsPath = join(dist, 'stats.json');
    const metafile = existsSync(statsPath) ? JSON.parse(readFileSync(statsPath, 'utf8')) : null;
    const inputs = file => {
        if (!metafile) return '';
        const [chunk] = largestChunks(metafile, [file], 1);
        return chunk ? `\n    largest inputs: ${chunk.inputs.map(input => input.path).join(', ')}` : '';
    };
    err.write(
        `[no-eval] ${refused.length} eval call${refused.length === 1 ? '' : 's'} in the shipped JS. ` +
            `The site's CSP refuses them ('unsafe-eval' is never allowed, #3714). Replace the code or the ` +
            `library; ALLOWED in scripts/no-eval.mjs is only for a call a guard keeps from running.\n` +
            refused
                .map(hit => `  ${hit.file} [${hit.call}]: …${hit.context}…${inputs(hit.file)}`)
                .join('\n') +
            '\n',
    );
    return 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    try {
        process.exitCode = main(process.argv.slice(2));
    } catch (error) {
        process.stderr.write(`[no-eval] ${error instanceof Error ? error.message : String(error)}\n`);
        process.exitCode = 1;
    }
}
