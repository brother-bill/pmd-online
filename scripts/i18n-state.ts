/**
 * The translation-state manifest: `i18n/translation-state.json`, the
 * per-locale record of which English each es and ja string was written
 * against (`translation-state` in `@singularity/pmd-contracts`, which owns
 * every rule here: the hash, the manifest's shape, reconciliation and both
 * serializers. Nothing in this file re-implements any of it; api-time's
 * translation endpoints read the same module, so the two sides cannot
 * disagree about what is stale).
 *
 * WHY. `es.json` and `ja.json` are translations of `en.json`, and nothing in
 * a locale file can say whether its string still matches today's English: an
 * edited English line leaves the Spanish one quietly describing a sentence
 * that no longer exists. The manifest records, per key and per locale, the
 * hash of the English the translation was last written against. Editing
 * `en.json` changes no record, so every other locale's string goes stale by
 * computation; adding or updating an es or ja string records today's English
 * hash for it. Stale counts are a REPORT, never a failure: what the gate
 * refuses is a manifest that has drifted from the packs (a translation
 * added without recording it, a key removed without dropping its record),
 * and a pack that does not round-trip byte for byte through
 * `serializePack`, which is what the api-time submit path writes. `--check`
 * and every mode that writes also refuse a key written twice in one object
 * of a pack or the manifest (`duplicateKeys`; `--report` lists it): a merge
 * GitHub made without the `json-keys` driver can leave one, and only a
 * person can say which value stays.
 *
 * The manifest is a sibling of `public/`, not inside it, so it is never
 * shipped as a site asset.
 *
 * Run (from apps/pmd-online):
 *   pnpm run i18n:state                       reconcile the manifest with the
 *                                             packs and write it; rewrite a
 *                                             pack that does not round-trip
 *   pnpm run i18n:state -- --check            exit 1 listing what the above
 *                                             would change (validate:content)
 *   pnpm run i18n:state -- --report [--verbose]
 *                                             current / stale / missing per
 *                                             locale; --verbose lists the
 *                                             keys; exit 0 always
 *   pnpm run i18n:state -- --mark <locale> <key...>
 *                                             "I caught these up by hand":
 *                                             record today's English for them
 *   pnpm run i18n:state -- --mark-all <locale>
 *                                             the same for every stale key
 *
 * `run()` takes the app root and a log sink so `i18n-state.spec.ts` can
 * drive every mode on a temporary tree; the guard at the bottom is the CLI.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
    DEFAULT_TRANSLATION_LOCALES,
    TRANSLATION_SOURCE_LOCALE,
    flattenPack,
    keyState,
    markCaughtUp,
    parseTranslationState,
    reconcileState,
    serializePack,
    serializeState,
} from '@singularity/pmd-contracts';
import type {
    FlatPack,
    TranslationKeyState,
    TranslationPack,
    TranslationState,
    TranslationStateChange,
} from '@singularity/pmd-contracts';

/** Where the packs live, relative to the app root: what the app ships. */
export const PACKS_DIR = 'public/i18n';
/** The manifest, relative to the app root: beside `public/`, never in it. */
export const STATE_FILE = 'i18n/translation-state.json';

export interface Io {
    /** The app root (`apps/pmd-online`): `public/i18n/` and `i18n/` hang off it. */
    root: string;
    /** One line of output. The CLI prints it; the spec collects it. */
    log: (line: string) => void;
}

export interface Reconciled {
    /** `en` and every tracked locale, as parsed. */
    packs: Record<string, TranslationPack>;
    /** The same packs flattened to dot keys. */
    flat: Record<string, FlatPack>;
    /** The manifest after reconciliation. */
    state: TranslationState;
    /** What reconciliation moved; empty when the manifest already agreed. */
    changes: TranslationStateChange[];
    /** `serializeState(state)` differs from the file on disk (or there is no file). */
    stateDrift: boolean;
    /** The manifest file does not exist yet. */
    stateMissing: boolean;
    /** Locales whose pack file is not byte for byte `serializePack` of itself. */
    packDrift: string[];
    /** Keys written twice in one object of a pack or the manifest; --check and every write refuse these. */
    duplicates: DuplicateKey[];
}

/** One key written more than once in the same object of one file. */
export interface DuplicateKey {
    /** The file, relative to the app root. */
    file: string;
    /** The key's path from the top of the file, dot-joined (`menu.start`, `keys.menu.start`). */
    path: string;
    /** 1-based line of every occurrence, in file order. */
    lines: number[];
}

