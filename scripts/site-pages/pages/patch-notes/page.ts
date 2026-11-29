/**
 * `/wiki/patch-notes/` (#5123): the game's version history, newest first.
 *
 * Two sources, merged by tag:
 *
 *   - **The committed backfill**, `docs/patch-notes/` (read through
 *     `scripts/patch-notes/notes.mjs`, the same reader its check uses): the
 *     notes written after the fact, up to 2026-09-23. A note marked
 *     `internal: true` (nothing a player could see) is left out.
 *   - **The live list**, api-time's public `GET /api/pmd/patch-notes` (the
 *     mirror of the game's GitHub Releases the in-game reader reads), fetched
 *     from https://pmd-online.com at build time and parsed with the contract's
 *     `PatchNotePageSchema`. The walk is the reader's: pages of
 *     `PATCH_NOTE_LIMITS.pageMax`, at most `WIKI_COMMENTS.releaseFilterMaxPages`
 *     of them, each request bounded by `WIKI_COMMENTS.requestTimeoutMs`, the
 *     whole walk by `FETCH_LIMITS.totalTimeoutMs`.
 *
 * This is the one page that reads the network at build time, and it never
 * fails the build on it: a walk that does not finish (a timeout, a refused
 * connection, a status other than 200, an answer the schema refuses) is
 * logged and the page is built from the backfill alone, saying which range
 * it covers and pointing at the in-game reader for the rest. Under
 * `node --test` (`NODE_TEST_CONTEXT`) or with `PMD_SITE_PAGES_OFFLINE=1` it
 * does not try at all, so no spec, the core's included, touches the network.
 *
 * A tag both sources have is shown from the backfill: the owner published the
 * backfill as releases in one sitting, so the live copy's `publishedAt` is
 * that day rather than the period the note describes.
 *
 * A note's body is markdown, verbatim and unsanitized. It goes through the
 * in-game reader's own renderer (`renderPatchNoteMarkdown`), which escapes
 * every character and writes only its allowlist of tags. Its links are then
 * cut down to what this site's check accepts (an https link off the site, or
 * a page this site has), and as a backstop the result is refused, and the
 * note shown as escaped text, if any tag outside that allowlist survives.
 */
import { fileURLToPath, URL } from 'node:url';
import { PATCH_NOTE_LIMITS, PatchNotePageSchema, type PatchNote } from '@singularity/pmd-contracts';
import { renderPatchNoteMarkdown } from '../../../../src/app/features/wiki/wiki-patch-notes/patch-note-markdown.ts';
import { WIKI_COMMENTS } from '../../../../src/app/shared/config/balance.config.ts';
import { itemListNode } from '../../core/head.ts';
import { escapeHtml, html, raw, type Html } from '../../core/html.ts';
import type { SiteContext, SitePage } from '../../core/page.ts';
import { SITE_ORIGIN } from '../../core/site.ts';

export const PATCH_NOTES_PATH = '/wiki/patch-notes/';

/** The contents page this one is listed under. */
const CONTENTS_PATH = '/wiki/contents/';

/** The public list, on the live site. */
export const LIVE_NOTES_URL = `${SITE_ORIGIN}/api/pmd/patch-notes`;

/** The committed backfill. */
export const BACKFILL_DIR = fileURLToPath(new URL('../../../../docs/patch-notes/', import.meta.url));

/** The in-game reader's Patch notes tab. */
export const READER_HREF = '/wiki#patch-notes';

export interface FetchLimits {
    readonly pageSize: number;
    readonly maxPages: number;
    readonly requestTimeoutMs: number;
    readonly totalTimeoutMs: number;
}

/** The live walk's bounds: the reader's paging, and a ceiling on the whole walk. */
export const FETCH_LIMITS: FetchLimits = Object.freeze({
    pageSize: PATCH_NOTE_LIMITS.pageMax,
    maxPages: WIKI_COMMENTS.releaseFilterMaxPages,
    requestTimeoutMs: WIKI_COMMENTS.requestTimeoutMs,
    totalTimeoutMs: 20_000,
});

