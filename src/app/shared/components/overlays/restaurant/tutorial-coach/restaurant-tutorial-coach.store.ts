import { Injectable, signal } from '@angular/core';

/** One step of Spinda's coach: its line and the player's own glyphs for it. */
export interface TutorialCoachCard {
    /** The step's id — the card re-announces only when it changes. */
    step: string;
    /** `story.restaurant.tutorial.coach.<step>`. */
    key: string;
    /** `{{interact}}` / `{{work}}`: the glyphs of the device the player last touched. */
    params: Record<string, string>;
}

/**
 * The seam between the tutorial shift's coach (`core/scenes/restaurant/
 * tutorial/`, which reads the machine) and its DOM card (R20). The scene's
 * layer shows a step and says what dismissing it means; the card calls
 * `dismiss()` on a tap, the layer on A / Enter — one path either way.
 */
@Injectable({ providedIn: 'root' })
export class RestaurantTutorialCoachStore {
    private readonly _card = signal<TutorialCoachCard | null>(null);
    readonly card = this._card.asReadonly();
    private onDismiss?: () => void;

    show(card: TutorialCoachCard, onDismiss: () => void): void {
        this.onDismiss = onDismiss;
        this._card.set(card);
    }

    /** The card is read: whoever showed it decides what comes next. */
    dismiss(): void {
        const onDismiss = this.onDismiss;
        if (onDismiss) onDismiss();
        else this._card.set(null);
    }

    /** The shift is over (or the step needs no card): nothing on screen. */
    clear(): void {
        this.onDismiss = undefined;
        this._card.set(null);
    }
}
