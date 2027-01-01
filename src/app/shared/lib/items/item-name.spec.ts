import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KITCHEN_INGREDIENTS, RECIPES, dishIngredients, ingredientName } from '../../config/cafe/recipes.config';
import { getFurniturePiece } from '../../config/furniture-registry';
import { ITEM_REGISTRY, isLookalike, lookalikeCounterpart, type ItemDef } from '../../config/item-registry';
import { GAME_LANGUAGES } from '../../config/language.config';
import type { Translate } from '../log-line/log-line';
import { ingredientNameText, itemNameFromEnglish, itemNameLang, itemNameLine, itemNameText } from './item-name';

const ROOT = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';

interface Tree {
    [key: string]: Tree | string;
}

const PACKS = Object.fromEntries(
    GAME_LANGUAGES.map(lang => [lang, JSON.parse(readFileSync(join(ROOT, `public/i18n/${lang}.json`), 'utf8')) as Tree]),
);

/** The row at `key` in one pack, with no fallback to another. */
function row(lang: string, key: string): string | undefined {
    let node: Tree | string | undefined = PACKS[lang];
    for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
    return typeof node === 'string' ? node : undefined;
}

/** ngx-translate's `instant` over the real pack: English for a missing row, then the key itself. */
const translator =
    (lang: string): Translate =>
    (key, params) =>
        (row(lang, key) ?? row('en', key) ?? key).replace(/\{\{(\w+)\}\}/g, (hole, name: string) =>
            String(params?.[name] ?? hole),
        );
const en = translator('en');
const es = translator('es');
const ja = translator('ja');
/** A spec's mocked `t`, or a pack from before the rows existed. */
const echo: Translate = key => key;

const ALL = Object.values(ITEM_REGISTRY);
const EXCLUSIVE = ALL.filter(item => item.category === 'exclusive');
const names = (items: readonly ItemDef[]) => items.map(item => item.name);

