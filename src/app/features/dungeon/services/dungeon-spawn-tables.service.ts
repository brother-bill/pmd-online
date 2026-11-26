import { Injectable, signal, type Signal } from '@angular/core';
import type { SpawnEntry } from '../../../shared/config/dungeon-registry';

/** Every registry dungeon's generated spawn table, keyed by dungeon id. */
export type DungeonSpawnTables = Readonly<Record<string, SpawnEntry[]>>;

/**
 * The generated spawn tables, loaded on demand (#4924: 181 KB minified, kept
 * off the boot closure that `scripts/boot-js.mjs` caps).
 *
 * `load()` is the ONE `import()` of `dungeon-spawn-tables.generated`, shared
 * by every caller: the floor build (`DungeonRunService.buildEnemyPool`) and
 * the Set Out dialog's Local wildlife section. A load that fails is not kept,
 * so the next call asks again. The chunk sits in the service worker's lazy
 * `scripts` group, so it is cached the first time it is fetched and works
 * offline after that.
 *
 * A class rather than a function so a spec can provide a stand-in. A spec
 * that starts the real load awaits it before the test ends (CLAUDE.md, "A
 * lazy `import()` a test starts must end inside that test").
 */
@Injectable({ providedIn: 'root' })
export class DungeonSpawnTablesService {
    private readonly _tables = signal<DungeonSpawnTables | null>(null);
    private pending: Promise<DungeonSpawnTables> | null = null;

    /** The tables once loaded, null until then (and after a failed load). */
    readonly tables: Signal<DungeonSpawnTables | null> = this._tables.asReadonly();

    load(): Promise<DungeonSpawnTables> {
        if (this.pending) return this.pending;
        const pending = this.importTables().then(
            tables => {
                this._tables.set(tables);
                return tables;
            },
            (error: unknown) => {
                // Not cached: the next call retries.
                if (this.pending === pending) this.pending = null;
                throw error;
            },
        );
        this.pending = pending;
        return pending;
    }

    /** The dynamic import itself; a spec overrides it to fail or to delay. */
    protected importTables(): Promise<DungeonSpawnTables> {
        return import('../config/dungeon-spawn-tables.generated').then(m => m.DUNGEON_SPAWN_TABLES);
    }
}
