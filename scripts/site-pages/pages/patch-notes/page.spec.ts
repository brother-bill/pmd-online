/**
 * `/wiki/patch-notes/`: what the page decides. Fixtures only: the live list
 * is a fake `fetch`, and the network is never read (`pages()` is offline
 * under `node --test`, which the last test pins).
 */
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import type { PatchNote } from '@singularity/pmd-contracts';
import { buildSite } from '../../core/build.ts';
import { parseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import { spaLinkTargets } from '../../core/site.ts';
import { fixtureBuild } from '../../core/spec-fixtures.ts';
import {
    backfillInOrder,
    collectNotes,
    FETCH_LIMITS,
    fetchLiveNotes,
    LIVE_NOTES_URL,
    noteLinkTarget,
    offlineByDefault,
    PATCH_NOTES_PATH,
    pages,
    patchNotesPage,
    readBackfill,
    renderNoteBody,
    type BackfillNote,
    type LiveNotes,
    type PatchNotesData,
} from './page.ts';

const BODY = '## Added\n- A thing you can see.\n\n## Fixed\n- A thing that was broken.';

const backfill: BackfillNote[] = [
    // File order is tag order, which is NOT history order within a day.
    { tag: '2026.09.23+c01b471', title: 'September 23, 2026 — Third', date: '2026-09-23', previousTag: '2026.09.23+fff0000', internal: false, body: BODY },
    { tag: '2026.09.23+fff0000', title: 'September 23, 2026 — Second', date: '2026-09-23', previousTag: '2026.08.05+c0b18fc', internal: false, body: BODY },
    { tag: '2026.08.05+c0b18fc', title: 'August 2026 — First', date: '2026-08-05', internal: false, body: BODY },
    { tag: '2026.09.01+0000aaa', title: 'September 1, 2026 — Plumbing', date: '2026-09-01', previousTag: '2026.08.05+c0b18fc', internal: true, body: 'Nothing to see.' },
];
// The internal note sits in the chain too: give the second note its place after it.
backfill[1].previousTag = '2026.09.01+0000aaa';

const note = (tag: string, publishedAt: string, overrides: Partial<PatchNote> = {}): PatchNote => ({
    tag,
    title: `Release ${tag}`,
    body: BODY,
    publishedAt,
    isPrerelease: false,
    ...overrides,
});

const live = (notes: PatchNote[], truncated = false): LiveNotes => ({ ok: true, notes, truncated });

async function render(data: PatchNotesData) {
    const page = patchNotesPage(data);
    const site = createSiteContext([page], await spaLinkTargets());
    return { page, site, doc: parseHtml(renderPage(page, site, { stylesheet: '/s.css' })) };
}

const headings = (doc: Document) => [...doc.querySelectorAll('main h2')].map(h => h.textContent);

test('the page is /wiki/patch-notes/, under the contents page, listed as a hub', () => {
    const page = patchNotesPage(collectNotes(backfill, { ok: false, reason: 'offline' }));
    assert.equal(page.path, PATCH_NOTES_PATH);
    assert.equal(page.parent, '/wiki/contents/');
    assert.equal(page.hub?.label, 'Patch notes');
});

test('the backfill is put in history order by its previousTag chain, not by file name', () => {
    assert.deepEqual(
        backfillInOrder(backfill).map(n => n.title),
        ['August 2026 — First', 'September 1, 2026 — Plumbing', 'September 23, 2026 — Second', 'September 23, 2026 — Third'],
    );
});

test('newest note first: live releases by publish time above the backfill, which keeps its chain order', async () => {
    const data = collectNotes(
        backfill,
        live([
            note('2026.11.28+bbbbbbb', '2026-11-28T03:25:31.000Z'),
            note('2026.11.27+aaaaaaa', '2026-11-27T12:20:06.000Z'),
            // A published backfill note: shown once, from the backfill, on its own date.
            note('2026.09.23+c01b471', '2026-09-28T08:19:58.000Z', { title: 'Live copy', body: 'Live copy body.' }),
        ]),
    );
    assert.equal(data.mode, 'live');
    const { doc } = await render(data);
    assert.deepEqual(headings(doc), [
        'Release 2026.11.28+bbbbbbb',
        'Release 2026.11.27+aaaaaaa',
        'September 23, 2026 — Third',
        'September 23, 2026 — Second',
        'August 2026 — First',
    ]);
    assert.ok(!doc.body.textContent!.includes('Live copy'), 'a tag both sources have is shown from the backfill');
    assert.equal(doc.querySelector('main time')?.getAttribute('datetime'), '2026-11-28');
    const list = [...doc.querySelectorAll('script[type="application/ld+json"]')].map(s => JSON.parse(s.textContent!)).find(n => n['@type'] === 'ItemList');
    assert.deepEqual(
        list.itemListElement.map((item: { url: string }) => item.url),
        [...doc.querySelectorAll('main section h2')].map(h => `https://pmd-online.com/wiki/patch-notes/#${h.id}`),
    );
});

test('internal notes are absent, from either source', async () => {
    const data = collectNotes(backfill, { ok: true, truncated: false, notes: [note('2026.11.01+1111111', '2026-11-01T00:00:00Z')] });
    assert.ok(!data.notes.some(n => n.title.includes('Plumbing')));
    const { doc } = await render(data);
    assert.ok(!doc.body.textContent!.includes('Plumbing'));

    const answer = {
        items: [
            { ...note('2026.11.02+2222222', '2026-11-02T00:00:00Z'), internal: true },
            note('2026.11.01+1111111', '2026-11-01T00:00:00Z'),
        ],
        nextCursor: null,
        hasMore: false,
    };
    const fetched = await fetchLiveNotes({ fetch: async () => Response.json(answer) });
    assert.ok(fetched.ok);
    assert.deepEqual(fetched.notes.map(n => n.tag), ['2026.11.01+1111111']);
});

test('fallback mode: an unreachable list builds from the backfill and says which range it covers', async () => {
    const refused: typeof fetch = async () => {
        throw new TypeError('fetch failed');
    };
    const result = await fetchLiveNotes({ fetch: refused });
    assert.equal(result.ok, false);
    const data = collectNotes(backfill, result);
    assert.equal(data.mode, 'backfill');
    const { doc } = await render(data);
    assert.deepEqual(headings(doc), ['September 23, 2026 — Third', 'September 23, 2026 — Second', 'August 2026 — First']);
    const lede = doc.querySelector('main')!.textContent!.replace(/\s+/g, ' ');
    assert.match(lede, /This copy covers August 5, 2026 to September 23, 2026 only \(3 notes\)/);
    assert.match(lede, /could not be read when it was built/);
    assert.ok(doc.querySelector('main a[href="/wiki"], main a[href="/wiki#patch-notes"]'), 'the in-game reader is linked');
});

test('the live walk: the reader’s paging bound, the cursor, and every failure as ok: false', async () => {
    const asked: string[] = [];
    const endless: typeof fetch = async input => {
        asked.push(String(input));
        const n = asked.length;
        return Response.json({ items: [note(`2026.10.${String(30 - n).padStart(2, '0')}+abcdef${n}`, `2026-10-${30 - n}T00:00:00Z`)], nextCursor: `c${n}`, hasMore: true });
    };
    const walked = await fetchLiveNotes({ fetch: endless });
    assert.ok(walked.ok && walked.truncated);
    assert.equal(asked.length, FETCH_LIMITS.maxPages);
    assert.equal(asked[0], `${LIVE_NOTES_URL}?limit=${FETCH_LIMITS.pageSize}`);
    assert.equal(asked[1], `${LIVE_NOTES_URL}?limit=${FETCH_LIMITS.pageSize}&cursor=c1`);

    // Cut short of the backfill: the page says which notes it is missing.
    const data = collectNotes(backfill, walked);
    assert.deepEqual(data.gap, { after: '2026-09-23', before: '2026-10-25', shown: FETCH_LIMITS.maxPages });
    const { doc } = await render(data);
    assert.match(doc.querySelector('main')!.textContent!, /between September 23, 2026 and October 25, 2026 are only in/);

    assert.deepEqual(await fetchLiveNotes({ fetch: async () => new Response('down', { status: 503 }) }), { ok: false, reason: `HTTP 503 from ${LIVE_NOTES_URL}` });
    const refused = await fetchLiveNotes({ fetch: async () => Response.json({ items: [{ tag: 'x' }], nextCursor: null, hasMore: false }) });
    assert.ok(!refused.ok && /not a PatchNotePage/.test(refused.reason));

    const hanging: typeof fetch = (_input, init) =>
        new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)));
    // AbortSignal.timeout's timer does not hold the event loop open; a real socket would.
    const keepAlive = setTimeout(() => undefined, 5_000);
    const timedOut = await fetchLiveNotes({ fetch: hanging, limits: { ...FETCH_LIMITS, requestTimeoutMs: 20, totalTimeoutMs: 1_000 } });
    clearTimeout(keepAlive);
    assert.equal(timedOut.ok, false);
});

