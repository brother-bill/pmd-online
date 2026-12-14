import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { emptyTranslationState, sourceHash } from '@singularity/pmd-contracts';
import { playableStoryCampaigns, storyCampaigns } from '../../../../src/app/features/story/lib/campaign-registry.ts';
import { LIMITS, parseHtml } from '../../core/check.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import type { SitePage } from '../../core/page.ts';
import { spaLinkTargets } from '../../core/site.ts';
import {
    ACTS_SEGMENT,
    actScenes,
    isStagingNote,
    lineTexts,
    pages,
    readPacks,
    readSnapshot,
    readVoiceNotes,
    SCRIPT_PATH,
    sectionTexts,
    tidy,
    type Packs,
} from './page.ts';

const all = await pages();
const [index, ...parts] = all;
const sections = readSnapshot();
const notes = readVoiceNotes();
const packs = readPacks();

async function render(page: SitePage) {
    const site = createSiteContext(all, await spaLinkTargets());
    return parseHtml(renderPage(page, site, { stylesheet: '/s.css', script: page.script ? '/static/page.0123456789ab.js' : undefined }));
}

/** Every speaker the script gives a line to, with how many lines. */
function speakerCounts(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const row of sections.flatMap(section => section.scenes.flatMap(scene => scene.rows))) {
        if ('speaker' in row) counts.set(row.speaker, (counts.get(row.speaker) ?? 0) + 1);
    }
    return counts;
}

test('an index under the contents hub, then one page per catalog section and the acts page, all within the length rules', () => {
    assert.equal(index.path, SCRIPT_PATH);
    assert.equal(index.parent, '/wiki/contents/');
    assert.ok(index.hub);
    assert.deepEqual(
        parts.map(page => page.path),
        [...sections.filter(section => section.scenes.length > 0).map(section => `${SCRIPT_PATH}${section.id}/`), `${SCRIPT_PATH}${ACTS_SEGMENT}/`],
    );
    for (const page of all) {
        assert.ok(page.title.length >= LIMITS.title.min && page.title.length <= LIMITS.title.max, page.title);
        assert.ok(page.description.length >= LIMITS.description.min && page.description.length <= LIMITS.description.max, page.description);
    }
    for (const page of parts) {
        assert.equal(page.parent, SCRIPT_PATH);
    }
    assert.equal(new Set(all.map(page => page.title)).size, all.length);
    assert.equal(new Set(all.map(page => page.description)).size, all.length);
    assert.ok(!sections.some(section => section.id === ACTS_SEGMENT), `no catalog section may be called ${ACTS_SEGMENT}`);
});

test('a long section title is cut to fit, never past the limits', () => {
    const long = sectionTexts('A section title so long that no page title built from it could ever fit the rule at all');
    assert.ok(long.title.length <= LIMITS.title.max && long.title.endsWith('…'), long.title);
    assert.ok(long.description.length >= LIMITS.description.min && long.description.length <= LIMITS.description.max, long.description);
});

test('every line of a section page carries its key and its three texts verbatim', async () => {
    const page = parts.find(part => part.path === `${SCRIPT_PATH}act1-opening/`)!;
    const doc = await render(page);
    const lines = [...doc.querySelectorAll('[data-line]')];
    const expected = sections.find(section => section.id === 'act1-opening')!.scenes.flatMap(scene => scene.rows.filter(row => 'key' in row));
    assert.equal(lines.length, expected.length);
    for (const line of lines) {
        const key = line.getAttribute('data-line')!;
        const texts = [...line.querySelectorAll('[data-text][data-locale]')];
        assert.deepEqual(texts.map(t => t.getAttribute('data-locale')), ['en', 'es', 'ja'], key);
        for (const t of texts) {
            const lang = t.getAttribute('data-locale') as keyof Packs;
            if (t.hasAttribute('data-missing')) assert.equal(packs[lang][key], undefined, `${key} ${lang}`);
            // Exactly the pack's string, holes and marks included.
            else assert.equal(t.textContent, packs[lang][key], `${key} ${lang}`);
        }
    }
});

