import { packText, switchablePack } from '../../../../testing/switchable-pack';
import { ITEM_REGISTRY } from '../../config/item-registry';
import { TRAP_DEFS, trapDisplayName } from '../../config/trap-table';
import { indefiniteItem, indefiniteTrap } from '../items/indefinite-item';
import { itemNameFromEnglish } from '../items/item-name';
import { entityRef, logLine, translateLine, type LogLine, type Translate } from './log-line';

/**
 * The engine writes, and the party link sends, an item's English name. It is
 * translated where the line is drawn, over the real packs here.
 */
const en: Translate = (key, params) => packText('en', key, params);
const es: Translate = (key, params) => packText('es', key, params);
const ja: Translate = (key, params) => packText('ja', key, params);

const PICKED_UP = logLine('dungeon.log.tile.item-picked-up', { item: indefiniteItem('oran_berry') });
const HEALED = logLine('dungeon.log.item.heal-hp', { name: 'Pichu', item: 'Oran Berry', amount: 40 });

describe("an item's name in a log line", () => {
    it.each<[string, LogLine, string, string]>([
        ['item-picked-up', PICKED_UP, 'You picked up an Oran Berry!', '¡Recogiste Baya Aranja!'],
        [
            'heal-hp',
            HEALED,
            'Pichu ate the Oran Berry! Restored 40 HP.',
            '¡Pichu se comió Baya Aranja! Recuperó 40 PS.',
        ],
    ])('%s reads as it always did in English, and in Spanish names the item in Spanish', (_key, line, english, spanish) => {
        expect(translateLine(line, en)).toBe(english);
        expect(translateLine(line, es)).toBe(spanish);
    });

    it('follows a language switch: the stored line never changes', () => {
        const pack = switchablePack('en');
        const stored = JSON.stringify(HEALED);
        expect(translateLine(HEALED, pack.instant)).toContain('Oran Berry');
        pack.language.set('es');
        expect(translateLine(HEALED, pack.instant)).toContain('Baya Aranja');
        pack.language.set('en');
        expect(translateLine(HEALED, pack.instant)).toContain('Oran Berry');
        expect(JSON.stringify(HEALED)).toBe(stored);
    });

    it('shows the English name in Japanese, which has no item names yet', () => {
        expect(translateLine(HEALED, ja)).toContain('Oran Berry');
    });

    it.each(['item', 'held', 'dropped', 'returned', 'result', 'stone', 'guard'])('is translated in the param `%s`', param => {
        const show: Translate = (key, params) => (key === 'line' ? String(params?.[param]) : es(key, params));
        expect(translateLine(logLine('line', { [param]: 'Oran Berry' }), show)).toBe('Baya Aranja');
    });

    it("is translated in Kecleon's list, each with its count", () => {
        const line = logLine('dungeon.log.shop.checkout', { items: 'Oran Berry ×2, Reviver Seed', amount: 900 });
        expect(translateLine(line, en)).toContain('Oran Berry ×2, Reviver Seed');
        expect(translateLine(line, es)).toContain(`Baya Aranja ×2, ${itemNameFromEnglish('Reviver Seed', es)}`);
    });

    it('is safe to list with commas: no item name holds one', () => {
        expect(Object.values(ITEM_REGISTRY).filter(item => item.name.includes(', '))).toEqual([]);
    });
});

describe('a name that only looks like an item', () => {
    it.each([
        ['a bare name', 'Apple'],
        ['an entity ref', entityRef('self', 'Apple')],
    ])('keeps a Pokémon nicknamed "Apple" as it is: %s', (_shape, name) => {
        expect(translateLine(logLine('dungeon.log.item.heal-hp', { name, item: 'Apple', amount: 5 }), es)).toBe(
            `¡Apple se comió ${itemNameFromEnglish('Apple', es)}! Recuperó 5 PS.`,
        );
        expect(itemNameFromEnglish('Apple', es)).not.toBe('Apple');
    });

    it('keeps every trap name, a Wonder Tile (an item too) among them', () => {
        for (const { type } of TRAP_DEFS) {
            const line = logLine('dungeon.log.trap.sprung', { trap: indefiniteTrap(type) });
            expect(translateLine(line, es)).toBe(es(line.key, { trap: trapDisplayName(type) }));
        }
        expect(itemNameFromEnglish('Wonder Tile', es)).not.toBe('Wonder Tile');
    });
});
