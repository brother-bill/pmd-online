import { pmdGenerations } from '../pokemon-data';
import type { RosterFilters } from './roster-query';

/**
 * Resolve the roster's SPECIES-NAME filters (free text and type) into an
 * allow-list of species names.
 *
 * Both questions are about the species, not about the roster row, so the dex
 * answers them without a database scan — which is what lets the roster query
 * stay one `.find().sort().skip().limit()` with correct paging. Filtering
 * after the page was cut would leave short pages and a lying page count.
 *
 * Returns null when neither filter is set ("no species narrowing"). An empty
 * array is a real answer — nothing matches — and callers must compile it as
 * such rather than treat it as "no filter".
 */

/** type name (lowercased) → species names of that type. Built once. */
let byType: Map<string, string[]> | null = null;
let allNames: string[] | null = null;

function index(): { byType: Map<string, string[]>; allNames: string[] } {
    if (!byType || !allNames) {
        const map = new Map<string, string[]>();
        const names: string[] = [];
        for (const species of pmdGenerations.get(9).species) {
            names.push(species.name);
            for (const type of species.types) {
                const key = type.toLowerCase();
                const bucket = map.get(key);
                if (bucket) bucket.push(species.name);
                else map.set(key, [species.name]);
            }
        }
        byType = map;
        allNames = names;
    }
    return { byType, allNames };
}

export function speciesOfType(type: string): string[] {
    if (!type) return [];
    return index().byType.get(type.toLowerCase()) ?? [];
}

/**
 * The type filter as `matchesRosterFilters` and `applyRosterQuery` take it:
 * the species of that type, or null when no type is set.
 */
export function typeMembersFor(filters: RosterFilters): ReadonlySet<string> | null {
    return filters.type ? new Set(speciesOfType(filters.type)) : null;
}

/** The type names that actually have species, for the filter's picker. */
export function filterableTypes(): string[] {
    return [...index().byType.keys()]
        .map(key => key.charAt(0).toUpperCase() + key.slice(1))
        .sort((a, b) => a.localeCompare(b));
}

export function resolveSpeciesFilter(filters: RosterFilters): string[] | null {
    const text = filters.species.trim().toLowerCase();
    if (!text && !filters.type) return null;
    const pool = filters.type ? speciesOfType(filters.type) : index().allNames;
    return text ? pool.filter(name => name.toLowerCase().includes(text)) : [...pool];
}
