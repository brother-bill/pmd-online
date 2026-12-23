import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { InputDeviceService, type PadTranslate } from '../../../core/services/input/input-device.service';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../config/input-bindings.config';
import { LibGameGlyphComponent } from '@singularity/ngx-ui';
import { provideInputGlyphDevice } from '../../../core/services/input/input-glyph-device';

/** What a pager prints either side of itself, and the sentence AT hears instead. */
export interface PageCue {
    prev: string;
    next: string;
    /** "Press Left trigger for the previous page and Right trigger for the next page.": the buttons' spoken names. */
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
    const say: PadTranslate = (key, params) => {
        const value = trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    };
    return computed(() => {
        const prev = device.binding(INPUT_ACTIONS.DIALOG_PAGE_PREV);
        const next = device.binding(INPUT_ACTIONS.DIALOG_PAGE_NEXT);
        if (!prev || !next) return null;
        const hint = trans.instant('list_nav.hint', {
            prev: device.spokenBinding(INPUT_ACTIONS.DIALOG_PAGE_PREV, say),
            next: device.spokenBinding(INPUT_ACTIONS.DIALOG_PAGE_NEXT, say),
        }) as string;
        return { prev, next, hint };
    });
}

/**
 * One side of the cue: the shared input glyph (ngx-ui's `lib-game-glyph`, a key cap
 * on keys, the pad's own trigger pill on a pad) beside a pager's ▲ or ▼ —
 * the tab strip's Q/E cue drawn the same way, so the pager reads as an input
 * and not as a stray box (owner review, 2026-11-04). Decoration only
 * (`aria-hidden`, the glyph's own) — the pager puts `PageCue.hint` in its
 * `sr-only` description, where it is one announced sentence rather than two
 * floating glyphs. Renders nothing on touch.
 */
@Component({
    selector: 'app-pmd-page-cue',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameGlyphComponent],
    // The glyph follows InputDeviceService (touch draws none), in a spec too.
    providers: [provideInputGlyphDevice()],
    template: `
        @if (shown()) {
        <lib-game-glyph class="cue" decorative [keys]="keys()" [buttons]="buttons()" />
        }
    `,
    styles: [
        `
            :host {
                display: contents;
            }

            /* The tab strip's glyph, so Q/E above a list and PgUp/PgDn below
               it read as one family, at the rail's own 10px: the strip's
               12px pushes "PgUp ▲ Page 56 / 56 ▼ PgDn" past a 320px phone's
               panel at 2x (menu-panel.layout.spec.ts). */
            .cue {
                /* As tall as the arrow beside it. */
                align-self: center;
                height: var(--pmd-rail-box, var(--lib-game-glyph-size, 2em));
                /* The glyph's letter at 0.85 of the rail's 10px (styles.scss's
                   0.85em, with the rail's size spelled out). */
                --lib-game-glyph-font-size: max(var(--ui-text-floor, 0px), calc(0.85 * 10px * var(--ui-font-scale, 1)));
            }
        `,
    ],
})
export class PmdPageCueComponent {
    readonly side = input.required<'prev' | 'next'>();
    private readonly cue = injectPageCue();
    private readonly bindings = inject(InputBindingsService);
    private readonly action = computed(() =>
        this.side() === 'prev' ? INPUT_ACTIONS.DIALOG_PAGE_PREV : INPUT_ACTIONS.DIALOG_PAGE_NEXT,
    );
    protected readonly shown = computed(() => !!this.cue()?.[this.side()]);
    /** The bound inputs the glyph draws; a remap re-labels it. */
    protected readonly keys = computed(() => this.bindings.keysFor(this.action()));
    protected readonly buttons = computed(() => this.bindings.buttonsFor(this.action()));
}
