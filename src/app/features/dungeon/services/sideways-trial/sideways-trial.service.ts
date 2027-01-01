import { Injectable, computed, inject } from '@angular/core';
import { DEV_TOOLS } from '../../../../core/services/dev-state/dev-tools';
import { PictureLogService } from '../../../../core/services/touch-device/picture-log.service';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';

/**
 * Three layouts on trial for the moves on a phone on its side:
 * - `a`: the cards at the very foot, with !, the log's button and START at the
 *   top edge, left of HP and Belly;
 * - `b`: the same with one-line cards, half as tall;
 * - `c`: no cards (L opens the wheel): a move low on PP is named, and a queued
 *   one has its ring by the party panel, as it has today.
 */
export const SIDEWAYS_TRIALS = ['a', 'b', 'c'] as const;
export type SidewaysTrial = (typeof SIDEWAYS_TRIALS)[number];

/** The query that asks for one, beside `?dev`: `?dev&sideways-moves=a`. */
export const SIDEWAYS_TRIAL_PARAM = 'sideways-moves';

export function sidewaysTrialAsked(search: string): SidewaysTrial | null {
    const asked = new URLSearchParams(search).get(SIDEWAYS_TRIAL_PARAM);
    return SIDEWAYS_TRIALS.find(trial => trial === asked) ?? null;
}

/**
 * The layout on trial now, or null for what ships. Only behind the Dev tools'
 * gate, so never a player's, and only on a floor of a phone on its side with
 * the touch buttons up. The query is the one the page loaded with.
 */
@Injectable({ providedIn: 'root' })
export class SidewaysTrialService {
    private readonly devTools = inject(DEV_TOOLS);
    private readonly log = inject(PictureLogService);
    private readonly deck = inject(TouchDeckService);
    private readonly asked = sidewaysTrialAsked(typeof window === 'undefined' ? '' : window.location.search);

    readonly layout = computed(() =>
        this.asked && this.devTools.canUseDevTools() && this.log.onSide() && this.deck.corners() ? this.asked : null,
    );
}
