import { Injectable, inject } from '@angular/core';
import { DungeonSpawnTablesService } from '../../dungeon/services/dungeon-spawn-tables.service';
import type { SpawnIndex } from '../lib/spawn-index';

/**
 * Loads the finder's data on demand: the spawn tables through
 * `DungeonSpawnTablesService` (the one `import()` of them, shared with the
 * floor build) and one `import()` of `spawn-finder-data.ts`, shared by every
 * finder on the page. A failed load
 * is not kept, so the next call asks again.
 *
 * A class so a spec can provide a stand-in. A spec that starts the real
 * load awaits it before the test ends (CLAUDE.md, "A lazy `import()` a test
 * starts must end inside that test").
 */
@Injectable({ providedIn: 'root' })
export class WikiSpawnIndexService {
    private readonly spawnTables = inject(DungeonSpawnTablesService);
    private pending: Promise<SpawnIndex> | null = null;

    load(): Promise<SpawnIndex> {
        if (this.pending) return this.pending;
        const pending = this.importIndex().catch((error: unknown) => {
            if (this.pending === pending) this.pending = null;
            throw error;
        });
        this.pending = pending;
        return pending;
    }

    /** The dynamic import itself; a spec overrides it to fail or to delay. */
    protected importIndex(): Promise<SpawnIndex> {
        return Promise.all([this.spawnTables.load(), import('./spawn-finder-data')])
            .then(([tables, data]) => data.liveSpawnIndex(tables));
    }
}
