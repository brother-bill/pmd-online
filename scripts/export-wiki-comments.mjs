#!/usr/bin/env node
/**
 * Export every live wiki comment, with its whole thread, to
 * `docs/wiki-comments/comments.json` (owner, 2026-12-09: the wiki's comment
 * section was retired for the Discord #feedback forum, and the comments are
 * kept here so nothing is lost).
 *
 * It reads the two public routes the wiki read them through, as a guest:
 * `GET /pmd/wiki/comments` (top-level, newest first) and
 * `GET /pmd/wiki/comments/{rootId}/replies` (one thread, oldest first),
 * following each list's `nextCursor` to the end. Deleted comments are not
 * served by either route, so they are not exported.
 *
 *   node scripts/export-wiki-comments.mjs [--api https://pmd-online.com/api] [--out <file>]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = 50; // WIKI_COMMENT_LIMITS.pageMax

const { values } = parseArgs({
    options: {
        api: { type: 'string', default: 'https://pmd-online.com/api' },
        out: { type: 'string', default: resolve(APP_ROOT, 'docs/wiki-comments/comments.json') },
    },
});

async function readAll(path) {
    const items = [];
    let cursor = null;
    do {
        const url = new URL(`${values.api}${path}`);
        url.searchParams.set('limit', String(PAGE));
        if (cursor) url.searchParams.set('cursor', cursor);
        const response = await fetch(url, { headers: { accept: 'application/json' } });
        if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
        const page = await response.json();
        if (!Array.isArray(page.items)) throw new Error(`${url}: no items in the answer`);
        items.push(...page.items);
        cursor = page.nextCursor ?? null;
    } while (cursor);
    return items;
}

/** Only what a reader of the export needs: `isMine` and `votes.mine` are per viewer, and a guest's are always empty. */
function keep(comment) {
    const { isMine: _isMine, votes, ...rest } = comment;
    return { ...rest, votes: { up: votes?.up ?? 0, down: votes?.down ?? 0 } };
}

const roots = await readAll('/pmd/wiki/comments');
const threads = [];
for (const root of roots) {
    const threadId = root.rootId ?? root.id;
    const replies = root.replyCount > 0
        ? (await readAll(`/pmd/wiki/comments/${encodeURIComponent(threadId)}/replies`)).filter(reply => reply.id !== root.id)
        : [];
    threads.push({ ...keep(root), replies: replies.map(keep) });
}

const replyCount = threads.reduce((sum, thread) => sum + thread.replies.length, 0);
const exported = {
    exportedAt: new Date().toISOString(),
    source: `${values.api}/pmd/wiki/comments`,
    threadCount: threads.length,
    replyCount,
    threads,
};
await mkdir(dirname(values.out), { recursive: true });
await writeFile(values.out, `${JSON.stringify(exported, null, 4)}\n`);
console.log(`[export-wiki-comments] ${threads.length} threads, ${replyCount} replies → ${values.out}`);
