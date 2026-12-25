import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { RestaurantTutorialCoachStore } from './restaurant-tutorial-coach.store';

/**
 * Spinda's coach card (R20): the tutorial shift's ONE current step, docked
 * at the bottom of the screen above the chef chips — the room's bottom wall
 * row, never the counters — so it cannot cover a station the step is about.
 *
 * Mounted by R7's HUD, in design space like the rest of it (raw 1920×1080
 * px, fonts × `--ui-font-scale`). The HUD is `pointer-events: none` whole;
 * the card opts back in, because a tap on it is one of the three ways to
 * put it away (A and Enter are read by the scene's tutorial layer, with the
 * rest of the kitchen's input). It closes on its own when the step is done.
 *
 * `role="status"`: a new step is announced once, politely, and the text is
 * the whole instruction — the glyph params are the player's own buttons.
 */
@Component({
    selector: 'app-restaurant-tutorial-coach',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="coach-live" role="status">
            @if (store.card(); as card) {
                <div class="coach" (pointerdown)="dismiss($event)">
                    <p class="line">{{ t(card.key, card.params) }}</p>
                    <span class="hint">{{ dismissHint() }}</span>
                </div>
            }
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
            }
            .coach {
                pointer-events: auto;
                display: grid;
                gap: 2px;
                max-width: 1100px;
                padding: 6px 16px;
                background: var(--pmd-panel-bg);
                color: var(--pmd-panel-text);
                border: 2px solid var(--pmd-gold, #f8d030);
                border-radius: 4px;
                text-align: center;
                cursor: pointer;
                animation: coach-in 200ms ease-out;
            }
            @keyframes coach-in {
                from {
                    opacity: 0;
                    transform: translateY(12px);
                }
                to {
                    opacity: 1;
                    transform: none;
                }
            }
            @media (prefers-reduced-motion: reduce) {
                .coach {
                    animation: none;
                }
            }
            .line {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: #fff;
            }
            .hint {
                font-size: max(12px, calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                color: #dfe4f2;
            }
        `,
    ],
})
export class RestaurantTutorialCoachComponent {
    protected readonly store = inject(RestaurantTutorialCoachStore);
    private readonly trans = inject(TranslationService);
    private readonly inputDevice = inject(InputDeviceService);

    /**
     * How to put the card away, on the device the player last USED
     * (`InputDeviceService`): Enter or a click, Ⓐ, or a tap. One line per
     * device rather than all three at once, so a keyboard player is not
     * shown a pad button because a controller is plugged in.
     */
    protected dismissHint(): string {
        return this.inputDevice.choose(
            this.t('story.restaurant.tutorial.coach.hintKeys'),
            this.t('story.restaurant.tutorial.coach.hintPad'),
            this.t('story.restaurant.tutorial.coach.hintTouch'),
        );
    }

    protected dismiss(event: PointerEvent): void {
        // The tap is the card's: it must not also reach the touch deck or the canvas.
        event.preventDefault();
        event.stopPropagation();
        this.store.dismiss();
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
