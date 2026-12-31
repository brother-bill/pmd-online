/**
 * The static site-page generator (#5123): real, crawlable HTML pages on
 * pmd-online.com, written at build time from the game's own data, beside the
 * app in the same output. nginx serves `<path>/index.html` as a file, so a
 * page here needs nothing from the deploy.
 *
 *   node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs \
 *       scripts/site-pages/core/build.ts [--dist <dir>] [--record-dates]
 *
 * `pnpm run build` runs it last (after boot-js, no-eval and the notice check,
 * so the ngsw.json it reads is the final one); `pnpm run site:pages` runs it
 * alone. `--dist` is the build's output path (`dist/apps/pmd-online`, whose
 * `browser/` is the served root) or the served root itself; the production
 * build's is the default.
 *
 * What it does: imports every `pages/<name>/page.ts` (found by reading the
 * folder, so a page ticket edits nothing here), renders each page through
 * `layout.ts`, writes the hashed stylesheet, any page's hashed module script and data file, and `sitemap.xml` (each URL's
 * `lastmod` from `lastmod.ts`'s record, which `--record-dates` updates) and, when a
 * module emits the search page, the search index (`search-index.ts`), then runs
 * `check.ts` over what it wrote (and over the links the app's index.html and
 * llms.txt make into it) and exits 1 on any problem. It never writes
 * the app's own files: `check.ts` fails the build if it did.
 */
