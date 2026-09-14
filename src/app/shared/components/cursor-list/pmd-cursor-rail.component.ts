import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    input,
    signal,
} from '@angular/core';
import type { OnInit } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { PmdCursorRailHost } from './pmd-cursor-list.directive';

/** Unique ids for the description each rail points its list at. */
let railSeq = 0;

/**
 * The affordance that replaces the scrollbar: `▲  Page 1 / 13  ▼`, one row
 * below its `appPmdCursorList` (docs/design/29-retro-lists.md §2).
 *
 * One row rather than chevrons floated at the list's two edges: one 44px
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
    template: `
        <div class="rail">
            <button
                type="button"
                class="chev"
                [disabled]="list().atStart()"
                [attr.aria-label]="t('list_nav.prev_page')"
                (click)="list().pageBy(-1)">
                <span class="glyph" aria-hidden="true">▲</span>
            </button>
            <span class="counter" aria-hidden="true">{{ counter() }}</span>
            <button
                type="button"
                class="chev"
                [disabled]="list().atEnd()"
                [attr.aria-label]="t('list_nav.next_page')"
                (click)="list().pageBy(1)">
                <span class="glyph" aria-hidden="true">▼</span>
            </button>
        </div>
        <span class="sr-only" [id]="descriptionId">{{ description() }}</span>
        <span class="sr-only" role="status" aria-live="polite">{{ announcement() }}</span>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .rail {
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 12px;
                margin-top: 4px;
            }

            .chev {
                /* WCAG 2.2 target size, the same box board-grid's cells use
                   inside a zoomed pane: 44 × --ui-magnification device px,
                   which is ≥57 at the 1.3 legibility floor. */
                min-width: 44px;
                min-height: 44px;
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                /* --pmd-ring-clearance: the inset focus ring is painted in
                   the 3-5px band inside the border edge. A centred 14px
                   glyph in a 44px box was never going to collide with it,
                   but the floor is audited flat (no exemption list to rot)
                   and border-box padding costs this nothing. */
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
                font-size: 14px;
                line-height: 1;
            }

            .counter {
                min-width: 8em;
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
export class PmdCursorRailComponent implements OnInit {
    readonly list = input.required<PmdCursorRailHost>();

    private readonly trans = inject(TranslationService);

    protected readonly descriptionId = `pmd-cursor-rail-${railSeq++}`;

    protected readonly counter = computed(() =>
        this.t('list_nav.page', {
            page: this.list().pageIndex() + 1,
            pages: this.list().pageCount(),
        }),
    );

    protected readonly description = computed(() =>
        this.t('list_nav.description', {
            page: this.list().pageIndex() + 1,
            pages: this.list().pageCount(),
            total: this.list().total(),
        }),
    );

    /** Written only when the page number actually changes (see docblock). */
    protected readonly announcement = signal('');

    /** -1 until the first effect run, which establishes the page silently. */
    private lastPage = -1;

    constructor() {
        effect(() => {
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

    /**
     * Not the constructor: a required input has no value there, and the list
     * can only point `aria-describedby` at a description that exists.
     */
    ngOnInit(): void {
        this.list().describedBy.set(this.descriptionId);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }
}