/**
 * Every key that appears more than once in the same object of `text`, in
 * the order of its first occurrence.
 *
 * WHY. These files merge by key (the `json-keys` driver in `.gitattributes`),
 * but GitHub's own merge ignores a driver, and a line merge of two branches
 * that each moved or re-added a key can leave it in two places. `JSON.parse`
 * then keeps the LAST value at the FIRST place without a word, and a
 * rewrite through `serializePack` would make that silent choice permanent.
 * Which value is right is a person's call, so the script names both lines
 * and writes nothing.
 *
 * A scanner, not a parser: it assumes JSON (the caller parses the same text
 * with `JSON.parse`, which is what rejects anything malformed).
 */
export function duplicateKeys(text: string, file: string): DuplicateKey[] {
    interface Frame {
        path: string[];
        /** Objects: every key so far with its lines. Arrays: null. */
        seen: Map<string, number[]> | null;
        /** Objects: the next string is a key. */
        expectKey: boolean;
        /** Objects: the last key read. Arrays: the current index. */
        at: string;
    }
    const stack: Frame[] = [];
    const found: DuplicateKey[] = [];
    let line = 1;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        const top = stack.at(-1);
        if (c === '\n') {
            line++;
        } else if (c === '"') {
            const start = i;
            for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++;
            if (top?.seen && top.expectKey) {
                const key = JSON.parse(text.slice(start, i + 1)) as string;
                const lines = top.seen.get(key);
                if (lines) lines.push(line);
                else top.seen.set(key, [line]);
                top.expectKey = false;
                top.at = key;
            }
        } else if (c === '{' || c === '[') {
            stack.push({
                path: top ? [...top.path, top.at] : [],
                seen: c === '{' ? new Map() : null,
                expectKey: c === '{',
                at: '0',
            });
        } else if (c === '}' || c === ']') {
            const frame = stack.pop();
            if (!frame?.seen) continue;
            for (const [key, lines] of frame.seen) {
                if (lines.length > 1) found.push({ file, path: [...frame.path, key].join('.'), lines });
            }
        } else if (c === ',' && top) {
            if (top.seen) top.expectKey = true;
            else top.at = String(Number(top.at) + 1);
        }
    }
    return found.sort((a, b) => a.lines[0] - b.lines[0]);
}

function describeDuplicate(dup: DuplicateKey): string {
    return `${dup.file}:${dup.lines[0]}: ${dup.path} is written ${dup.lines.length} times (lines ${dup.lines.join(', ')})`;
}

const DUPLICATE_ADVICE =
    'The same key twice is a merge left unresolved: keep one value for each by hand, then run `pnpm run i18n:state`.';

function packPath(root: string, locale: string): string {
    return join(root, PACKS_DIR, `${locale}.json`);
}

function statePath(root: string): string {
    return join(root, STATE_FILE);
}

function readState(root: string): { text: string; state: TranslationState } | null {
    const path = statePath(root);
    if (!existsSync(path)) return null;
    const text = readFileSync(path, 'utf8');
    return { text, state: parseTranslationState(text) };
}

/**
 * Read `en` and every locale the manifest tracks (the contracts' defaults
 * when there is no manifest yet). A locale file that does not exist is an
 * error, not an empty pack: the three packs are the app's, and a missing one
 * is a broken checkout rather than an untranslated language.
 */
function readPacks(
    root: string,
    locales: readonly string[],
): { packs: Record<string, TranslationPack>; texts: Record<string, string> } {
    const packs: Record<string, TranslationPack> = {};
    const texts: Record<string, string> = {};
    for (const locale of [TRANSLATION_SOURCE_LOCALE, ...locales]) {
        const path = packPath(root, locale);
        if (!existsSync(path)) throw new Error(`no pack for ${locale}: ${path}`);
        const text = readFileSync(path, 'utf8');
        texts[locale] = text;
        packs[locale] = JSON.parse(text) as TranslationPack;
    }
    return { packs, texts };
}

