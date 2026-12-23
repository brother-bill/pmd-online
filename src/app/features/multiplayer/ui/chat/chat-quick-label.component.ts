import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * The words on the chat's Quick Chat button, which fold away when the row is
 * short and leave its icon. Its own component so that the widget's stylesheet
 * stays under the 12 kB anyComponentStyle budget (angular.json), as
 * `ChatHelpComponent` is. The widget sets `resting` on it while its panel is
 * shut.
 */
@Component({
    selector: 'app-chat-quick-label',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: '<ng-content />',
    styles: [
        `
            /*
             * Quick Chat folds to its icon before the field gives up any of
             * its 120px (polish pass 2026-11-22). The row is the container
             * (chat-row, the widget's .input-row), and each width below is
             * what the row needs to show the label: 120px of field, the
             * label (6.5em in English and Spanish, 9em in Japanese, measured
             * at the row's own em), the keyboard and send icons, and the
             * help icon while composing, with the gaps between. Under it the
             * words leave the screen and stay the button's name (and its
             * tooltip). On a 1920 desktop the row is twice what it needs, so
             * nothing folds.
             *
             * Emitted eight times (four queries here, four for touch), so it
             * holds only what does work: 'white-space: nowrap' is inherited
             * from the widget's .quick-btn, and an absolutely positioned
             * label is no longer a flex item, so the button's gap has
             * nothing to space.
             */
            @mixin folded {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
            }
            @container chat-row (width < calc(120px + 12em)) {
                :host(.resting) {
                    @include folded;
                }
            }
            @container chat-row (width < calc(120px + 15em)) {
                :host(:not(.resting)) {
                    @include folded;
                }
            }
            @container chat-row (width < calc(120px + 14.5em)) {
                :host(.resting:lang(ja)) {
                    @include folded;
                }
            }
            @container chat-row (width < calc(120px + 17.5em)) {
                :host(:not(.resting):lang(ja)) {
                    @include folded;
                }
            }

            /* The same parts with a finger's 44px icons, whatever the font:
               the icons in real px. */
            @media (hover: none) and (pointer: coarse) {
                @container chat-row (width < calc(208px + 8em)) {
                    :host(.resting) {
                        @include folded;
                    }
                }
                @container chat-row (width < calc(252px + 8.5em)) {
                    :host(:not(.resting)) {
                        @include folded;
                    }
                }
                @container chat-row (width < calc(208px + 10.5em)) {
                    :host(.resting:lang(ja)) {
                        @include folded;
                    }
                }
                @container chat-row (width < calc(252px + 11em)) {
                    :host(:not(.resting):lang(ja)) {
                        @include folded;
                    }
                }
            }
        `,
    ],
})
export class ChatQuickLabelComponent {}
