/**
 * Keeps British spellings out of what a player or a reader of this repo reads.
 *
 * The owner's rule is American English everywhere (2026-11-01 consolidation
 * audit). This is its guard, chained in `pnpm run lint`:
 *
 *   pnpm run lint:spelling                    # report, exit 1 on a hit
 *   pnpm run lint:spelling:fix                # rewrite every hit in place
 *   pnpm run lint:spelling[:fix] -- <path...> # only these files or directories
 *
 * (`node scripts/american-spelling/check.mjs [--fix] [path...]` underneath.)
 * A failure ends with a summary naming every file and the fix command
 * (`formatReport`), because a publish gate shows the tail of `pnpm run lint`.
 *
 * What it reads (`readerFor`): the English pack's VALUES (`public/i18n/en.json`,
 * never a key), the text and the human-facing attributes of every component
 * template under `src/` (an `.html` file or an inline `template:`), the prose
 * string literals of the public wiki and the Story Dev reader's script
 * (`PROSE_SOURCES`), the values of the attribution ledger the wiki offers as a
 * download (`JSON_PROSE`), and every hand-written Markdown file: docs, patch
 * notes, READMEs, and `THIRD_PARTY_NOTICES.md`, which the Credits screen is
 * generated from.
 *
 * What it does not read yet: code. Identifiers, comments, CSS classes, i18n
 * keys and the API's own fields (`catalogue_version`, `behaviour`, `judgement`
 * in `@singularity/pmd-contracts` and api-time) are the next stages, so a word
 * that is part of one is left alone wherever it appears: inside a Markdown
 * code span or a fence (except ```text, which is prose), a link target, a
 * `{{ }}` binding or a control-flow header, glued to `_`, `$`, a digit or a
 * `.member`, followed by `(`, inside a path or a URL, or written in camelCase
 * (`FlowerColour`). A code name in prose therefore goes in backticks.
 *
 * Not cspell: the app's dependencies are the superproject's lockfile, and a
 * spell checker's dictionary would flag every species and move name besides.
 * This is the one job asked of it, a British → American list
 * (`british-words.mjs`), on Node builtins only, like the other scripts here.
 */

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRITISH_TO_AMERICAN } from './british-words.mjs';

const APP_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** Directories never walked: dependencies, build output, caches. */
const SKIP_DIRS = new Set(['node_modules', 'dist', '.angular', '.git', 'test-results', 'playwright-report', '.cache']);

/**
 * Root directories never walked: the nested library submodules (libs/kit,
 * libs/pmd-shared), whose text their own repositories own.
 */
const SKIP_ROOT_DIRS = new Set(['libs']);

/** Attributes whose value a person reads or hears. */
const READ_ATTRIBUTES = [
    'alt',
    'aria-description',
    'aria-label',
    'aria-placeholder',
    'aria-roledescription',
    'aria-valuetext',
    'placeholder',
    'title',
];

/** @typedef {{ start: number, end: number, word: string, american: string }} Hit */

/** The American spelling in the British word's case: COLOUR → COLOR, Colour → Color. */
export function matchCase(british, american) {
    if (british === british.toUpperCase() && british.length > 1) return american.toUpperCase();
    if (british[0] === british[0].toUpperCase()) return american[0].toUpperCase() + american.slice(1);
    return american;
}

