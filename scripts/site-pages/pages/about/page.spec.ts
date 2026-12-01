import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { WORLD_CAPACITY_DEFAULT } from '@singularity/pmd-contracts';
import { WIKI_SECTIONS } from '../../../../src/app/features/wiki/wiki.content.ts';
import { BALANCE } from '../../../../src/app/shared/config/balance.config.ts';
import { GAME_LANGUAGE_NAMES, GAME_LANGUAGES } from '../../../../src/app/shared/config/language.config.ts';
import { LIMITS, parseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import type { SitePage } from '../../core/page.ts';
import { FOOTER_NOTICE, spaLinkTargets } from '../../core/site.ts';
import { fixturePage } from '../../core/spec-fixtures.ts';
import { ABOUT_PATH, DEVICE_NOTE, DEVICE_RETENTION_DAYS, faqEntries, featureGroups, pages, SOURCE_REPOSITORY } from './page.ts';

const [about] = pages();

async function render(extra: SitePage[] = []) {
    const site = createSiteContext([about, ...extra], await spaLinkTargets());
    const doc = parseHtml(renderPage(about, site, { stylesheet: '/s.css' }));
    const nodes = [...doc.querySelectorAll('script[type="application/ld+json"]')].map(s => JSON.parse(s.textContent!));
    return { doc, nodes, main: doc.querySelector('main')! };
}

const text = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

test('one page at /about/, in the nav as About and on the contents hub, within the length rules', () => {
    assert.equal(pages().length, 1);
    assert.equal(about.path, ABOUT_PATH);
    assert.equal(about.nav?.label, 'About');
    assert.ok(about.hub);
    assert.equal(about.parent, undefined, 'directly under PMD Online');
    assert.ok(about.title.length >= LIMITS.title.min && about.title.length <= LIMITS.title.max, about.title);
    assert.ok(
        about.description.length >= LIMITS.description.min && about.description.length <= LIMITS.description.max,
        `${about.description.length}: ${about.description}`,
    );
});

test('the feature list is the in-game wiki’s features section, line for line and in order', async () => {
    const section = WIKI_SECTIONS.find(s => s.id === 'features')!;
    const wikiLines = section.topics.flatMap(topic => (topic.links ?? []).map(link => [topic.title, link.label, link.href]));
    const ours = featureGroups().flatMap(group => group.lines.map(line => [line.group, line.text, `/wiki#${line.id}`]));
    assert.deepEqual(ours, wikiLines);
    assert.ok(ours.length > 0);

    const { doc } = await render();
    const items = [...doc.querySelectorAll('section[aria-labelledby="features"] li')].map(li => text(li.textContent));
    assert.deepEqual(items, wikiLines.map(([, label]) => label));
    const headings = [...doc.querySelectorAll('section[aria-labelledby="features"] h3')].map(h => text(h.textContent));
    assert.deepEqual(headings, section.topics.filter(t => t.links?.length).map(t => t.title));
});

test('a feature links to its static wiki page once it exists, and to the in-game wiki section until then', async () => {
    const [first] = featureGroups()[0].lines;
    const before = await render();
    const linkFor = (doc: Document) =>
        [...doc.querySelectorAll('section[aria-labelledby="features"] a')].find(a => text(a.textContent) === first.text)?.getAttribute('href');
    assert.equal(linkFor(before.doc), `/wiki#${first.id}`);

    const wikiPage = fixturePage({ path: `/wiki/${first.id}/` });
    const after = await render([wikiPage]);
    assert.equal(linkFor(after.doc), `/wiki/${first.id}/`);
});

test('the party size is BALANCE.partyMaxPlayers and Zosma’s world size is the relay’s default', async () => {
    const { doc } = await render();
    const coop = text(doc.querySelector('section[aria-labelledby="co-op"]')!.textContent);
    assert.match(coop, new RegExp(`up to ${BALANCE.partyMaxPlayers} players`));
    assert.match(coop, new RegExp(`Up to ${WORLD_CAPACITY_DEFAULT} players share a world`));
    assert.match(coop, /Zosma/);
    assert.ok(about.description.includes(`up to ${BALANCE.partyMaxPlayers} players`));
});

test('the languages are GAME_LANGUAGES, each with its own name marked with its lang', async () => {
    const { doc, nodes } = await render();
    const section = doc.querySelector('section[aria-labelledby="languages"]')!;
    const marked = [...section.querySelectorAll('li span[lang]')].map(span => [span.getAttribute('lang'), span.textContent]);
    assert.deepEqual(marked, GAME_LANGUAGES.map(code => [code, GAME_LANGUAGE_NAMES[code]]));
    const game = nodes.find(n => n['@type'] === 'VideoGame');
    assert.deepEqual(game.inLanguage, [...GAME_LANGUAGES]);
    const english = GAME_LANGUAGES.map(code => new Intl.DisplayNames(['en'], { type: 'language' }).of(code)!);
    for (const name of english) {
        assert.ok(text(section.textContent).includes(name), name);
        assert.ok(about.description.includes(name), `description names ${name}`);
    }
});

test('the VideoGame node: free, in the browser, single player and co-op, at the game’s URL', async () => {
    const { nodes } = await render();
    const game = nodes.find(n => n['@type'] === 'VideoGame');
    assert.ok(game);
    assert.equal(game['@context'], 'https://schema.org');
    assert.equal(game.name, 'PMD Online');
    assert.equal(game.url, 'https://pmd-online.com/');
    assert.ok(game.description);
    assert.ok(game.genre);
    assert.equal(game.gamePlatform, 'Web browser');
    assert.deepEqual(game.playMode, ['SinglePlayer', 'CoOp']);
    assert.equal(game.isAccessibleForFree, true);
    assert.equal(game.offers['@type'], 'Offer');
    assert.equal(game.offers.price, 0);
    assert.equal(game.numberOfPlayers.maxValue, BALANCE.partyMaxPlayers);
});

test('the FAQ answers the questions players ask, and the FAQPage node says word for word what the page shows', async () => {
    const { doc, nodes } = await render();
    const questions = faqEntries().map(e => e.question);
    for (const topic of [/free/, /official/, /account/, /friends/, /phone/, /download/, /open source/, /languages/]) {
        assert.ok(questions.some(q => topic.test(q)), String(topic));
    }
    const faq = nodes.find(n => n['@type'] === 'FAQPage');
    const fromLd = faq.mainEntity.map((q: { name: string; acceptedAnswer: { text: string } }) => [q.name, q.acceptedAnswer.text]);
    const shown = [...doc.querySelectorAll('section[aria-labelledby="faq"] h3')].map(h => [
        text(h.textContent),
        text(h.nextElementSibling?.textContent),
    ]);
    assert.deepEqual(shown, fromLd);
    assert.deepEqual(fromLd, faqEntries().map(e => [e.question, e.answer]));

    const languagesAnswer = faqEntries().find(e => /languages/.test(e.question))!.answer;
    const partyAnswer = faqEntries().find(e => /friends/.test(e.question))!.answer;
    assert.ok(partyAnswer.includes(`up to ${BALANCE.partyMaxPlayers} players`));
    for (const code of GAME_LANGUAGES) {
        assert.ok(languagesAnswer.includes(new Intl.DisplayNames(['en'], { type: 'language' }).of(code)!), code);
    }
});

test('saving says what a signed-in game reports about its device, and for how long it is kept', async () => {
    const { doc } = await render();
    const saving = text(doc.querySelector('section[aria-labelledby="saving"]')!.textContent);
    assert.ok(saving.includes(text(DEVICE_NOTE)), saving);
    for (const field of ['browser', 'operating system', 'screen size', 'graphics card']) assert.match(saving, new RegExp(field));
    // api-time's retention (PMD_DEVICE_RETENTION_DAYS, apps/api-time/src/app-modules/pmd/devices/README.md).
    assert.equal(DEVICE_RETENTION_DAYS, 90);
    assert.match(saving, /deleted 90 days after you last play on that device/);
});
test('the unofficial notice is near the top, before any other section, not only in the footer', async () => {
    const { main } = await render();
    const firstH2 = main.querySelector('h2')!;
    assert.equal(text(firstH2.textContent), 'An unofficial fan game');
    assert.ok(text(firstH2.parentElement!.textContent).includes(FOOTER_NOTICE));
    const notice = faqEntries().find(e => /official/.test(e.question))!.answer;
    assert.match(notice, /^No\./);
});

test('nothing on the page claims the game is official', async () => {
    const { doc, nodes } = await render();
    const questions = new Set(faqEntries().map(e => e.question));
    const pageText = [
        text(doc.body.textContent),
        ...nodes.map(n => JSON.stringify(n)),
        about.title,
        about.description,
    ].join(' ');
    let rest = pageText;
    for (const q of questions) rest = rest.split(q).join(' ');
    const sentences = rest.split(/(?<=[.?!])\s+|[{}\[\]",]+(?=")/);
    const claims = sentences.filter(
        s => /official|endorsed|sponsored|affiliated|licensed/i.test(s) && !/\bnot\b|\bunofficial\b/i.test(s),
    );
    assert.deepEqual(claims, []);
    assert.doesNotMatch(rest, /\b(?:is|an) official\b/i);
});

test('play now links to the game, and the page links nowhere it should not', async () => {
    const { main } = await render();
    assert.ok(main.querySelector('a.site-play[href="/"]'));
    const site = createSiteContext([about], await spaLinkTargets());
    for (const a of main.querySelectorAll('a')) {
        const href = a.getAttribute('href')!;
        if (href === SOURCE_REPOSITORY) continue;
        assert.ok(site.has(href), `${href} resolves`);
    }
    assert.ok(main.querySelector(`a[href="${SOURCE_REPOSITORY}"]`), 'the credits link the source code');
});
