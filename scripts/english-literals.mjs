#!/usr/bin/env node
/**
 * English literals in TypeScript: every one is translated or KNOWN.
 *
 * Owner, 2026-12-03: "we do need to make sure that hardcoded english strings
 * are all addressed or known to not be translated". Templates are covered by
 * the ESLint rule `pmd/no-hardcoded-text`; this is the TypeScript half:
 * strings built in components, scenes, services and config.
 *
 * It parses every non-spec `.ts` file under src/app and collects string and
 * template literals that read as English prose (two or more words). Calls to
 * console/loggers/crash reporting and thrown errors are skipped, and so are
 * decorators (inline templates belong to the lint rule). What is left is
 * compared with `i18n/english-literals.json`: one entry per file that is
 * ALLOWED to hold English, with the count and the reason (internal ids and
 * diagnostics, developer-only screens, registry data the owner keeps in
 * English such as move names, the wiki). The 2026-12-03 audit classified
 * every hit line by line before this baseline was written.
 *
 * Run (from apps/pmd-online):
 *   node scripts/english-literals.mjs           check (part of `pnpm run lint`)
 *   node scripts/english-literals.mjs --list <file>   print a file's hits
 *   node scripts/english-literals.mjs --write   rewrite the counts (keeps
 *                                               reasons; new files get
 *                                               "TODO: classify")
 *
 * When the check fails on new English: put the text through a key (en.json,
 * es.json and ja.json, then `pnpm run i18n:state`), or, if it never reaches a
 * player or is deliberately English, raise that file's count with --write
 * and say why in its `reason`. When a count drops (you translated or deleted
 * something), --write lowers it: the list only shrinks on its own.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(APP, 'src/app');
const BASELINE = join(APP, 'i18n/english-literals.json');

/** Prose: two or more words, not a key, selector, path or URL. */
export function prose(raw) {
    const text = raw.replace(/\$\{[^}]*\}/g, ' X ').trim();
    const words = text.match(/[A-Za-z][a-z']+/g) ?? [];
    if (words.length < 2 || !/[a-z]{2,} [a-zA-Z]/.test(text)) return null;
    if (/^[a-z0-9_.-]+$/.test(text)) return null; // an i18n key or id
    if (/^[.#[]|[{};]\s*$|^\(|^https?:|^\//.test(text)) return null; // CSS, code, URLs, paths
    if (/^[a-z-]+(\s[a-z-]+)*$/.test(text)) return null; // class lists, enum-ish words
    return text;
}

const SKIPPED_CALLS = /console\.|logger\.|\.debug$|\.warn$|\.error$|\.info$|crash|captureException|addBreadcrumb|mplog/;

export function scanSource(fileName, source) {
    const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
    const hits = [];
    const visit = node => {
        if (ts.isDecorator(node) || ts.isThrowStatement(node)) return;
        if (ts.isCallExpression(node) && SKIPPED_CALLS.test(node.expression.getText(sf))) return;
        if (ts.isNewExpression(node) && /Error$/.test(node.expression.getText(sf))) return;
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
            const text = prose(node.getText(sf).slice(1, -1));
            if (text) hits.push({ line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1, text });
            return;
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return hits;
}

function* files(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) yield* files(path);
        else if (path.endsWith('.ts') && !path.endsWith('.spec.ts')) yield path;
    }
}

export function scanApp() {
    const found = {};
    for (const path of files(SRC)) {
        const hits = scanSource(path, readFileSync(path, 'utf8'));
        if (hits.length) found[relative(APP, path)] = hits;
    }
    return found;
}

function main(argv) {
    const found = scanApp();
    const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
    if (argv[0] === '--list') {
        for (const hit of found[argv[1]] ?? []) console.log(`${argv[1]}:${hit.line}  ${hit.text}`);
        return 0;
    }
    if (argv[0] === '--write') {
        const next = {};
        for (const file of Object.keys(found).sort()) {
            next[file] = { count: found[file].length, reason: baseline.files[file]?.reason ?? 'TODO: classify' };
        }
        writeFileSync(BASELINE, JSON.stringify({ ...baseline, files: next }, null, 4) + '\n');
        const todo = Object.values(next).filter(entry => entry.reason.startsWith('TODO')).length;
        console.log(`${BASELINE}: ${Object.keys(next).length} files${todo ? `, ${todo} still TODO: classify` : ''}`);
        return 0;
    }
    const problems = [];
    for (const [file, hits] of Object.entries(found)) {
        const allowed = baseline.files[file];
        if (!allowed) {
            problems.push(`${file}: ${hits.length} English literal(s) in a file the list does not know:`);
            for (const hit of hits) problems.push(`    ${file}:${hit.line}  ${hit.text}`);
        } else if (hits.length > allowed.count) {
            problems.push(`${file}: ${hits.length} English literals, the list allows ${allowed.count} (${allowed.reason}). All of them:`);
            for (const hit of hits) problems.push(`    ${file}:${hit.line}  ${hit.text}`);
        } else if (hits.length < allowed.count) {
            problems.push(`${file}: ${hits.length} English literals, the list still allows ${allowed.count}: lower it (--write).`);
        } else if (allowed.reason.startsWith('TODO')) {
            problems.push(`${file}: listed as "${allowed.reason}": say why it stays English.`);
        }
    }
    for (const file of Object.keys(baseline.files)) {
        if (!found[file]) problems.push(`${file}: listed, but it has no English literals now: drop it (--write).`);
    }
    if (problems.length) {
        console.error(problems.join('\n'));
        console.error(
            '\nEnglish a player can read goes through a key in public/i18n/{en,es,ja}.json.' +
                '\nIf this text is internal, dev-only or deliberately English, run' +
                '\n`node scripts/english-literals.mjs --write` and give the file a reason in i18n/english-literals.json.',
        );
        return 1;
    }
    console.log(`english-literals: ${Object.keys(found).length} files hold English, every one listed with a reason`);
    return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