test('the pages are read-only: no dialog, no Suggest edit, no form and no module script on any of them (#6273)', async () => {
    for (const page of all) {
        assert.equal(page.script, undefined, `${page.path} loads no script`);
        const doc = await render(page);
        assert.equal(doc.querySelector('dialog'), null, `${page.path}: no <dialog>`);
        assert.equal(doc.querySelector('[data-suggest], [data-suggest-dialog], [data-suggest-off]'), null, `${page.path}: no data-suggest`);
        assert.equal(doc.querySelector('script[type="module"]'), null, `${page.path}: no module script`);
        assert.equal(doc.querySelector('main form, main button, main textarea, main select'), null, `${page.path}: nothing to fill in`);
        assert.doesNotMatch(doc.querySelector('main')!.textContent!, /Suggest edit/, page.path);
    }
});

test('#how sends a suggestion to the scene ledger in the game, by the labels the game shows', async () => {
    const doc = await render(index);
    const how = doc.querySelector('section[aria-labelledby="how"]')!.textContent!;
    for (const key of ['story.square.log.title', 'story.square.log.tab.story', 'story.ledger.open', 'story.ledger.title', 'story.ledger.lines.open', 'story.ledger.suggest.open', 'story.ledger.suggest.send']) {
        assert.ok(how.includes(packs.en[key]), `#how names "${packs.en[key]}" (${key})`);
    }
    assert.match(how, /Scene Ledger/);
    for (const part of parts) {
        const section = await render(part);
        assert.ok(section.querySelector(`a[href="${SCRIPT_PATH}#how"]`), `${part.path} links to #how`);
    }
});

test("a haiku keeps its line breaks and a placeholder stays as the pack writes it", async () => {
    const doc = await render(parts.find(part => part.path === `${SCRIPT_PATH}act1-opening/`)!);
    const alakazam = [...doc.querySelectorAll('[data-line]')].find(line => line.querySelector('[data-speaker]')?.textContent === 'Alakazam')!;
    const en = alakazam.querySelector('[data-locale="en"]')!.textContent!;
    assert.equal(en.split('\n').length >= 3, true, `a haiku is three lines: ${JSON.stringify(en)}`);
    const partner = doc.querySelector('[data-line="story.act1.intro.find.1"] [data-locale="en"]')!.textContent!;
    assert.match(partner, /\{\{player\}\}/);
});

test("each speaker links to their voice note, and every speaker with ten lines or more has one", async () => {
    const counts = speakerCounts();
    const voiced = new Set(notes.flatMap(note => note.speakers));
    const unvoiced = [...counts].filter(([speaker, n]) => n >= 10 && !voiced.has(speaker)).map(([speaker]) => speaker);
    assert.deepEqual(unvoiced, [], 'add a note to voice-notes.json for each');
    const unknown = notes.flatMap(note => note.speakers).filter(speaker => !counts.has(speaker));
    assert.deepEqual(unknown, [], 'a note names only speakers the script uses (script.snapshot.json)');
    assert.equal(new Set(notes.map(note => note.id)).size, notes.length);
    assert.equal(new Set(notes.flatMap(note => note.speakers)).size, notes.flatMap(note => note.speakers).length, 'a speaker has one note');
    for (const note of notes) {
        assert.match(note.id, /^[a-z0-9-]+$/);
        for (const field of ['name', 'role', 'voice', 'habit'] as const) assert.ok(note[field].trim(), `${note.id}.${field}`);
    }
    const alakazam = notes.find(note => note.id === 'alakazam')!;
    assert.match(alakazam.voice, /haiku/, 'the voice the owner named');

    const indexDoc = await render(index);
    const doc = await render(parts.find(part => part.path === `${SCRIPT_PATH}act1-opening/`)!);
    const link = doc.querySelector('a.story-script-speaker[href$="#voice-alakazam"]');
    assert.ok(link, 'Alakazam links to his note');
    assert.ok(indexDoc.getElementById('voice-alakazam'), 'and the note is on the index');
});

