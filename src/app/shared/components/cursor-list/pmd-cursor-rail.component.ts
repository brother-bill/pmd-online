import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    input,
    signal,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { PmdCursorRailHost } from './pmd-cursor-list.directive';
import { PmdDialogLists } from './pmd-dialog-lists';
import { PmdPageCueComponent, injectPageCue } from './pmd-page-cue.component';
import { AutoScrollOverflowDirective } from '../../directives/auto-scroll-overflow.directive';

/** Unique ids for the description each rail points its list at. */
let railSeq = 0;

/**
 * The affordance that replaces the scrollbar: `▲  Page 1 / 13  ▼`, one row
 * below its `appPmdCursorList` (docs/design/29-retro-lists.md §2).
 *
 * One row rather than chevrons floated at the list's two edges: one compact
 * target row instead of two, the counter and the arrows stay adjacent so it
 * reads as a single control, and nothing floats over a clipped region.
 *
 * Accessibility, and why the visible parts are all decoration:
 * - The glyphs are `aria-hidden` inside real, NAMED `<button>`s (4.1.2 —
 *   a button called "▲" announces as "black up-pointing triangle").
 * - The counter is `aria-hidden` too. Set position is carried properly by
 *   `aria-posinset`/`aria-setsize` on the rows (1.3.1), and the counter's
 *   information is repeated for AT by the `sr-only` description the list
 *   points at with `aria-describedby`.
 * - The live region speaks on PAGE CHANGE ONLY. Announcing every cursor
 *   move would be a torrent on top of the position the row already
 *   announces.
 * - The LT/RT (PgUp/PgDn) cue either side is `aria-hidden` for the same
 *   reason; its sentence rides on the end of the description instead.
 *
 * The cue (`app-pmd-page-cue`) is the tab strip's LB/RB cue for pages: owner
 * playtest 2026-09-27 could not find a way to page the Guild Register from
 * a pad, and the triggers had been doing it all along with nothing on
 * screen to say so. Only when there is a second page to turn to, as the
 * strip shows its cue only for a second tab.
 *
 * Line-height note (screen space — read shared/config/ui-scale.config.ts):
 * `▲`/`▼` are glyphs `Pokemon-MD` does NOT have, so they are laid out by
 * the taller fallback face. `UI_FONT_LINE_HEIGHT` (0.625) is the game
 * font's own box and would collapse them, so the glyph spans state
 * `line-height: 1` and the button is sized by an explicit min box instead.
 * The counter is all game-font text and takes 0.625.
 */
