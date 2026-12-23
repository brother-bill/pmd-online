import type { ManifestKind } from '../../../../shared/config/catalog/releases';
import type { ManifestEntry, ManifestSourceKind } from './item-manifest';

/**
 * The F3 asset map's Catalog filter (doc 43 §2.7): which manifest entries a
 * row of controls leaves on screen. Pure, so the panel only holds the
 * choices.
 */
export interface CatalogFilter {
    /** Matched, case-folded, against the key, the name, the group and every source's words. */
    readonly query: string;
    /** One registry's entries, or `all`. */
    readonly kind: ManifestKind | 'all';
    /**
     * Entries with a source of this kind, `none` for entries nothing hands
     * out (the doc 43 §1.3 question), `missing-art` for a placeholder, or `all`.
     */
    readonly source: ManifestSourceKind | 'none' | 'missing-art' | 'all';
}

export const CATALOG_FILTER_ALL: CatalogFilter = Object.freeze({ query: '', kind: 'all', source: 'all' });

/** The kinds the kind control lists, in the manifest's own order. */
export const CATALOG_KINDS: readonly ManifestKind[] = ['item', 'furniture', 'swatch', 'accessory', 'emote'];

/** The source kinds the source control lists. */
export const CATALOG_SOURCES: readonly ManifestSourceKind[] = [
    'wares',
    'shop',
    'stall',
    'loot',
    'prize',
    'fishing',
    'board',
    'craft',
    'reward',
    'starter',
    'derived',
    'authored',
];

function haystack(entry: ManifestEntry): string {
    return [entry.key, entry.name, entry.group, ...entry.sources.map(source => `${source.kind} ${source.via}`)]
        .join('\n')
        .toLowerCase();
}

export function filterCatalog(entries: readonly ManifestEntry[], filter: CatalogFilter): ManifestEntry[] {
    const needle = filter.query.trim().toLowerCase();
    return entries.filter(entry => {
        if (filter.kind !== 'all' && entry.kind !== filter.kind) return false;
        if (filter.source === 'none' && (entry.sources.length > 0 || entry.retiredIn !== undefined)) return false;
        if (filter.source === 'missing-art' && entry.placeholder === 'none') return false;
        if (
            filter.source !== 'all' &&
            filter.source !== 'none' &&
            filter.source !== 'missing-art' &&
            !entry.sources.some(source => source.kind === filter.source)
        ) {
            return false;
        }
        return needle === '' || haystack(entry).includes(needle);
    });
}
