import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { CAMPS } from '../../../../src/app/shared/config/terrain-registry.ts';
import { builtSite } from '../../core/built-site.ts';
import { parseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import { spaLinkTargets } from '../../core/site.ts';
import { pages as contentsPages } from '../contents/page.ts';
import { EN_PACK, pages as sectionPages } from '../wiki-sections/page.ts';
import {
    CAMPS_PATH,
    campAnchor,
    KNOWN_CAMP_FIELDS,
    NO_WATER_KEY,
    PARENT_PATH,
    pages,
    WATER_KEY,
} from './page.ts';

const pack = JSON.parse(readFileSync(EN_PACK, 'utf8')) as Record<string, unknown>;
const en = (key: string): string => {
    const value = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
    assert.equal(typeof value, 'string', `en.json has ${key}`);
    return value as string;
};

const spa = await spaLinkTargets();
const all = [...contentsPages(), ...sectionPages(), ...pages()];
const site = createSiteContext(all, spa);
const render = (path: string) => parseHtml(renderPage(site.page(path)!, site, { stylesheet: '/s.css' }));
const camps = render(CAMPS_PATH);
const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const inRange = (value: string, low: number, high: number) => value.length >= low && value.length <= high;

test('one page under /wiki/home/, listed under that section on the contents page', () => {
    assert.equal(PARENT_PATH, '/wiki/home/');
    assert.ok(site.page(PARENT_PATH), 'the Home section page exists');
    const list = pages();
    assert.deepEqual(list.map(page => page.path), ['/wiki/home/camps/']);
    for (const page of list) {
        assert.equal(page.parent, PARENT_PATH);
        assert.ok(page.hub);
        assert.ok(inRange(page.title, 10, 60), page.title);
        assert.ok(inRange(page.description, 70, 160), page.description);
    }
    for (const field of ['title', 'description', 'h1'] as const) {
        const values = all.map(page => page[field]);
        assert.equal(new Set(values).size, values.length, `${field}s are unique on the site`);
    }
});

test('every camp is on the page with its en.json name and blurb, and its water line', () => {
    const sections = [...camps.querySelectorAll('main h2[id^="camp-"]')];
    assert.deepEqual(sections.map(h2 => h2.id), CAMPS.map(camp => campAnchor(camp.id)));
    for (const camp of CAMPS) {
        const heading = camps.getElementById(campAnchor(camp.id))!;
        assert.equal(text(heading), en(camp.nameKey));
        const paragraphs = [...heading.parentElement!.querySelectorAll('p')].map(text);
        assert.ok(paragraphs.includes(en(camp.blurbKey)), camp.id);
        assert.ok(paragraphs.includes(`Water: ${en(camp.water ? WATER_KEY : NO_WATER_KEY)}`), camp.id);
    }
    const lede = text(camps.querySelector('main'));
    assert.ok(lede.includes(`one of ${CAMPS.length} camps`));
    assert.ok(lede.includes(`${en('story.home.terrain.ware.name')} at Sudowoodo’s Wares`));
    assert.ok(lede.includes(`${BALANCE.terrainRepickPrice.toLocaleString('en-US')} Poké`));
});

test('the camps registry says nothing about unlocking: a new field on a camp row fails here until the page reads it', () => {
    for (const camp of CAMPS) {
        for (const key of Object.keys(camp)) assert.ok((KNOWN_CAMP_FIELDS as readonly string[]).includes(key), `${camp.id}.${key}`);
    }
    assert.ok(text(camps.querySelector('main')).includes('none has to be unlocked'));
});

test('the build writes the page, nests it under Home on the contents page, and its check passes', async () => {
    const { outDir, result } = await builtSite();
    assert.deepEqual(result.problems, []);
    assert.ok(result.written.includes(`${CAMPS_PATH}index.html`));
    assert.ok(result.sitemapUrls.includes(`https://pmd-online.com${CAMPS_PATH}`));
    const contents = parseHtml(readFileSync(join(outDir, 'wiki/contents/index.html'), 'utf8'));
    const home = contents.querySelector(`main a[href="${PARENT_PATH}"]`)!;
    const nested = [...home.closest('li, section')!.querySelectorAll('a')].map(a => a.getAttribute('href'));
    assert.ok(nested.includes(CAMPS_PATH), nested.join(' '));
    const page = parseHtml(readFileSync(join(outDir, `${CAMPS_PATH.slice(1)}index.html`), 'utf8'));
    const crumbs = [...page.querySelectorAll('nav[aria-label="Breadcrumb"] a')].map(a => a.getAttribute('href'));
    assert.ok(crumbs.includes(PARENT_PATH), crumbs.join(' '));
});