test('a line said in unison names everyone who says it, under one "Everyone"', async () => {
    const doc = await render(parts.find(part => part.path === `${SCRIPT_PATH}act4/`)!);
    const oath = doc.querySelector('[data-line="story.act4.festival.oath.1"]')!;
    assert.ok(oath, 'the Lamp oath is listed');
    assert.equal(oath.querySelector('[data-speaker]')?.textContent, 'Everyone');
    assert.match(oath.querySelector('.story-script-how')?.textContent ?? '', /^\(together: You, Partner, Whiscash, /);
});

test('a translation written against older English is flagged; a missing one is null', async () => {
    const key = 'story.act1.intro.find.1';
    const state = emptyTranslationState(['es', 'ja']);
    state.keys[key] = [await sourceHash(packs.en[key]), 'ffffffffffffffff'];
    const texts = (await lineTexts([key], packs, state)).get(key)!;
    assert.deepEqual(
        texts.map(t => [t.lang, t.stale]),
        [
            ['en', false],
            ['es', false],
            ['ja', true],
        ],
    );
    const missing = { ...packs, es: { ...packs.es, [key]: undefined } } as unknown as Packs;
    assert.equal((await lineTexts([key], missing, state)).get(key)![1].text, null);
    await assert.rejects(lineTexts(['story.not.a.key'], packs, state), /en.json does not have/);
});

test("the catalog's notes read as English: code names out, quest titles in, staging cues left out", () => {
    assert.equal(tidy('Black screen, before the beach (beach-intro-cutscene.ts).', packs), 'Black screen, before the beach.');
    assert.equal(tidy('Mt. Thunder boss floor (ZAPDOS_FIRST).', packs), 'Mt. Thunder boss floor.');
    assert.equal(tidy('The beach at dusk (beachIntroConversation).', packs), 'The beach at dusk.');
    assert.equal(tidy('The act card (ActCompleteDialogComponent).', packs), 'The act card.');
    assert.equal(tidy('The Landing (south road), on arrival', packs), 'The Landing (south road), on arrival', 'words in parentheses stay');
    const quest = Object.keys(packs.en).find(key => key.startsWith('story.quest-title.'))!;
    assert.equal(tidy(`If you finished the quest "${quest}" (some_flag)`, packs), `If you finished the quest "${packs.en[quest]}"`);
    assert.ok(isStagingNote('Prop: harvestTable.') && isStagingNote('Sound: EVT_Assembly_Bell.'));
    assert.ok(!isStagingNote('The Partner walks along the shore.'));
});

test('the acts page lists only released campaigns, with their keys, and the nudges', () => {
    const released = playableStoryCampaigns({ preview: false });
    assert.ok(storyCampaigns().length >= released.length);
    const scenes = actScenes(packs);
    assert.deepEqual(
        scenes.map(scene => scene.id),
        [...released.map(campaign => `campaign-${campaign.id}`), 'campaign-nudges'],
    );
    for (const scene of scenes) assert.ok(scene.rows.length > 0, scene.id);
    const act1 = scenes.find(scene => scene.id === 'campaign-act1')!;
    assert.ok(act1.rows.some(row => 'key' in row && row.key === 'story.campaign.act1.name'));
});

test('the index says where to suggest, the rules for a line and every voice, and links every part', async () => {
    const doc = await render(index);
    for (const id of ['how', 'rules', 'voices', 'parts']) assert.ok(doc.getElementById(id), id);
    assert.equal(doc.querySelectorAll('section[aria-labelledby="voices"] tbody tr').length, notes.length);
    const hrefs = [...doc.querySelectorAll('section[aria-labelledby="parts"] a')].map(a => a.getAttribute('href'));
    assert.deepEqual(hrefs, parts.map(page => page.path));
    assert.match(doc.querySelector('section[aria-labelledby="rules"]')!.textContent!, /\{\{partner\}\}/);
});
