import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ITEM_REGISTRY, tmItemId, type ItemCategoryId } from '../../config/item-registry';
import { APP_ROOT } from '../../../../testing/ui-font-metrics';
import {
    BAG_ROW_KEYS,
    ITEM_CATEGORY_WORD_KEYS,
    TM_LEARNERS_NAMED,
    bagRowAriaLabel,
    bagTmFacts,
    itemCategoryWordKey,
    learnerNamesLine,
    tmLearnersSentence,
} from './bag-row-label';

const LOCALES = ['en', 'es', 'ja'] as const;
const packs = Object.fromEntries(
    LOCALES.map(locale => [
        locale,
        JSON.parse(readFileSync(join(APP_ROOT, `public/i18n/${locale}.json`), 'utf8')) as Record<string, unknown>,
    ]),
);

/** A pack's string for a dotted key, or undefined. */
function word(locale: (typeof LOCALES)[number], key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], packs[locale]);
}

/** A translate stand-in that names the key and its params, so a spec reads which words were asked for. */
const t = (key: string, params?: Record<string, unknown>): string =>
    params ? `${key}(${Object.entries(params).map(([k, v]) => `${k}=${String(v)}`).join(';')})` : key;

describe('bag row words (doc 85 §4)', () => {
    describe.each(LOCALES)('%s', locale => {
        it.each(Object.entries(ITEM_CATEGORY_WORD_KEYS))('has a word for the %s category', (_category, key) => {
            const text = word(locale, key);
            expect(typeof text, key).toBe('string');
            expect((text as string).trim().length).toBeGreaterThan(0);
        });

        it.each(Object.values(BAG_ROW_KEYS))('has the row word %s', key => {
            expect(typeof word(locale, key), key).toBe('string');
        });
    });

    it('gives every category the registry uses a word', () => {
        const used = new Set(Object.values(ITEM_REGISTRY).map(def => def.category));
        for (const category of used) expect(ITEM_CATEGORY_WORD_KEYS[category as ItemCategoryId], category).toBeDefined();
    });

    it('reads an item’s category word key off the registry', () => {
        expect(itemCategoryWordKey('oran_berry')).toBe('story.bag.category.berry');
        expect(itemCategoryWordKey(tmItemId('Flamethrower'))).toBe('story.bag.category.tm');
        expect(itemCategoryWordKey('no_such_item')).toBeNull();
    });
});

describe('bagTmFacts', () => {
    it('reads a disc’s move, type, category and power', () => {
        expect(bagTmFacts(tmItemId('Flamethrower'))).toEqual({
            move: 'Flamethrower',
            type: 'Fire',
            category: 'Special',
            power: 90,
        });
        expect(bagTmFacts(tmItemId('Toxic'))).toMatchObject({ move: 'Toxic', type: 'Poison', category: 'Status' });
    });

    it('is null for anything that is not a TM', () => {
        expect(bagTmFacts('oran_berry')).toBeNull();
        expect(bagTmFacts('no_such_item')).toBeNull();
    });
});

describe('bagRowAriaLabel', () => {
    it('keeps the host’s words and adds nothing for a plain item', () => {
        expect(bagRowAriaLabel('Oran Berry, 3', {}, t)).toBe('Oran Berry, 3');
    });

    it('says a TM’s type after the host’s words', () => {
        expect(bagRowAriaLabel('TM Flamethrower, 1', { tmType: 'Fire' }, t)).toBe('TM Flamethrower, 1, Fire');
    });

    it('says "usable in town" last, where the marker shows', () => {
        expect(bagRowAriaLabel('Grass Gummi, 2', { townUse: true }, t)).toBe('Grass Gummi, 2, story.bag.row.town_aria');
        expect(bagRowAriaLabel('TM Toxic, 1', { tmType: 'Poison', townUse: true }, t)).toBe(
            'TM Toxic, 1, Poison, story.bag.row.town_aria',
        );
    });

    it('keeps a stuck row’s words, which the host already put in', () => {
        expect(bagRowAriaLabel('Power Band, 1, Stuck', {}, t)).toBe('Power Band, 1, Stuck');
    });
});

describe('the TM learner line', () => {
    it('says the learnsets are still being read', () => {
        expect(tmLearnersSentence(undefined, t)).toBe('story.shop.tm-learners.checking');
    });

    it('names who can learn it, then who already knows it', () => {
        const line = tmLearnersSentence({ can: ['Pikachu', 'Eevee'], knows: ['Charmander'] }, t);
        expect(line).toBe(
            'story.shop.tm-learners.can(names=Pikachustory.shop.tm-learners.separatorEevee) ' +
                'story.shop.tm-learners.knows(names=Charmander)',
        );
    });

    it('says nobody can, or nobody else can when somebody knows it', () => {
        expect(tmLearnersSentence({ can: [], knows: [] }, t)).toBe('story.shop.tm-learners.none');
        expect(tmLearnersSentence({ can: [], knows: ['Charmander'] }, t)).toBe(
            'story.shop.tm-learners.none-other story.shop.tm-learners.knows(names=Charmander)',
        );
    });

    it('spells out the first few names and counts the rest', () => {
        const names = Array.from({ length: TM_LEARNERS_NAMED + 2 }, (_, i) => `Mon${i}`);
        expect(learnerNamesLine(names, (key, params) => (key.endsWith('separator') ? ', ' : t(key, params)))).toBe(
            'story.shop.tm-learners.and-more(names=Mon0, Mon1, Mon2, Mon3, Mon4;more=2)',
        );
    });
});