// First: the game's tables read its switches as they are built.
import './shipped-game.ts';

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { basename, dirname, extname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import { gzipSync } from 'node:zlib';

import { checkSite, pathProblem, type CheckedPage } from './check.ts';
import { buildDate, pageHash, readPageDates, resolveLastmods, writePageDates } from './lastmod.ts';
import { createSiteContext, renderPage } from './layout.ts';
import { budgetProblems, isIndexedPath, kib, searchEntry, searchIndexLogLine, writeSearchIndex, type SearchEntry, type WrittenSearchIndex } from './search-index.ts';
import type { PageModule, SitePage } from './page.ts';
import {
    API_POST_PREFIX,
    APP_ROOT,
    DEFAULT_SHARE_IMAGE,
    FOOTER_NOTICE,
    isStaticSitePath,
    PAGE_DATES,
    PAGES_DIR,
    SEARCH_PATH,
    SITE_ORIGIN,
    SITEMAP_SEED,
    spaLinkTargets,
} from './site.ts';
import { readSitemapLocs, renderSitemap, sitemapUrls, type SitemapEntry } from './sitemap.ts';

/** The stylesheet's source. */
export const STYLESHEET_SOURCE = fileURLToPath(new URL('./site.css', import.meta.url));

/** The folder in the output the stylesheet goes into. */
export const STYLESHEET_DIR = 'static';

/** The production build's served root. */
export const DEFAULT_OUT_DIR = join(APP_ROOT, 'dist/apps/pmd-online/browser');

/** A page and the module that emitted it. */
export interface EmittedPage {
    page: SitePage;
    /** `pages/<name>/page.ts`. */
    source: string;
}

/** The stylesheet's output path: its name carries a hash of its text, since every .css is served immutable. */
export function stylesheetPath(css: string): string {
    const hash = createHash('sha256').update(css).digest('hex').slice(0, 12);
    return `/${STYLESHEET_DIR}/site.${hash}.css`;
}

/** A page script's output path, `/static/<name>.<hash>.js`: hashed like the stylesheet, since every .js is served immutable. */
export function pageScriptPath(source: string, js: string): string {
    const hash = createHash('sha256').update(js).digest('hex').slice(0, 12);
    const name = basename(source, extname(source)).toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    return `/${STYLESHEET_DIR}/${name}.${hash}.js`;
}

/** A page's data file's output path, `/static/<name>.<hash>.json`: hashed like the stylesheet, since everything under `/static/` is served immutable. */
export function pageDataPath(name: string, json: string): string {
    return `/${STYLESHEET_DIR}/${name}.${createHash('sha256').update(json).digest('hex').slice(0, 12)}.json`;
}

/**
 * A page script as the browser gets it: a `.ts` source with its types
 * stripped (the text keeps its lines and comments), a `.js` one as is. It
 * is loaded alone, so a source that imports anything is refused.
 */
export function compilePageScript(source: string): string {
    const text = readFileSync(source, 'utf8');
    if (/^\s*import\b|^\s*export\s[^;]*\bfrom\s*['"]/m.test(text)) {
        throw new Error(`${relative(APP_ROOT, source)}: a page script is loaded alone and may import nothing`);
    }
    return extname(source) === '.ts' ? stripTypeScriptTypes(text, { mode: 'strip' }) : text;
}

/** Every page every module emits, in folder order. A folder without a page.ts, or a module without `pages()`, throws. */
export async function loadPages(pagesDir: string): Promise<EmittedPage[]> {
    const folders = readdirSync(pagesDir, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => entry.name)
        .sort();
    const emitted: EmittedPage[] = [];
    for (const folder of folders) {
        const file = join(pagesDir, folder, 'page.ts');
        const source = `pages/${folder}/page.ts`;
        if (!existsSync(file)) throw new Error(`${source} is missing: every folder under pages/ is one page module`);
        const module = (await import(pathToFileURL(file).href)) as Partial<PageModule>;
        if (typeof module.pages !== 'function') throw new Error(`${source} does not export pages()`);
        for (const page of await module.pages()) emitted.push({ page, source });
    }
    return emitted;
}

export interface BuildOptions {
    /** The served root to write into. */
    outDir: string;
    pagesDir?: string;
    /** The hand-written sitemap to keep every URL of; `null` for none. */
    sitemapSeed?: string | null;
    /** The app's linkable URLs; `spaLinkTargets()` when absent. */
    spaTargets?: Readonly<Record<string, readonly string[]>>;
    origin?: string;
    log?: (line: string) => void;
    /** The lastmod record (`lastmod.ts`); `null` for none, so every URL gets {@link BuildOptions.date}. */
    pageDates?: string | null;
    /** Write the record back with every changed page at {@link BuildOptions.date}. */
    recordDates?: boolean;
    /** The date a changed page is stamped with; `buildDate()` when absent. */
    date?: string;
}

export interface BuildResult {
    pages: CheckedPage[];
    /** Output paths written (`/wiki/contents/index.html`). */
    written: string[];
    stylesheet: string;
    sitemapUrls: string[];
    /** Every URL of the sitemap, with its lastmod and images. */
    sitemap: SitemapEntry[];
    /** Paths whose text is not the record's (new or changed since it was last written). */
    unrecordedDates: string[];
    /** The search index, written when a module emits the search page; null otherwise. */
    searchIndex: WrittenSearchIndex | null;
    problems: string[];
}

/** Removes every other build of a file `/static/` serves under a hashed name (`site.<hash>.css`), keeping `keep`. */
function removeStale(outDir: string, name: string, extension: string, keep: string): void {
    const dir = join(outDir, STYLESHEET_DIR);
    if (!existsSync(dir)) return;
    const built = new RegExp(`^${name}\\.[0-9a-f]+\\.${extension}$`);
    for (const file of readdirSync(dir)) {
        if (built.test(file) && `/${STYLESHEET_DIR}/${file}` !== keep) rmSync(join(dir, file));
    }
}

function write(outDir: string, outputPath: string, text: string, written: string[]): void {
    const file = join(outDir, outputPath);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    written.push(outputPath);
}

/** Renders, writes and checks the site into `outDir`. */
export async function buildSite(options: BuildOptions): Promise<BuildResult> {
    const { outDir } = options;
    const origin = options.origin ?? SITE_ORIGIN;
    const log = options.log ?? (() => undefined);
    if (!existsSync(join(outDir, 'index.html'))) {
        throw new Error(`no build at ${outDir} (no index.html): run ng build first`);
    }
    const emitted = await loadPages(options.pagesDir ?? PAGES_DIR);
    const spaTargets = options.spaTargets ?? (await spaLinkTargets());
    const site = createSiteContext(
        emitted.map(entry => entry.page),
        spaTargets,
        origin,
    );
    const written: string[] = [];

    const css = readFileSync(STYLESHEET_SOURCE, 'utf8');
    const stylesheet = stylesheetPath(css);
    removeStale(outDir, 'site', 'css', stylesheet);
    write(outDir, stylesheet, css, written);

    // Each page script once, however many pages load it; an older build of
    // the same script (same name, another hash) is removed like the stylesheet.
    const scripts = new Map<string, string>();
    for (const { page } of emitted) {
        if (!page.script || scripts.has(page.script)) continue;
        const js = compilePageScript(page.script);
        const path = pageScriptPath(page.script, js);
        // `/static/<name>.<hash>.js`: the name has no dots, so it is everything before the first.
        const name = path.slice(STYLESHEET_DIR.length + 2).split('.')[0];
        removeStale(outDir, name, 'js', path);
        write(outDir, path, js, written);
        scripts.set(page.script, path);
    }

    // Each page's data file, before the page that names it. Two pages of one
    // name would each remove the other's file, so a name is one page's.
    const dataPaths = new Map<SitePage, string>();
    const dataNames = new Set(['search-index']);
    for (const { page, source } of emitted) {
        if (!page.data) continue;
        const { name } = page.data;
        if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) throw new Error(`${source}: "${name}" is not a data file name (lowercase letters, digits and hyphens)`);
        if (dataNames.has(name)) throw new Error(`${source}: the data file name "${name}" is taken`);
        dataNames.add(name);
        const json = `${JSON.stringify(await page.data.json())}\n`;
        const path = pageDataPath(name, json);
        removeStale(outDir, name, 'json', path);
        write(outDir, path, json, written);
        dataPaths.set(page, path);
        log(`[site-pages] ${path}: ${kib(Buffer.byteLength(json))} raw, ${kib(gzipSync(json, { level: 9 }).length)} gzip`);
    }

    // A path the check refuses (`/`, `/x`, `/../`) is never written: `/`
    // would land on the app's own index.html. The check still reports it.
    // The search page goes last: the index it reads is built from every
    // other page's output, so its path is known only then.
    const rendered = new Set<string>();
    const hashes: Record<string, string> = { '/': pageHash(readFileSync(join(outDir, 'index.html'), 'utf8')) };
    const images = new Map<string, string[]>([[`${origin}/`, [DEFAULT_SHARE_IMAGE.url]]]);
    const searchPage = site.page(SEARCH_PATH);
    const entries: SearchEntry[] = [];
    const renderOne = (page: SitePage, context = site): void => {
        rendered.add(page.path);
        const data = dataPaths.get(page);
        const text = renderPage(page, data ? { ...context, data } : context, { stylesheet, script: page.script && scripts.get(page.script) });
        hashes[page.path] = pageHash(text);
        if (page.image) images.set(origin + page.path, [page.image.url]);
        write(outDir, `${page.path}index.html`, text, written);
        if (searchPage && isIndexedPath(page.path, SEARCH_PATH)) entries.push(searchEntry(page.path, text, { rows: page.searchRows, byName: page.searchByName }));
    };
    for (const { page } of emitted) {
        if (rendered.has(page.path) || page.path === SEARCH_PATH || pathProblem(page.path)) continue;
        renderOne(page);
    }
    let searchIndex: WrittenSearchIndex | null = null;
    const indexProblems: string[] = [];
    if (searchPage && !pathProblem(searchPage.path)) {
        searchIndex = writeSearchIndex(entries);
        removeStale(outDir, 'search-index', 'json', searchIndex.path);
        write(outDir, searchIndex.path, searchIndex.json, written);
        log(searchIndexLogLine(searchIndex));
        indexProblems.push(...budgetProblems(searchIndex));
        renderOne(searchPage, { ...site, searchIndex: searchIndex.path });
    }

    const datesFile = options.pageDates === undefined ? PAGE_DATES : options.pageDates;
    const lastmods = resolveLastmods(hashes, datesFile ? readPageDates(datesFile) : {}, options.date ?? buildDate({ cwd: APP_ROOT }));
    if (datesFile && options.recordDates) {
        writePageDates(datesFile, lastmods.record);
        log(`[site-pages] recorded ${lastmods.unrecorded.length} new or changed page date(s) in ${relative(APP_ROOT, datesFile)}`);
    } else if (datesFile && lastmods.unrecorded.length > 0) {
        log(
            `[site-pages] lastmod: ${lastmods.unrecorded.length} page(s) changed since ${relative(APP_ROOT, datesFile)} and carry the build's date; ` +
                'record them with pnpm run site:pages -- --dist <dir> --record-dates',
        );
    }

    const seedFile = options.sitemapSeed === undefined ? SITEMAP_SEED : options.sitemapSeed;
    const seed = seedFile && existsSync(seedFile) ? readSitemapLocs(readFileSync(seedFile, 'utf8')) : [];
    const urls = sitemapUrls(origin, [...rendered], seed);
    const sitemap = urls.map((loc): SitemapEntry => {
        const path = loc.startsWith(`${origin}/`) ? loc.slice(origin.length) : null;
        const lastmod = path !== null && Object.hasOwn(lastmods.dates, path) ? lastmods.dates[path] : undefined;
        return { loc, ...(lastmod ? { lastmod } : {}), ...(images.has(loc) ? { images: images.get(loc) } : {}) };
    });
    write(outDir, '/sitemap.xml', renderSitemap(sitemap), written);

    const pages = emitted.map(({ page, source }) => ({ path: page.path, source }));
    const problems = checkSite({
        outDir,
        origin,
        pages,
        written,
        spaTargets,
        apiPostPrefix: API_POST_PREFIX,
        footerNotice: FOOTER_NOTICE,
        isStaticPath: isStaticSitePath,
        log,
    });
    problems.push(...indexProblems);
    return { pages, written, stylesheet, sitemapUrls: urls, sitemap, unrecordedDates: lastmods.unrecorded, searchIndex, problems };
}

/** `--dist <dir>`: the build's output path or its served root. */
export function resolveOutDir(dist: string | undefined): string {
    if (dist === undefined) return DEFAULT_OUT_DIR;
    const browser = join(dist, 'browser');
    return existsSync(browser) && statSync(browser).isDirectory() ? browser : dist;
}

/** The command line. `site` swaps what is built (a spec's own pages folder); the arguments still pick the rest. */
export async function main(
    argv: readonly string[],
    {
        out = process.stdout,
        err = process.stderr,
        site = {},
    }: { out?: NodeJS.WritableStream; err?: NodeJS.WritableStream; site?: Pick<BuildOptions, 'pagesDir' | 'sitemapSeed' | 'spaTargets' | 'pageDates'> } = {},
): Promise<number> {
    let dist: string | undefined;
    let recordDates = false;
    for (let i = 0; i < argv.length; i++) {
        // pnpm run passes the `--` of `pnpm run site:pages -- --dist <dir>` through.
        if (argv[i] === '--') continue;
        if (argv[i] === '--dist' && argv[i + 1]) dist = argv[++i];
        else if (argv[i] === '--record-dates') recordDates = true;
        else {
            err.write(`[site-pages] Unknown argument ${argv[i]}. Usage: build.ts [--dist <dir>] [--record-dates]\n`);
            return 2;
        }
    }
    const outDir = resolveOutDir(dist);
    let result: BuildResult;
    try {
        result = await buildSite({ ...site, outDir, recordDates, log: line => out.write(`${line}\n`) });
    } catch (error) {
        err.write(`[site-pages] ${(error as Error).message}\n`);
        return 1;
    }
    const fromHere = relative(process.cwd(), outDir);
    const where = fromHere && !fromHere.startsWith('..') ? fromHere : outDir;
    if (result.problems.length) {
        err.write(
            `[site-pages] ${where} fails ${result.problems.length} rule(s):\n${result.problems.map(p => `  - ${p}`).join('\n')}\n`,
        );
        return 1;
    }
    const pageCount = new Set(result.pages.map(page => page.path)).size;
    out.write(
        `[site-pages] ${where}: ${pageCount} page(s), ${result.stylesheet}, sitemap.xml (${result.sitemapUrls.length} URLs); check OK\n`,
    );
    return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    process.exitCode = await main(process.argv.slice(2));
}
