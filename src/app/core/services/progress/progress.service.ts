import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatabaseService, type PmdProgress } from '../database/database.service';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';

/**
 * The save's unlock state (doc 21 §3): which dungeons are open, which
 * regions have been arrived at, and what has been cleared.
 *
 * This service is PERSISTENCE, not policy. It knows no gates: the web is
 * evaluated by `ProgressionService`, which hands the result here through
 * `applyUnlocks()`. Keeping the split means the gate evaluator stays pure
 * and this stays injectable into anything (a Phaser scene, the debug menu)
 * without dragging the profile and the story record along.
 *
 * Doc 21 §3.3's decision holds: `index` stays, stripped of meaning.
 * `highestUnlockedIndex` is still written, still synced, and still bounds
 * api-time's rescue sanity check (§3.4) — but it is now a *permissive upper
 * bound* (`max(index over unlockedIds)`) rather than a rule, because under a
 * web you can have dungeon 40 open without 20. It is monotone: nothing here
 * ever lowers it, so a v2 client and an old server keep agreeing.
 *
 * ## The signals follow the save, not the boot
 *
 * They are published from `DatabaseService.progressChanges()`, a live query
 * on the progress doc, so a write from ANY path lands here: a cloud restore
 * (`SaveService.importBlob`, silent or chosen at the conflict prompt), the
 * e2e `resetSave`, another tab. They used to be read once, when this root
 * service was built — which is usually before the boot's sync pass — so a
 * restore replaced the doc underneath a cached set and the session went on
 * believing the save it had replaced: Kecleon's Wares showed no swatches for
 * dungeons the owner had cleared (2026-09-23), and every gate reading
 * `isCleared` was as stale. The writers below still publish what they wrote
 * the moment it is written, so a caller that awaits one reads the result
 * without waiting on the stream; both describe the same doc, so they agree.
 */
@Injectable({ providedIn: 'root' })
export class ProgressService {
    private readonly db = inject(DatabaseService);

    private readonly _highestUnlockedIndex = signal(1);
    private readonly _clearedIds = signal<ReadonlySet<string>>(new Set());
    private readonly _unlockedIds = signal<ReadonlySet<string>>(new Set());
    private readonly _arrivedRegionIds = signal<ReadonlySet<string>>(new Set());

    readonly highestUnlockedIndex = this._highestUnlockedIndex.asReadonly();
    /**
     * Every dungeon this save has cleared. Read by the Wares counter's
     * swatch shelf (doc 22 §5.3) — "you can only decorate with a place you
     * remember" — so the set itself, not just the boolean, has to be public.
     */
    readonly clearedIds = this._clearedIds.asReadonly();
    /** Every dungeon this save may enter (doc 21 §3.5's `unlockedIds`). */
    readonly unlockedIds = this._unlockedIds.asReadonly();
    /** Every region arrived at (doc 21 §2.2). */
    readonly arrivedRegionIds = this._arrivedRegionIds.asReadonly();

    private loadFailed = false;
    /** The first read of the save's progress, or the one after it while that fails. */
    private loaded = this.load();

    constructor() {
        this.db
            .progressChanges()
            .pipe(takeUntilDestroyed())
            .subscribe(progress => {
                // Absent = mid-restore (wiped, not yet re-inserted) or a
                // wiped save: either way what a read would create, so
                // publish that without writing it (see `progressChanges`).
                this.publish(progress ?? freshProgress());
            });
    }

    private async load(): Promise<void> {
        try {
            this.publish(await this.db.getProgress());
        } catch (error) {
            this.loadFailed = true;
            throw error;
        }
    }

    /**
     * Every signal from one doc. The unlock backfill runs here rather than
     * once at boot because a restored save can be a pre-web one too.
     */
    private publish(progress: PmdProgress): void {
        this._highestUnlockedIndex.set(progress.highestUnlockedIndex);
        this._clearedIds.set(new Set(progress.clearedIds));
        this._arrivedRegionIds.set(new Set(progress.arrivedRegionIds ?? []));
        this._unlockedIds.set(
            progress.unlockedIds
                ? new Set(progress.unlockedIds)
                : backfillUnlockedIds(progress.highestUnlockedIndex, progress.clearedIds),
        );
    }

