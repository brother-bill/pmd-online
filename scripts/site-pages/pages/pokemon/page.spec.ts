import { strict as assert } from 'node:assert';
import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { PMD_RECRUIT_DATA } from '../../../../src/app/features/dungeon/lib/progression/pmd-recruit-data.generated.ts';
import { recruitBase, wildRecruitChance } from '../../../../src/app/features/dungeon/lib/progression/recruitment.ts';
import { getPMDSpecies } from '../../../../src/app/shared/lib/pokemon-data/pmd-species-adapter.ts';
import { siteSpecies } from '../../../generate-site-portraits.ts';
import { buildSite } from '../../core/build.ts';
import { parseHtml, releaseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import { APP_ROOT, spaLinkTargets } from '../../core/site.ts';
import { fixtureBuild } from '../../core/spec-fixtures.ts';
import { pages as dungeonPages } from '../dungeons/page.ts';
import { pages as movePages } from '../moves/page.ts';
import { POKEMON_PATH, PORTRAIT_PX, percent, portraitRow, portraitUrl, wikiData } from '../dungeons/wiki-data.ts';
import { evolutionLine, requirementText } from '../../../../src/app/features/wiki/lib/evolution-line.ts';
import { EVOLUTION_PATH, pages, portraitAlt } from './page.ts';
import { pages as sectionPages } from '../wiki-sections/page.ts';
import { friendAreaFor } from '../../../../src/app/shared/config/zones/friend-area.ts';
import { friendAreaHome } from '../../../../src/app/features/wiki/lib/friend-area-home.ts';
import {
    FRIEND_AREAS_PAGE_PATH, STARTER_HOUSED_NOTE, friendAreaPriceText,
} from '../../../../src/app/features/wiki/lib/friend-area-words.ts';

const dirs: string[] = [];
after(() => dirs.forEach(dir => rmSync(dir, { recursive: true, force: true })));

const pokemon = await pages();
const all = () => [...dungeonPages(), ...pokemon, ...movePages()];

test('one page per shown species (spawn tables, bosses, partners), plus the hub', () => {
    const [hub, ...rest] = pokemon;
    assert.equal(hub.path, POKEMON_PATH);
    assert.equal(hub.parent, '/wiki/contents/');
    assert.ok(hub.hub && hub.nav);
    const shown = wikiData().species;
    assert.deepEqual(new Set(shown.map(s => s.name)), new Set(siteSpecies()));
    assert.deepEqual(rest.map(p => p.path), shown.map(s => s.path));
    assert.equal(new Set(rest.map(p => p.path)).size, rest.length, 'slugs are unique');
    assert.equal(rest.find(p => p.h1 === 'Bidoof')!.title, 'Bidoof in PMD Online: where to recruit, moves, evolution');
    assert.equal(rest.find(p => p.h1 === 'Farfetch’d')!.title, 'Farfetch’d in PMD Online: where to recruit, moves', 'no evolution, no promise of one');
    assert.equal(rest.find(p => p.h1 === 'Crabominable')!.title, 'Crabominable in PMD Online: recruiting, moves, evolution');
    for (const page of rest) assert.ok(page.title.startsWith(`${page.h1} in PMD Online`), page.path);
});

test('dex number and types are the engine adapter’s', () => {
    for (const species of wikiData().species) {
        const info = getPMDSpecies(species.name)!;
        assert.equal(species.dexNo, info.num, species.name);
        assert.deepEqual(species.types, info.types, species.name);
    }
});

test('recruit data matches the generated table and the engine rules', () => {
    for (const species of wikiData().species) {
        if (!species.wild) {
            assert.equal(species.foundIn.length, 0, species.name);
            continue;
        }
        const info = getPMDSpecies(species.name)!;
        const bst = Object.values(info.baseStats).reduce((a, b) => a + b, 0);
        const row = PMD_RECRUIT_DATA[info.id];
        if (row) {
            assert.equal(species.wild.source, 'table', species.name);
            assert.deepEqual(species.wild.data, row, species.name);
        } else {
            assert.equal(species.wild.source, 'estimate', species.name);
            assert.deepEqual(species.wild.data, recruitBase(info.id, bst, PMD_RECRUIT_DATA, { hasPrevo: info.hasPrevo }), species.name);
        }
        for (const band of species.wild.levels) {
            assert.equal(band.chance, wildRecruitChance(info.id, bst, band.from, PMD_RECRUIT_DATA, { hasPrevo: info.hasPrevo }), species.name);
        }
    }
});

test('a species page shows its portrait (never 0000), floors, base rate and boss role', async () => {
    const site = createSiteContext(all(), await spaLinkTargets());
    for (const species of wikiData().species) {
        const page = site.page(species.path)!;
        const doc = parseHtml(renderPage(page, site, { stylesheet: '/s.css' }));
        const img = doc.querySelector('main img');
        const row = portraitRow(species.name);
        if (row) {
            assert.ok(img, species.name);
            assert.equal(img.getAttribute('src'), portraitUrl(row));
            assert.match(img.getAttribute('src')!, /^https:\/\/assets\.tahatime\.com\/portraits\/\d{4}\//);
            assert.doesNotMatch(img.getAttribute('src')!, /\/portraits\/0000\//, species.name);
            assert.equal(img.getAttribute('alt'), `${species.name} portrait`);
            assert.equal(img.getAttribute('width'), String(PORTRAIT_PX));
            assert.equal(img.getAttribute('height'), String(PORTRAIT_PX));
            assert.equal(img.getAttribute('loading'), 'lazy');
        } else {
            assert.equal(img, null, species.name);
        }
        const text = doc.querySelector('main')!.textContent!;
        if (species.wild && !species.wild.data.fixed && species.wild.data.boostable) {
            assert.ok(text.includes(`base rate is ${percent(species.wild.data.baseRate)}`), species.name);
        }
        const hrefs = new Set([...doc.querySelectorAll('main a')].map(a => a.getAttribute('href')!));
        for (const href of hrefs) assert.ok(site.has(href), `${species.path} links ${href}`);
        for (const { dungeon } of species.foundIn) assert.ok(hrefs.has(dungeon.path), `${species.name} in ${dungeon.def.id}`);
        for (const { dungeon } of species.bossOf) assert.ok(hrefs.has(dungeon.path), `${species.name} boss of ${dungeon.def.id}`);
        releaseHtml(doc);
    }
});

test('a species with no portrait row says so in words', async () => {
    const species = wikiData().species[0];
    const page = pokemon.find(p => p.path === species.path)!;
    assert.equal(portraitAlt(species), `${species.name} portrait`);
    const site = createSiteContext(all(), await spaLinkTargets());
    const original = species.portrait;
    species.portrait = null;
    try {
        const doc = parseHtml(renderPage(page, site, { stylesheet: '/s.css' }));
        assert.equal(doc.querySelector('main img'), null);
        assert.match(doc.querySelector('main')!.textContent!, new RegExp(`No portrait of ${species.name} yet`));
    } finally {
        species.portrait = original;
    }
});

test('boss recruiting: a group boss never joins, a single boss on a revisit', () => {
    const { speciesByName } = wikiData();
    assert.deepEqual(speciesByName.get('Meltan')!.bossOf.map(b => b.recruitable), [false]);
    assert.deepEqual(speciesByName.get('Bidoof')!.bossOf.map(b => b.recruitable), [false]);
    assert.deepEqual(speciesByName.get('Articuno')!.bossOf.map(b => b.recruitable), [true]);
    assert.equal(speciesByName.get('Pikachu')!.partner, true);
});

test('the real site builds and passes the check: every link resolves', async () => {
    const outDir = fixtureBuild();
    dirs.push(outDir);
    // What the real pages link from public/ (the credits' attribution records), as core/build.spec.ts copies it.
    cpSync(join(APP_ROOT, 'public/asset-attribution'), join(outDir, 'asset-attribution'), { recursive: true });
    const result = await buildSite({ outDir, sitemapSeed: null });
    assert.deepEqual(result.problems, []);
    assert.ok(result.pages.length > wikiData().species.length + wikiData().dungeons.length);
});

test('the evolution line is the game’s: forward through evolutionTargets, back only along an edge the game has', () => {
    assert.deepEqual(evolutionLine('Charmeleon'), {
        root: 'Charmander',
        members: ['Charmander', 'Charmeleon', 'Charizard'],
        steps: [
            { from: 'Charmander', to: 'Charmeleon', condition: 'at level 16' },
            { from: 'Charmeleon', to: 'Charizard', condition: 'at level 36' },
        ],
    });
    assert.deepEqual(evolutionLine('Pikachu')!.members, ['Pichu', 'Pikachu', 'Raichu', 'Raichu-Alola']);
    assert.equal(evolutionLine('Eevee')!.steps.length, 8, 'every branch');
    assert.equal(evolutionLine('Farfetch’d'), null);
    assert.equal(evolutionLine('Wormadam-Sandy'), null, 'Burmy evolves into the base forme only in the game');
    assert.equal(requirementText({ to: 'Gallade', toDexNo: 475, method: 'item', item: 'dawn_stone', gender: 'M' }), 'with a Dawn Stone (male only)');
    assert.equal(requirementText({ to: 'Espeon', toDexNo: 196, method: 'iq', iqReq: 100, needsRibbon: true }), 'at IQ 100 with a Luminous Ribbon');
});

test('a species page links every member of its line that has a page, and names the rest', () => {
    const site = createSiteContext(all(), {});
    const page = pokemon.find(p => p.h1 === 'Charmeleon')!;
    const doc = parseHtml(renderPage(page, site, { stylesheet: '/s.css' }));
    const section = doc.querySelector('section[aria-labelledby="evolution"]')!;
    const links = [...section.querySelectorAll('a')].map(a => a.getAttribute('href'));
    for (const member of ['charmander', 'charizard']) {
        if (pokemon.some(p => p.path === `/wiki/pokemon/${member}/`)) assert.ok(links.includes(`/wiki/pokemon/${member}/`), member);
    }
    assert.equal(section.querySelector('strong')?.textContent, 'Charmeleon', 'the page itself is not a link');
    releaseHtml(doc);
});

test('a species page with an evolution links the evolution page, which exists (Discord #chat, 2026-12-06)', () => {
    const site = createSiteContext([...all(), ...sectionPages()], {});
    assert.ok(site.has(EVOLUTION_PATH), 'the wiki builds /wiki/evolution/');
    const linked = (name: string): boolean => {
        const doc = parseHtml(renderPage(pokemon.find(p => p.h1 === name)!, site, { stylesheet: '/s.css' }));
        const hrefs = [...doc.querySelectorAll('section[aria-labelledby="evolution"] a')].map(a => a.getAttribute('href'));
        releaseHtml(doc);
        return hrefs.includes(EVOLUTION_PATH);
    };
    assert.ok(linked('Charmeleon'));
    assert.equal(linked('Farfetch’d'), false, 'no evolution, no link to the evolution page');
});

test('a species page names its Friend Area and price, linked to the Friend Areas page (#6139)', () => {
    const site = createSiteContext([...all(), ...sectionPages()], {});
    assert.ok(site.has(FRIEND_AREAS_PAGE_PATH), 'the wiki builds /wiki/friend-areas/');
    const cell = (name: string) => {
        const doc = parseHtml(renderPage(pokemon.find(p => p.h1 === name)!, site, { stylesheet: '/s.css' }));
        const row = [...doc.querySelectorAll('main tr')].find(tr => tr.querySelector('th')?.textContent === 'Friend Area')!;
        const td = row.querySelector('td')!;
        const out = { text: td.textContent!.replace(/\s+/g, ' ').trim(), href: td.querySelector('a')?.getAttribute('href'), link: td.querySelector('a')?.textContent };
        releaseHtml(doc);
        return out;
    };
    for (const species of wikiData().species) {
        const home = friendAreaHome(species.name);
        assert.equal(home.slug, friendAreaFor(species.name), species.name);
    }
    const pikachu = friendAreaHome('Pikachu');
    assert.deepEqual(cell('Pikachu'), {
        text: `${pikachu.name}, ${friendAreaPriceText(pikachu)}. ${STARTER_HOUSED_NOTE}`,
        href: FRIEND_AREAS_PAGE_PATH,
        link: pikachu.name,
    }, 'a story partner is a starter, and a starter is always housed');
    const gabite = friendAreaHome('Gabite');
    assert.equal(wikiData().speciesByName.get('Gabite')!.partner, false);
    assert.deepEqual(cell('Gabite'), { text: `${gabite.name}, ${friendAreaPriceText(gabite)}.`, href: FRIEND_AREAS_PAGE_PATH, link: gabite.name });
});
