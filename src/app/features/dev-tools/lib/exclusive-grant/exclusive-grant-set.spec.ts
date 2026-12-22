import { describe, expect, it } from 'vitest';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { EXCLUSIVE_ROW_KINDS } from '../../../../shared/config/exclusive-items/exclusive-item-defs';
import { exclusiveGrantSet } from './exclusive-grant-set';

describe('exclusiveGrantSet: the Dev tools grant of exclusive items (doc 88 EX-1g)', () => {
    const ids = exclusiveGrantSet(ITEM_REGISTRY);
    const effectKind = (id: string) => ITEM_REGISTRY[id]?.exclusive?.effect.kind;

    it('names only registry rows that are exclusive items, each once', () => {
        expect(ids.length).toBeGreaterThan(0);
        for (const id of ids) {
            expect(ITEM_REGISTRY[id]?.category, id).toBe('exclusive');
            expect(ITEM_REGISTRY[id]?.exclusive, id).toBeDefined();
        }
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('holds an item of every effect kind with rows', () => {
        const kinds = new Set(ids.map(effectKind));
        for (const kind of EXCLUSIVE_ROW_KINDS) expect(kinds.has(kind), kind).toBe(true);
    });

    it('holds the Grass family and Scizor\'s line, as far as their rows exist', () => {
        const wanted = [
            'grass_silk', 'grass_dust', 'grass_gem', 'soothe_globe',
            'scyther_fang', 'scyther_card', 'ambush_rock', 'strike_ruff',
            'scizor_wing', 'scizor_card', 'steel_charm', 'red_armlet',
        ];
        for (const id of wanted) expect(ids.includes(id), id).toBe(id in ITEM_REGISTRY);
        // Today's rows: only Strike Ruff (EX-6c) has none.
        expect(ids).toEqual(expect.arrayContaining(['grass_silk', 'grass_dust', 'grass_gem', 'soothe_globe', 'scizor_wing', 'red_armlet']));
    });

    it('is small: the EX-1 kinds plus one family and one line, not the catalogue', () => {
        expect(ids.length).toBeLessThanOrEqual(EXCLUSIVE_ROW_KINDS.size + 12);
    });

    it('never names a row the registry lacks', () => {
        const withoutGrassSilk = Object.fromEntries(Object.entries(ITEM_REGISTRY).filter(([id]) => id !== 'grass_silk'));
        const set = exclusiveGrantSet(withoutGrassSilk);
        expect(set).not.toContain('grass_silk');
        expect(set).toContain('grass_dust');
    });
});