    /** Await before trusting the signals on a fresh session. A load that failed is made again here. */
    whenLoaded(): Promise<void> {
        if (this.loadFailed) {
            this.loadFailed = false;
            this.loaded = this.load();
        }
        return this.loaded;
    }

    /**
     * Doc 21 §3.3: the unlock question is asked by ID now, never by index.
     * The chain's `index <= highestUnlockedIndex` is gone — under a web that
     * comparison is meaningless.
     */
    isUnlocked(dungeonId: string): boolean {
        return this._unlockedIds().has(dungeonId);
    }

    isRegionArrived(regionId: string): boolean {
        return this._arrivedRegionIds().has(regionId);
    }

    isCleared(dungeonId: string): boolean {
        return this._clearedIds().has(dungeonId);
    }

    async markCleared(index: number, dungeonId: string): Promise<void> {
        this.publish(await this.db.markDungeonCleared(index, dungeonId));
    }

    /**
     * Fold a freshly evaluated web into the save. UNION only — an id that
     * was open stays open forever (doc 21 §3.5's no-relocking rule), which
     * is also what makes this safe to call on every dialog open: it cannot
     * take anything away, so a stale or partial snapshot can only be late,
     * never wrong.
     *
     * Returns true when something actually changed, so callers can skip a
     * write on the overwhelmingly common no-op.
     */
    async applyUnlocks(
        dungeonIds: Iterable<string>,
        regionIds: Iterable<string>,
    ): Promise<boolean> {
        await this.whenLoaded();
        const unlocked = new Set(this._unlockedIds());
        const regions = new Set(this._arrivedRegionIds());
        const before = unlocked.size + regions.size;
        for (const id of dungeonIds) unlocked.add(id);
        for (const id of regionIds) regions.add(id);
        if (unlocked.size + regions.size === before) return false;

        const updated = await this.db.saveUnlocks({
            unlockedIds: [...unlocked],
            arrivedRegionIds: [...regions],
            highestUnlockedIndex: highestIndexOf(unlocked, this._highestUnlockedIndex()),
        });
        this.publish(updated);
        return true;
    }

    /**
     * Debug reset (F3 menu): back to dungeon 1, nothing cleared. The reset
     * doc carries no `unlockedIds`, so `publish` takes the same backfill path
     * a pre-web save takes (see `resetProgress`) and a reset leaves the first
     * door open rather than every door shut.
     */
    async reset(): Promise<void> {
        this.publish(await this.db.resetProgress());
    }
}

/** What `DatabaseService.getProgress()` creates for a save with no doc. */
function freshProgress(): PmdProgress {
    return { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: '' };
}

/**
 * Doc 21 §3.5's lazy backfill, run on first read of a pre-web save:
 *
 *   unlockedIds ??= { d.id | d.index <= highestUnlockedIndex } ∪ clearedIds
 *
 * The union with `clearedIds` is not redundant: the chain wrote
 * `highestUnlockedIndex = max(current, index + 1)`, so a save restored from
 * a server that predates some clear could carry an id whose index the bound
 * no longer covers. Doc 21 §3.5 is explicit that an old save's open doors
 * stay open, and "never less" is the whole rule — so both sources count.
 *
 * Exported for `progress-migration.spec.ts`, which runs it against a fixture
 * of real-shaped saves.
 */
export function backfillUnlockedIds(
    highestUnlockedIndex: number,
    clearedIds: readonly string[],
): Set<string> {
    const ids = new Set(clearedIds);
    for (const def of DUNGEON_REGISTRY) {
        if (def.index <= highestUnlockedIndex) ids.add(def.id);
    }
    return ids;
}

/**
 * `max(index over unlockedIds)` (doc 21 §3.4), floored at whatever the save
 * already carried so the bound only ever rises. An id with no registry entry
 * (a renamed dungeon, a save from a newer build) contributes nothing rather
 * than throwing.
 */
function highestIndexOf(unlockedIds: ReadonlySet<string>, floor: number): number {
    let highest = floor;
    for (const def of DUNGEON_REGISTRY) {
        if (unlockedIds.has(def.id) && def.index > highest) highest = def.index;
    }
    return highest;
}