const PLAIN_WORD = /^(?:[a-z]+|[A-Z][a-z]+|[A-Z]+)$/;
const CHUNK_STOP = /[\s()[\]{}<>"'`,;!?*|]/;
const PATH_START = /^(?:\.{0,2}\/|~\/|(?:src|docs|e2e|public|scripts|apps|libs|config|deploy|guidelines|i18n)\/)/;

/** The run of non-separator characters around [start, end). */
function chunkAround(text, start, end) {
    let from = start;
    while (from > 0 && !CHUNK_STOP.test(text[from - 1])) from--;
    let to = end;
    while (to < text.length && !CHUNK_STOP.test(text[to])) to++;
    return text.slice(from, to);
}

/** Whether the word at [start, end) belongs to a name in code rather than to prose. */
function isCodeWord(text, start, end) {
    const before = text[start - 1] ?? ' ';
    const after = text[end] ?? ' ';
    if (/[\w$@#\\]/.test(before) || /[\w$@#\\]/.test(after)) return true;
    if (before === '.' && /\w/.test(text[start - 2] ?? '')) return true;
    if (after === '.' && /[A-Za-z]/.test(text[end + 1] ?? '')) return true;
    if (after === '(' || before === '{' || before === ':' && /\w/.test(text[start - 2] ?? '')) return true;
    const chunk = chunkAround(text, start, end);
    if (chunk.includes('://') || chunk.startsWith('--') || chunk.includes('=')) return true;
    if (chunk.includes('/') && (PATH_START.test(chunk) || /\.[A-Za-z]/.test(chunk))) return true;
    return false;
}

/** Every British word inside the given [start, end) ranges of `text`. */
export function findInRanges(text, ranges) {
    /** @type {Hit[]} */
    const hits = [];
    for (const [from, to] of ranges) {
        const words = /[A-Za-z]+/g;
        words.lastIndex = from;
        for (let m = words.exec(text); m && m.index < to; m = words.exec(text)) {
            const start = m.index;
            const end = Math.min(start + m[0].length, to);
            const word = text.slice(start, end);
            if (!PLAIN_WORD.test(word)) continue;
            const american = BRITISH_TO_AMERICAN.get(word.toLowerCase());
            if (!american || isCodeWord(text, start, end)) continue;
            hits.push({ start, end, word, american: matchCase(word, american) });
        }
    }
    return hits;
}

/** The complement of `masked` (sorted, possibly overlapping spans) within [0, length). */
function unmasked(length, masked) {
    const ranges = [];
    let at = 0;
    for (const [start, end] of [...masked].sort((a, b) => a[0] - b[0])) {
        if (start > at) ranges.push([at, start]);
        at = Math.max(at, end);
    }
    if (at < length) ranges.push([at, length]);
    return ranges;
}

function spansOf(text, pattern) {
    return [...text.matchAll(pattern)].map((m) => [m.index, m.index + m[0].length]);
}

/** A fenced block: its fence, its info string, its body and its closing fence (or the end of the file). */
const FENCE = /^ {0,3}(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm;

/** Fences a person reads as words, like an image prompt kept paste-ready: written ```text. */
const PROSE_FENCES = new Set(['text']);

/** Inline code spans, link targets, reference definitions and autolinks. */
const INLINE_CODE = [
    /(`+)(?!`)[\s\S]*?[^`]\1(?!`)|``/g,
    /\]\([^)\s]*(?:\s+"[^"]*")?\)/g,
    /^\s*\[[^\]]+\]:\s*\S+/gm,
    /<(?:https?:|mailto:)[^>]*>/g,
];

/** Markdown prose: everything but code (a fence other than ```text, a code span) and link targets. */
export function markdownRanges(text) {
    const masked = [];
    const prose = [];
    let at = 0;
    for (const m of text.matchAll(FENCE)) {
        const end = m.index + m[0].length;
        prose.push([at, m.index]);
        if (PROSE_FENCES.has(m[2].trim())) {
            const bodyStart = m.index + m[0].indexOf('\n') + 1;
            const bodyEnd = bodyStart + m[3].length;
            masked.push([m.index, bodyStart], [bodyEnd, end]);
            prose.push([bodyStart, bodyEnd]);
        } else {
            masked.push([m.index, end]);
        }
        at = end;
    }
    prose.push([at, text.length]);
    for (const [from, to] of prose) {
        const slice = text.slice(from, to);
        for (const pattern of INLINE_CODE) {
            for (const [s, e] of spansOf(slice, pattern)) masked.push([from + s, from + e]);
        }
    }
    return unmasked(text.length, masked);
}

/** The English pack: the contents of every string VALUE, `{{ param }}` holes excluded. */
export function i18nValueRanges(text) {
    const ranges = [];
    const strings = /"((?:[^"\\]|\\.)*)"(\s*:)?/g;
    for (const m of text.matchAll(strings)) {
        if (m[2]) continue;
        const from = m.index + 1;
        for (const [s, e] of unmasked(m[1].length, spansOf(m[1], /\{\{[^}]*\}\}/g))) ranges.push([from + s, from + e]);
    }
    return ranges;
}

