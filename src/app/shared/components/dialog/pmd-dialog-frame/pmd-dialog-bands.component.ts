import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * Two parts of the dialog frame's own rules: the footer's page rail and buttons
 * on one row (`.foot-shared`), and the bands a filled phone screen draws past
 * its safe area.
 *
 * It draws nothing: it is these rules, on the frame's own classes, in a
 * component of their own so that the frame's stylesheet stays under the 12 kB
 * anyComponentStyle budget (angular.json), as `ChatNarrowComponent`'s are. No
 * encapsulation, since the elements are the frame's and its dialogs'.
 * `.foot-shared` is written three times for the weight the rules had in the
 * frame, over its own `.frame-foot`.
 */
@Component({
    selector: 'app-pmd-dialog-bands',
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    template: '',
    styles: [
        `
            app-pmd-dialog-bands {
                display: none;
            }

            /* The page rail and the dialog's own buttons on one row (see
               "The pager in the footer"). The rail takes nearly all the room
               there is over, so it is centered in it; alone on a row, either
               takes the whole of it. */
            .foot-shared.foot-shared.foot-shared .frame-foot {
                flex-flow: row wrap;
                align-items: center;
                gap: var(--ui-space-2, 4px) var(--ui-space-4, 8px);
                --pmd-rail-gap: 0px;
                --pmd-rail-counter: auto;
                --pmd-rail-counter-min: 5em;
            }

            .foot-shared.foot-shared.foot-shared .frame-foot > * {
                flex: 1 1 auto;
                min-width: 0;
            }

            .foot-shared.foot-shared.foot-shared .frame-foot > app-pmd-cursor-rail {
                flex-grow: 1000;
            }

            .foot-shared.foot-shared.foot-shared .frame-foot > :is(p, :has(app-pmd-cursor-rail)),
            .foot-shared.foot-shared.foot-shared .frame-foot [data-pmd-foot-line] {
                flex-basis: 100%;
            }

            /* A live region stays in the DOM with nothing in it: no gap for it then. */
            .foot-shared.foot-shared.foot-shared .frame-foot :is(p, [data-pmd-foot-line]):empty {
                margin-top: calc(-1 * var(--ui-space-2, 4px));
            }

            /* What holds such a line gives up its box, so the line and the
               buttons beside it are each the footer's own. */
            .foot-shared.foot-shared.foot-shared .frame-foot > :has(> [data-pmd-foot-line]) {
                display: contents;
            }

            .foot-shared.foot-shared.foot-shared .frame-foot > * > [data-pmd-foot-line] {
                order: 1;
            }

            /* The title row's band, on past the safe area to the screen's
               top and both sides: further than any phone's inset, and what
               is off the screen is not drawn. */
            app-pmd-dialog-frame.pmd-frame-fill:not(.size-place, .size-panel)::before {
                content: '';
                position: absolute;
                top: -100px;
                left: -100px;
                right: -100px;
                height: calc(var(--pmd-frame-pin-h) + 100px);
                box-sizing: border-box;
                background: var(--pmd-dialog-frame-pin-bg, rgb(36, 50, 92));
                border-bottom: var(--pmd-frame-edge) solid rgba(168, 192, 255, 0.28);
            }

            /* ...and the footer's, to the bottom and both sides: as tall as
               what shows of the footer (trackPinned), which is all of it but
               where it scrolls with the content. */
            app-pmd-dialog-frame.pmd-frame-fill.foot-band:not(.size-place, .size-panel)::after {
                content: '';
                position: absolute;
                z-index: -1;
                bottom: -100px;
                left: -100px;
                right: -100px;
                height: calc(var(--pmd-frame-foot-seen, 0px) + 100px);
                box-sizing: border-box;
                background: var(--pmd-dialog-frame-pin-bg, rgb(36, 50, 92));
                border-top: var(--pmd-frame-edge) solid rgba(168, 192, 255, 0.28);
            }
        `,
    ],
})
export class PmdDialogBandsComponent {}