/** Everything every mode starts from: the packs, the manifest, and how far apart they are. */
export async function reconcile(root: string): Promise<Reconciled> {
    const existing = readState(root);
    const locales = existing?.state.locales ?? DEFAULT_TRANSLATION_LOCALES;
    const { packs, texts } = readPacks(root, locales);
    const { state, changes } = await reconcileState(packs, existing?.state);
    const flat: Record<string, FlatPack> = {};
    for (const locale of Object.keys(packs)) flat[locale] = flattenPack(packs[locale]);
    return {
        packs,
        flat,
        state,
        changes,
        stateDrift: existing === null || serializeState(state) !== existing.text,
        stateMissing: existing === null,
        packDrift: Object.keys(packs).filter(locale => serializePack(packs[locale]) !== texts[locale]),
        duplicates: [
            ...Object.keys(texts).flatMap(locale => duplicateKeys(texts[locale], `${PACKS_DIR}/${locale}.json`)),
            ...(existing ? duplicateKeys(existing.text, STATE_FILE) : []),
        ],
    };
}

function describeChange(change: TranslationStateChange): string {
    switch (change.kind) {
        case 'added':
            return `added     ${change.key}`;
        case 'removed':
            return `removed   ${change.key}`;
        case 'recorded':
            return `recorded  ${change.locale}  ${change.key}`;
        case 'cleared':
            return `cleared   ${change.locale}  ${change.key}`;
    }
}

function writeState(root: string, state: TranslationState): void {
    const path = statePath(root);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, serializeState(state));
}

/** Per locale, every en key sorted into current / stale / missing. */
export async function localeReport(
    reconciled: Reconciled,
    locale: string,
): Promise<Record<TranslationKeyState, string[]>> {
    const { flat, state } = reconciled;
    const slot = state.locales.indexOf(locale);
    const en = flat[TRANSLATION_SOURCE_LOCALE];
    const out: Record<TranslationKeyState, string[]> = { current: [], stale: [], missing: [] };
    for (const key of Object.keys(state.keys)) {
        const text = (flat[locale] as Record<string, string | undefined>)[key];
        out[await keyState(en[key], text, state.keys[key][slot])].push(key);
    }
    return out;
}

/** A write would keep whichever value `JSON.parse` kept; stop before it does. */
function refuseDuplicates(r: Reconciled): void {
    if (r.duplicates.length === 0) return;
    throw new Error([...r.duplicates.map(describeDuplicate), DUPLICATE_ADVICE].join('\n'));
}

async function modeWrite(io: Io): Promise<number> {
    const r = await reconcile(io.root);
    refuseDuplicates(r);
    for (const change of r.changes) io.log(describeChange(change));
    if (r.stateDrift) {
        writeState(io.root, r.state);
        io.log(`${STATE_FILE}: ${r.stateMissing ? 'created' : 'written'}, ${r.changes.length} change(s)`);
    } else {
        io.log(`${STATE_FILE}: already reconciled`);
    }
    for (const locale of r.packDrift) {
        writeFileSync(packPath(io.root, locale), serializePack(r.packs[locale]));
        io.log(`${PACKS_DIR}/${locale}.json: reformatted (serializePack)`);
    }
    return 0;
}

async function modeCheck(io: Io): Promise<number> {
    const r = await reconcile(io.root);
    if (r.duplicates.length > 0) {
        // Everything else --check could say follows from the duplicate
        // (the parse dropped a value), and its advice, a rewrite, is the
        // one thing not to do yet.
        for (const dup of r.duplicates) io.log(describeDuplicate(dup));
        io.log(DUPLICATE_ADVICE);
        return 1;
    }
    const problems: string[] = [];
    if (r.stateMissing) {
        problems.push(`${STATE_FILE} does not exist`);
    } else if (r.changes.length > 0) {
        problems.push(
            `${STATE_FILE} is not reconciled with ${PACKS_DIR} (${r.changes.length} change(s)):`,
            ...r.changes.map(change => `  ${describeChange(change)}`),
        );
    } else if (r.stateDrift) {
        problems.push(`${STATE_FILE} is not in serializeState form`);
    }
    for (const locale of r.packDrift) {
        problems.push(`${PACKS_DIR}/${locale}.json does not round-trip through serializePack`);
    }
    if (problems.length === 0) {
        io.log(
            `${STATE_FILE}: reconciled, ${Object.keys(r.state.keys).length} keys over ${r.state.locales.join(', ')}`,
        );
        return 0;
    }
    for (const line of problems) io.log(line);
    io.log('Run `pnpm run i18n:state` and commit the result.');
    return 1;
}

