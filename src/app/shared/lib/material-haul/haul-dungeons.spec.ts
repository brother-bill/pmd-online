import { BALANCE } from '../../config/balance.config';
import { DUNGEON_REGISTRY } from '../../config/dungeon-registry';
import { materialSources } from '../craft-resolver/craft-catalog';
import { dungeonsGiving, haulPlaces } from './haul-dungeons';
import { haulFor } from './material-haul';

const MATERIALS = [...new Set(Object.values(BALANCE.crafting.haul.table).flatMap(bands => Object.values(bands).flat()))];

describe('haul dungeons', () => {
    it('names a dungeon for a material exactly when its own clears pay it: every pair, against haulFor', () => {
        const named = new Map(DUNGEON_REGISTRY.map(dungeon => [dungeon.id, new Set<string>()]));
        for (const material of MATERIALS) for (const dungeon of dungeonsGiving(material)) named.get(dungeon.id)!.add(material);
        for (const dungeon of DUNGEON_REGISTRY) {
            const paid = new Set<string>();
            const want = named.get(dungeon.id)!;
            // Seeds are fixed, so this never flakes; the rarest material shows up well before the last.
            for (let seed = 1; seed <= 3000 && paid.size < want.size; seed++) {
                for (const { itemId } of haulFor(dungeon.themeTags, dungeon.floors, seed, dungeon.id, new Set()).materials) paid.add(itemId);
            }
            // And a few hundred more that must add nothing.
            for (let seed = 5000; seed < 5200; seed++) {
                for (const { itemId } of haulFor(dungeon.themeTags, dungeon.floors, seed, dungeon.id, new Set()).materials) paid.add(itemId);
            }
            expect([...paid].sort(), dungeon.id).toEqual([...want].sort());
        }
    });

    it('has a dungeon for every material whose sources say a clear pays it, and none for the rest', () => {
        for (const material of MATERIALS) {
            expect(materialSources(material).some(source => source.kind === 'haul'), material).toBe(true);
            expect(dungeonsGiving(material).length, material).toBeGreaterThan(0);
        }
        expect(dungeonsGiving('leather')).toEqual([]);
        expect(dungeonsGiving('no_such_item')).toEqual([]);
    });

    it('lists the nearest to the start first', () => {
        for (const material of MATERIALS) {
            const order = dungeonsGiving(material).map(dungeon => dungeon.index);
            expect(order, material).toEqual([...order].sort((a, b) => a - b));
        }
        expect(dungeonsGiving('wood')[0].id).toBe('tiny-woods');
    });

    it('hands over only the unlocked ones, and counts the others', () => {
        const all = dungeonsGiving('wood');
        expect(haulPlaces('wood', new Set())).toEqual({ open: [], locked: all.length });
        // Unlocked out of order, and one that gives no wood.
        const places = haulPlaces('wood', new Set([all[2].id, all[0].id, 'mt-thunder']));
        expect(places.open.map(dungeon => dungeon.id)).toEqual([all[0].id, all[2].id]);
        expect(places.locked).toBe(all.length - 2);
    });
});
