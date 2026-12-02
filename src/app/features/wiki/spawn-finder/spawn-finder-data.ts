/**
 * The live spawn index: the generated tables, the fishing pools and the
 * name tables run through `buildSpawnIndex`, once per tables object. The
 * tables are handed in, never imported here: they load through
 * `DungeonSpawnTablesService` (#4924, 181 KB minified, kept off the boot
 * path; `dungeon-spawn-tables.service.spec.ts` holds every source file to
 * that). The wiki's finder reaches this module through
 * `WikiSpawnIndexService`'s `import()`; the static pages and specs pass the
 * tables they import themselves.
 */
import { FISHING_POOLS } from '../../fishing/config/fishing-pools.generated';
import { SPECIES_NAMES_ES, SPECIES_NAMES_JA } from '../lib/species-names.generated';
import { buildSpawnIndex, type SpawnIndex, type SpawnTables } from '../lib/spawn-index';

const built = new WeakMap<SpawnTables, SpawnIndex>();

export function liveSpawnIndex(tables: SpawnTables): SpawnIndex {
    let index = built.get(tables);
    if (!index) {
        index = buildSpawnIndex({
            tables,
            names: { es: SPECIES_NAMES_ES, ja: SPECIES_NAMES_JA },
            fishing: FISHING_POOLS,
        });
        built.set(tables, index);
    }
    return index;
}
