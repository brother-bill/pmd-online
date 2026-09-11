import { Injectable, inject, signal } from '@angular/core';
import { DatabaseService } from '../database/database.service';

/**
 * Main-quest unlock chain (design doc 02): dungeon 1 starts unlocked,
 * clearing dungeon t unlocks t+1, cleared dungeons stay open forever.
 * Backed by the RxDB save layer; signals mirror the persisted doc.
 */
@Injectable({ providedIn: 'root' })
export class ProgressService {
    private readonly db = inject(DatabaseService);

    private readonly _highestUnlockedIndex = signal(1);
    private readonly _clearedIds = signal<ReadonlySet<string>>(new Set());

    readonly highestUnlockedIndex = this._highestUnlockedIndex.asReadonly();
    /**
     * Every dungeon this save has cleared. Read by the Wares counter's
     * swatch shelf (doc 22 §5.3) — "you can only decorate with a place you
     * remember" — so the set itself, not just the boolean, has to be public.
     */
    readonly clearedIds = this._clearedIds.asReadonly();

    private readonly loaded = this.load();

    private async load(): Promise<void> {
        const progress = await this.db.getProgress();
        this._highestUnlockedIndex.set(progress.highestUnlockedIndex);
        this._clearedIds.set(new Set(progress.clearedIds));
    }

    /** Await before trusting the signals on a fresh session. */
    whenLoaded(): Promise<void> {
        return this.loaded;
    }

    isUnlocked(index: number): boolean {
        return index <= this._highestUnlockedIndex();
    }

    isCleared(dungeonId: string): boolean {
        return this._clearedIds().has(dungeonId);
    }

    async markCleared(index: number, dungeonId: string): Promise<void> {
        const updated = await this.db.markDungeonCleared(index, dungeonId);
        this._highestUnlockedIndex.set(updated.highestUnlockedIndex);
        this._clearedIds.set(new Set(updated.clearedIds));
    }

    /** Debug reset (F3 menu): back to dungeon 1, nothing cleared. */
    async reset(): Promise<void> {
        const fresh = await this.db.resetProgress();
        this._highestUnlockedIndex.set(fresh.highestUnlockedIndex);
        this._clearedIds.set(new Set(fresh.clearedIds));
    }
}
