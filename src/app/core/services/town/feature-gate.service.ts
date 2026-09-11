import { Injectable, inject, signal } from '@angular/core';
import { SaveService } from '../save/save.service';
import { StoryStateService } from '../story/story-state.service';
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
 * Remembering is one-way: the first time a feature's `unlock` (or
 * `slowPath`) evaluates true, its `square.<id>` beat is marked, and from
 * then on the BEAT is what keeps it remembered — the gate can go false
 * (rank redesigns, anchor moves) without ever re-graying a place the
 * player has already seen lit (doc 21 §3.5's no-relocking rule).
 */
@Injectable({ providedIn: 'root' })
export class FeatureGateService {
    private readonly save = inject(SaveService);
    private readonly storyState = inject(StoryStateService);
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

    /** Re-evaluate every feature; marks newly-satisfied beats permanent. */
    refresh(): Promise<Readonly<Record<TownFeatureId, boolean>>> {
        this.inFlight ??= this.evaluate().finally(() => (this.inFlight = null));
        return this.inFlight;
    }

    /** Async remembered read (fresh evaluation, beat-marking included). */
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
            const remembered = isFeatureRemembered(def, snapshot);
            // First time the gate opens: write the beat so it stays open
            if (remembered && !snapshot.beats.has(def.beat)) {
                await this.storyState.markBeat(def.beat);
            }
            states[def.id] = remembered;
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
