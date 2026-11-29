import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import type { StoryCampaign } from '../../../../src/app/features/story/lib/campaign.ts';
import { storyCampaigns } from '../../../../src/app/features/story/lib/campaign-registry.ts';
import { LIMITS, parseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import type { SitePage } from '../../core/page.ts';
import { spaLinkTargets } from '../../core/site.ts';
import {
    actMoments,
    campaignEntries,
    END_ID,
    englishPack,
    PARTNER_KEY,
    pages,
    premise,
    releasedCampaigns,
    SPOILER_HEADING,
    SPOILER_HEADING_ID,
    STORY_PATH,
    storyBody,
} from './page.ts';

const [story] = pages();
const pack = englishPack();
const text = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
/** The pack's word for the partner (`PARTNER_KEY`). */
const partnerWord = String(PARTNER_KEY.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown>)[k], pack));

async function render(page: SitePage = story) {
    const site = createSiteContext([page], await spaLinkTargets());
    const doc = parseHtml(renderPage(page, site, { stylesheet: '/s.css' }));
    return { doc, main: doc.querySelector('main')! };
}

/** Every string leaf of the pack, with `{{partner}}` filled the way the page fills it. */
function packStrings(): Set<string> {
    const out = new Set<string>();
    const walk = (value: unknown) => {
        if (typeof value === 'string') out.add(text(value.replace(/\{\{\s*partner\s*\}\}/g, partnerWord)));
        else if (value && typeof value === 'object') Object.values(value).forEach(walk);
    };
    walk(pack);
    return out;
}

/** The `card.moment` strings of every campaign in the pack, released or not. */
function allMomentTexts(): string[] {
    const campaigns = (pack.story as { campaign: Record<string, { card?: { moment?: Record<string, string> } }> }).campaign;
    return Object.values(campaigns).flatMap(c => Object.values(c.card?.moment ?? {}));
}

test('one page at /wiki/story/, under the contents hub, within the length rules', () => {
    assert.equal(pages().length, 1);
    assert.equal(story.path, STORY_PATH);
    assert.equal(story.parent, '/wiki/contents/');
    assert.ok(story.hub);
    assert.ok(story.title.length >= LIMITS.title.min && story.title.length <= LIMITS.title.max, story.title);
    assert.ok(
        story.description.length >= LIMITS.description.min && story.description.length <= LIMITS.description.max,
        `${story.description.length}: ${story.description}`,
    );
});

test('no card.moment text appears before the warning heading', async () => {
    const { main } = await render();
    const heading = main.querySelector(`h2#${SPOILER_HEADING_ID}`)!;
    assert.ok(heading, 'the warning heading is there');
    assert.equal(text(heading.textContent), SPOILER_HEADING);
    // Everything in <main> the document puts before the heading.
    const walker = main.ownerDocument.createTreeWalker(main, 4 /* NodeFilter.SHOW_TEXT */);
    let before = '';
    for (let node = walker.nextNode(); node && heading.compareDocumentPosition(node) & 2; node = walker.nextNode()) {
        if (!heading.contains(node)) before += ` ${node.textContent}`;
    }
    before = text(before);
    assert.ok(before.includes(premise().text), 'the walk read the text above the warning');
    const moments = allMomentTexts().map(m => text(m.replace(/\{\{\s*partner\s*\}\}/g, partnerWord)));
    assert.ok(moments.length > 0, 'the pack has card moments to hide');
    for (const moment of moments) assert.ok(!before.includes(moment), `"${moment}" is above the warning`);
    // Nor in what the head and the contents page carry.
    for (const field of [story.title, story.description, story.h1, story.hub!.label]) {
        for (const moment of moments) assert.ok(!field.includes(moment), field);
    }
});

test('the moments sit below the warning, after a sentence and a skip link to the end', async () => {
    const { doc, main } = await render();
    const heading = main.querySelector(`h2#${SPOILER_HEADING_ID}`)!;
    const after = heading.nextElementSibling!;
    assert.equal(after.tagName, 'P');
    assert.match(text(after.textContent), /gives away what happens/);
    const skip = main.querySelector(`a[href="#${END_ID}"]`)!;
    assert.ok(skip, 'a skip link');
    assert.ok(heading.compareDocumentPosition(skip) & 4, 'the skip link follows the warning');
    const end = doc.getElementById(END_ID)!;
    assert.ok(end, 'the skip link resolves');

    const items = [...main.querySelectorAll('li')];
    const momentItems = items.filter(li => actMoments().some(act => act.moments.some(m => m.text === text(li.textContent))));
    assert.ok(momentItems.length > 0);
    for (const li of momentItems) {
        assert.ok(heading.compareDocumentPosition(li) & 4, `${li.textContent} follows the warning`);
        assert.ok(li.compareDocumentPosition(end) & 4, `${li.textContent} comes before the end the skip link lands on`);
    }
});

test('only released campaigns are listed, every one of them, in the registry’s order', async () => {
    const released = storyCampaigns().filter(c => c.released !== false);
    assert.deepEqual(releasedCampaigns().map(c => c.id), released.map(c => c.id));
    const { main } = await render();
    const listed = [...main.querySelectorAll('section[aria-labelledby="acts"] li')];
    assert.deepEqual(listed.map(li => li.id), released.map(c => `act-${c.id}`));
    assert.deepEqual(
        listed.map(li => text(li.textContent)),
        campaignEntries().map(e => (e.blurb ? `${e.name.text}: ${e.blurb.text}` : e.name.text)),
    );
});