/** A backfill note, as this page reads it. */
export interface BackfillNote {
    tag: string;
    title: string;
    /** `YYYY-MM-DD`. */
    date: string;
    previousTag?: string;
    internal: boolean;
    body: string;
}

/** What the live walk answered. */
export type LiveNotes =
    | {
          ok: true;
          /** Newest first, as served. */
          notes: PatchNote[];
          /** The walk stopped at `maxPages` with more still on the server. */
          truncated: boolean;
      }
    | { ok: false; reason: string };

/** A note as the page shows it. */
export interface ShownNote {
    tag: string;
    title: string;
    /** `YYYY-MM-DD` (UTC): the backfill's date, or the release's publish date. */
    date: string;
    body: string;
    source: 'live' | 'backfill';
}

export interface PatchNotesData {
    /** Newest first. */
    notes: ShownNote[];
    /** `live`: the live list was read. `backfill`: it was not, and only the committed notes are here. */
    mode: 'live' | 'backfill';
    /** The newest backfill note's date: where the committed history ends. */
    backfillEnd: string | null;
    /** The live list was cut by the paging bound short of the backfill, leaving notes in between unshown. */
    gap: { after: string; before: string; shown: number } | null;
}

type Log = (line: string) => void;

// ─── the backfill ───

/** The slice of `scripts/patch-notes/notes.mjs` this page uses. */
interface NotesModule {
    readNotes(dir: string): { file: string; fields: Record<string, string | boolean | undefined>; body: string }[];
}

/** A plain-JS module, imported by a computed specifier: tsc reads no types from it. */
const NOTES_MODULE = new URL('../../../patch-notes/notes.mjs', import.meta.url).href;

const text = (value: string | boolean | undefined): string => (typeof value === 'string' ? value : '');

/** Every backfill note in `dir`, in file order. */
export async function readBackfill(dir: string = BACKFILL_DIR): Promise<BackfillNote[]> {
    const { readNotes } = (await import(NOTES_MODULE)) as NotesModule;
    return readNotes(dir).map(({ fields, body }) => ({
        tag: text(fields['tag']),
        title: text(fields['title']),
        date: text(fields['date']),
        previousTag: text(fields['previousTag']) || undefined,
        internal: fields['internal'] === true,
        body,
    }));
}

/**
 * The backfill oldest first, by its `previousTag` chain (each note names the
 * one before it). Dates tie within a day and tags sort by hash, so the chain
 * is the only order there is without git. A note off the chain goes after it.
 */
export function backfillInOrder(notes: readonly BackfillNote[]): BackfillNote[] {
    const byPrevious = new Map<string, BackfillNote>();
    for (const note of notes) if (note.previousTag) byPrevious.set(note.previousTag, note);
    const ordered: BackfillNote[] = [];
    const seen = new Set<string>();
    for (let note = notes.find(n => !n.previousTag); note && !seen.has(note.tag); note = byPrevious.get(note.tag)) {
        seen.add(note.tag);
        ordered.push(note);
    }
    const rest = notes.filter(n => !seen.has(n.tag)).sort((a, b) => a.date.localeCompare(b.date) || a.tag.localeCompare(b.tag));
    return [...ordered, ...rest];
}

// ─── the live list ───

