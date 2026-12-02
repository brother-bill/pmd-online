/**
 * The live spawn index: the generated tables, the fishing pools and the
 * name tables run through `buildSpawnIndex`, once per process. The wiki's
 * finder reaches this module through `WikiSpawnIndexService`'s `import()`,
 * so the spawn tables (#4924: 181 KB minified) stay out of the wiki's own
 * chunk; the static section page imports it directly.
 */
import { DUNGEON_SPAWN_TABLES } from '../../dungeon/config/dungeon-spawn-tables.generated';
import { FISHING_POOLS } from '../../fishing/config/fishing-pools.generated';
import { SPECIES_NAMES_ES, SPECIES_NAMES_JA } from '../lib/species-names.generated';
import { buildSpawnIndex, type SpawnIndex } from '../lib/spawn-index';

let cached: SpawnIndex | null = null;

export function liveSpawnIndex(): SpawnIndex {
    cached ??= buildSpawnIndex({
        tables: DUNGEON_SPAWN_TABLES,
        names: { es: SPECIES_NAMES_ES, ja: SPECIES_NAMES_JA },
        fishing: FISHING_POOLS,
    });
    return cached;
}