@Component({
    selector: 'app-pmd-cursor-rail',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [AutoScrollOverflowDirective, PmdPageCueComponent],
    host: {
        '[style.display]': 'suppressed() ? "none" : null',
    },
    template: `
        <div
            class="rail"
            [attr.role]="label() ? 'group' : null"
            [attr.aria-label]="label() || null">
            @if (showCue()) {
            <app-pmd-page-cue side="prev" />
            }
            <button
                type="button"
                class="chev"
                [disabled]="list().atStart()"
                [attr.aria-label]="t('list_nav.prev_page')"
                (click)="list().pageBy(-1)">
                <span class="glyph" aria-hidden="true">▲</span>
            </button>
            @if (label()) {
            <span class="list-label" appAutoScrollLine>{{ label() }}</span>
            }
            <span class="counter" aria-hidden="true">{{ counter() }}</span>
            <button
                type="button"
                class="chev"
                [disabled]="list().atEnd()"
                [attr.aria-label]="t('list_nav.next_page')"
                (click)="list().pageBy(1)">
                <span class="glyph" aria-hidden="true">▼</span>
            </button>
            @if (showCue()) {
            <app-pmd-page-cue side="next" />
            }
        </div>
        <span class="sr-only" [id]="descriptionId">{{ description() }}</span>
        <span class="sr-only" role="status" aria-live="polite">{{ announcement() }}</span>
    `,
    styles: [
        `
            :host {
                display: block;
                flex: 0 0 auto;
            }

            .rail {
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 6px;
                margin-top: 2px;
                /* The rail must never be the thing that makes its consumer
                   overflow sideways. It was: the counter's reserved box below
                   is authored in em units, so in DESIGN space (--ui-font-scale 3
                   — the home editor's palette is mounted there, not in a CDK
                   pane) 8em is 288px, and the whole rail came out 74px wider
                   than the 300px palette. The frame body's overflow-x: auto
                   turned that into the horizontal scrollbar the owner
                   reported on "Page 1 / 1" (playtest 2026-09-15). */
                max-width: 100%;
                min-width: 0;
            }

            .chev {
                /* 24 CSS px is WCAG 2.2 AA's minimum target. Compensate
                   design-space transforms through the existing font scale;
                   CDK pane zoom only enlarges this target. */
                min-width: calc(24px * var(--ui-font-scale, 1));
                min-height: calc(24px * var(--ui-font-scale, 1));
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                /* Keep the glyph inside the global inset focus ring. */
                padding: 6px;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                cursor: pointer;
            }

            .chev:hover:not(:disabled) {
                background: rgba(255, 255, 255, 0.2);
            }

            /* Hidden, not removed, at the ends: the row must not reflow as
               the player pages, and a disabled control is already out of the
               dialog's focus walk. */
            .chev:disabled {
                visibility: hidden;
            }

            .glyph {
                /* NOT UI_FONT_LINE_HEIGHT — see the component docblock. */
                font-size: 10px;
                line-height: 1;
            }

            /* One line, panned rather than ellipsed (appAutoScrollLine,
               which owns this element's overflow): a rail label names which
               of a dialog's lists the cursor is in, and "Vault it…" names
               nothing. The rail must not reflow, so the single line stays. */
            .list-label {
                min-width: 0;
                white-space: nowrap;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .counter {
                /* 8em of RESERVED box, so the rail does not reflow between
                   "Page 1 / 9" and "Page 10 / 18" — but as a flex BASIS that
                   may shrink, not as a min-width floor that cannot. A floor
                   is what overflowed the palette (see .rail above), and
                   clipping the counter is the cheap loss of the two: it is
                   aria-hidden decoration whose information is carried
                   properly by aria-posinset on the rows and repeated for AT
                   in the aria-describedby line below. A scrollbar in a
                   retro menu is not cheap — it is the whole of doc 29. */
                flex: 0 1 8em;
                min-width: 0;
                overflow: hidden;
                /* Clipped, never wrapped: a counter that wraps grows the rail
                   to three lines (the dungeon bag at 360px, owner playtest
                   2026-10-07) and the list above it loses rows. */
                white-space: nowrap;
                text-align: center;
                font-size: calc(12px * var(--ui-font-scale, 1));
                /* UI_FONT_LINE_HEIGHT: game-font text in screen space must
                   state its box, or 'normal' re-rounds per used size. */
                line-height: 0.625;
                opacity: 0.85;
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                padding: 0;
                margin: -1px;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
                border: 0;
            }
        `,
    ],
})
export class PmdCursorRailComponent {
    readonly list = input.required<PmdCursorRailHost>();
    /** Frame-owned pager for multiple lists; ordinary consumers omit these. */
    readonly consolidated = input(false);
    readonly label = input('');
    private readonly dialogLists = inject(PmdDialogLists, { optional: true });
    protected readonly suppressed = computed(
        () => !this.consolidated() && (this.dialogLists?.multiple() ?? false),
    );

    private readonly trans = inject(TranslationService);

    protected readonly descriptionId = `pmd-cursor-rail-${railSeq++}`;

    protected readonly counter = computed(() =>
        this.t('list_nav.page', {
            page: this.list().pageIndex() + 1,
            pages: this.list().pageCount(),
        }),
    );

    private readonly cue = injectPageCue();
    protected readonly showCue = computed(() => this.list().pageCount() > 1 && !!this.cue());

    protected readonly description = computed(() =>
        this.t(this.showCue() ? 'list_nav.description_hint' : 'list_nav.description', {
            page: this.list().pageIndex() + 1,
            pages: this.list().pageCount(),
            total: this.list().total(),
            hint: this.cue()?.hint ?? '',
        }),
    );

    /** Written only when the page number actually changes (see docblock). */
    protected readonly announcement = signal('');

    /** -1 until the first effect run, which establishes the page silently. */
    private lastPage = -1;

    constructor() {
        effect(onCleanup => {
            // Local descriptions stay attached even when the frame supplies
            // the visible pager. Changing its active list must not make the
            // previous list describe somebody else's page.
            if (this.consolidated()) return;
            const list = this.list();
            list.describedBy.set(this.descriptionId);
            onCleanup(() => {
                if (list.describedBy() === this.descriptionId) list.describedBy.set('');
            });
        });
        effect(() => {
            if (this.suppressed()) return;
            const page = this.list().pageIndex();
            const pages = this.list().pageCount();
            if (this.lastPage === -1) {
                this.lastPage = page;
                return;
            }
            if (page === this.lastPage) return;
            this.lastPage = page;
            this.announcement.set(this.t('list_nav.page_announce', { page: page + 1, pages }));
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }
}
