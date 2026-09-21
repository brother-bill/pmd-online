import { Injectable, computed, inject, signal } from '@angular/core';
import { SaveService } from '../save/save.service';
import { ProgressService } from '../progress/progress.service';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import type { GateSnapshot } from '../../../shared/lib/progression/gate';
import { emptyGateSnapshot } from '../../../shared/lib/progression/gate';
import { emptyUnlockState, evaluateUnlocks, lockReason } from '../../../shared/lib/progression/unlock';
import type { LockReason, UnlockState } from '../../../shared/lib/progression/unlock';
import { REGIONS, getThread, placementFor } from '../../../shared/config/regions.config';
import { buildGateSnapshot } from './gate-snapshot';

/**
 * The progression web (doc 21), evaluated (milestone M-B/M-D).
 *
 * A thin orchestration layer over three pure things — `buildGateSnapshot`,
 * `evaluateUnlocks` and `ProgressService`'s persistence — and it is thin on
 * purpose: everything that decides anything is a pure function over a
 * snapshot of RxDB, so doc 21 §6's OFF-1 holds structurally. This service
 * injects exactly two other services, neither of which is an HTTP client,
 * and `offline-gates.spec.ts` fails if that ever stops being true.
 *
 * REFRESH ON READ. Beats, clears and rank all move from places that do not
 * know this service exists (a boss floor, a mission payout, a story scene),
 * so rather than wiring a notification from every one of them, every
 * consumer awaits `refresh()` before it reads. That is cheap (one profile
 * read and a walk over 104 pure predicates) and it cannot be stale, which a
 * push would be the moment someone forgot to push.
 *
 * Nothing here ever locks anything: `ProgressService.applyUnlocks` unions,
 * so the result of a refresh can only ever add doors (doc 21 §3.5).
 */
@Injectable({ providedIn: 'root' })
export class ProgressionService {
    private readonly save = inject(SaveService);
    private readonly progress = inject(ProgressService);

    private readonly _state = signal<UnlockState>(emptyUnlockState());
    /** Last evaluated web. Empty until the first `refresh()` resolves. */
    readonly state = this._state.asReadonly();

    /** The snapshot the last evaluation ran against — what `why()` explains. */
    private snapshot: GateSnapshot = emptyGateSnapshot();

    /** Collapses concurrent refreshes into one evaluation. */
    private inFlight: Promise<UnlockState> | null = null;

    /**
     * Regions in declaration order with their arrival state — what the
     * dungeon select groups by.
     */
    readonly regions = computed(() =>
        REGIONS.map(def => ({ def, open: this._state().regions.has(def.id) })),
    );

    /** Re-evaluate the whole web against the save, and persist what opened. */
    refresh(): Promise<UnlockState> {
        this.inFlight ??= this.evaluate().finally(() => (this.inFlight = null));
        return this.inFlight;
    }

    isUnlocked(dungeonId: string): boolean {
        return this._state().dungeons.has(dungeonId);
    }

    isRegionOpen(regionId: string): boolean {
        return this._state().regions.has(regionId);
    }

    isThreadOpen(threadId: string): boolean {
        return this._state().threads.has(threadId);
    }

    /**
     * Why a dungeon is shut, or null if it is open. Structured, not a
     * sentence — the dialog turns it into an i18n string.
     */
    whyDungeonLocked(dungeonId: string): LockReason | null {
        const placement = placementFor(dungeonId);
        if (!placement) return null;
        return this.why(placement.gate);
    }

    whyRegionLocked(regionId: string): LockReason | null {
        const def = REGIONS.find(r => r.id === regionId);
        return def ? this.why(def.travel) : null;
    }

    whyThreadLocked(threadId: string): LockReason | null {
        const def = getThread(threadId);
        return def ? this.why(def.gate) : null;
    }

    /**
     * Record a dungeon clear and re-open whatever that unlocked, in one
     * awaitable step. The two halves used to be one line
     * (`ProgressService.markCleared`) and the second half is new — a clear
     * is the single most common reason a gate flips, so it is the one place
     * worth pushing rather than waiting for the next read.
     */
    async recordClear(def: Pick<DungeonDef, 'index' | 'id'>): Promise<void> {
        await this.progress.markCleared(def.index, def.id);
        await this.refresh();
    }

    /**
     * Explain a gate against the snapshot of the LAST evaluation. The
     * alternative — re-reading the profile per row — would put 104 awaits
     * behind one list render for an answer that cannot have changed since
     * the refresh that produced the rows.
     */
    private why(gate: Parameters<typeof lockReason>[0]): LockReason | null {
        return lockReason(gate, { ...this.snapshot, regions: this._state().regions });
    }

    private async evaluate(): Promise<UnlockState> {
        await this.progress.whenLoaded();
        const profile = await this.save.getProfile();
        this.snapshot = buildGateSnapshot({
            profile,
            clearedIds: this.progress.clearedIds(),
            arrivedRegionIds: this.progress.arrivedRegionIds(),
        });
        const state = evaluateUnlocks(this.snapshot, {
            // Doc 21 §3.5: what was open stays open. The save's own sets are
            // the seed, so a v1 save that the web would not have opened yet
            // keeps every door it had.
            regions: this.progress.arrivedRegionIds(),
            dungeons: this.progress.unlockedIds(),
        });
        await this.progress.applyUnlocks(state.dungeons, state.regions);
        this._state.set(state);
        return state;
    }
}
