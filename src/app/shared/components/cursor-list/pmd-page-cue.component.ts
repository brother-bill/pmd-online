import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../config/input-bindings.config';

/** What a pager prints either side of itself, and the sentence AT hears instead. */
export interface PageCue {
    prev: string;
    next: string;
    /** "Press LT for the previous page and RT for the next page." */
    hint: string;
}

/**
 * Which buttons turn the page, following the device — `LT`/`RT` on a pad,
 * `PgUp`/`PgDn` on a keyboard, null on touch (the deck's L/R pills are not
 * labelled as triggers, and the ▲/▼ chevrons are a tap away). The labels come
 * from `InputBindingsService` through `InputDeviceService.binding`, never from
 * a letter in a template, so a remap re-labels every pager.
 *
 * The pager counterpart of `PmdTabStripComponent`'s LB/RB cue: owner
 * playtest 2026-09-27 found LT/RT already paged the Guild Register and did
 * not know it, because nothing on screen said so. Call in an injection
 * context.
 */
export function injectPageCue(): Signal<PageCue | null> {
    const device = inject(InputDeviceService);
    const trans = inject(TranslationService);
    return computed(() => {
        const prev = device.binding(INPUT_ACTIONS.DIALOG_PAGE_PREV);
        const next = device.binding(INPUT_ACTIONS.DIALOG_PAGE_NEXT);
        if (!prev || !next) return null;
        const hint = trans.instant('list_nav.hint', { prev, next }) as string;
        return { prev, next, hint };
    });
}

/**
 * One side of the cue: a key cap beside a pager's ▲ or ▼. Decoration only
 * (`aria-hidden`) — the pager puts `PageCue.hint` in its `sr-only`
 * description, where it is one announced sentence rather than two floating
 * glyphs. Renders nothing on touch.
 */
@Component({
    selector: 'app-pmd-page-cue',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (label(); as text) {
        <!-- aria-hidden on the span, not the host: a display: contents
             element can drop out of the accessibility tree and take its
             ARIA with it, leaving the children exposed. -->
        <span class="cue" aria-hidden="true">{{ text }}</span>
        }
    `,
    styles: [
        `
            :host {
                display: contents;
            }

            /* The tab strip's cue, to the pixel, so LB/RB above a list and
               LT/RT below it read as one family. */
            .cue {
                display: flex;
                align-items: center;
                flex: 0 0 auto;
                padding: 0 4px;
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                background: rgba(255, 255, 255, 0.08);
                font-size: calc(10px * var(--ui-font-scale, 1));
                /* Its own box, as the strip's: PgUp and LT must be the same
                   height or the rail reflows when the device changes. */
                line-height: 1.2;
                white-space: nowrap;
                opacity: 0.85;
            }
        `,
    ],
})
export class PmdPageCueComponent {
    readonly side = input.required<'prev' | 'next'>();
    private readonly cue = injectPageCue();
    protected readonly label = computed(() => this.cue()?.[this.side()] ?? '');
}
