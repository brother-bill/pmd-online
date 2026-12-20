import { CATALOG_FILTER_ALL, filterCatalog } from './catalog-filter';
import type { ManifestEntry } from './item-manifest';

const entry = (over: Partial<ManifestEntry> & Pick<ManifestEntry, 'id' | 'kind'>): ManifestEntry => ({
    key: `${over.kind}:${over.id}`,
    name: over.id,
    group: 'misc',
    art: [],
    placeholder: 'none',
    sources: [],
    ownership: 'instance',
    availability: { kind: 'always' },
    ...over,
});

const apple = entry({ id: 'apple_red', kind: 'item', name: 'Apple', sources: [{ kind: 'shop', via: 'green Kecleon counter' }] });
const bed = entry({ id: 'bed', kind: 'furniture', name: 'Bed', sources: [{ kind: 'wares', via: "Wares counter's daily roll" }] });
const strip = entry({ id: 'swatch_wall_x', kind: 'swatch', placeholder: 'absent', sources: [{ kind: 'wares', via: 'Wares wallpaper shelf' }] });
const lost = entry({ id: 'lost', kind: 'item' });
const all = [apple, bed, strip, lost];

describe('filterCatalog', () => {
    it('keeps everything with no filter', () => {
        expect(filterCatalog(all, CATALOG_FILTER_ALL)).toEqual(all);
    });

    it('narrows by kind, by source kind, and to what nothing hands out', () => {
        expect(filterCatalog(all, { ...CATALOG_FILTER_ALL, kind: 'furniture' })).toEqual([bed]);
        expect(filterCatalog(all, { ...CATALOG_FILTER_ALL, source: 'wares' })).toEqual([bed, strip]);
        expect(filterCatalog(all, { ...CATALOG_FILTER_ALL, source: 'none' })).toEqual([lost]);
        expect(filterCatalog(all, { ...CATALOG_FILTER_ALL, source: 'missing-art' })).toEqual([strip]);
    });

    it('searches the name, the key and the words of every source, case-folded', () => {
        expect(filterCatalog(all, { ...CATALOG_FILTER_ALL, query: 'APPLE' })).toEqual([apple]);
        expect(filterCatalog(all, { ...CATALOG_FILTER_ALL, query: 'kecleon' })).toEqual([apple]);
        expect(filterCatalog(all, { ...CATALOG_FILTER_ALL, query: 'furniture:' })).toEqual([bed]);
        expect(filterCatalog(all, { ...CATALOG_FILTER_ALL, query: 'wares', kind: 'swatch' })).toEqual([strip]);
    });
});
