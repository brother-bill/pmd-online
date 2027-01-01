import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ITEM_REGISTRY, LINK_BOX_ITEM_ID, SEALED_KEY_ITEM_ID } from '../../config/item-registry';
import { itemNameText } from './item-name';

/**
 * Spanish item names have a gender (la Baya Aranja, el Orbe Limpieza) and
 * the code never knows it, so a Spanish sentence that can name ANY item puts
 * no article before it: "Quitar: {{item}}", "Guardar 1 × {{item}}". A
 * sentence that only ever names one item keeps its article, and is listed in
 * `ONE_ITEM` below with that item.
 */

const ROOT = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';

interface Tree {
    [key: string]: Tree | string;
}

const ES = new Map<string, string>();
(function collect(node: Tree, path: string): void {
    for (const [key, child] of Object.entries(node)) {
        if (typeof child === 'string') ES.set(path + key, child);
        else collect(child, `${path}${key}.`);
    }
})(JSON.parse(readFileSync(join(ROOT, 'public/i18n/es.json'), 'utf8')) as Tree, '');

/** Every item whose effect is `kind`. */
const withEffect = (kind: string): string[] =>
    Object.values(ITEM_REGISTRY)
        .filter(item => item.effect.kind === kind)
        .map(item => item.id);

/** The Reviver Seed, and the Max one that stands in for it. */
const REVIVERS = withEffect('revive');
const KEY = [SEALED_KEY_ITEM_ID];
const LINK_BOX = [LINK_BOX_ITEM_ID];
const DREAM_JUICE = ['dream_juice'];
const MASKS = Object.values(ITEM_REGISTRY).filter(item => item.formeMask).map(item => item.id);

/** The lines that may carry an article, and the item each always names. */
const ONE_ITEM: Readonly<Record<string, readonly string[]>> = {
    'story.party.revive.hint': REVIVERS,
    'story.party.log.revive-unanswered': REVIVERS,
    'story.party.log.revive-unanswered-full': REVIVERS,
    'story.dungeon.allyRevive.body': REVIVERS,
    'dungeon.log.item.revive-passive': REVIVERS,
    'dungeon.log.item.revived': REVIVERS,
    'dungeon.log.party.peer-revive-sent': REVIVERS,
    'dungeon.log.party.revive-refunded': REVIVERS,
    'dungeon.log.party.revive-refund-full': REVIVERS,
    'story.dungeon.sealedStairs.body': KEY,
    'story.dungeon.sealedStairs.confirm': KEY,
    'story.dungeon.sealedStairs.cancel': KEY,
    'dungeon.log.item.sealed-key': KEY,
    'story.moves.link.cost': LINK_BOX,
    'story.moves.link.needs-box': LINK_BOX,
    'story.moves.link.no-box': LINK_BOX,
    'story.moves.link.aria.pick-needs-box': LINK_BOX,
    'story.moves.link.partner.aria.needs-box': LINK_BOX,
    'dungeon.log.item.link-box': LINK_BOX,
    'dungeon.log.move.link-box-spent': LINK_BOX,
    'dungeon.log.move.link-no-box': LINK_BOX,
    'story.rhythm.club.barPrompt': DREAM_JUICE,
    'story.rhythm.club.drinkPoured': DREAM_JUICE,
    'story.town_use.mask.fits': MASKS,
    'dungeon.log.combat.mask-on': MASKS,
};

/** The gender of each listed item's first word. A new word has to be added here. */
const GENDER: Readonly<Record<string, 'f' | 'm'>> = { Semilla: 'f', Llave: 'f', Caja: 'f', Zumo: 'm', Máscara: 'f' };

const FEMININE = ['la', 'una', 'esta', 'esa', 'las', 'ninguna', 'última'];
const MASCULINE = ['el', 'un', 'del', 'al', 'este', 'ese', 'los', 'ningún', 'último'];
const ARTICLE = `(?<![\\p{L}\\p{N}])(${[...FEMININE, ...MASCULINE].join('|')})`;

/** The params that carry an item, or a phrase that starts with one. */
const ITEM_PARAMS = 'item|items|prize|held|dropped|returned|result|guard|stone|good|goods';
/** The rows where an item arrives as `{{name}}`, which is a Pokémon nearly everywhere else. */
const NAME_IS_AN_ITEM =
    /^story\.(market\.(good\.item|vault\.withdraw\.item\.\w+)|tradeSummary\.line\.item|expeditions\.held-item)$/;

/** The articles right before an item in one line, a count between them included ("los {{count}} {{item}}"). */
function articles(key: string, line: string): string[] {
    const params = NAME_IS_AN_ITEM.test(key) ? `${ITEM_PARAMS}|name` : ITEM_PARAMS;
    const before = new RegExp(`${ARTICLE}\\s+(?:\\{\\{\\s*(?:count|qty|n)\\s*\\}\\}\\s*[×x]?\\s*)?[«“"]?\\{\\{\\s*(?:${params})\\s*\\}\\}`, 'giu');
    return [...line.matchAll(before)].map(match => match[1].toLowerCase());
}

describe('Spanish sentences around an item', () => {
    it('finds an article before an item, and only there', () => {
        expect(articles('k', 'Quitar el {{item}}')).toEqual(['el']);
        expect(articles('k', '¡La {{ item }} y Los {{count}} {{items}}!')).toEqual(['la', 'los']);
        expect(articles('k', 'Un {{name}} variocolor lleva {{item}}')).toEqual([]);
        expect(articles('story.market.vault.withdraw.item.oneAria', 'Sacar un {{name}}')).toEqual(['un']);
        expect(articles('k', 'Papel {{item}}, Raúl {{item}}')).toEqual([]);
    });

    it('puts no article before an item that can be any item', () => {
        const wrong = [...ES].filter(([key, line]) => !Object.hasOwn(ONE_ITEM, key) && articles(key, line).length > 0);
        expect(wrong.map(([key, line]) => `${key}: ${line}`)).toEqual([]);
    });

    it('gives a line that always names one item the article of that item', () => {
        const t = (key: string): string => ES.get(key) ?? key;
        const wrong = Object.entries(ONE_ITEM).flatMap(([key, ids]) => {
            const found = articles(key, ES.get(key) ?? '');
            if (found.length === 0) return [`${key}: no article, so it needs no entry`];
            return ids.flatMap(id => {
                const name = itemNameText(id, t);
                const gender = GENDER[name.split(' ')[0]];
                const right = gender === 'f' ? FEMININE : gender === 'm' ? MASCULINE : [];
                return found.filter(article => !right.includes(article)).map(article => `${key}: ${article} ${name}`);
            });
        });
        expect(REVIVERS).toContain('reviver_seed');
        expect(wrong).toEqual([]);
    });

    it('ends no "who hands it over" line in an article: story.grant.body puts the item right after it', () => {
        const from = [...ES].filter(([key]) => key.startsWith('story.grant.from.'));
        expect(from.length).toBeGreaterThan(0);
        expect(ES.get('story.grant.body')).toMatch(/^\{\{from\}\}:? \{\{item\}\}/);
        const endsInArticle = new RegExp(`${ARTICLE}\\s*$`, 'iu');
        expect(from.filter(([, line]) => endsInArticle.test(line))).toEqual([]);
    });
});