export interface FetchOptions {
    fetch?: typeof globalThis.fetch;
    url?: string;
    limits?: FetchLimits;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The live list, newest first. Never throws: anything short of a finished
 * walk is `{ ok: false, reason }`. A note the server marks `internal: true`
 * (the backfill's flag; the contract carries none today) is dropped before
 * the schema strips the key.
 */
export async function fetchLiveNotes(options: FetchOptions = {}): Promise<LiveNotes> {
    const fetchImpl = options.fetch ?? globalThis.fetch;
    const url = options.url ?? LIVE_NOTES_URL;
    const limits = options.limits ?? FETCH_LIMITS;
    const deadline = AbortSignal.timeout(limits.totalTimeoutMs);
    const notes: PatchNote[] = [];
    let cursor: string | null = null;
    try {
        for (let page = 0; page < limits.maxPages; page++) {
            const query = new URLSearchParams({ limit: String(limits.pageSize) });
            if (cursor) query.set('cursor', cursor);
            const response = await fetchImpl(`${url}?${query}`, {
                headers: { accept: 'application/json' },
                signal: AbortSignal.any([deadline, AbortSignal.timeout(limits.requestTimeoutMs)]),
            });
            if (response.status !== 200) return { ok: false, reason: `HTTP ${response.status} from ${url}` };
            const body: unknown = await response.json();
            const parsed = PatchNotePageSchema.safeParse(body);
            if (!parsed.success) return { ok: false, reason: `the answer from ${url} is not a PatchNotePage: ${parsed.error.message}` };
            const internal = new Set(
                (isRecord(body) && Array.isArray(body['items']) ? body['items'] : [])
                    .filter(item => isRecord(item) && item['internal'] === true)
                    .map(item => (item as Record<string, unknown>)['tag']),
            );
            notes.push(...parsed.data.items.filter(note => !internal.has(note.tag)));
            if (!parsed.data.hasMore || !parsed.data.nextCursor) return { ok: true, notes, truncated: false };
            cursor = parsed.data.nextCursor;
        }
        return { ok: true, notes, truncated: true };
    } catch (error) {
        return { ok: false, reason: `${url}: ${(error as Error).message}` };
    }
}

// ─── merging ───

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Both sources, as the page shows them: newest first, internal notes out, one note per tag. */
export function collectNotes(backfill: readonly BackfillNote[], live: LiveNotes, log: Log = () => undefined): PatchNotesData {
    const ordered = backfillInOrder(backfill);
    const backfillTags = new Set(ordered.map(note => note.tag));
    const keyed: { note: ShownNote; key: number }[] = [];
    ordered.forEach((note, i) => {
        if (note.internal || !DAY.test(note.date)) return;
        // Midnight of its day, plus its place in the chain: notes of one day keep the chain's order.
        keyed.push({ note: { tag: note.tag, title: note.title, date: note.date, body: note.body, source: 'backfill' }, key: Date.parse(`${note.date}T00:00:00Z`) + i });
    });
    const seen = new Set(backfillTags);
    const fresh: { note: ShownNote; key: number }[] = [];
    if (live.ok) {
        for (const note of live.notes) {
            if (seen.has(note.tag)) continue;
            const key = Date.parse(note.publishedAt);
            if (Number.isNaN(key)) {
                log(`[site-pages] patch-notes: skipped ${note.tag}, its publishedAt "${note.publishedAt}" is not a date`);
                continue;
            }
            seen.add(note.tag);
            fresh.push({ note: { tag: note.tag, title: note.title || note.tag, date: new Date(key).toISOString().slice(0, 10), body: note.body, source: 'live' }, key });
        }
    }
    const all = [...keyed, ...fresh].sort((a, b) => b.key - a.key || b.note.tag.localeCompare(a.note.tag));
    const backfillDates = keyed.map(entry => entry.note.date).sort();
    const backfillEnd = backfillDates.at(-1) ?? null;
    let gap: PatchNotesData['gap'] = null;
    if (live.ok && live.truncated && fresh.length > 0 && !live.notes.some(note => backfillTags.has(note.tag))) {
        const oldestFresh = fresh.reduce((a, b) => (a.key <= b.key ? a : b));
        if (backfillEnd) gap = { after: backfillEnd, before: oldestFresh.note.date, shown: live.notes.length };
    }
    return { notes: all.map(entry => entry.note), mode: live.ok ? 'live' : 'backfill', backfillEnd, gap };
}

// ─── rendering ───

/** "September 23, 2026", from `YYYY-MM-DD`. */
export function longDate(day: string): string {
    return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
}

/** The renderer's visually hidden link suffix; this page takes it off again (the site opens links in place). */
const NEW_TAB = 'opens in a new tab';

const RENDERED_LINK = new RegExp(
    `<a href="([^"]*)" target="_blank" rel="noopener">([\\s\\S]*?)<span class="visually-hidden"> ${NEW_TAB}</span></a>`,
    'g',
);

/** Every tag a note's HTML may hold once its links are rewritten. */
const ALLOWED_TAG = /<\/?(?:h[3-6]|p|ul|ol|li|strong|em|code|pre)>|<a href="[^"<>]*">|<\/a>/g;

const unescape = (value: string): string =>
    value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/**
 * The private repositories a release body links into (the tagger's compare
 * line). They answer 404 to everyone but the owner, which is why the contract
 * gives a note no `url` (`patch-notes.ts`), so such a link keeps its text and
 * loses its href.
 */
export const PRIVATE_LINK_PREFIXES: readonly string[] = ['https://github.com/brother-bill/'];

/**
 * Where a note's link may point on this site: an https URL off it as is, a
 * page or game URL this site has as its path, and nothing else (`http:`,
 * `mailto:`, a fragment, a path the site does not serve, a private
 * repository): those keep their text and lose the link, since the check
 * fails the first four and the last is a dead end for a reader.
 */
export function noteLinkTarget(href: string, site: SiteContext): string | null {
    let url: URL;
    try {
        url = new URL(href, `${site.origin}/`);
    } catch {
        return null;
    }
    if (url.protocol !== 'https:') return null;
    if (url.origin !== site.origin) return PRIVATE_LINK_PREFIXES.some(prefix => url.href.startsWith(prefix)) ? null : url.href;
    if (url.search || href.startsWith('#')) return null;
    const path = url.pathname + url.hash;
    return site.has(path) ? path : null;
}

/** One paragraph per blank-line block, escaped: a note the backstop refused. */
function plainNote(markdown: string): string {
    return markdown
        .replace(/\r\n?/g, '\n')
        .split(/\n\s*\n/)
        .map(block => block.trim())
        .filter(Boolean)
        .map(block => `<p>${escapeHtml(block)}</p>`)
        .join('');
}

/** A note's markdown as this page's HTML: the reader's renderer, links cut to the site's rules, then the backstop. */
export function renderNoteBody(
    markdown: string,
    site: SiteContext,
    log: Log = () => undefined,
    render: typeof renderPatchNoteMarkdown = renderPatchNoteMarkdown,
): Html {
    const rendered = render(markdown, { topHeadingLevel: 3, newTabLabel: NEW_TAB }).replace(
        RENDERED_LINK,
        (_whole, href: string, content: string) => {
            const target = noteLinkTarget(unescape(href), site);
            return target ? `<a href="${escapeHtml(target)}">${content}</a>` : content;
        },
    );
    if (/[<>]/.test(rendered.replace(ALLOWED_TAG, ''))) {
        log('[site-pages] patch-notes: a note rendered a tag outside the allowlist; showing it as plain text');
        return raw(plainNote(markdown));
    }
    return raw(rendered);
}

/** An id per note, from its tag, unique on the page. */
export function noteIds(notes: readonly ShownNote[]): string[] {
    const used = new Set<string>();
    return notes.map(note => {
        const base = `v-${note.tag.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'note'}`;
        let id = base;
        for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
        used.add(id);
        return id;
    });
}

/** The in-game reader: its Patch notes tab when the site lets a page link there, the wiki otherwise. */
function readerLink(site: SiteContext, label: string): Html {
    return site.has(READER_HREF) ? site.link(READER_HREF, label) : site.link('/wiki', label);
}

function lede(data: PatchNotesData, site: SiteContext): Html {
    const { notes } = data;
    const reader = readerLink(site, 'the patch notes in the in-game wiki');
    if (notes.length === 0) {
        return html`<p class="site-lede">No patch notes could be read when this page was built. The latest ones are always in ${reader}.</p>
`;
    }
    const oldest = longDate(notes[notes.length - 1].date);
    const newest = longDate(notes[0].date);
    const count = `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`;
    const backfill = data.backfillEnd
        ? html` The notes up to ${longDate(data.backfillEnd)} were written after the fact from the development history.`
        : '';
    if (data.mode === 'backfill') {
        return html`<p class="site-lede">Every update of PMD Online, newest first: what it added, changed and fixed.</p>
<p><strong>This copy covers ${oldest} to ${newest} only</strong> (${count}). The live list of releases could not be read when it was built, so the updates since then are not here; they are in ${reader}.${backfill}</p>
`;
    }
    return html`<p class="site-lede">Every update of PMD Online, newest first: what it added, changed and fixed.</p>
<p>${count}, from ${oldest} to ${newest}.${backfill} The same notes are in ${reader}, where you can vote on each one.</p>
${data.gap &&
    html`<p>The list was read up to its newest ${data.gap.shown} releases, so the notes published between ${longDate(data.gap.after)} and ${longDate(data.gap.before)} are only in ${readerLink(site, 'the in-game reader')}.</p>
`}`;
}

function noteSection(note: ShownNote, id: string, site: SiteContext, log: Log): Html {
    return html`<section aria-labelledby="${id}">
<h2 id="${id}">${note.title}</h2>
<p>Version <code>${note.tag}</code>, <time datetime="${note.date}">${longDate(note.date)}</time></p>
${renderNoteBody(note.body, site, log)}
</section>
`;
}

/** The page over collected notes. */
export function patchNotesPage(data: PatchNotesData, log: Log = () => undefined): SitePage {
    const ids = noteIds(data.notes);
    return {
        path: PATCH_NOTES_PATH,
        parent: CONTENTS_PATH,
        hub: { label: 'Patch notes', order: 90 },
        title: 'PMD Online patch notes: every update so far',
        description:
            'Every PMD Online patch note, newest first: what each update of the free Pokémon Mystery Dungeon fan game added, changed and fixed.',
        h1: 'PMD Online patch notes',
        body: site => html`${lede(data, site)}${data.notes.map((note, i) => noteSection(note, ids[i], site, log))}`,
        jsonLd: site =>
            data.notes.length === 0
                ? []
                : [itemListNode('PMD Online patch notes', data.notes.map((note, i) => ({ name: note.title, url: `${site.url(PATCH_NOTES_PATH)}#${ids[i]}` })))],
    };
}

export interface PagesOptions extends FetchOptions {
    /** Skip the live list. Default: under `node --test` or `PMD_SITE_PAGES_OFFLINE=1`. */
    offline?: boolean;
    backfillDir?: string;
    log?: Log;
}

/** True where the network must not be read: a spec, or an explicit opt-out. */
export function offlineByDefault(env: NodeJS.ProcessEnv = process.env): boolean {
    return env['NODE_TEST_CONTEXT'] !== undefined || env['PMD_SITE_PAGES_OFFLINE'] === '1';
}

export async function pages(options: PagesOptions = {}): Promise<SitePage[]> {
    const log = options.log ?? ((line: string) => console.log(line));
    const backfill = await readBackfill(options.backfillDir);
    let live: LiveNotes;
    if (options.offline ?? offlineByDefault()) {
        live = { ok: false, reason: 'offline' };
    } else {
        live = await fetchLiveNotes(options);
        if (live.ok) {
            log(`[site-pages] patch-notes: ${live.notes.length} note(s) from ${options.url ?? LIVE_NOTES_URL}${live.truncated ? ` (stopped at ${FETCH_LIMITS.maxPages} pages)` : ''}`);
        } else {
            log(`[site-pages] patch-notes: the live list is unreachable (${live.reason}); building from the committed backfill only`);
        }
    }
    return [patchNotesPage(collectNotes(backfill, live, log), log)];
}