async function modeReport(io: Io, verbose: boolean): Promise<number> {
    const r = await reconcile(io.root);
    for (const dup of r.duplicates) io.log(describeDuplicate(dup));
    if (r.stateMissing) io.log(`${STATE_FILE} does not exist; counts below are against a fresh manifest`);
    else if (r.changes.length > 0) {
        io.log(`${STATE_FILE} is not reconciled (${r.changes.length} pending change(s); run pnpm run i18n:state)`);
    }
    const total = Object.keys(r.state.keys).length;
    for (const locale of r.state.locales) {
        const report = await localeReport(r, locale);
        io.log(
            `${locale}: ${total} keys: ${report.current.length} current, ` +
                `${report.stale.length} stale, ${report.missing.length} missing`,
        );
        if (!verbose) continue;
        for (const key of report.stale) io.log(`  stale    ${locale}  ${key}`);
        for (const key of report.missing) io.log(`  missing  ${locale}  ${key}`);
    }
    return 0;
}

function requireLocale(state: TranslationState, locale: string | undefined): string {
    if (!locale) throw new Error(`Supply a locale (${state.locales.join(', ')})`);
    if (!state.locales.includes(locale)) {
        throw new Error(`unknown locale ${JSON.stringify(locale)}; the manifest tracks ${state.locales.join(', ')}`);
    }
    return locale;
}

async function modeMark(io: Io, locale: string, keys: readonly string[]): Promise<number> {
    const r = await reconcile(io.root);
    refuseDuplicates(r);
    const en = r.flat[TRANSLATION_SOURCE_LOCALE];
    const own = r.flat[locale] as Record<string, string | undefined>;
    for (const key of keys) {
        if (!(key in en)) throw new Error(`${key} is not an en key`);
        if (own[key] === undefined) {
            throw new Error(`${locale} has no string for ${key}; add the translation, then run pnpm run i18n:state`);
        }
    }
    const state = await markCaughtUp(r.state, locale, keys, r.packs[TRANSLATION_SOURCE_LOCALE]);
    writeState(io.root, state);
    io.log(`${STATE_FILE}: ${keys.length} ${locale} key(s) marked current`);
    return 0;
}

async function modeMarkAll(io: Io, locale: string): Promise<number> {
    const r = await reconcile(io.root);
    refuseDuplicates(r);
    const { stale } = await localeReport(r, locale);
    const state = await markCaughtUp(r.state, locale, stale, r.packs[TRANSLATION_SOURCE_LOCALE]);
    writeState(io.root, state);
    io.log(
        stale.length === 0
            ? `${STATE_FILE}: nothing stale for ${locale}`
            : `${STATE_FILE}: ${stale.length} stale ${locale} key(s) marked current`,
    );
    return 0;
}

const USAGE =
    'usage: i18n-state.ts [--check | --report [--verbose] | --mark <locale> <key...> | --mark-all <locale>]';

/** The CLI: returns the exit code; throws on a usage or data error. */
export async function run(args: readonly string[], io: Io): Promise<number> {
    // `pnpm run i18n:state -- --check` hands the script `-- --check`: pnpm
    // (11) forwards the separator itself. Both spellings are documented.
    const [mode, ...rest] = args[0] === '--' ? args.slice(1) : args;
    switch (mode) {
        case undefined:
            if (rest.length > 0) throw new Error(USAGE);
            return modeWrite(io);
        case '--check':
            if (rest.length > 0) throw new Error(USAGE);
            return modeCheck(io);
        case '--report': {
            const verbose = rest.includes('--verbose');
            if (rest.some(arg => arg !== '--verbose')) throw new Error(USAGE);
            return modeReport(io, verbose);
        }
        case '--mark': {
            const r = await reconcile(io.root);
            const locale = requireLocale(r.state, rest[0]);
            const keys = rest.slice(1);
            if (keys.length === 0) throw new Error(`Supply at least one key to mark for ${locale}`);
            return modeMark(io, locale, keys);
        }
        case '--mark-all': {
            if (rest.length !== 1) throw new Error(USAGE);
            const r = await reconcile(io.root);
            return modeMarkAll(io, requireLocale(r.state, rest[0]));
        }
        default:
            throw new Error(USAGE);
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    run(process.argv.slice(2), { root: process.cwd(), log: line => console.log(line) })
        .then(code => {
            process.exitCode = code;
        })
        .catch((error: unknown) => {
            console.error(error instanceof Error ? error.message : error);
            process.exitCode = 1;
        });
}
