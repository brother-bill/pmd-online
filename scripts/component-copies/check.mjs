#!/usr/bin/env node
/* global console, process */
/**
 * A guard on what the app's components repeat. Run from the app root
 * (`pnpm run lint` does); it takes about three seconds.
 *
 *   node scripts/component-copies/check.mjs                 the gate
 *   node scripts/component-copies/check.mjs --file <path>   a file's rules that another file has too
 *   node scripts/component-copies/check.mjs --top 20        the widest groups, exact and near
 *   node scripts/component-copies/check.mjs --write         lower the baseline to today's counts
 *
 * What it holds:
 *
 * 1. The visually hidden class (`.sr-only`, `.lib-sr-only`, `.visually-hidden`)
 *    is declared NOWHERE here: ngx-ui's is on every page (`theme.theme()` in
 *    `src/styles.scss`) and is `!important`. Write `class="sr-only"`.
 * 2. A component's, directive's or service's own `t()`, a component's own
 *    `iconFailed`, and raw colors in its styles: a number for each file in `baseline.json`, which only falls. Over
 *    it fails; under it fails too, until `--write` lowers it, so a fix leaves no
 *    room for a new one (as `eslint-rules/lib-allowlist.mjs`). A file that is
 *    not listed may have none. A moved file takes its entry along by hand.
 * 3. Exact copies of a rule: the same declarations, in any order, in a rule of
 *    four or more, in two or more files. One ceiling for the app. Over it fails;
 *    under it is only a reminder, because deleting a copy in one file changes
 *    another file's count, and two branches would each break the other.
 *
 * Near copies (60% the same) are a hint and never fail: `--top` prints them.
 *
 * It is no ESLint rule because lint results are cached for each file by its own
 * text, and a copy is a fact about two files.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exactCopies, extraCopies, filesIn, nearCopies, scan } from './scan.mjs';

const BASELINE = join(dirname(fileURLToPath(import.meta.url)), 'baseline.json');

/** What each per-file count is, and what to write instead. */
const KINDS = {
    translator: ['its own t() translation helper', 'use the `translate` pipe, or `readonly t = injectText()` (core/services/i18n/inject-text.ts) where code needs the words'],
    iconFailed: ['its own iconFailed bookkeeping', 'draw the item with a shared piece of shared/components/item-icon'],
    rawColors: ['raw colors in its styles', "use a token of src/styles.scss, var(--pmd-...), with no spare value"],
};

/**
 * The scan held against the baseline: `{ failures, reminders }`, both lines to print.
 *
 * @param {{ files: Map<string, Record<string, number>>, hidden: { id: string, selector: string }[], rules: object[] }} found
 * @param {{ exactCopies: number, files: Record<string, Record<string, number>> }} baseline
 */
export function hold(found, baseline) {
    const failures = found.hidden.map(
        ({ id, selector }) => `${id}: declares "${selector}" again. Delete the rule: the class is ngx-ui's, already on every page.`,
    );
    const reminders = [];
    for (const id of [...new Set([...found.files.keys(), ...Object.keys(baseline.files)])].sort()) {
        for (const [kind, [what, instead]] of Object.entries(KINDS)) {
            const now = found.files.get(id)?.[kind] ?? 0;
            const held = baseline.files[id]?.[kind] ?? 0;
            if (now > held) failures.push(`${id}: ${what}: ${now}, may have ${held}. Instead, ${instead}.`);
            if (now < held) failures.push(`${id}: ${what}: down to ${now} from ${held}. Lower the baseline with --write.`);
        }
    }
    const extra = extraCopies(exactCopies(found.rules));
    if (extra > baseline.exactCopies) {
        failures.push(
            `${extra} rules are exact copies of another file's; the ceiling is ${baseline.exactCopies}. ` +
                'Run with --file <your component> to see its copies, and share the rule instead.',
        );
    } else if (extra < baseline.exactCopies) {
        reminders.push(`exact copies are down to ${extra} from ${baseline.exactCopies}: --write lowers the ceiling.`);
    }
    return { failures, reminders };
}

/** The baseline at today's counts, never above what it held: a rise is written by hand, with its reason in the pull request. */
export function lowered(found, baseline) {
    const files = {};
    for (const id of Object.keys(baseline.files).sort()) {
        const entry = {};
        for (const kind of Object.keys(KINDS)) {
            const count = Math.min(found.files.get(id)?.[kind] ?? 0, baseline.files[id][kind] ?? 0);
            if (count) entry[kind] = count;
        }
        if (Object.keys(entry).length) files[id] = entry;
    }
    return { exactCopies: Math.min(baseline.exactCopies, extraCopies(exactCopies(found.rules))), files };
}

/** One line for each file, so two branches that lower two files do not conflict. */
export function formatBaseline({ exactCopies: ceiling, files }) {
    const lines = Object.entries(files).map(([id, entry]) => `        ${JSON.stringify(id)}: ${JSON.stringify(entry)}`);
    return `{\n    "exactCopies": ${ceiling},\n    "files": {\n${lines.join(',\n')}\n    }\n}\n`;
}

function print(title, groups) {
    console.log(`\n${title}`);
    for (const group of groups) {
        console.log(`\n${filesIn(group)} files  ${[...group[0].set].join('; ')}`);
        for (const where of new Set(group.map(rule => `${rule.id}  ${rule.selector}`))) console.log(`    ${where}`);
    }
}

function main(args) {
    const arg = name => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
    const found = scan('.');
    const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
    const exact = exactCopies(found.rules);

    if (args.includes('--file')) {
        const file = arg('--file') ?? '';
        print(`Rules of ${file} that another file has too`, exact.filter(group => group.some(rule => rule.id === file)));
        return 0;
    }
    if (args.includes('--top')) {
        const top = Number(arg('--top')) || 20;
        const near = nearCopies(found.rules);
        print(`EXACT: ${exact.length} groups, ${extraCopies(exact)} extra`, exact.slice(0, top));
        print(`NEAR: ${near.length} groups, ${extraCopies(near)} extra`, near.slice(0, top));
        return 0;
    }
    if (args.includes('--write')) {
        const next = lowered(found, baseline);
        writeFileSync(BASELINE, formatBaseline(next));
        const { failures } = hold(found, next);
        for (const line of failures) console.error(`component copies: ${line}`);
        console.log(`component copies: baseline written${failures.length ? '; what is above it stays a failure.' : '.'}`);
        return failures.length ? 1 : 0;
    }

    const { failures, reminders } = hold(found, baseline);
    for (const line of reminders) console.log(`component copies: ${line}`);
    if (failures.length) {
        console.error(`component copies: ${failures.length} problem(s). What each count is: scripts/component-copies/check.mjs.`);
        for (const line of failures) console.error(`  ${line}`);
        return 1;
    }
    const sum = kind => [...found.files.values()].reduce((total, entry) => total + entry[kind], 0);
    const near = nearCopies(found.rules);
    console.log(
        `component copies: ${found.components} components; exact ${extraCopies(exact)} (ceiling ${baseline.exactCopies}), ` +
            `near ${extraCopies(near)} (a hint), own t() ${sum('translator')}, iconFailed ${sum('iconFailed')}, raw colors ${sum('rawColors')}.`,
    );
    return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
