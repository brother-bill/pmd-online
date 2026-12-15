import en from '../../../../public/i18n/en.json';
import es from '../../../../public/i18n/es.json';
import ja from '../../../../public/i18n/ja.json';
import { LOOKALIKE_LOG, Y_RAY_MAP_NOTICE } from './lookalike-log.config';

interface Tree { [key: string]: Tree | string }

function resolve(key: string, pack: Tree): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Tree | undefined)?.[part], pack);
}

function keysOf(node: unknown): string[] {
    if (typeof node === 'string') return [node];
    if (Array.isArray(node)) return node.flatMap(keysOf);
    return Object.values(node as Record<string, unknown>).flatMap(keysOf);
}

describe('the lookalike lines (doc 06 §3.12)', () => {
    const keys = [...keysOf(LOOKALIKE_LOG), Y_RAY_MAP_NOTICE];

    it.each([['en', en], ['es', es], ['ja', ja]] as const)('every line has a %s row', (_lang, pack) => {
        for (const key of keys) expect(typeof resolve(key, pack as unknown as Tree), key).toBe('string');
    });

    it('lists every row under dungeon.log.lookalike, so none is written without a name to read it by', () => {
        const rows = keysOf(en.dungeon.log.lookalike).length;
        expect(keys.filter(key => key.startsWith('dungeon.log.lookalike.'))).toHaveLength(rows);
    });

    it('sits the Y-Ray notice beside the Blinker one', () => {
        expect(Object.keys(en.story.dungeon.status)).toContain('blinker-map');
        expect(Y_RAY_MAP_NOTICE).toBe('story.dungeon.status.y-ray-map');
    });

    it('keeps item names out of the lines: an item is always a param', () => {
        for (const key of keys) {
            const line = resolve(key, en as unknown as Tree) as string;
            expect(line, key).not.toMatch(/Seed|Berry|Elixir|Pebble|Gravelyrock|Specs|Cap\b|Gummi/);
        }
    });
});
