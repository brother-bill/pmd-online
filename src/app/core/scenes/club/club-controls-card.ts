/**
 * The Stadium's controls card: what it says, and when it is on screen.
 *
 * Owner 2026-10-21: "the dance stadium dialog controls takes up a lot of the
 * screen/dance floor. Can't see everyone. maybe have it be dismissable/fade
 * away after a bit (zoom) for Z, no need to be so wordy. no need for
 * instructions on how to move, if they made it to the stadium, they already
 * know how. and no need for walk to doorway to leave either."
 *
 * So the card says only what is particular to this room (dance at the star,
 * hold Z to zoom), sits in the top-left corner over the empty ceiling rather
 * than across the floor, and goes away on its own. Nothing it says is only on
 * screen for a few seconds (WCAG 2.2.1 / 1.3.3 spirit): once it has gone, a
 * small `[?] Controls` chip stays in the same corner, and `?` on a keyboard,
 * Ⓨ on a pad or a tap/click on the chip brings the card back.
 *
 * Kept free of Phaser so a spec can drive the clock; the scene asks
 * `alpha(now)` every frame and draws the card or the chip from the answer.
 */
import { LibGamepadButton } from '@singularity/ngx-ui';

/** One line of the card: an i18n label and the key/button that does it. */
export interface ControlsCardLine {
    key: string;
    keys: readonly string[];
    buttons: readonly number[];
    /**
     * What to print on a touch screen: the touch deck's own button label, or
     * nothing when the line is its own tap target (the chip).
     */
    touch?: string;
}

/** The key that brings the card back (and hides it again). */
export const CONTROLS_CARD_HELP_KEY = '?';
/** The pad's half: Ⓨ is the one face button this room leaves free. */
export const CONTROLS_CARD_HELP_BUTTON = LibGamepadButton.Y;

/**
 * What the card lists. No walking line and no "walk to the doorway": anybody
 * standing in here already walked in. The zoom line is left out under the
 * reduced-motion opt-out, because the zoom itself is off there and a hint for
 * a key that does nothing is worse than no hint (WCAG 3.2.4).
 */
export function controlsCardLines(reducedMotion: boolean): ControlsCardLine[] {
    const lines: ControlsCardLine[] = [
        { key: 'story.rhythm.club.controls.dance', keys: ['E'], buttons: [LibGamepadButton.X], touch: 'X' },
    ];
    if (!reducedMotion) {
        // The touch deck's L and R pills send the triggers, which is the pad's zoom.
        lines.push({
            key: 'story.rhythm.club.controls.zoom',
            keys: ['Z'],
            buttons: [LibGamepadButton.RT],
            touch: 'L/R',
        });
    }
    return lines;
}

/** The chip left behind once the card has gone. */
export const CONTROLS_CARD_CHIP: ControlsCardLine = {
    key: 'story.rhythm.club.controls.help',
    keys: [CONTROLS_CARD_HELP_KEY],
    buttons: [CONTROLS_CARD_HELP_BUTTON],
};

export interface ControlsCardTiming {
    /** How long the card stays fully up after it is shown, ms. */
    holdMs: number;
    /** How long it then takes to fade out, ms. 0 hides it at once (reduced motion). */
    fadeMs: number;
}

/**
 * The card's clock. Shown on entry, held for `holdMs`, faded over `fadeMs`,
 * then gone until `toggle` asks for it again. `dismiss` takes it down at
 * once, from any state.
 */
export class ControlsCardClock {
    private open = false;
    private hideAt = 0;

    constructor(private readonly timing: ControlsCardTiming) {}

    /** Up, fully, from `now`. */
    show(now: number): void {
        this.open = true;
        this.hideAt = now + Math.max(0, this.timing.holdMs);
    }

    /** Gone, now. */
    dismiss(): void {
        this.open = false;
    }

    /**
     * The help key. While the card is fully up it puts it away; while it is
     * fading or gone it brings it back, so a press during the fade is read as
     * "wait, I was reading that" rather than as a second goodbye.
     */
    toggle(now: number): void {
        if (this.open && now < this.hideAt) this.dismiss();
        else this.show(now);
    }

    /** 1 while held, falling to 0 over the fade, 0 once gone. */
    alpha(now: number): number {
        if (!this.open) return 0;
        if (now < this.hideAt) return 1;
        const fade = Math.max(0, this.timing.fadeMs);
        const t = fade > 0 ? (now - this.hideAt) / fade : 1;
        if (t >= 1) {
            this.open = false;
            return 0;
        }
        return 1 - t;
    }

    /** Whether any of the card is on screen at `now`. */
    visible(now: number): boolean {
        return this.alpha(now) > 0;
    }
}
