/**
 * How the hand edits in `dungeon-spawn-overrides.ts` land on the generator's
 * tables (doc 02 §5.1). Pure: `scripts/apply-spawn-overrides.ts` reads and
 * writes the files.
 */
import type { SpawnOverride } from '../../src/app/features/dungeon/config/dungeon-spawn-overrides.ts';
import type { SpawnEntry } from '../../src/app/shared/config/dungeon-registry.ts';

export type SpawnTables = Record<string, SpawnEntry[]>;

export interface AppliedOverrides {
    readonly tables: SpawnTables;
    /** One line per row that no longer fits its dungeon; that row changed nothing. */
    readonly errors: readonly string[];
}

/** The tables with every override applied in order. `base` is left alone. */
export function applySpawnOverrides(
    base: Readonly<Record<string, readonly SpawnEntry[]>>,
    overrides: readonly SpawnOverride[],
): AppliedOverrides {
    const tables: SpawnTables = {};
    for (const [id, table] of Object.entries(base)) tables[id] = table.map(entry => ({ ...entry }));
    const errors: string[] = [];
    for (const row of overrides) {
        const error = applyOne(tables, row);
        if (error) errors.push(`${row.dungeon}: ${row.kind} ${row.kind === 'swap' ? `${row.out} → ${row.in}` : row.species}: ${error}`);
    }
    return { tables, errors };
}

function applyOne(tables: SpawnTables, row: SpawnOverride): string | null {
    if (!Object.hasOwn(tables, row.dungeon)) return 'no such dungeon';
    const table = tables[row.dungeon];
    const rowsOf = (species: string): SpawnEntry[] => table.filter(entry => entry.species === species);
    const missing = (species: string): string => `${species} is not in this dungeon any more`;
    const present = (species: string): string => `${species} is already in this dungeon`;
    switch (row.kind) {
        case 'swap': {
            const leaving = rowsOf(row.out);
            if (leaving.length === 0) return missing(row.out);
            if (rowsOf(row.in).length > 0) return present(row.in);
            for (const entry of leaving) entry.species = row.in;
            return null;
        }
        case 'weight': {
            const rows = rowsOf(row.species);
            if (rows.length === 0) return missing(row.species);
            if (rows.length > 1) return `${row.species} has ${rows.length} rows here, so one weight cannot say which`;
            if (rows[0].weight !== row.from) return `the weight is ${rows[0].weight}, not ${row.from}`;
            rows[0].weight = row.to;
            return null;
        }
        case 'add': {
            if (rowsOf(row.species).length > 0) return present(row.species);
            table.push({ species: row.species, weight: row.weight, ...(row.floors ? { floors: row.floors } : {}) });
            return null;
        }
        case 'remove': {
            if (rowsOf(row.species).length === 0) return missing(row.species);
            tables[row.dungeon] = table.filter(entry => entry.species !== row.species);
            return null;
        }
    }
}