/** An Angular template: text nodes and the attributes a person reads, never bindings or comments. */
export function templateRanges(text) {
    const ranges = [];
    const tags = spansOf(text, /<(?:!--[\s\S]*?--|[^>]*)>/g);
    const masked = [
        ...tags,
        ...spansOf(text, /\{\{[\s\S]*?\}\}/g),
        ...spansOf(text, /@(?:if|else if|for|switch|case|defer|let|placeholder|loading|error)\b[^{\n]*/g),
    ];
    ranges.push(...unmasked(text.length, masked));
    const attribute = new RegExp(`(?:^|\\s)(?:${READ_ATTRIBUTES.join('|')})="([^"]*)"`, 'g');
    for (const [from, to] of tags) {
        if (text.startsWith('<!--', from)) continue;
        const tag = text.slice(from, to);
        for (const m of tag.matchAll(attribute)) {
            const valueStart = from + m.index + m[0].length - m[1].length - 1;
            const holes = spansOf(m[1], /\{\{[\s\S]*?\}\}/g);
            for (const [s, e] of unmasked(m[1].length, holes)) ranges.push([valueStart + s, valueStart + e]);
        }
    }
    return ranges.sort((a, b) => a[0] - b[0]);
}

/** A component's inline `template:` literal, read as a template; the rest of the file is code. */
export function inlineTemplateRanges(text) {
    const ranges = [];
    for (const m of text.matchAll(/\btemplate:\s*`/g)) {
        const from = m.index + m[0].length;
        let to = from;
        while (to < text.length && text[to] !== '`') to += text[to] === '\\' ? 2 : 1;
        for (const [s, e] of templateRanges(text.slice(from, to))) ranges.push([from + s, from + e]);
    }
    return ranges;
}

/**
 * Generated from files this guard cannot fix: `AGENTS.md` is the superproject's
 * `guidelines/PROJECT.md` plus this app's `CLAUDE.md` (which is guarded), and
 * `pnpm run agents:check` there fails on a hand edit.
 */
const GENERATED = new Set(['AGENTS.md']);

/**
 * TypeScript whose string literals are prose a person reads: the public wiki's
 * text, and the stage directions and scene notes the Story Dev reader shows.
 */
const PROSE_SOURCES = new Set([
    'src/app/features/wiki/wiki.content.ts',
    'src/app/features/dev-tools/lib/story-dev/story-dev-catalog.ts',
    'src/app/features/dev-tools/lib/story-script/story-script-catalog.ts',
]);

/** JSON whose string values are prose: the attribution ledger the wiki links as a download. */
const JSON_PROSE = new Set(['public/asset-attribution/manual.json']);

/**
 * The prose in a TypeScript file: every string literal with a space in it
 * (one without is an id, a key or a class name), minus `${ }` holes. Comments
 * and the code between literals are skipped.
 */
export function stringLiteralRanges(text) {
    const ranges = [];
    const isProse = (from, to) => /\s/.test(text.slice(from, to));

    /** Scans code from `i` to the `}` closing a `${` (or the end), returning the index after it. */
    function code(i, inHole) {
        let depth = 0;
        while (i < text.length) {
            const c = text[i];
            if (c === '/' && text[i + 1] === '/') i = text.indexOf('\n', i) === -1 ? text.length : text.indexOf('\n', i);
            else if (c === '/' && text[i + 1] === '*') i = text.indexOf('*/', i + 2) === -1 ? text.length : text.indexOf('*/', i + 2) + 2;
            else if (c === "'" || c === '"') i = quoted(i, c);
            else if (c === '`') i = template(i);
            else if (c === '{') (depth++, i++);
            else if (c === '}') {
                if (inHole && depth === 0) return i + 1;
                depth--;
                i++;
            } else i++;
        }
        return i;
    }

    function quoted(i, quote) {
        let end = i + 1;
        while (end < text.length && text[end] !== quote && text[end] !== '\n') end += text[end] === '\\' ? 2 : 1;
        if (isProse(i + 1, end)) ranges.push([i + 1, end]);
        return end + 1;
    }

    function template(i) {
        const pieces = [];
        let from = i + 1;
        let at = from;
        while (at < text.length && text[at] !== '`') {
            if (text[at] === '\\') at += 2;
            else if (text[at] === '$' && text[at + 1] === '{') {
                pieces.push([from, at]);
                at = code(at + 2, true);
                from = at;
            } else at++;
        }
        pieces.push([from, at]);
        if (pieces.some(([s, e]) => isProse(s, e))) ranges.push(...pieces.filter(([s, e]) => e > s));
        return at + 1;
    }

    code(0, false);
    return ranges;
}

/** Which reader a guarded file gets, or `undefined` when the file is not guarded. */
export function readerFor(path) {
    const posix = path.split(sep).join('/');
    const name = posix.slice(posix.lastIndexOf('/') + 1);
    if (GENERATED.has(posix)) return undefined;
    if (posix === 'public/i18n/en.json' || JSON_PROSE.has(posix)) return i18nValueRanges;
    if (posix.startsWith('src/') && name.endsWith('.html')) return templateRanges;
    if (PROSE_SOURCES.has(posix)) return stringLiteralRanges;
    if (posix.startsWith('src/') && name.endsWith('.ts') && !name.endsWith('.spec.ts')) return inlineTemplateRanges;
    if (name.endsWith('.md')) return markdownRanges;
    return undefined;
}

/** `text` with every hit spelled the American way. */
export function applyFixes(text, hits) {
    let out = text;
    for (const hit of [...hits].sort((a, b) => b.start - a.start)) {
        out = out.slice(0, hit.start) + hit.american + out.slice(hit.end);
    }
    return out;
}

function* walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (SKIP_DIRS.has(entry.name)) continue;
            if (dir === APP_ROOT && SKIP_ROOT_DIRS.has(entry.name)) continue;
            yield* walk(join(dir, entry.name));
        } else if (entry.isFile()) {
            yield join(dir, entry.name);
        }
    }
}

