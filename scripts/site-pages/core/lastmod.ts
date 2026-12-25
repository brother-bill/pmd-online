/**
 * The sitemap's `lastmod` for each URL (owner 2026-11-29), held to what a
 * crawler is told it means: the day the page's text last changed, not the day
 * of the build. A date that moves on every deploy is one Google learns to
 * ignore.
 *
 * The record is `data/page-dates.json`: per path, a hash of the page's text
 * (its title, its description and its `<main>`, so a new stylesheet hash or
 * header link does not count) and the date that text was first seen. The
 * build reads it:
 *
 *   - a page whose hash matches keeps its recorded date;
 *   - a page that changed, or is new, gets the build's date
 *     ({@link buildDate}: `SOURCE_DATE_EPOCH`, else the commit being built,
 *     else today), which is never earlier than the change.
 *
 * `pnpm run site:pages -- --dist <dir> --record-dates` writes those dates into
 * the record (and drops paths no module emits), to commit with the change.
 * Nothing fails on an unrecorded page: it only means its date is the commit's
 * until somebody records it, the way a stale translation is only counted.
 *
 * Kept free of pmd imports, like `check.ts`.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { unboxTables } from './tables.ts';

/** One path's record: the hash of its text and the date that text first appeared. */
export interface PageDate {
    hash: string;
    /** `YYYY-MM-DD`. */
    date: string;
}

export type PageDates = Record<string, PageDate>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The text of a page that counts as its content, from its HTML: the title, the
 * meta description and the `<main>` element (the static pages' body, and the
 * root page's static block, `#pmd-about`), without the boxes the frame puts
 * around its tables.
 */
export function pageText(html: string): string {
    const title = /<title>([\s\S]*?)<\/title>/.exec(html)?.[1] ?? '';
    const description = /<meta\s+name="description"\s+content="([^"]*)"/.exec(html)?.[1] ?? '';
    const main = unboxTables(/<main\b[\s\S]*?<\/main>/.exec(html)?.[0] ?? '');
    return [title, description, main].map(part => part.replace(/\s+/g, ' ').trim()).join('\n');
}

/** The hash a record keeps: 16 hex digits of SHA-256, enough to tell two versions of a page apart. */
export function pageHash(html: string): string {
    return createHash('sha256').update(pageText(html)).digest('hex').slice(0, 16);
}

/** The record on disk, or an empty one. A malformed row throws, naming it. */
export function readPageDates(file: string): PageDates {
    if (!existsSync(file)) return {};
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error(`${file} is not an object of paths`);
    for (const [path, row] of Object.entries(parsed as Record<string, unknown>)) {
        const { hash, date } = (row ?? {}) as Partial<PageDate>;
        if (typeof hash !== 'string' || !/^[0-9a-f]{16}$/.test(hash) || typeof date !== 'string' || !DATE.test(date)) {
            throw new Error(`${file}: the row for ${path} is not { hash: 16 hex digits, date: YYYY-MM-DD }`);
        }
    }
    return parsed as PageDates;
}

/** The record as written: paths sorted, one row a line, so a diff shows exactly the pages that changed. */
export function serializePageDates(dates: PageDates): string {
    const paths = Object.keys(dates).sort();
    const rows = paths.map(path => `    ${JSON.stringify(path)}: { "hash": "${dates[path].hash}", "date": "${dates[path].date}" }`);
    return `{\n${rows.join(',\n')}\n}\n`;
}

export function writePageDates(file: string, dates: PageDates): void {
    writeFileSync(file, serializePageDates(dates));
}

/**
 * The date a changed page is stamped with: `SOURCE_DATE_EPOCH` (seconds) when
 * the environment sets it, else the committer date of the checkout's HEAD,
 * else today, all in UTC.
 */
export function buildDate(options: { env?: NodeJS.ProcessEnv; cwd?: string; now?: () => Date } = {}): string {
    const env = options.env ?? process.env;
    const epoch = Number(env['SOURCE_DATE_EPOCH']);
    if (env['SOURCE_DATE_EPOCH'] && Number.isFinite(epoch)) return new Date(epoch * 1000).toISOString().slice(0, 10);
    try {
        const iso = execFileSync('git', ['log', '-1', '--format=%cI', 'HEAD'], {
            cwd: options.cwd,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
        if (iso) return new Date(iso).toISOString().slice(0, 10);
    } catch {
        // No git, or not a checkout: today.
    }
    return (options.now ?? (() => new Date()))().toISOString().slice(0, 10);
}

export interface Lastmods {
    /** Path → `YYYY-MM-DD`, for every path given. */
    dates: Record<string, string>;
    /** The record with every given path at its current hash (rows of paths not given are dropped). */
    record: PageDates;
    /** Paths whose hash is not the record's: new or changed pages. */
    unrecorded: string[];
}

/** Each page's lastmod from the record, and the record brought up to date. */
export function resolveLastmods(hashes: Readonly<Record<string, string>>, recorded: PageDates, today: string): Lastmods {
    const dates: Record<string, string> = {};
    const record: PageDates = {};
    const unrecorded: string[] = [];
    for (const [path, hash] of Object.entries(hashes)) {
        const row = Object.hasOwn(recorded, path) ? recorded[path] : undefined;
        if (row && row.hash === hash) {
            dates[path] = row.date;
            record[path] = row;
        } else {
            dates[path] = today;
            record[path] = { hash, date: today };
            unrecorded.push(path);
        }
    }
    return { dates, record, unrecorded };
}
