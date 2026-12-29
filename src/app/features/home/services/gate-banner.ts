import { InjectionToken } from '@angular/core';
import type { VisitState } from './home-visit.store';

/** A banner to stand at a home's gate: its picture, the foot of its post at the bottom middle, and one key a picture. */
export interface GateBanner {
    readonly key: string;
    readonly picture: HTMLCanvasElement;
}

/**
 * The Guild's banner at the gate of its home of the week (doc 102 §4 idea 6).
 * The town knows the Guild and is above this feature, so it fills this in
 * (`provideGuildGateBanner`). By default no home has one.
 */
export interface GateBanners {
    /** What stands at the gate of the home being visited, or of the player's own (`visit` null); null for nothing. Reads signals. */
    at(visit: VisitState | null): GateBanner | null;
    /** Ask again whose week it is: on every arrival at a home. Never rejects. */
    load(): Promise<void>;
}

export const GATE_BANNERS = new InjectionToken<GateBanners>('GATE_BANNERS', {
    providedIn: 'root',
    factory: () => ({ at: () => null, load: () => Promise.resolve() }),
});
