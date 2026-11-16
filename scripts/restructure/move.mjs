#!/usr/bin/env node
/**
 * Moves source files to the feature layout and rewrites everything that
 * names them, in one deterministic pass.
 *
 * Why a script and not hand edits: `main` takes many merges a day, so a
 * branch of thousands of hand-made renames conflicts with all of them. This
 * tool reads a move map (`moves.json`) and can be re-run on a fresh `main`
 * at any time, so the restructure is regenerated rather than rebased.
 *
 * Reads:  `scripts/restructure/moves.json` — `[[from, to], ...]`, app-root
 *         relative; a directory or a single file; first match wins.
 * Writes: `git mv` for every tracked file a rule covers, then
 *         - relative import/export/dynamic-import specifiers (TypeScript's
 *           own import scanner, so comments and strings are never touched),
 *         - `templateUrl` / `styleUrl(s)` and SCSS `@use` / `@import`,
 *         - the exact-text patches in `patches.json` (`{ file, find,
 *           replace }`, the file's new path), for a spec that builds or
 *           matches a path itself,
 *         - literal repository paths (`src/app/...`) in code, config and the
 *           living docs. `docs/archive`, `docs/handoffs`, `docs/audit`,
 *           `docs/review` and `docs/patch-notes` are history and stay as
 *           written.
 *
 * Usage (from apps/pmd-online):
 *   node scripts/restructure/move.mjs           apply
 *   node scripts/restructure/move.mjs --check   print the plan, change nothing
 *
 * A rule whose source no longer exists is skipped, so a second run is a
 * no-op. After the run every relative import is resolved again and the
 * script fails if one points nowhere.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ts = createRequire(join(ROOT, 'package.json'))('typescript');
const CHECK = process.argv.includes('--check');
const git = (...args) => execFileSync('git', args, { cwd: ROOT, maxBuffer: 1 << 28 }).toString();

const CODE = /\.(ts|mts|cts|mjs|cjs|js)$/;
const TEXT = /\.(ts|mts|cts|mjs|cjs|js|json|md|scss|html|sh|py|yml|yaml|txt)$/;
const HISTORY = /^docs\/(archive|handoffs|audit|review|patch-notes)\//;
const SELF = /^scripts\/restructure\//;

const rules = JSON.parse(readFileSync(join(ROOT, 'scripts/restructure/moves.json'), 'utf8'))
    .filter(rule => Array.isArray(rule))
    .map(([from, to]) => [from.replace(/\/$/, ''), to.replace(/\/$/, '')]);

const oldFiles = git('ls-files').split('\n').filter(Boolean);
const oldSet = new Set(oldFiles);

/** Where a tracked file goes; itself when no rule covers it. */
function target(file) {
    for (const [from, to] of rules) {
        if (file === from) return to;
        if (file.startsWith(from + '/')) return to + file.slice(from.length);
    }
    return file;
}
const moved = new Map(oldFiles.map(file => [file, target(file)]));
const moves = [...moved].filter(([from, to]) => from !== to);
const newSet = new Set(moved.values());
if (newSet.size !== oldFiles.length) {
    const seen = new Map();
    for (const [from, to] of moved) {
        if (seen.has(to)) throw new Error(`two files land on ${to}: ${seen.get(to)} and ${from}`);
        seen.set(to, from);
    }
}

console.log(`${moves.length} files to move under ${rules.length} rules`);
if (!moves.length && CHECK) process.exit(0);
if (CHECK) {
    const dirs = new Map();
    for (const [from, to] of moves) {
        const key = `${posix.dirname(from)} -> ${posix.dirname(to)}`;
        dirs.set(key, (dirs.get(key) ?? 0) + 1);
    }
    for (const [key, count] of dirs) console.log(`  ${String(count).padStart(4)}  ${key}`);
    process.exit(0);
}

/** Resolve a relative specifier in the OLD tree: the file it names and how it was written. */
function resolveOld(fromFile, spec, scss = false) {
    const base = posix.normalize(posix.join(posix.dirname(fromFile), spec));
    const tries = scss
        ? [['', ''], ['.scss', ''], [null, 'partial']]
        : [['', ''], ['.ts', ''], ['.mjs', ''], ['.js', ''], ['.cjs', ''], ['.json', ''], ['/index.ts', ''], ['/index.js', ''], [null, 'js-for-ts']];
    for (const [suffix, kind] of tries) {
        if (kind === 'partial') {
            const partial = posix.join(posix.dirname(base), '_' + posix.basename(base) + (base.endsWith('.scss') ? '' : '.scss'));
            if (oldSet.has(partial)) return { file: partial, style: 'partial' };
        } else if (kind === 'js-for-ts') {
            const swapped = base.replace(/\.(m?)js$/, '.$1ts').replace(/\.mts$/, '.ts');
            if (swapped !== base && oldSet.has(swapped)) return { file: swapped, style: 'js-for-ts' };
        } else if (oldSet.has(base + suffix)) {
            return { file: base + suffix, style: suffix };
        }
    }
    return null;
}

