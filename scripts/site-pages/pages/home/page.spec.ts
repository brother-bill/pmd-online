import { strict as assert } from 'node:assert';
import { cpSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { FURNITURE_SETS } from '../../../../src/app/features/home/config/furniture-sets.config.ts';
import { FURNITURE_SET_EFFECTS, FURNITURE_SET_NAMES } from '../../../../src/app/features/wiki/wiki.content.ts';
import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { FURNITURE_FAMILIES, furnitureFamily } from '../../../../src/app/shared/config/furniture-family.ts';
import { FURNITURE_REGISTRY } from '../../../../src/app/shared/config/furniture-registry.ts';
import { CAMPS } from '../../../../src/app/shared/config/terrain-registry.ts';
import { itemIconChain } from '../../../../src/app/shared/lib/items/item-icon.ts';
import { environment } from '../../../../src/environments/environment.prod.ts';
import { buildSite } from '../../core/build.ts';
import { parseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import { APP_ROOT, PAGES_DIR, spaLinkTargets } from '../../core/site.ts';
import { fixtureBuild } from '../../core/spec-fixtures.ts';
import { pages as contentsPages } from '../contents/page.ts';
import { EN_PACK, pages as sectionPages } from '../wiki-sections/page.ts';
import {
    ASSET_BASE,
    CAMPS_PATH,
    campAnchor,
    catalogGroups,
    familyAnchor,
    familyLabel,
    FAMILY_LABELS,
    FURNITURE_PATH,
    KNOWN_CAMP_FIELDS,
    NO_WATER_KEY,
    PARENT_PATH,
    pages,
    pieceAnchor,
    pieceIcon,
    placementText,
    setAnchor,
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
const furniture = render(FURNITURE_PATH);
const camps = render(CAMPS_PATH);
const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const inRange = (value: string, low: number, high: number) => value.length >= low && value.length <= high;
const rows = Object.values(FURNITURE_REGISTRY);

test('two pages under /wiki/home/, listed under that section on the contents page', () => {
    assert.equal(PARENT_PATH, '/wiki/home/');
    assert.ok(site.page(PARENT_PATH), 'the Home section page exists');
    const list = pages();
    assert.deepEqual(list.map(page => page.path), ['/wiki/home/furniture/', '/wiki/home/camps/']);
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

test('every furniture set is on the page, named and described by the wiki, which matches en.json', () => {
    for (const set of FURNITURE_SETS) {
        const heading = furniture.getElementById(setAnchor(set.id));
        assert.equal(heading?.localName, 'h3', set.id);
        assert.equal(text(heading), FURNITURE_SET_NAMES[set.id]);
        assert.equal(FURNITURE_SET_NAMES[set.id], en(set.nameKey));
        assert.equal(FURNITURE_SET_EFFECTS[set.id], en(set.effectKey));
        const section = heading!.parentElement!;
        const effect = FURNITURE_SET_EFFECTS[set.id];
        assert.ok(text(section).includes(`${effect.charAt(0).toUpperCase()}${effect.slice(1)}.`), `${set.id}: effect`);
        assert.ok(text(section).includes(`any ${set.minPieces} of its ${set.members.length} pieces`), `${set.id}: count`);
        const members = [...section.querySelectorAll('li a')];
        assert.deepEqual(members.map(a => a.getAttribute('href')), set.members.map(id => `#${pieceAnchor(id)}`));
        assert.deepEqual(members.map(text), set.members.map(id => en(FURNITURE_REGISTRY[id].nameKey)));
    }
});

test('the catalog has every registry row once, under its family, named by en.json', () => {
    const groups = catalogGroups();
    assert.deepEqual(
        groups.map(group => group.family),
        FURNITURE_FAMILIES.filter(family => rows.some(def => furnitureFamily(def.id) === family)),
    );
    for (const { family, pieces } of groups) {
        const heading = furniture.getElementById(familyAnchor(family));
        assert.equal(text(heading), familyLabel(family));
        const shown = [...heading!.parentElement!.querySelectorAll('tbody tr')];
        assert.deepEqual(shown.map(tr => tr.id), pieces.map(def => pieceAnchor(def.id)), family);
    }
    const shownRows = [...furniture.querySelectorAll('main tbody tr')];
    assert.equal(shownRows.length, rows.length);
    for (const def of rows) {
        const tr = furniture.getElementById(pieceAnchor(def.id));
        assert.ok(tr, def.id);
        const name = tr.querySelector('th[scope="row"]');
        assert.equal(text(name), en(def.nameKey), def.id);
        assert.ok(text(tr).includes(placementText(def)), def.id);
    }
});

test('every family has a heading: a set family takes the set name, the rest a FAMILY_LABELS row, and no row is spare', () => {
    for (const family of FURNITURE_FAMILIES) {
        const isSet = Object.hasOwn(FURNITURE_SET_NAMES, family);
        assert.equal(Object.hasOwn(FAMILY_LABELS, family), !isSet, family);
        assert.ok(familyLabel(family).length > 0);
    }
    const labels = FURNITURE_FAMILIES.map(familyLabel);
    assert.equal(new Set(labels).size, labels.length, 'family headings are unique');
});

test('each piece shows the first still link of itemIconChain, with its name as alt text', () => {
    assert.equal(ASSET_BASE, environment.assetBaseUrl);
    let strips = 0;
    for (const def of rows) {
        const chain = itemIconChain(def.id);
        const still = chain.find(link => !link.strip);
        if (chain[0]?.strip) strips++;
        const img = furniture.getElementById(pieceAnchor(def.id))!.querySelector('img');
        if (!still) {
            assert.equal(img, null, def.id);
            continue;
        }
        assert.ok(img, def.id);
        assert.equal(img.getAttribute('src'), `${ASSET_BASE}/${still.path}`);
        assert.equal(img.getAttribute('alt'), en(def.nameKey));
        assert.equal(img.getAttribute('width'), String(pieceIcon(def)!.width));
        assert.equal(img.getAttribute('height'), String(pieceIcon(def)!.height));
    }
    assert.ok(strips > 0, 'an animated piece falls back to its item sprite');
    const chest = itemIconChain('chest');
    assert.equal(chest[0].strip, false);
    assert.equal(pieceIcon(FURNITURE_REGISTRY.chest)!.url, `${ASSET_BASE}/${chest[0].path}`);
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

test('the build writes both pages, nests them under Home on the contents page, and its check passes', async () => {
    const outDir = fixtureBuild();
    cpSync(join(APP_ROOT, 'public/asset-attribution'), join(outDir, 'asset-attribution'), { recursive: true });
    const result = await buildSite({ outDir, pagesDir: PAGES_DIR, sitemapSeed: null });
    assert.deepEqual(result.problems, []);
    for (const path of [FURNITURE_PATH, CAMPS_PATH]) {
        assert.ok(result.written.includes(`${path}index.html`), path);
        assert.ok(result.sitemapUrls.includes(`https://pmd-online.com${path}`), path);
    }
    const contents = parseHtml(readFileSync(join(outDir, 'wiki/contents/index.html'), 'utf8'));
    const home = contents.querySelector(`main a[href="${PARENT_PATH}"]`)!;
    const nested = [...home.closest('li, section')!.querySelectorAll('a')].map(a => a.getAttribute('href'));
    assert.ok(nested.includes(FURNITURE_PATH) && nested.includes(CAMPS_PATH), nested.join(' '));
    for (const path of [FURNITURE_PATH, CAMPS_PATH]) {
        const page = parseHtml(readFileSync(join(outDir, `${path.slice(1)}index.html`), 'utf8'));
        const crumbs = [...page.querySelectorAll('nav[aria-label="Breadcrumb"] a')].map(a => a.getAttribute('href'));
        assert.ok(crumbs.includes(PARENT_PATH), `${path}: ${crumbs.join(' ')}`);
    }
});
