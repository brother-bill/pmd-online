import { Injectable, computed, inject, signal } from '@angular/core';
import { DEV_TOOLS } from '../../../../core/services/dev-state/dev-tools';
import { PictureLogService } from '../../../../core/services/touch-device/picture-log.service';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';

/** The query that asks for it, beside `?dev`: `?dev&sideways-moves=b`. */
export const SIDEWAYS_TRIAL_PARAM = 'sideways-moves';

export function sidewaysTrialAsked(search: string): boolean {
    return new URLSearchParams(search).get(SIDEWAYS_TRIAL_PARAM) === 'b';
}

/**
 * The layout on trial for a phone on its side (owner 2027-01-01: the move bar
 * stays): one-line move cards at the very foot, and !, the log's button and
 * START at the top edge, beside the party panel.
 *
 * Only behind the Dev tools' gate, so never a player's, and only on a floor of
 * a phone on its side with the touch buttons up. The query is the one the page
 * loaded with.
 */
@Injectable({ providedIn: 'root' })
export class SidewaysTrialService {
    private readonly devTools = inject(DEV_TOOLS);
    private readonly log = inject(PictureLogService);
    private readonly deck = inject(TouchDeckService);
    private readonly asked = sidewaysTrialAsked(typeof window === 'undefined' ? '' : window.location.search);

    readonly on = computed(() => this.asked && this.devTools.canUseDevTools() && this.log.onSide() && this.deck.corners());
    /** Where the three buttons start, CSS px (0 while it is off): the touch deck measures itself again when they move. */
    readonly buttonsAt = signal(0);
}
