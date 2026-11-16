import { signal } from '@angular/core';

import { TOWN_FEATURES } from '../app/features/town/config/town-features';
import type { TownFeatureId } from '../app/features/town/config/town-features';

/**
 * `FeatureGateService`'s read surface over a settable table, for a spec whose
 * subject follows a Charter row (chat's widget, sends and emotes follow
 * `remembered().chat`) rather than how the row is evaluated —
 * `feature-gate.service.spec.ts` owns that.
 *
 * Every row starts forgotten, as a fresh save's do; `open` names the ones
 * that start remembered. `set` moves one mid-test, the way a refresh after
 * the induction would.
 */
export function fakeFeatureGates(open: readonly TownFeatureId[] = []) {
    const rows = signal<Readonly<Record<TownFeatureId, boolean>>>(
        Object.fromEntries(TOWN_FEATURES.map(f => [f.id, open.includes(f.id)])) as Record<
            TownFeatureId,
            boolean
        >,
    );
    return {
        remembered: rows.asReadonly(),
        refresh: async () => rows(),
        isRemembered: async (id: TownFeatureId) => rows()[id],
        set(id: TownFeatureId, remembered: boolean): void {
            rows.update(current => ({ ...current, [id]: remembered }));
        },
    };
}
