import type { WikiSection } from '../wiki.models';
import { WIKI_SECTIONS } from '../wiki.content';
import { foldSearchText, searchWiki, WIKI_SNIPPET_LENGTH, wikiSearchTerms } from './wiki-search';

/** A small page of its own, so each rule is read against text this spec controls. */
const SECTIONS: readonly WikiSection[] = [
    {
        id: 'battle',
        title: 'Battle calculations',
        summary: 'How a hit is worked out, step by step.',
        sources: [],
        topics: [
            { title: 'Accuracy', paragraphs: ['A move can miss. Accuracy and evasion stages change the chance.'] },
            { title: 'Critical hits', paragraphs: ['A critical hit deals more damage and ignores some stat changes.'] },
            {
                title: 'Weather',
                paragraphs: ['Rain, sun, sand and hail change battle damage.'],
                table: { caption: 'Weather effects', headings: ['Weather', 'Effect'], rows: [['Hail', 'Ice types take no chip damage']] },
            },
        ],
    },
    {
        id: 'abilities',
        title: 'Abilities',
        summary: 'Each Pokémon has one or two abilities.',
        sources: [],
        topics: [
            {
                title: 'Damage abilities',
                bullets: ['Thick Fat halves fire and ice damage.'],
                more: { paragraphs: ['Huge Power doubles Attack, the one ability in this list that changes a stat.'] },
            },
            { title: 'Status abilities', difference: 'Flame Body burns on contact in every Pokémon game; here it does too.' },
            { title: 'Weather abilities', note: 'Drizzle starts rain when its holder enters a floor.' },
        ],
    },
    {
        id: 'cafe',
        title: 'The café',
        summary: 'Cook for guests in the town café.',
        inShort: ['Recipes come from the Café Ledger.', 'Guests pay in Poké.'],
        sources: [],
        topics: [
            {
                title: 'Shifts',
                paragraphs: [
                    'A shift is one minute long. ' + 'Guests arrive, order, wait and pay; the longer they wait the less they tip. '.repeat(4)
                    + 'The bell rings at the end of every shift and the café closes for the day.',
                ],
            },
            {
                title: 'Menu',
                diagram: { caption: 'From order to plate', steps: [{ label: 'Order', detail: 'a guest picks a dish' }, { label: 'Plate' }] },
                figure: { kind: 'gallery', caption: 'Dishes', tiles: [{ art: [], label: 'Oran soufflé', detail: 'heals a little' }] },
            },
        ],
    },
];

const titles = (query: string, sections: readonly WikiSection[] = SECTIONS) =>
    searchWiki(query, sections).map(hit => hit.topicTitle ?? `§${hit.sectionTitle}`);