test('an unreleased campaign is listed nowhere, its moments included', () => {
    const [first, second, ...rest] = releasedCampaigns();
    const hidden: StoryCampaign = { ...second, released: false };
    const campaigns = [first, hidden, ...rest].filter(c => c.released !== false);
    const doc = parseHtml(`<!doctype html><html lang="en"><body>${storyBody(campaigns, pack).toString()}</body></html>`);
    const ids = [...doc.querySelectorAll('section[aria-labelledby="acts"] li')].map(li => li.id);
    assert.ok(!ids.includes(`act-${second.id}`));
    // A pack whose unreleased act has a card: its title and moments stay off the page.
    const fake = structuredClone(pack) as typeof pack;
    const campaignsPack = (fake.story as { campaign: Record<string, unknown> }).campaign;
    campaignsPack['act99'] = { name: 'Never Shipped', blurb: 'Not yet.', card: { title: 'Act 99', moment: { 1: 'A secret ending.' } } };
    const unreleased: StoryCampaign = { ...first, id: 'act99', nameKey: 'story.campaign.act99.name', blurbKey: 'story.campaign.act99.blurb', released: false, beats: [] };
    const out = storyBody([...releasedCampaigns(), unreleased].filter(c => c.released !== false), fake).toString();
    for (const word of ['Never Shipped', 'Not yet.', 'Act 99', 'A secret ending.']) assert.ok(!out.includes(word), word);
});

test('the premise is Act 1’s blurb, and leads the page', async () => {
    assert.equal(premise().key, 'story.campaign.act1.blurb');
    const { main } = await render();
    const lede = main.querySelector('p.site-lede')!;
    assert.equal(text(lede.textContent), premise().text);
    assert.equal(main.querySelector('h1')!.nextElementSibling, lede);
});

test('every story string on the page comes from en.json, read by its key', async () => {
    const strings = packStrings();
    const lines = [
        premise(),
        ...campaignEntries().flatMap(e => [e.name, ...(e.blurb ? [e.blurb] : [])]),
        ...actMoments().flatMap(a => [a.title, ...a.moments]),
    ];
    for (const line of lines) {
        assert.ok(strings.has(text(line.text)), `${line.key}: "${line.text}" is not an en.json string`);
        assert.ok(!/\{\{/.test(line.text), `${line.key} has an unfilled hole`);
    }
    const { main } = await render();
    // Each list item and card heading is one of those lines, with nothing typed here.
    const momentTexts = [...main.querySelectorAll(`section[aria-labelledby="${SPOILER_HEADING_ID}"] li, section[aria-labelledby="${SPOILER_HEADING_ID}"] h3`)].map(
        el => text(el.textContent),
    );
    assert.ok(momentTexts.length > 0);
    for (const t of momentTexts) assert.ok(strings.has(t), `"${t}" is not an en.json string`);
    for (const li of main.querySelectorAll('section[aria-labelledby="acts"] li')) {
        const name = text(li.querySelector('strong')?.textContent);
        assert.ok(strings.has(name), name);
        const blurb = li.querySelector('span');
        if (blurb) assert.ok(strings.has(text(blurb.textContent)), text(blurb.textContent));
        assert.equal(text(li.textContent), blurb ? `${name}: ${text(blurb.textContent)}` : name, 'and nothing else');
    }
});

test('the moments are the act-complete cards’ own keys, for every released act with a card', () => {
    const root = fileURLToPath(new URL('../../../../src/app/', import.meta.url));
    const sources = [
        'features/story/ui/dialog/act-complete-dialog/act-complete-dialog.component.ts',
        'features/town/scenes/hub-world/act4-square-cutscenes.ts',
    ].map(file => readFileSync(root + file, 'utf8'));
    const cardKeys = new Set(sources.flatMap(source => [...source.matchAll(/'(story\.campaign\.[a-z0-9-]+\.card\.moment\.\d+)'/g)].map(m => m[1])));
    const releasedIds = new Set(releasedCampaigns().map(c => c.id));
    const expected = [...cardKeys].filter(key => releasedIds.has(key.split('.')[2]));
    assert.ok(expected.length > 0, 'the cards name moment keys');
    const ours = actMoments().flatMap(a => a.moments.map(m => m.key));
    assert.deepEqual([...ours].sort(), [...expected].sort());
});

test('a moment’s {{partner}} is the pack’s own word for the partner', () => {
    const fake = structuredClone(pack) as typeof pack;
    const act = releasedCampaigns().find(c => actMoments([c]).length > 0)!;
    ((fake.story as { campaign: Record<string, { card: { moment: Record<string, string> } }> }).campaign[act.id].card.moment)['1'] = '{{partner}} waved.';
    const [first] = actMoments([act], fake);
    assert.equal(first.moments[0].text, `${partnerWord} waved.`);
    ((fake.story as { campaign: Record<string, { card: { moment: Record<string, string> } }> }).campaign[act.id].card.moment)['1'] = '{{player}} waved.';
    assert.throws(() => actMoments([act], fake), /no value for \{\{player\}\}/);
});
