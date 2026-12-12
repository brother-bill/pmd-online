/**
 * Fetches the Mystery Dungeon Wiki's Explorers of Sky exclusive item pages
 * (category "Explorers of Sky Exclusive Items", one page per item) into
 * `docs/faq/eos-exclusive-items.wiki.json`, the local reference
 * `generate:exclusive-items` reads (doc 87 §2.1).
 *
 * The pages are community writing, so the dump stays local like every
 * other file in docs/faq/ (gitignored, docs/faq/README.md). What the game
 * keeps is the facts the generator reads out of them: names, ROM ids,
 * compatibility, numbers and where each item comes from.
 *
 *   pnpm run fetch:exclusive-items
 *
 * It asks the wiki's API for 50 pages at a time, a second and a half apart
 * (about twenty requests).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const API = 'https://mysterydungeonwiki.com/api.php';
const CATEGORY = 'Category:Explorers of Sky Exclusive Items';
const HEADERS = { 'User-Agent': 'pmd-online-data-generator/1.0' };
const DIR = process.env['PMD_FAQ_DIR']
    ? resolve(process.env['PMD_FAQ_DIR'])
    : join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'faq');
const OUT = join(DIR, 'eos-exclusive-items.wiki.json');

const pause = (ms: number) => new Promise(done => setTimeout(done, ms));

async function api(params: Record<string, string>): Promise<Record<string, unknown>> {
    const response = await fetch(API, {
        method: 'POST',
        headers: { ...HEADERS, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ format: 'json', formatversion: '2', ...params }),
    });
    if (!response.ok) throw new Error(`${API} answered ${response.status}`);
    return (await response.json()) as Record<string, unknown>;
}

async function categoryTitles(): Promise<string[]> {
    const titles: string[] = [];
    let cont: Record<string, string> = {};
    for (;;) {
        const data = await api({ action: 'query', list: 'categorymembers', cmtitle: CATEGORY, cmlimit: '500', ...cont });
        const members = (data['query'] as { categorymembers: { title: string; ns: number }[] }).categorymembers;
        // Item pages sit in the wiki's "Explorers of Sky" namespace; 14 is a subcategory.
        titles.push(...members.filter(member => member.ns !== 14).map(member => member.title));
        if (!data['continue']) return titles;
        cont = data['continue'] as Record<string, string>;
        await pause(1500);
    }
}

async function main(): Promise<void> {
    const titles = await categoryTitles();
    const pages: Record<string, string> = {};
    for (let i = 0; i < titles.length; i += 50) {
        await pause(1500);
        const data = await api({
            action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main',
            titles: titles.slice(i, i + 50).join('|'),
        });
        const got = (data['query'] as { pages: { title: string; revisions?: { slots: { main: { content: string } } }[] }[] }).pages;
        for (const page of got) {
            const content = page.revisions?.[0]?.slots.main.content;
            if (content !== undefined) pages[page.title] = content;
        }
    }
    mkdirSync(DIR, { recursive: true });
    const sorted = Object.fromEntries(Object.keys(pages).sort().map(title => [title, pages[title]]));
    writeFileSync(OUT, JSON.stringify({ fetched: new Date().toISOString().slice(0, 10), source: API, pages: sorted }, null, 1) + '\n');
    console.log(`${Object.keys(pages).length} pages → ${OUT}`);
}

await main();