/** The specifier that names `newTarget` from `newFile`, written the way the old one was. */
function respell(newFile, newTarget, style, oldSpec) {
    let path = newTarget;
    if (style === 'partial') {
        path = posix.join(posix.dirname(path), posix.basename(path).replace(/^_/, ''));
        if (!oldSpec.endsWith('.scss')) path = path.replace(/\.scss$/, '');
    } else if (style === 'js-for-ts') {
        path = path.replace(/\.ts$/, oldSpec.endsWith('.mjs') ? '.mjs' : '.js');
    } else if (style && path.endsWith(style)) {
        path = path.slice(0, -style.length);
    }
    let rel = posix.relative(posix.dirname(newFile), path);
    if (!rel.startsWith('.')) rel = './' + rel;
    if (oldSpec.endsWith('/') && !rel.endsWith('/')) rel += '/';
    return rel;
}

/** Edits as [start, end, text], applied back to front. */
function applyEdits(text, edits) {
    edits.sort((a, b) => b[0] - a[0]);
    for (const [start, end, replacement] of edits) text = text.slice(0, start) + replacement + text.slice(end);
    return text;
}

function importEdits(oldFile, newFile, text) {
    const edits = [];
    const fix = (spec, start, scss = false) => {
        // The e2e project reaches app code through the `@pmd-app/*` alias (src/app/*).
        if (spec.startsWith('@pmd-app/')) {
            const target = ['.ts', '/index.ts', ''].map(suffix => 'src/app/' + spec.slice(9) + suffix).find(file => oldSet.has(file));
            const to = target && moved.get(target);
            if (to && to !== target) edits.push([start, start + spec.length, '@pmd-app/' + to.slice(8).replace(/(\/index)?\.ts$/, '')]);
            return;
        }
        if (!spec.startsWith('.')) return;
        const hit = resolveOld(oldFile, spec, scss);
        if (!hit) return;
        const next = respell(newFile, moved.get(hit.file), hit.style, spec);
        if (next !== spec) edits.push([start, start + spec.length, next]);
    };
    if (CODE.test(oldFile)) {
        for (const ref of ts.preProcessFile(text, true, true).importedFiles) {
            let start = ref.pos;
            if (text.slice(start, start + ref.fileName.length) !== ref.fileName) start = text.indexOf(ref.fileName, Math.max(0, ref.pos - 2));
            if (start >= 0 && text.slice(start, start + ref.fileName.length) === ref.fileName) fix(ref.fileName, start);
        }
        for (const match of text.matchAll(/\brequire\(\s*(['"])(\.[^'"]+)\1\s*\)/g)) fix(match[2], match.index + match[0].indexOf(match[2]));
        for (const match of text.matchAll(/\b(?:templateUrl|styleUrl)\s*:\s*(['"])(\.[^'"]+)\1/g)) fix(match[2], match.index + match[0].indexOf(match[2]));
        for (const block of text.matchAll(/\bstyleUrls\s*:\s*\[([^\]]*)\]/g)) {
            for (const match of block[1].matchAll(/(['"])(\.[^'"]+)\1/g)) fix(match[2], block.index + block[0].indexOf(block[1]) + match.index + 1);
        }
        // Inline component styles (`styles: [\`@use '../x' as y;\`]`) name Sass files the same way a stylesheet does.
        if (oldFile.endsWith('.ts')) {
            for (const match of text.matchAll(/^[ \t]*@(?:use|import|forward)\s+(['"])(\.[^'"]+)\1/gm)) fix(match[2], match.index + match[0].indexOf(match[2]), true);
        }
    }
    if (oldFile.endsWith('.scss')) {
        for (const match of text.matchAll(/@(?:use|import|forward)\s+(['"])(\.[^'"]+)\1/g)) fix(match[2], match.index + match[0].indexOf(match[2]), true);
    }
    return edits;
}

// Literal paths: exact files first (longest first), then the directory rules.
const literal = [
    ...moves.map(([from, to]) => [from, to]),
    ...moves.filter(([from]) => CODE.test(from)).map(([from, to]) => [from.replace(CODE, ''), to.replace(CODE, '')]),
    ...rules.filter(([from]) => !oldSet.has(from)),
].sort((a, b) => b[0].length - a[0].length);
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const literalRe = new RegExp(
    `(src/app/|(?<![\\w./-])app/|(?<![\\w./-]))(${[...new Set(literal.map(([from]) => from.replace(/^src\/app\//, '')))].map(escape).join('|')})(?![\\w-])`,
    'g',
);
const literalMap = new Map(literal.map(([from, to]) => [from.replace(/^src\/app\//, ''), to.replace(/^src\/app\//, '')]));

// 1. move
for (const [from, to] of moves) {
    mkdirSync(join(ROOT, dirname(to)), { recursive: true });
    git('mv', '-k', from, to);
}
// `git mv` leaves the emptied folders behind, and a spec that lists a folder then reads nothing instead of failing.
const pruneEmpty = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) if (entry.isDirectory()) pruneEmpty(join(dir, entry.name));
    if (!readdirSync(dir).length) rmdirSync(dir);
};
pruneEmpty(join(ROOT, 'src/app'));

// 2. rewrite
let importCount = 0;
let literalCount = 0;
for (const [oldFile, newFile] of moved) {
    if (!TEXT.test(newFile) || SELF.test(oldFile)) continue;
    const path = join(ROOT, newFile);
    if (!existsSync(path)) continue;
    const before = readFileSync(path, 'utf8');
    const edits = importEdits(oldFile, newFile, before);
    importCount += edits.length;
    let text = applyEdits(before, edits);
    if (!HISTORY.test(oldFile)) {
        text = text.replace(literalRe, (whole, prefix, body, offset, source) => {
            // A relative import the scanner already respelled ends in the same words; leave it.
            if (!prefix && /['"`]\.{1,2}\/[^'"`\s]*$/.test(source.slice(Math.max(0, offset - 200), offset))) return whole;
            literalCount++;
            return prefix + literalMap.get(body);
        });
    }
    if (text !== before) writeFileSync(path, text);
}
console.log(`rewrote ${importCount} import specifiers and ${literalCount} literal paths`);

// 2b. patches: what no scanner can see (a spec that asserts on a path it
// builds or matches itself). Exact text, in the file's NEW location; a patch
// whose text is missing fails the run, so a drifted `main` is noticed.
const patchFile = join(ROOT, 'scripts/restructure/patches.json');
if (existsSync(patchFile)) {
    let applied = 0;
    for (const { file, find, replace } of JSON.parse(readFileSync(patchFile, 'utf8'))) {
        const path = join(ROOT, file);
        if (!moves.some(([, to]) => to === file) && !existsSync(path)) continue;
        const text = readFileSync(path, 'utf8');
        if (!text.includes(find)) {
            if (text.includes(replace)) continue;
            console.error(`patch does not apply: ${file}: ${find}`);
            process.exit(1);
        }
        writeFileSync(path, text.replace(find, () => replace));
        applied++;
    }
    console.log(`applied ${applied} patches`);
}

// 3. verify: every relative import still names a file
const dangling = [];
for (const file of newSet) {
    if (!CODE.test(file) || !existsSync(join(ROOT, file))) continue;
    const text = readFileSync(join(ROOT, file), 'utf8');
    for (const ref of ts.preProcessFile(text, true, true).importedFiles) {
        if (!ref.fileName.startsWith('.')) continue;
        const base = posix.normalize(posix.join(posix.dirname(file), ref.fileName));
        if (base.startsWith('..')) continue; // the superproject
        const found = ['', '.ts', '.mjs', '.js', '.cjs', '.json', '/index.ts', '/index.js'].some(suffix => newSet.has(base + suffix))
            || newSet.has(base.replace(/\.(m?)js$/, '.ts'));
        if (!found) dangling.push(`${file}: ${ref.fileName}`);
    }
}
const before = new Set();
for (const file of oldFiles) {
    if (!CODE.test(file)) continue;
    // A specifier that was already dangling before the move is not this run's doing.
    let text;
    try {
        text = git('show', `HEAD:${file}`);
    } catch {
        continue;
    }
    for (const ref of ts.preProcessFile(text, true, true).importedFiles) {
        if (ref.fileName.startsWith('.') && !resolveOld(file, ref.fileName)) before.add(`${moved.get(file)}: ${ref.fileName}`);
    }
}
const broken = dangling.filter(entry => !before.has(entry));
if (broken.length) {
    console.error(`${broken.length} relative imports no longer resolve:`);
    for (const entry of broken.slice(0, 40)) console.error('  ' + entry);
    process.exit(1);
}
console.log('every relative import resolves');