test('no raw HTML passes through: a note is escaped markdown, links cut to what the site allows', async () => {
    const hostile = [
        '## Added',
        '- <script>alert(1)</script>Kept text <img src=x onerror="alert(2)"> and <b>bold</b>',
        '- [a trap](javascript:alert(3)) and [plain http](http://example.com/) and [mail](mailto:a@b.c)',
        '- [the wiki](/wiki#items), [a page we lack](/wiki/nowhere/), [elsewhere](https://example.com/a?b=1&c=2)',
        '',
        '```',
        '<iframe src="https://evil.example"></iframe>',
        '```',
    ].join('\n');
    const data = collectNotes([], live([note('2026.11.01+1111111', '2026-11-01T00:00:00Z', { title: '<em onclick="x">Title</em>', body: hostile })]));
    const { doc } = await render(data);
    const main = doc.querySelector('main')!;
    for (const selector of ['script:not([type="application/ld+json"])', 'img', 'b', 'iframe', '[onerror]', '[onclick]']) {
        assert.equal(doc.querySelectorAll(selector).length, 0, `no ${selector}`);
    }
    assert.ok(main.textContent!.includes('Kept text'));
    assert.ok(main.querySelector('h2')!.textContent!.includes('<em onclick="x">Title</em>'), 'the title is text');
    assert.ok(main.querySelector('pre code')!.textContent!.includes('<iframe'), 'a code block shows its source literally');
    const hrefs = [...main.querySelectorAll('section a')].map(a => a.getAttribute('href'));
    assert.deepEqual(hrefs, ['/wiki#items', 'https://example.com/a?b=1&c=2']);
    for (const a of main.querySelectorAll('section a')) assert.equal(a.getAttribute('target'), null);

    // The same page passes the site's check on disk.
    const pagesDir = mkdtempSync(join(tmpdir(), 'patch-notes-pages-'));
    const module = join(pagesDir, 'patch-notes');
    const dataFile = join(pagesDir, 'data.json');
    writeFileSync(dataFile, JSON.stringify(data));
    mkdirSync(module);
    writeFileSync(
        join(module, 'page.ts'),
        `import { readFileSync } from 'node:fs';\nimport { patchNotesPage } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, 'page.ts')).href)};\n` +
            `export function pages() { return [patchNotesPage(JSON.parse(readFileSync(${JSON.stringify(dataFile)}, 'utf8')))]; }\n`,
    );
    const outDir = fixtureBuild();
    const result = await buildSite({ outDir, pagesDir, sitemapSeed: null, spaTargets: await spaLinkTargets() });
    assert.deepEqual(result.problems, []);
    assert.ok(!readFileSync(join(outDir, 'wiki/patch-notes/index.html'), 'utf8').includes('<script>alert'));
});