describe('item names', () => {
    it.each(['en', 'es'])('every item has its own row in %s', lang => {
        const missing = ALL.flatMap(({ id }) => {
            const line = itemNameLine(id);
            if (typeof line === 'string') return [`${id}: no line`];
            return row(lang, line.key) === undefined ? [`${id}: ${line.key}`] : [];
        });
        expect(ALL.length).toBeGreaterThan(1900);
        expect(missing).toEqual([]);
    });

    it.each([
        ['en', en],
        ['es', es],
    ] as const)('no %s name shows a raw key or an unfilled hole', (_lang, t) => {
        expect(ALL.map(({ id }) => itemNameText(id, t)).filter(name => /\{\{|item_names\.|^story\./.test(name))).toEqual([]);
    });

    it('reads the registry name in English for the item_names.id rows, the TMs and the swatches', () => {
        const items = ALL.filter(({ id }) => !getFurniturePiece(id));
        expect(items.map(({ id }) => itemNameText(id, en))).toEqual(names(items));
    });

    it('carries no item_names.id row that no item reads', () => {
        const read = new Set(ALL.map(({ id }) => itemNameLine(id)).map(line => (typeof line === 'string' ? '' : line.key)));
        for (const lang of ['en', 'es']) {
            const rows = Object.keys((PACKS[lang]['item_names'] as Tree)['id'] as Tree);
            expect(rows.filter(id => !read.has(`item_names.id.${id}`))).toEqual([]);
        }
    });

    /** The garden's Lucky Charm has another item's English name, and a Spanish name of its own. */
    const SHARED_ENGLISH = [ITEM_REGISTRY['lucky_charm'].name];

    it('gives one English name one Spanish name, and two English names two', () => {
        const spanish = new Map<string, Set<string>>();
        const english = new Map<string, Set<string>>();
        const add = (map: Map<string, Set<string>>, key: string, value: string) =>
            map.set(key, (map.get(key) ?? new Set()).add(value));
        for (const item of ALL.filter(({ id }) => !getFurniturePiece(id))) {
            add(spanish, item.name, itemNameText(item.id, es));
            add(english, itemNameText(item.id, es), item.name);
        }
        expect([...spanish].filter(([, set]) => set.size > 1).map(([name]) => name)).toEqual(SHARED_ENGLISH);
        expect([...english].filter(([, set]) => set.size > 1)).toEqual([]);
    });

    it("calls an item what the Colosseum calls it in Spanish", () => {
        const colosseum = new Map<string, string>();
        const collect = (node: Tree | string, path: string): void => {
            if (typeof node !== 'string') {
                for (const [key, child] of Object.entries(node)) collect(child, `${path}.${key}`);
            } else if (/\.name$|\.typeBoost\.items\.\w+$/.test(path) && !node.includes('{{')) {
                colosseum.set(node, row('es', path) ?? '');
            }
        };
        const root = (PACKS['en']['story'] as Tree)['colosseum'] as Tree;
        collect(root['piece'], 'story.colosseum.piece');
        collect(root['consumable'], 'story.colosseum.consumable');
        const shared = ALL.filter(item => item.category !== 'exclusive' && colosseum.has(item.name));
        expect(names(shared)).toEqual(expect.arrayContaining(['Reviver Seed', 'Slumber Orb', 'Zinc Band', 'Metal Coat']));
        expect(shared.map(({ id }) => itemNameText(id, es))).toEqual(shared.map(item => colosseum.get(item.name)));
    });

    it('keeps the words the Spanish pack already used for an item', () => {
        expect(['oran_berry', 'cleanse_orb', 'petrify_orb', 'blast_seed', 'luminous_ribbon', 'farsight_specs'].map(id => itemNameText(id, es)))
            .toEqual(['Baya Aranja', 'Orbe Limpieza', 'Orbe Petrificar', 'Semilla Explosiva', 'Lazo Luminoso', 'Gafas Lejanas']);
    });

    /** Edits between two names, so a pun has to stay within a few letters of its original. */
    function distance(a: string, b: string): number {
        let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
        for (let i = 1; i <= a.length; i++) {
            const next = [i];
            for (let j = 1; j <= b.length; j++) {
                next.push(Math.min(previous[j] + 1, next[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
            }
            previous = next;
        }
        return previous[b.length];
    }

    it('keeps every lookalike close to, and never the same as, the item it imitates', () => {
        const puns = ALL.filter(item => isLookalike(item)).flatMap(item => {
            const real = lookalikeCounterpart(item);
            return real ? [[itemNameText(item.id, es), itemNameText(real.id, es)] as const] : [];
        });
        expect(puns.length).toBe(12);
        const off = puns.filter(([pun, real]) => pun === real || distance(pun, real) > real.length / 3);
        expect(off).toEqual([]);
    });

    it('leaves the move of a TM in English', () => {
        expect(itemNameText('tm_ice_beam', en)).toBe('TM Ice Beam');
        expect(itemNameText('tm_ice_beam', es)).toBe('MT Ice Beam');
    });

    it('builds a wallpaper and a floor around the translated theme', () => {
        expect(itemNameText('swatch_wall_tinywoods', es)).toBe('Papel pintado: Bosque Diminuto');
        expect(itemNameText('swatch_floor_tidepool', es)).toBe('Suelo: Charca del Mar Tormentoso');
    });

    it("names furniture by the home editor's row", () => {
        expect(itemNameLine('plank_table')).toEqual({ key: 'story.home.furniture.plank_table' });
        expect(itemNameText('plank_table', es)).toBe('Mesa de tablones');
    });

    it("names the café's own ingredients", () => {
        const ids = Object.keys(KITCHEN_INGREDIENTS);
        expect(ids.map(id => itemNameText(id, en))).toEqual(ids.map(id => KITCHEN_INGREDIENTS[id].name));
        expect(ids.filter(id => row('es', `item_names.kitchen.${id}`) === undefined)).toEqual([]);
        expect(itemNameText('steak', es)).toBe('Filete');
    });
});

describe('ingredientNameText', () => {
    const used = [...new Set(RECIPES.flatMap(dish => dishIngredients(dish).map(step => step.item)))];

    it('names everything a dish is made of, in Spanish and unchanged in English', () => {
        expect(used.map(item => ingredientNameText(item, en))).toEqual(used.map(ingredientName));
        expect(used.filter(item => ingredientNameText(item, es) === ingredientName(item))).toEqual([]);
        expect(ingredientNameText('steak', es)).toBe('Filete');
        expect(ingredientNameText('apple_red', es)).toBe('Manzana');
    });

    it('falls back to English when the translator only echoes keys', () => {
        expect(used.map(item => ingredientNameText(item, echo))).toEqual(used.map(ingredientName));
    });
});

describe('exclusive item names in Spanish', () => {
    /**
     * What the last word of an English name is in Spanish, in lower case, for
     * every one that two or more exclusive items end in. The Spanish may run
     * it into the species ("Bulbagarra") or put it first ("Garra Elekid").
     */
    const SHAPES: Readonly<Record<string, string>> = {
        armlet: 'brazal', band: 'cinta', bangle: 'aro', beam: 'rayo', belt: 'cinto', blade: 'cuchilla',
        bow: 'lazo', brooch: 'broche', cap: 'gorro', cape: 'capa', card: 'papiro', charm: 'amuleto',
        claw: 'garra', collar: 'collar', crest: 'blasón', crown: 'corona', dew: 'rocío', dust: 'ceniza',
        fang: 'diente', foam: 'éter', gasp: 'soplo', gem: 'joya', globe: 'globo', guard: 'defensa',
        hair: 'pelo', hat: 'gorro', heart: 'corazón', helmet: 'casco', horn: 'cuerno', jewel: 'gema',
        mantle: 'manto', mask: 'bombín', mud: 'lodo', ore: 'pepita', pebble: 'guijarro', ring: 'anillo',
        robe: 'toga', rock: 'roca', ruff: 'chal', sash: 'banda', scarf: 'pañuelo', seal: 'cuño',
        shard: 'trozo', shield: 'escudo', silk: 'seda', song: 'corchea', sweat: 'esencia', tag: 'nota',
        tail: 'cola', tiara: 'tiara', tie: 'fular', tooth: 'diente', torc: 'alhaja', veil: 'velo',
        wing: 'ala',
    };
    const shapeOf = (item: ItemDef) => item.name.toLowerCase().split(/[ -]/).at(-1) ?? '';

    it('names every one in Spanish, and no two the same', () => {
        const spanish = EXCLUSIVE.map(({ id }) => row('es', `item_names.id.${id}`));
        expect(spanish).not.toContain(undefined);
        expect(new Set(spanish).size).toBe(EXCLUSIVE.length);
        expect(EXCLUSIVE.filter(item => itemNameText(item.id, es) === item.name)).toEqual([]);
    });

    it('translates one shape one way', () => {
        const count = new Map<string, number>();
        for (const item of EXCLUSIVE) count.set(shapeOf(item), (count.get(shapeOf(item)) ?? 0) + 1);
        const shared = [...count].filter(([, items]) => items > 1).map(([shape]) => shape);
        expect(shared.sort()).toEqual(Object.keys(SHAPES).sort());
        const off = EXCLUSIVE.filter(item => {
            const shape = SHAPES[shapeOf(item)];
            return shape !== undefined && !itemNameText(item.id, es).toLowerCase().includes(shape);
        });
        expect(off.map(({ id }) => `${id}: ${itemNameText(id, es)}`)).toEqual([]);
    });

    it('writes no name short, as the original game had to', () => {
        expect(EXCLUSIVE.map(({ id }) => itemNameText(id, es)).filter(name => name.includes('.'))).toEqual([]);
    });
});

describe('item names with no translation', () => {
    it('shows an unknown id as itself', () => {
        expect(itemNameText('no_such_item', es)).toBe('no_such_item');
    });

    it('falls back to the registry name when the translator only echoes keys', () => {
        expect(ALL.map(({ id }) => itemNameText(id, echo))).toEqual(names(ALL));
        expect(itemNameText('steak', echo)).toBe('Steak');
    });

    it('falls back whole when only the theme of a swatch is missing', () => {
        const noTheme: Translate = (key, params) => (key.startsWith('dungeon.name.') ? key : es(key, params));
        expect(itemNameText('swatch_wall_tinywoods', noTheme)).toBe('Tiny Woods Wallpaper');
    });

    it('reads the English names in Japanese', () => {
        expect(itemNameText('oran_berry', ja)).toBe('Oran Berry');
        expect(itemNameText('tm_ice_beam', ja)).toBe('TM Ice Beam');
    });
});

describe('itemNameFromEnglish', () => {
    it('translates an exact registry name', () => {
        const own = ALL.filter(({ id }) => id !== 'chansey_lucky_charm');
        expect(own.map(item => itemNameFromEnglish(item.name, es))).toEqual(own.map(({ id }) => itemNameText(id, es)));
    });

    it('leaves anything else as it was', () => {
        for (const text of ['oran berry', 'an Oran Berry', 'Oran Berries', 'Pikachu', '']) {
            expect(itemNameFromEnglish(text, es)).toBe(text);
        }
    });

    it("answers a name an exclusive item shares with the item that is not exclusive", () => {
        expect(ITEM_REGISTRY['chansey_lucky_charm'].name).toBe(ITEM_REGISTRY['lucky_charm'].name);
        expect(itemNameFromEnglish('Lucky Charm', es)).toBe('Amuleto de la Suerte');
    });
});

describe('itemNameLang', () => {
    it.each(['es', 'ja'])('marks a name in %s English exactly when that pack has no row for it', lang => {
        const wrong = [...ALL.map(({ id }) => id), 'steak', 'no_such_item'].filter(id => {
            const line = itemNameLine(id);
            const translated = typeof line !== 'string' && row(lang, line.key) !== undefined;
            return itemNameLang(id, lang) !== (translated ? null : 'en');
        });
        expect(wrong).toEqual([]);
    });

    it('needs no mark on an English page', () => {
        expect(ALL.filter(({ id }) => itemNameLang(id, 'en') !== null)).toEqual([]);
    });
});
