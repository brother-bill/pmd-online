import { readFileSync } from 'node:fs';
import { PIECE_TOOLBAR_ITEMS, PIECE_TOOLBAR_NAME_KEYS, PIECE_TOOLBAR_ORDER } from './piece-toolbar.config';
import type { PieceToolbarItemId } from './piece-toolbar.config';

type Pack = Record<string, unknown>;
const packs = Object.fromEntries(['en', 'es', 'ja'].map(lang =>
    [lang, JSON.parse(readFileSync(`public/i18n/${lang}.json`, 'utf8')) as Pack]));

function lookup(pack: Pack, key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) =>
        node && typeof node === 'object' ? (node as Pack)[part] : undefined, pack);
}

describe('piece toolbar config (#4474)', () => {
    const ids = Object.keys(PIECE_TOOLBAR_ITEMS) as PieceToolbarItemId[];

    it('every verb has its own Editor icon, named after the verb', () => {
        const icons = ids.map(id => PIECE_TOOLBAR_ITEMS[id].iconKey);
        expect(new Set(icons).size).toBe(icons.length);
        for (const icon of icons) expect(icon).toMatch(/^icon\/Editor_[A-Z][A-Za-z]*(_[A-Z][a-z]+)*\.None\.png$/);
        expect(PIECE_TOOLBAR_ITEMS['place-another'].iconKey).toBe('icon/Editor_Place_Another.None.png');
        expect(PIECE_TOOLBAR_ITEMS['put-back'].iconKey).toBe('icon/Editor_Put_Back.None.png');
    });

    it('every label and bar name is a string in all three packs', () => {
        const keys = [...ids.map(id => PIECE_TOOLBAR_ITEMS[id].labelKey), ...Object.values(PIECE_TOOLBAR_NAME_KEYS)];
        for (const [lang, pack] of Object.entries(packs)) {
            for (const key of keys) expect(typeof lookup(pack, key), `${lang} ${key}`).toBe('string');
        }
        for (const key of Object.values(PIECE_TOOLBAR_NAME_KEYS)) {
            for (const pack of Object.values(packs)) expect(lookup(pack, key)).toContain('{{item}}');
        }
    });

    it('the two bars offer each verb at most once, and every verb is on one of them', () => {
        for (const order of Object.values(PIECE_TOOLBAR_ORDER)) expect(new Set(order).size).toBe(order.length);
        expect(new Set(Object.values(PIECE_TOOLBAR_ORDER).flat())).toEqual(new Set(ids));
    });
});
