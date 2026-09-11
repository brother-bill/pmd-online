import { Injectable, inject, signal } from '@angular/core';
import { SaveService } from '../save/save.service';
import { ProgressService } from '../progress/progress.service';
import { rankForRp } from '../../../shared/lib/dungeon/progression';
import type { GateSnapshot } from '../../../shared/lib/progression/gate';
import {
    TOWN_FEATURES,
    isFeatureRemembered,
} from '../../../shared/config/town-features';
import type { TownFeatureDef, TownFeatureId } from '../../../shared/config/town-features';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';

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

    /** Async remembered read (fresh evaluation; never writes). */
    async isRemembered(id: TownFeatureId): Promise<boolean> {
        return (await this.refresh())[id];
    }

    /** The Charter page's rows, in registry order. */
    async snapshot(): Promise<TownFeatureState[]> {
        const states = await this.refresh();
        return TOWN_FEATURES.map(def => ({ def, remembered: states[def.id] }));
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

    private async buildSnapshot(): Promise<GateSnapshot> {
        await this.progress.whenLoaded();
        const profile = await this.save.getProfile();

        // The story record stores beats/choices under a 'spine.' storage
        // prefix (StoryStateService); gates use the service-level ids.
        const stripSpine = (key: string) =>
            key.startsWith('spine.') ? key.slice('spine.'.length) : key;
        const beats = new Set(
            Object.entries(profile.story?.beats ?? {})
                .filter(([, done]) => done === true)
                .map(([key]) => stripSpine(key)),
        );
        const choices = Object.fromEntries(
            Object.entries(profile.story?.choices ?? {}).map(([key, option]) => [
                stripSpine(key),
                option,
            ]),
        );

        // Clear COUNTS aren't persisted yet (doc 21 M-E) — cleared = 1.
        const clearedCounts: Record<string, number> = {};
        for (const dungeon of DUNGEON_REGISTRY) {
            if (this.progress.isCleared(dungeon.id)) clearedCounts[dungeon.id] = 1;
        }

        return {
            beats,
            choices,
            clearedCounts,
            rankTier: rankForRp(profile.rankPoints).tier,
            // Not tracked yet — the revisit economy / regions tickets fill these
            tokens: {},
            keys: new Set(),
            regions: new Set(),
        };
    }
}
