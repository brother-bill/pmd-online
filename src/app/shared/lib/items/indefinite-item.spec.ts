import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ITEM_REGISTRY } from '../../config/item-registry';
import { TrapType } from '../../../features/dungeon/config/trap-table';
import { logText } from '../../../../testing/log-text';
import { EN_PACK } from '../../../../testing/en-pack';
import { derivedArticle, indefinite, indefiniteItem, indefiniteTrap } from './indefinite-item';

/**
 * "You picked up a Apple!" (playtest 2026-10-17). The article belongs to the
 * item, so these pin the phrase each kind of name gets, the registry rows
 * whose spelling cannot be trusted, and the en log rows that must not put
 * an "a" of their own back round the phrase.
 */

describe('indefiniteItem', () => {
    it('renders the pickup line the playtest caught, both ways round', () => {
        expect(logText('dungeon.log.tile.item-picked-up', { item: indefiniteItem('apple_red') })).toBe(
            'You picked up an Apple!',
        );
        expect(logText('dungeon.log.tile.item-picked-up', { item: indefiniteItem('reviver_seed') })).toBe(
            'You picked up a Reviver Seed!',
        );
        expect(logText(indefiniteItem('oran_berry'))).toBe('an Oran Berry');
    });

    it("takes a row's declared article over the spelling", () => {
        expect(logText(indefiniteItem('twigs'))).toBe('some Twigs');
        expect(logText(indefiniteItem('xray_specs'))).toBe('some X-Ray Specs');
        expect(logText(indefiniteItem('floor_tiles'))).toBe('some Floor Tiles');
    });

    it('falls back to the id, with the derived article, for an unknown key', () => {
        expect(logText(indefiniteItem('mystery_thing'))).toBe('a mystery_thing');
    });

    it('names traps and tiles the same way', () => {
        expect(logText(indefiniteTrap(TrapType.Explosion))).toBe('an Explosion Trap');
        expect(logText(indefiniteTrap(TrapType.Warp))).toBe('a Warp Trap');
        expect(logText(indefiniteTrap(TrapType.WonderTile))).toBe('a Wonder Tile');
        expect(logText('dungeon.log.trap.sprung', { trap: indefiniteTrap(TrapType.Explosion) })).toBe(
            "Oh no! It's an Explosion Trap!",
        );
    });
});

describe('derivedArticle', () => {
    it.each([
        ['Apple', 'an'],
        ['Oran Berry', 'an'],
        ['Ice Gummi', 'an'],
        ['Upright Piano', 'an'],
        ['X-Ray', 'an'],
        ['HP Up', 'an'],
        ['Reviver Seed', 'a'],
        ['Heal Seed', 'a'],
        ['TM Dig', 'a'],
        ['PP-Zero Trap', 'a'],
        ['Hammer', 'a'],
    ] as const)('%s → %s', (name, article) => {
        expect(derivedArticle(name)).toBe(article);
    });
});

describe('the registry declares what the spelling cannot tell', () => {
    // A plural ("Twigs", "Toy Blocks") — the last word ends in a lone s — or
    // a name whose first letters are not its first SOUND ("a Unity Orb", "an
    // Hour Glass"). "Brass Compass" and "Wild Hibiscus" are singular, and
    // "Barrel of Sticks" declares its "a" to say so.
    const PLURAL = /[^su]s$/;
    const MISLEADING_START = /^(?:Uni|Use|Usu|Ura|Ure|Uro|Eu|One|Once|Hour|Honest|Honou?r|Heir)/;

    it('every such name has an article on its row', () => {
        const undeclared = Object.values(ITEM_REGISTRY)
            .filter(def => def.article === undefined)
            .filter(def => PLURAL.test(def.name.split(' ').pop() ?? '') || MISLEADING_START.test(def.name))
            .map(def => `${def.id}: ${def.name}`);
        expect(undeclared).toEqual([]);
    });
});

describe('the en log rows leave the article to the phrase', () => {
    // A row that still wrote "a {{item}}" would print "a an Apple" round the
    // nested phrase — or "a Apple" again round a bare name.
    function strings(node: unknown, path: string, out: [string, string][]): [string, string][] {
        if (typeof node === 'string') out.push([path, node]);
        else if (node && typeof node === 'object') {
            for (const [key, child] of Object.entries(node)) strings(child, `${path}.${key}`, out);
        }
        return out;
    }

    it('no dungeon.log row puts its own "a"/"an" before an item or trap', () => {
        const dungeon = (EN_PACK['dungeon'] ?? {}) as Record<string, unknown>;
        const offenders = strings(dungeon['log'], 'dungeon.log', [])
            .filter(([, text]) => /\ban? \{\{\s*(?:item|trap)\s*\}\}/i.test(text))
            .map(([path, text]) => `${path}: ${text}`);
        expect(offenders).toEqual([]);
    });

    it('es and ja carry the bare name: their sentences never had an article', () => {
        const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
        for (const lang of ['es', 'ja']) {
            const pack = JSON.parse(
                readFileSync(join(nodeProcess?.cwd() ?? '', `public/i18n/${lang}.json`), 'utf8'),
            ) as { dungeon: { log: { article: Record<string, string> } } };
            expect(pack.dungeon.log.article).toEqual({ a: '{{name}}', an: '{{name}}', some: '{{name}}' });
        }
    });

    it('a bare name renders through the same rows', () => {
        expect(logText(indefinite('Escape Orb'))).toBe('an Escape Orb');
        expect(logText(indefinite('Glass', 'some'))).toBe('some Glass');
    });
});
