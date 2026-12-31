import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DialogRef } from '@angular/cdk/dialog';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    afterRenderEffect,
    computed,
    effect,
    inject,
    input,
    linkedSignal,
    untracked,
    viewChild,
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
 * - The page announcement speaks on PAGE CHANGE ONLY. Announcing every
 *   cursor move would be a torrent on top of the position the row already
 *   announces.
 * - It goes through the CDK's `LiveAnnouncer` (polite), not a live region of
 *   the rail's own. A rail sits inside a dialog that has its own
 *   `role="status"` notice, and two status regions in one modal is two
 *   things for AT to arbitrate between (and a strict-mode failure for any
 *   locator asking for THE status, home-friends e2e). The CDK's region is
 *   one per document, and the CDK keeps it audible while a modal is open:
 *   the dialog's aria-hiding of the page skips `aria-live` siblings, and an
 *   `aria-modal` container is given `aria-owns` on it.
 * - The LT/RT (PgUp/PgDn) cue either side is `aria-hidden` for the same
 *   reason; its sentence rides on the end of the description instead.
 *
 * The cue (`app-pmd-page-cue`) is the tab strip's LB/RB cue for pages: owner
 * playtest 2026-09-27 could not find a way to page the Guild Register from
 * a pad, and the triggers had been doing it all along with nothing on
 * screen to say so. Only when there is a second page to turn to, as the
 * strip shows its cue only for a second tab.
 *
 * The chevron is an inline SVG, not a text glyph (owner: "tiny icons,
 * buttons take a lot of space"). `▲`/`▼` are glyphs `Pokemon-MD` does not
 * have, so they came from the fallback face at a fixed 10px that the font
 * scale never reached: about 10px of triangle in a 24px pane button, and
 * in a 72px one in design space (hub menu, home editor, dungeon menu). The
 * SVG is drawn in `currentColor` and fills the button's content box, so it
 * grows with the box at every scale, and it has no line box to collapse.
 * The button is exactly the WCAG 2.5.8 target (24px x `--ui-font-scale`),
 * and the only thing between its edge and the icon is the inset focus
 * ring's clearance (`--lib-game-ring-clearance`, styles.scss); the border is an
 * inset shadow so it takes none of that room.
 *
 * `hideSingle` takes the whole rail away while there is one page (or none):
 * a counter reading "Page 1 / 1" over two invisible chevrons is a control
 * with nothing to do (Trade Post polish, 2026-11-22). It cannot loop with the
 * measured window: hiding only GIVES the list room, so a list that fit on
 * one page still fits, and showing only takes room from a list that already
 * did not.
 *
 * In a dialog that is every rail's rule, asked for or not (owner, 2026-12-31:
 * the pagination footer "takes up way too much height"), with one exception. A list that
 * had pages and got SHORTER while the dialog is open (the last item of page 2
 * sold, a filter typed) keeps its rail at "Page 1 / 1": taking the row away
 * under the player's finger would move what they press next. A list that only
 * turned out to fit (measured, or the screen turned) loses it. `hideSingle`
 * hides it even then. Outside a dialog (the menus, the home editor's palette)
 * the row stays, so the layout never moves.
 *
 * This is THE pager: a dialog never draws its own "Previous page" and "Next
 * page" (owner, 2026-12-22: on an upright phone the Guild Roll's stacked on
 * top of each other). The arrows are icons on every screen, one centered line
 * that cannot wrap, and the words are their accessible names. A pager that
 * calls its pages something else says so (`prevLabel`, `nextLabel`: the run
 * log's Older and Newer), and one whose middle is not a page number projects
 * its own (`<app-pmd-cursor-rail><span>…</span></app-pmd-cursor-rail>`).
 *
 * In a dialog with a footer the frame may stand the rail in it (`FootPager`,
 * which has the conditions). `inPlace` keeps one where it is written: a
 * chooser inside a form, which belongs to its field and not to the dialog.
 *
 * A finger's 44 CSS px in every dialog, whatever points at it
 * (`--pmd-rail-target`, styles.scss "Chrome sizing"). The menus drawn in
 * design space keep the 24px minimum, and 44 on a coarse pointer.
 *
 * An arrow that goes at the end of the list takes the focus with it, so the
 * press that reaches the last page hands it to the other arrow.
 *
 * Line-height note (screen space — read shared/config/ui-scale.config.ts):
 * the counter is all game-font text and takes `UI_FONT_LINE_HEIGHT` (0.625).
  */
@Component({
    selector: 'app-pmd-cursor-rail',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [AutoScrollOverflowDirective, PmdPageCueComponent],
    host: {
        '[style.display]': 'suppressed() || hiddenSingle() ? "none" : null',
    },
    template: `
        <div
            class="rail"
            [class.single]="list().pageCount() <= 1"
            [attr.role]="label() ? 'group' : null"
            [attr.aria-label]="label() || null">
            @if (showCue()) {
            <app-pmd-page-cue side="prev" />
            }
            <button
                #prev
                type="button"
                class="chev"
                [disabled]="list().atStart()"
                [attr.aria-label]="prevLabel() || t('list_nav.prev_page')"
                (click)="turn(-1)">
                <svg class="glyph" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
                    <path d="M6 2 12 10H0Z" fill="currentColor" />
                </svg>
            </button>
            @if (label()) {
            <span class="list-label" appAutoScrollLine>{{ label() }}</span>
            }
            <ng-content><span class="counter" aria-hidden="true">{{ counter() }}</span></ng-content>
            <button
                #next
                type="button"
                class="chev"
                [disabled]="list().atEnd()"
                [attr.aria-label]="nextLabel() || t('list_nav.next_page')"
                (click)="turn(1)">
                <svg class="glyph" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
                    <path d="M0 2H12L6 10Z" fill="currentColor" />
                </svg>
            </button>
            @if (showCue()) {
            <app-pmd-page-cue side="next" />
            }
        </div>
        <span class="sr-only" [id]="descriptionId">{{ description() }}</span>
    `,
    styles: [
        `
            :host {
                display: block;
                flex: 0 0 auto;
            }

            .rail {
                /* An arrow's side, and the height of the key beside it. */
                --pmd-rail-box: max(calc(24px * var(--ui-font-scale, 1) * var(--ui-chrome, 1)), var(--pmd-rail-target, 0px), var(--ui-target-min, 24px));
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 6px;
                margin-top: var(--pmd-rail-gap, 2px);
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
                /* 24px x the font scale, as CHROME: in design space (the hub
                   and dungeon menus, --ui-chrome 1) the same 72-unit box as
                   ever; in a pane --ui-chrome stops the zoom ballooning it
                   (1440p: 83 CSS px before, 48 now). Never under 44 CSS px
                   in a dialog (--pmd-rail-target) nor, a second floor and not a
                   fallback, whatever its surface asks of a target: the 3D
                   decorating sheet's own 44, WCAG 2.2 AA's 24
                   anywhere else (--ui-target-min is real px in every
                   context; styles.scss "Chrome sizing"). A fixed size rather
                   than a min box: the icon fills whatever room the padding
                   leaves, so nothing inside pushes the button past it. */
                width: var(--pmd-rail-box);
                height: var(--pmd-rail-box);
                flex: 0 0 auto;
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                /* Only the inset focus ring's room, nothing more: the icon
                   starts just past the band the ring paints in. */
                padding: var(--lib-game-ring-clearance);
                background: rgba(255, 255, 255, 0.08);
                /* The outline as an inset shadow, not a border, so it takes
                   none of the icon's room (it sits under the ring's band). */
                border: 0;
                box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                color: inherit;
                cursor: pointer;
            }

            .chev:hover:not(:disabled) {
                background: rgba(255, 255, 255, 0.2);
            }

            /* Dimmed, not removed, at the ends: the row must not reflow as
               the player pages, and an arrow on one side only looks broken
               (owner, 2026-12-22). A disabled control is already out of the
               dialog's focus walk. */
            .chev:disabled {
                opacity: 0.35;
                cursor: default;
            }

            /* One page: there is nothing to turn at all. */
            .single .chev {
                visibility: hidden;
            }

            /* The button's whole content box, so the icon scales with the
               box; in the box a finger needs it stays near the counter's size. */
            .glyph {
                display: block;
                width: 100%;
                height: 100%;
                max-width: calc(20px * var(--ui-font-scale, 1));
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
                /* In a dialog's footer it shares a row with the buttons, so
                   there the frame reserves less and lets a longer count take
                   what it needs (--pmd-rail-counter, and its floor). */
                flex: 0 1 var(--pmd-rail-counter, 8em);
                min-width: var(--pmd-rail-counter-min, 0);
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
    /** No rail at all while there is only one page, a list that shrank to it included (see the docblock). */
    readonly hideSingle = input(false);
    /** What the arrows are called, where the pages are not just "previous" and "next". */
    readonly prevLabel = input('');
    readonly nextLabel = input('');
    /** Never moved into the dialog's footer (see the docblock). */
    readonly inPlace = input(false);
    /** False where the page turns by itself, or its own live region says it. */
    readonly announce = input(true);
    private readonly prevButton = viewChild.required<ElementRef<HTMLButtonElement>>('prev');
    private readonly nextButton = viewChild.required<ElementRef<HTMLButtonElement>>('next');
    /** The arrow last pressed, until it runs out of pages. */
    private pressed: 1 | -1 | null = null;
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly dialogLists = inject(PmdDialogLists, { optional: true });
    protected readonly suppressed = computed(
        () => !this.consolidated() && (this.dialogLists?.multiple() ?? false),
    );

    private readonly trans = inject(TranslationService);
    private readonly announcer = inject(LiveAnnouncer);

    protected readonly descriptionId = `pmd-cursor-rail-${railSeq++}`;

    private readonly inDialog = !!inject(DialogRef, { optional: true });
    /** What the rail speaks for: its list, or all the frame's lists for the shared pager. */
    private readonly extent = computed(() => {
        const of = this.consolidated() ? (this.dialogLists ?? this.list()) : this.list();
        return { pages: of.pageCount(), total: of.total() };
    });
    /** How much was in it when it last had pages, while there is less in it now; else 0. */
    private readonly shrankFrom = linkedSignal<{ pages: number; total: number }, number>({
        source: this.extent,
        computation: ({ pages, total }, previous) => {
            if (pages > 1) return total;
            const had = previous?.value ?? 0;
            return total < had ? had : 0;
        },
    });
    protected readonly hiddenSingle = computed(() => {
        // Read while there are pages too: that is when it learns how much there was.
        const shrank = this.shrankFrom() > 0;
        return this.extent().pages <= 1 && (this.hideSingle() || (this.inDialog && !this.inPlace() && !shrank));
    });

    /** Pages after the last counted one: say the page, never a total. */
    private readonly openEnded = computed(() => this.list().openEnded?.() ?? false);

    protected readonly counter = computed(() =>
        this.t(this.openEnded() ? 'list_nav.page_open' : 'list_nav.page', {
            page: this.list().pageIndex() + 1,
            pages: this.list().pageCount(),
        }),
    );

    private readonly cue = injectPageCue();
    protected readonly showCue = computed(() => this.list().pageCount() > 1 && !!this.cue());

    protected readonly description = computed(() => {
        const open = this.openEnded();
        const key = this.showCue()
            ? open ? 'list_nav.description_open_hint' : 'list_nav.description_hint'
            : open ? 'list_nav.description_open' : 'list_nav.description';
        return this.t(key, {
            page: this.list().pageIndex() + 1,
            pages: this.list().pageCount(),
            total: this.list().total(),
            hint: this.cue()?.hint ?? '',
        });
    });

    /** -1 until the first effect run, which establishes the page silently. */
    private lastPage = -1;

    constructor() {
        effect(onCleanup => {
            const lists = this.dialogLists;
            if (!lists || this.consolidated() || this.inPlace()) return;
            const shown = computed(() => !this.suppressed() && !this.hiddenSingle());
            onCleanup(untracked(() => lists.registerRail({ element: this.host, shown })));
        });
        // The frame may have moved the host out of the view that is being destroyed.
        inject(DestroyRef).onDestroy(() => this.host.remove());
        afterRenderEffect(() => {
            const gone = { [-1]: this.list().atStart(), 1: this.list().atEnd() };
            if (this.pressed === null || !gone[this.pressed]) return;
            const prev = this.prevButton().nativeElement;
            const next = this.nextButton().nativeElement;
            const [from, to] = this.pressed === 1 ? [next, prev] : [prev, next];
            this.pressed = null;
            const active = document.activeElement;
            if (!to.disabled && (active === from || active === document.body)) to.focus();
        });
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
            if (!untracked(() => this.announce())) return;
            const open = untracked(() => this.openEnded());
            // Spoken only when the page number actually changes (see docblock).
            void this.announcer.announce(
                this.t(open ? 'list_nav.page_announce_open' : 'list_nav.page_announce', { page: page + 1, pages }),
                'polite',
            );
        });
    }

    protected turn(direction: 1 | -1): void {
        this.pressed = direction;
        this.list().pageBy(direction);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }
}