describe('searchWiki', () => {
    it('finds nothing for an empty query or punctuation alone', () => {
        expect(searchWiki('', SECTIONS)).toEqual([]);
        expect(searchWiki('   ', SECTIONS)).toEqual([]);
        expect(searchWiki(' … , ', SECTIONS)).toEqual([]);
    });

    it('ranks a title holding every term first, then a title holding some, then the body, each in page order', () => {
        expect(titles('weather')).toEqual(['Weather', 'Weather abilities']);
        // The title first, then the two that say "damage" in their text, in page order.
        expect(titles('damage')).toEqual(['Damage abilities', 'Critical hits', 'Weather']);
        // "Damage abilities" holds one term in its title, so it comes before
        // "Weather", which is earlier on the page but holds both in its table only.
        expect(titles('ice damage')).toEqual(['Damage abilities', 'Weather']);
        expect(titles('abilities')).toEqual(['§Abilities', 'Damage abilities', 'Status abilities', 'Weather abilities']);
    });

    it('requires every term, and lets a topic take a term from its section title but not all of them', () => {
        expect(titles('thick fat')).toEqual(['Damage abilities']);
        expect(titles('thick fat lava')).toEqual([]);
        // "battle" lives only in the section's title for Accuracy.
        expect(titles('battle evasion')).toEqual(['Accuracy']);
        // A query that is the section's title lists the section, not each topic.
        expect(titles('calculations')).toEqual(['§Battle calculations']);
        // Terms are matched in any order, each once.
        expect(titles('fat thick fat')).toEqual(['Damage abilities']);
    });

    it('folds case and accents on both sides', () => {
        expect(foldSearchText('Pokémon Café ÉCLAIR')).toBe('pokemon cafe eclair');
        expect(titles('CAFE')).toEqual(['§The café', 'Shifts']);
        expect(titles('café ledger')).toEqual(['§The café']);
        expect(titles('pokemon status')).toEqual(['Status abilities']);
        expect(titles('SOUFFLE')).toEqual(['Menu']);
        expect(wikiSearchTerms('  "Pokémon," (café)  ')).toEqual(['pokemon', 'cafe']);
    });

    it('reads every part of a topic: bullets, boxes, tables, diagrams, galleries and the folded text', () => {
        expect(titles('chip damage')).toEqual(['Weather']);
        expect(titles('huge power')).toEqual(['Damage abilities']);
        expect(titles('flame body')).toEqual(['Status abilities']);
        expect(titles('drizzle')).toEqual(['Weather abilities']);
        expect(titles('guest picks')).toEqual(['Menu']);
        expect(titles('oran')).toEqual(['Menu']);
        expect(titles('heals')).toEqual(['Menu']);
        expect(titles('poke')).toEqual(['§Abilities', 'Status abilities', '§The café']);
    });

    it('returns the section id, topic title and a short snippet cut at words around the match', () => {
        const [hit] = searchWiki('bell', SECTIONS);
        expect(hit).toMatchObject({ sectionId: 'cafe', sectionTitle: 'The café', topicTitle: 'Shifts' });
        expect(hit.snippet.startsWith('…')).toBe(true);
        expect(hit.snippet).toContain('The bell rings');
        expect(hit.snippet.endsWith('closes for the day.')).toBe(true);
        expect(hit.snippet.length).toBeLessThanOrEqual(WIKI_SNIPPET_LENGTH + 2);
        // Cut at a space, never mid-word.
        const body = SECTIONS[2].topics[0].paragraphs![0];
        for (const word of hit.snippet.replace(/…/g, '').trim().split(' ')) expect(body.split(/\s+/)).toContain(word);

        const [cafe] = searchWiki('ledger', SECTIONS);
        expect(cafe).toEqual({ sectionId: 'cafe', sectionTitle: 'The café', topicTitle: null, snippet: 'Recipes come from the Café Ledger.' });
        // A match in a table row shows the row.
        expect(searchWiki('chip', SECTIONS)[0].snippet).toBe('Hail · Ice types take no chip damage');
        // A title-only match shows the start of the topic's text.
        expect(searchWiki('accuracy', SECTIONS)[0].snippet).toBe('A move can miss. Accuracy and evasion stages change the chance.');
        expect(searchWiki('critical', SECTIONS)[0].snippet).toBe('A critical hit deals more damage and ignores some stat changes.');
        // The snippet keeps the accent the page wrote, whichever way it was typed.
        expect(searchWiki('souffle', SECTIONS)[0].snippet).toBe('Oran soufflé: heals a little');
    });

    it('cuts every snippet at whole words and keeps the matched word in it, wherever the word falls', () => {
        // Words of uneven length, each unique, so a cut mid-word would leave a piece no word equals.
        const words = Array.from({ length: 60 }, (_, n) => `w${n}${'x'.repeat(n % 7)}q`);
        const page: WikiSection[] = [{ id: 'long', title: 'Long', summary: '', sources: [], topics: [{ title: 'T', paragraphs: [words.join(' ')] }] }];
        for (const word of words) {
            const [hit] = searchWiki(word, page);
            const shown = hit.snippet.replace(/^…|…$/g, '').split(' ');
            expect(shown, word).toContain(word);
            for (const piece of shown) expect(words, `${word}: ${hit.snippet}`).toContain(piece);
            expect(hit.snippet.length).toBeLessThanOrEqual(WIKI_SNIPPET_LENGTH + 2);
        }
    });

    it('searches the real page, and every hit names a section the reader draws', () => {
        const ids = new Set(WIKI_SECTIONS.map(section => section.id));
        const hits = searchWiki('pokemon', WIKI_SECTIONS);
        expect(hits.length).toBeGreaterThan(10);
        for (const hit of hits) {
            expect(ids.has(hit.sectionId)).toBe(true);
            expect(hit.snippet.length).toBeGreaterThan(0);
            expect(hit.snippet.length).toBeLessThanOrEqual(WIKI_SNIPPET_LENGTH + 2);
        }
        const first = WIKI_SECTIONS[0];
        expect(searchWiki(first.title, WIKI_SECTIONS)[0]).toMatchObject({ sectionId: first.id, topicTitle: null });
        // The same answer twice: the folded page is built once and read again.
        expect(searchWiki('pokemon', WIKI_SECTIONS)).toEqual(hits);
    });
});