test('the renderer\'s subset passes as written; anything past its allowlist is shown as escaped text', async () => {
    const site = createSiteContext([], await spaLinkTargets());
    assert.equal(renderNoteBody('A line with `code` and **bold**.', site).value, '<p>A line with <code>code</code> and <strong>bold</strong>.</p>');

    const logged: string[] = [];
    const leaky = () => '<p>fine</p><img src=x onerror=alert(1)>';
    const out = renderNoteBody('First <img src=x>\n\nSecond', site, line => logged.push(line), leaky).value;
    assert.equal(out, '<p>First &lt;img src=x&gt;</p><p>Second</p>');
    assert.equal(logged.length, 1);

    assert.equal(noteLinkTarget('https://pmd-online.com/wiki#items', site), '/wiki#items');
    assert.equal(noteLinkTarget('https://pmd-online.com/wiki?x=1', site), null);
    assert.equal(noteLinkTarget('/wiki/nowhere/', site), null);
    assert.equal(noteLinkTarget('#somewhere', site), null);
    assert.equal(noteLinkTarget('http://example.com/', site), null);
    assert.equal(noteLinkTarget('https://github.com/brother-bill/pmd-online/compare/a...b', site), null, 'a private repository is a dead end');
    assert.equal(noteLinkTarget('https://github.com/pmdcollab/SpriteCollab', site), 'https://github.com/pmdcollab/SpriteCollab');
});

test('the committed backfill reads, and pages() stays off the network under node --test', async () => {
    const committed = await readBackfill();
    assert.ok(committed.length > 30);
    assert.ok(committed.some(n => n.internal), 'the backfill has internal notes to leave out');
    const chain = backfillInOrder(committed);
    assert.equal(chain.length, committed.length);
    assert.ok(chain.every((n, i) => i === 0 || n.previousTag === chain[i - 1].tag), 'the committed chain is whole');

    assert.equal(offlineByDefault(), true);
    assert.equal(offlineByDefault({}), false);
    assert.equal(offlineByDefault({ PMD_SITE_PAGES_OFFLINE: '1' }), true);
    const logged: string[] = [];
    const [page] = await pages({
        fetch: async () => assert.fail('the network was read'),
        log: line => logged.push(line),
    });
    assert.deepEqual(logged, []);
    const { doc } = await render(collectNotes(committed, { ok: false, reason: 'offline' }));
    assert.equal(page.path, PATCH_NOTES_PATH);
    assert.ok(headings(doc).length > 0);
    assert.ok(!headings(doc).some(h => committed.find(n => n.internal && n.title === h)), 'no internal note');
});