/** 1-based line and column of `index` in `text`. */
export function lineAndColumn(text, index) {
    const before = text.slice(0, index);
    return { line: before.split('\n').length, column: index - before.lastIndexOf('\n') };
}

/** The command that rewrites every hit, whole app or the given files. */
export const FIX_COMMAND = 'pnpm run lint:spelling:fix';

/**
 * @typedef {{ path: string, line: number, column: number, word: string, american: string }} Finding
 *
 * The report for a run that found British spellings: one `path:line:col  word → american`
 * line a hit, then a summary naming the files and the one command that fixes them.
 * The summary comes LAST and stands alone, because a publish gate or a CI log
 * often shows only the tail of `pnpm run lint`; a repair should be one edit or one
 * command from what it shows. Returns '' when there is nothing to report.
 *
 * @param {Finding[]} findings
 */
export function formatReport(findings) {
    if (findings.length === 0) return '';
    const files = [...new Set(findings.map((f) => f.path))];
    const lines = findings.map((f) => `${f.path}:${f.line}:${f.column}  ${f.word} → ${f.american}`);
    const handoff = files.some((path) => path.split(sep).join('/').startsWith('docs/handoffs/'));
    return [
        ...lines,
        '',
        `american-spelling: ${findings.length} British spelling(s) in ${files.length} file(s): ${files.join(', ')}.`,
        'pmd-online is written in American English everywhere: shipped text, docs and handoff notes alike.',
        ...(handoff
            ? ['A handoff note is checked like any doc: write "Behavior (decided)", even where a template says "Behaviour".']
            : []),
        `Fix: ${FIX_COMMAND} -- ${files.join(' ')}   (or ${FIX_COMMAND} for the whole app), then re-run pnpm run lint:spelling.`,
        'A word that is American too comes out of scripts/american-spelling/british-words.mjs instead.',
    ].join('\n');
}

/** The guarded files to read: the whole app, or the given files and directories (relative to `cwd`). */
function* targets(paths, cwd) {
    if (paths.length === 0) {
        yield* walk(APP_ROOT);
        return;
    }
    for (const path of paths) {
        const absolute = resolve(cwd, path);
        if (statSync(absolute).isDirectory()) yield* walk(absolute);
        else yield absolute;
    }
}

/**
 * `check.mjs [--fix] [path...]`: report (exit 1 on a hit) or rewrite in place,
 * over the whole app or only the paths given.
 */
export function main(argv, { cwd = process.cwd(), log = console.log, error = console.error } = {}) {
    const fix = argv.includes('--fix');
    const paths = argv.filter((arg) => arg !== '--fix' && arg !== '--');
    /** @type {Finding[]} */
    const findings = [];
    let rewritten = 0;
    for (const file of targets(paths, cwd)) {
        const path = relative(APP_ROOT, file);
        const reader = readerFor(path);
        if (!reader) continue;
        const text = readFileSync(file, 'utf8');
        const hits = findInRanges(text, reader(text));
        if (hits.length === 0) continue;
        if (fix) {
            writeFileSync(file, applyFixes(text, hits));
            rewritten++;
        }
        for (const hit of hits) findings.push({ path, ...lineAndColumn(text, hit.start), word: hit.word, american: hit.american });
    }
    if (fix) {
        log(`american-spelling: rewrote ${findings.length} British spelling(s) in ${rewritten} file(s).`);
        for (const f of findings) log(`  ${f.path}:${f.line}:${f.column}  ${f.word} → ${f.american}`);
        return 0;
    }
    if (findings.length > 0) {
        error(formatReport(findings));
        return 1;
    }
    return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    process.exitCode = main(process.argv.slice(2));
}
