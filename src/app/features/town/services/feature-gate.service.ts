import { Injectable, inject, signal } from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import type { GateSnapshot } from '../../../shared/lib/progression-gate/gate';
import { buildGateSnapshot } from '../../story/services/gate-snapshot';
import {
    TOWN_FEATURES,
    isFeatureListed,
    isFeatureRemembered,
} from '../../../shared/config/town/town-features';
import type { TownFeatureDef, TownFeatureId } from '../../../shared/config/town/town-features';

/** One Charter-page row: the feature def plus its evaluated state. */
export interface TownFeatureState {
    def: TownFeatureDef;
    remembered: boolean;
}

/**
 * Evaluates the town-feature registry (doc 19) against the local save —
 * a thin snapshot-builder over the pure gate evaluator. Every read is
 * local RxDB (doc 21 §6 OFF-1: no gate touches the network).
 *
 * Remembering is one-way, and the BEAT is what makes it so: `square.<id>`
 * is written by the feature's own unlock scene, and from then on it keeps
 * the place lit even if the gate would go false (rank redesigns, anchor
 * moves) — a place the player has already seen lit never re-grays
 * (doc 21 §3.5's no-relocking rule).
 *
 * THIS SERVICE NEVER WRITES. It used to stamp the beat itself the first
 * time a gate evaluated true, which silently disarmed the three unlock
 * cutscenes that read the same key as their "already played" guard; for
 * `square.plot` that was an unrecoverable dead-end, because the scene it
 * ate is also the only writer of `home.tier` (audit 2026-09-11 §F1/§F2).
 * Reading only loses nothing, because every gate input the registry uses
 * is monotonic: `markBeat` only ever sets true, `markCleared` only ever
 * adds, `awardRp` clamps its amount to >= 0, and `all` over monotone
 * predicates is monotone. A gate that has passed cannot later fail, so
 * there was never anything to grandfather. (The `?debug` menu's story and
 * progress resets do move state backwards — that is their whole job, and
 * a reset that re-grays the town is the honest outcome.)
 */
@Injectable({ providedIn: 'root' })
export class FeatureGateService {
    private readonly save = inject(SaveService);
    private readonly progress = inject(ProgressService);

    private readonly _remembered = signal<Readonly<Record<TownFeatureId, boolean>>>(
        Object.fromEntries(TOWN_FEATURES.map(f => [f.id, false])) as Record<
            TownFeatureId,
            boolean
        >,
    );
    /** Last evaluated states — refresh() keeps it current; false until then. */
    readonly remembered = this._remembered.asReadonly();

    /** Collapses concurrent refreshes into one snapshot build. */
    private inFlight: Promise<Readonly<Record<TownFeatureId, boolean>>> | null = null;

    /** Re-evaluate every feature against the save. A read: nothing is written. */
    refresh(): Promise<Readonly<Record<TownFeatureId, boolean>>> {
        this.inFlight ??= this.evaluate().finally(() => (this.inFlight = null));
        return this.inFlight;
    }

    /**
     * THE door read: every gated station, and every signpost naming one,
     * asks this — the same evaluation the Charter page renders — so a door
     * and its Charter row cannot disagree (audit 2026-09-11 §F3/§F4).
     *
     * Fresh evaluation, never writes, and total: a save that cannot be read
     * is a shut door, never a crash and never an open one.
     */
    async isRemembered(id: TownFeatureId): Promise<boolean> {
        try {
            return (await this.refresh())[id];
        } catch {
            return false;
        }
    }

    /** The Charter page's rows, in registry order: the ones this save lists (`visible`). */
    async snapshot(): Promise<TownFeatureState[]> {
        const states = await this.refresh();
        const snapshot = TOWN_FEATURES.some(def => def.visible) ? await this.buildSnapshot() : null;
        return TOWN_FEATURES.filter(def => !snapshot || isFeatureListed(def, snapshot)).map(def => ({
            def,
            remembered: states[def.id],
        }));
    }

    private async evaluate(): Promise<Readonly<Record<TownFeatureId, boolean>>> {
        const snapshot = await this.buildSnapshot();
        const states = {} as Record<TownFeatureId, boolean>;
        for (const def of TOWN_FEATURES) {
            states[def.id] = isFeatureRemembered(def, snapshot);
        }
        this._remembered.set(states);
        return states;
    }

    /**
     * One snapshot builder for every consumer of the gate grammar
     * (`progression/gate-snapshot.ts`). It used to be inlined here; the
     * dungeon web needs the identical mapping — beats without the `spine.`
     * prefix, clears as counts, rank as a tier — and two copies of it would
     * be two answers to "does `act1.guild-induction` hold".
     */
    private async buildSnapshot(): Promise<GateSnapshot> {
        await this.progress.whenLoaded();
        const profile = await this.save.getProfile();
        return buildGateSnapshot({
            profile,
            clearedIds: this.progress.clearedIds(),
            arrivedRegionIds: this.progress.arrivedRegionIds(),
        });
    }
}
