import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    type OnInit,
    afterNextRender,
    afterRenderEffect,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    untracked,
} from '@angular/core';
import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import {
    LIB_GAME_GLYPH_DEVICE,
    LibGameButtonDirective,
    LibGameGlyphComponent,
    LibGameScrollStripComponent,
    LibGamepadService,
    LibSoundFxService,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService, type PadTranslate } from '../../../../core/services/input/input-device.service';
import {
    DIALOG_TAB_ACTIONS,
    INPUT_ACTIONS,
} from '../../../config/input-bindings.config';
import { UI_SFX_VOLUME } from '../../../config/ui-sfx.config';
import { acceptsTypedText } from '../../../lib/input/typed-text';
import { provideHeldInputGlyphDevice } from '../../../../core/services/input/input-glyph-device';

/** One tab: the value the dialog switches on, and what the strip prints. */
export interface PmdTab<K extends string = string> {
    readonly key: K;
    readonly label: string;
    /**
     * A trailing count, printed quieter than the label — "Here 4". Part of
     * the button's accessible name on purpose (not `aria-hidden`): how many
     * are on a side is the reason to switch to it, and it is the only place
     * that number appears before you do.
     */
    readonly badge?: string | number;
    /**
     * A second, quieter line under the label: a vertical rail's state line
     * ("Events / 2 on now", doc 69 §4 [N]); left out where there is no
     * status to say. Part of the accessible name, like the badge: it is
     * visible text (2.5.3).
     */
    readonly detail?: string;
    /** A decorative glyph before the label (`aria-hidden`: the label names it). */
    readonly glyph?: string;
}

/**
 * Pad actions, namespaced per doc 10's two input worlds.
 * `LibGamepadService.registerAction` is keyed by name on a ROOT singleton, so
 * the count below is what stops the first of two live strips (a dialog opened
 * over a dialog) from unregistering the survivor's binding on teardown.
 */
const PAD = {
    PREV: 'pmdTabStripPrev',
    NEXT: 'pmdTabStripNext',
} as const;

/** Live strips per gamepad service — see `padHolders` in the cursor list. */
const padHolders = new WeakMap<LibGamepadService, number>();

/** Unique ids, so two strips in one document cannot collide. */
let stripSeq = 0;

/**
 * What counts as "the first thing in the panel a player can be put on".
 * `tabindex="-1"` is excluded everywhere for `DialogService`'s reason: a
 * widget with its own roving tabindex parks -1 on everything that is not its
 * cursor, and that is precisely the claim "I am not a stop".
 */
const FOCUSABLE_SELECTOR = [
    'button:not([disabled])',
    '[href]',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]',
]
    .map(part => `${part}:not([tabindex="-1"])`)
    .join(', ');

/**
 * The one tab strip every tabbed dialog uses.
 *
 * ## Why it exists
 *
 * The owner, 2026-09-21: "for dialogs like kangashkan storage that have
 * multiple tabs, i should be able to cycle through them with LB/RB (use
 * labels), or equivalent keyboard control as well labeled based on current
 * game input (it switched from controller to keyboard constantly as a
 * player) … Same for all other tabbed dialogs (hopefully this is using a
 * shared component we can fix everywhere)."
 *
 * It was not. Twelve dialogs had a tab strip and there were TWO shapes of it:
 * four wrapped `@angular/aria`'s `ngTabList`, eight hand-rolled a
 * `<div role="tablist">` of plain buttons with a roving `tabindex` written
 * out by hand (and three of those forgot the roving tabindex, so every tab
 * was a Tab stop). This is the one, and it owns the four things that were
 * being re-authored per dialog: the roles and the roving tab stop, the arrow
 * keys, the shoulder/keyboard cycling, and the labels that say which.
 *
 * ## The shoulders, and where paging went
 *
 * LB/RB were already bound — to PAGE TURNING, inside these very dialogs
 * (`PmdCursorListDirective`, `PmdIconGridDirective`, the register's own
 * pager). Tabs could not take them until paging had somewhere to go, and the
 * obvious somewhere (the d-pad, which is what the owner suggested next)
 * collides with the cursor: `DialogService.forwardToArrowOwner` already turns
 * every d-pad press inside a dialog into a real arrow `keydown` on the
 * focused grid, deliberately, so one bridge serves keyboard and pad. A d-pad
 * page binding would make the same press both move the selection and turn
 * the page.
 *
 * So paging went two places, neither of them a second meaning on a button
 * that already has one:
 * - **Past the edge of a page**, on the arrows and therefore on the d-pad —
 *   Right on the last cell turns to the next page and lands on its first row
 *   (`PmdIconGridDirective.onKeydown`). From the player's side that IS "the
 *   d-pad changes pages", with no new button and no divergence between
 *   keyboard and pad.
 * - **The TRIGGERS** (`DIALOG_PAGE_PREV`/`NEXT`), for the explicit form and
 *   for the one-dimensional `appPmdCursorList`, whose cursor has no page
 *   edge to clamp against — it scrolls a row at a time, so there is no
 *   "past the edge" event to hang a page turn on. The triggers are also what
 *   the on-screen touch deck's L/R pills send, so paging is reachable by
 *   finger for the first time; LB/RB never were.
 *
 * ## Labels follow the device
 *
 * `InputDeviceService.device()` is driven by real hardware edges, so the cue
 * either side of the strip says `LB`/`RB` on a pad and `Q`/`E` on a keyboard
 * and flips live, mid-dialog, as the player switches — which the owner says
 * they do constantly. On touch it says nothing: there is no shoulder on the
 * deck to press and the tabs are right there to tap. The pair itself comes
 * from `InputBindingsService`, never from a letter in this template, so a
 * remap re-labels the strip.
 *
 * A strip that showed its cues and then hears touch HIDES them in place
 * rather than dropping them (`cueHeld`, `provideHeldInputGlyphDevice`). The
 * device turns to touch on the pointerdown of the tap itself, and a cue
 * that went away gave the tabs its room: they rewrapped, the pinned header
 * changed height and the dialog's body moved under the finger before the
 * click (the Trade Post's "Go to Your stall" jumped 48 px upright, deploy
 * run 46745527820). A strip made on touch has no cues and keeps no room.
 *
 * The cue is decoration (`aria-hidden`): the same sentence is in the
 * `sr-only` line the tablist points at with `aria-describedby`, where it is
 * one announced sentence rather than two floating glyphs.
 *
 * ## Where focus goes
 *
 * Switching tabs destroys the panel that had focus, so the strip has to put
 * it somewhere. Press the shoulder from INSIDE the strip and it stays on the
 * newly selected tab; press it from anywhere else in the dialog (the grid,
 * where a player actually is) and focus lands on the first focusable thing
 * in the new panel — the grid's own roving cell. Landing on the tab instead
 * would cost a press to get back to the list on every switch.
 *
 * ## Outside a dialog: `owner="overlay"`
 *
 * The home editor (`home-editor.component.ts`) is an overlay over the
 * canvas, not a CDK pane, so `DialogService.drivesInput` never says yes for
 * it — which is why it once opted out and cycled its panes on bindings of
 * its own, one of them LB and undo on RB. The owner asked for the same
 * LB/RB there as everywhere else (2026-09-23), so the strip learned the one
 * difference an overlay has: it owns the pad and the keyboard while it is
 * up, with nothing to ask but "is a dialog open over me?". In that mode the
 * strip also hands Up/Down back to its host instead of to the dialog walk
 * (there is no dialog to walk), and leaves focus after a shoulder switch to
 * the host, which knows which row of its new pane the player belongs on —
 * the strip's "first focusable in the panel" would be row one, and focusing
 * a roving row MOVES the list's cursor there.
 *
 * ## Too many tabs for one line: `overflow="scroll"`
 *
 * By default a strip WRAPS, so every tab is on screen. That stops being a
 * kindness when the rows outnumber what they introduce: the Wares counter's
 * fourteen shelves took four rows (~130 px) of a 390 px-wide phone's dialog
 * (hub UI audit 2026-11-06). `overflow="scroll"` puts the tablist in ngx-ui's
 * `lib-game-scroll-strip` instead: one row, a native sideways swipe, paging
 * arrows at either end for a pointer, and focus (an arrow key, a shoulder, a
 * d-pad walk) scrolling the selected tab into view, so the keyboard and the
 * pad need nothing new. The arrows are not tab stops and are hidden from
 * assistive tech (the tablist already reaches every tab). The tablist stays
 * one element with its own keydown, so nothing above changes.
 *
 * On a RAIL it means the tablist scrolls up and down in the height its host
 * gives it, and only when the tabs outgrow that: the gate's fourth tab, on a
 * phone held sideways, ran under the footer and slid the whole dialog body
 * with it (2026-12-24). The cues stay above and below it, the selected tab is
 * kept in view however it was picked, and a ▴ or ▾ at the edge says there are
 * tabs past it.
 *
 * The `?debug` asset gallery still does not use this; it is not a game
 * surface.
 */
@Component({
    imports: [LibGameButtonDirective, LibGameScrollStripComponent, LibGameGlyphComponent, NgTemplateOutlet],
    // The glyph follows InputDeviceService, in a spec too; a turn to touch
    // hides it in place rather than taking its room (cueHeld).
    providers: [provideHeldInputGlyphDevice()],
    selector: 'app-pmd-tab-strip',
    standalone: true,
    exportAs: 'pmdTabStrip',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <!-- The cues flank the tablist rather than sitting inside it: a
             tablist owns TABS, and a stray span among them is both an ARIA
             structure error and the thing that makes ":nth-child(2)" stop
             meaning "the second tab". -->
        <div class="row" [class.vertical]="vertical()">
            @if (cue() || cueHeld()) {
            <lib-game-glyph class="cue" [class.held]="cueHeld()" decorative [keys]="prevKeys()" [buttons]="prevButtons()" />
            }
            @if (scrolls()) {
            <lib-game-scroll-strip
                class="scroller"
                [prevLabel]="t('scroll_strip.back')"
                [nextLabel]="t('scroll_strip.on')">
                <ng-container [ngTemplateOutlet]="tablist" />
            </lib-game-scroll-strip>
            } @else {
            <ng-container [ngTemplateOutlet]="tablist" />
            }
            @if (railScrolls()) {
            <!-- More tabs past the rail's edge. They take no room, so showing
                 one never changes what it measures. Decoration: every tab is
                 in the tablist for assistive tech, seen or not. -->
            @if (railMore().above) {
            <span class="rail-more above" aria-hidden="true"><span>▴</span></span>
            }
            @if (railMore().below) {
            <span class="rail-more below" aria-hidden="true"><span>▾</span></span>
            }
            }
            @if (cue() || cueHeld()) {
            <lib-game-glyph class="cue" [class.held]="cueHeld()" decorative [keys]="nextKeys()" [buttons]="nextButtons()" />
            }
        </div>
        @if (cue()) {
        <p class="sr-only" [id]="hintId">{{ hint() }}</p>
        }
        <!-- ONE tablist, placed in the scroll strip or straight in the row
             (overflow), so its roles, ids and keydown never fork. -->
        <ng-template #tablist>
            <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -- a tablist composite: keydown is delegated from its focused tabs -->
            <div
                class="strip"
                [class.scrolls]="scrolls()"
                [class.rail-scrolls]="railScrolls()"
                role="tablist"
                data-pmd-arrow-owner
                [class.vertical]="vertical()"
                [attr.aria-orientation]="vertical() ? 'vertical' : null"
                [attr.aria-label]="ariaLabel() || null"
                [attr.aria-describedby]="cue() ? hintId : null"
                (scroll)="measureRail()"
                (keydown)="onKeydown($event)">
                @for (tab of tabs(); track tab.key) {
                <!-- Gamepad confirm dispatches click without a pointerdown. -->
                <button
                    type="button"
                    role="tab"
                    libGameBtn variant="secondary" class="tab"
                    [class.has-glyph]="!!tab.glyph"
                    [id]="tabId(tab.key)"
                    [class.active]="selected() === tab.key"
                    [attr.aria-selected]="selected() === tab.key"
                    [attr.aria-controls]="selected() === tab.key ? panelId(tab.key) : null"
                    [attr.tabindex]="selected() === tab.key ? 0 : -1"
                    (click)="choose(tab.key, true)">
                    @if (tab.glyph) {
                    <span class="glyph" aria-hidden="true"><span class="glyph-mark">{{ tab.glyph }}</span></span>
                    }
                    <span class="text">
                        <span class="label">{{ tab.label }}
                        @if (tab.badge !== undefined) {
                        <span class="badge">{{ tab.badge }}</span>
                        }</span>
                        @if (tab.detail) {
                        <span class="detail">{{ tab.detail }}</span>
                        }
                    </span>
                </button>
                }
            </div>
        </ng-template>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .row {
                display: flex;
                align-items: stretch;
                gap: var(--ui-space-2, 4px);
            }

            .strip {
                display: flex;
                flex-wrap: wrap;
                align-items: stretch;
                flex: 1 1 auto;
                min-width: 0;
                gap: var(--ui-space-2, 4px);
            }

            /* overflow="scroll": the strip grows into the row as the
               wrapping one does, and the tablist inside it keeps one line
               at its tabs' own widths (the scroll strip measures that width
               against its box to decide whether to show its arrows). The
               padding keeps the focus ring of a tab at either end clear of
               the scroller's clip. */
            .scroller {
                flex: 1 1 auto;
                min-width: 0;
                --lib-game-scroll-strip-gap: 0;
                --lib-game-scroll-strip-padding: var(--ui-space-1, 2px);
            }

            .strip.scrolls {
                flex: none;
                flex-wrap: nowrap;
                padding-block: var(--ui-space-1, 2px);
            }

            .strip.scrolls .tab {
                flex: none;
            }

            /*
             * Custom properties rather than inputs, and rather than a
             * consumer reaching in: they are the only things an adopter has
             * needed to vary (the Wares counter's eleven shelves must NOT
             * shrink below their labels, because shrinking is what stops a
             * wrap from happening, and they are set a point smaller to fit;
             * the home editor, in DESIGN space, states its target size the
             * way the game menu does — see --pmd-tab-min-height below).
             * Custom properties inherit THROUGH emulated encapsulation, so
             * this keeps the one ::ng-deep out of the codebase.
             */
            .tab {
                flex: var(--pmd-tab-flex, 1 1 auto);
                /* 24 CSS px is WCAG 2.2 AA's minimum target (2.5.8). The font
                   scale compensates a design-space transform; a CDK pane's
                   zoom only ever enlarges it. An adopter in design space can
                   state the exact target instead (the home editor does), since
                   the font scale is a fixed 3 there and over-provisions it by
                   the whole magnification. */
                /* --ui-target-min is 24 CSS px in whatever context the strip
                   is mounted in (styles.scss "Chrome sizing"). It used to be
                   24px x --ui-font-scale, which a 1440p pane then zoomed to 83
                   CSS px (owner, 2026-11-03: "the height taken by the tabs
                   [...] is too much"). */
                min-height: var(--pmd-tab-min-height, var(--ui-target-min, 24px));
                box-sizing: border-box;
                /* 5px, not less: the frame paints its focus ring 5px in from
                   the border edge, so anything tighter puts the ring on the
                   label (dialog-focus-indicator.spec.ts). Chrome px: the ring
                   and this padding shrink together on a big screen. */
                padding: calc(5px * var(--ui-chrome, 1)) calc(10px * var(--ui-chrome, 1));
                font-size: max(var(--ui-text-floor, 0px), var(--pmd-tab-font-size, calc(12px * var(--ui-font-scale, 1))));
                /* Screen space re-resolves AND re-rounds 'normal' at every
                   used font size, so a strip in a zoomed pane stops tracking
                   the viewport — state the box (ui-scale.config.ts). */
                line-height: 1.1;
                cursor: pointer;
            }

            /* Underlined AND filled — never colour alone (WCAG 1.4.1). The
               attribute, not a class, so the style cannot drift from what AT
               is told. */
            .tab[aria-selected='true'] {
                /* The fill, the gold edge and the selected+hover stripe are
                   the lib's (libGameBtn reads aria-selected as selected); the
                   underline is the tab's own second cue. */
                text-decoration: underline;
                text-underline-offset: 0.15em;
            }

            /* The vertical form (doc 69 §4 [N]): a rail of tabs, each an
               icon, a name and a state line. Up/Down move along it (see
               onKeydown); the cues sit above and below it. */
            .row.vertical,
            .strip.vertical {
                flex-direction: column;
                flex-wrap: nowrap;
            }

            /* overflow="scroll" on a rail: its own box scrolls, never the
               dialog's. The focus ring is inset, so the clip cuts none of it. */
            .row.vertical:has(> .rail-scrolls) {
                height: 100%;
            }

            .strip.rail-scrolls {
                flex: 0 1 auto;
                min-height: 0;
                overflow: hidden auto;
                scrollbar-width: none;
            }

            /* Zero-height items beside the tablist, each drawing over its
               edge: the detail pane's "More below", without the words. */
            .rail-more {
                position: relative;
                flex: none;
                height: 0;
                z-index: 1;
                pointer-events: none;
            }

            .rail-more.above {
                order: -1;
            }

            .rail-more > span {
                position: absolute;
                left: 0;
                right: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1;
                text-align: center;
                color: var(--pmd-gold-bright);
            }

            .rail-more.below > span {
                bottom: 0;
                padding-top: 4px;
                background: linear-gradient(rgba(14, 21, 44, 0), rgba(14, 21, 44, 0.95) 60%);
            }

            .rail-more.above > span {
                top: 0;
                padding-bottom: 4px;
                background: linear-gradient(rgba(14, 21, 44, 0.95) 40%, rgba(14, 21, 44, 0));
            }

            /* A rail reads down its left edge: the lib centres a button's
               content, which in a full-width rail tab put each icon wherever
               its label's width left it (owner, 2026-11-04: "the icons [...]
               are all over the place depending on the text content"). */
            .strip.vertical .tab {
                flex: none;
                display: flex;
                align-items: center;
                justify-content: flex-start;
                gap: 8px;
                text-align: left;
            }

            /* A tab with an icon is two columns: the icon in a fixed-width
               column, the text after it. Every icon then sits at the same x
               whatever its glyph's own width, and a long label (es, ja) wraps
               under the label, never under the icon. Top-aligned, with the
               icon box one label line tall, so the icon centres on the
               FIRST line however many lines the label and the state line
               take. */
            .strip .tab.has-glyph {
                display: grid;
                grid-template-columns: var(--pmd-tab-glyph-column, 1.4em) minmax(0, max-content);
                justify-content: center;
                align-items: start;
                column-gap: 6px;
            }

            .strip.vertical .tab.has-glyph {
                grid-template-columns: var(--pmd-tab-glyph-column, 1.4em) minmax(0, 1fr);
                justify-content: stretch;
                column-gap: 8px;
            }

            .text {
                display: flex;
                flex-direction: column;
                min-width: 0;
                overflow-wrap: anywhere;
            }

            /* One label line tall (the tab's font at its 1.1 line-height),
               so centring the mark in it centres it on the first line. */
            .glyph {
                display: flex;
                align-items: center;
                justify-content: center;
                height: 1.1em;
            }

            .glyph-mark {
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .detail {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                opacity: 0.8;
            }

            .row.vertical .cue {
                justify-content: center;
            }

            .badge {
                margin-left: 4px;
                opacity: 0.85;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
            }

            /* The device cue: which button changes tab, right where the tabs
               are, drawn as the shared input glyph (a key cap on keys, the
               pad's own shoulder pill on a pad) so it reads as an input and
               not as a stray button (owner review, 2026-11-04). Decoration —
               the sentence AT hears is the sr-only line. */
            .cue {
                align-self: center;
                /* 0.85 of the strip's 12px (styles.scss's 0.85em). */
                --lib-game-glyph-font-size: max(var(--ui-text-floor, 0px), calc(0.85 * 12px * var(--ui-font-scale, 1)));
            }

            /* On touch, a cue the strip already showed: not drawn, still
               taking its room, so the tabs do not rewrap under a tap. */
            .cue.held {
                visibility: hidden;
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
export class PmdTabStripComponent<K extends string = string> implements OnInit {
    readonly tabs = input.required<readonly PmdTab<K>[]>();
    readonly selected = input.required<K>();
    /**
     * The tab the player asked for. Paired with `selected` as a controlled
     * component rather than a `model()`, because every adopter already does
     * more on a switch than assign (the shop brings its cursor home, the
     * register reloads a page) — and because a two-way binding onto a
     * `signal<'buy' | 'sell'>` cannot type-check against a `string` write.
     */
    readonly selectedChange = output<K>();
    readonly ariaLabel = input('');
    /**
     * `vertical` lays the tabs out as a rail (doc 69 §4 [N]) and moves the
     * strip's own arrows to Up/Down; Left/Right are then handed to the
     * dialog walk, so Right leaves the rail for the list beside it.
     */
    readonly orientation = input<'horizontal' | 'vertical'>('horizontal');
    protected readonly vertical = computed(() => this.orientation() === 'vertical');
    /**
     * `wrap` (the default) lays a long strip out over as many rows as it
     * needs; `scroll` keeps it to one row that scrolls sideways, with paging
     * arrows (see "Too many tabs for one line"). On a rail, which already has
     * a line per tab, `scroll` lets it scroll up and down in its host's height.
     */
    readonly overflow = input<'wrap' | 'scroll'>('wrap');
    protected readonly scrolls = computed(() => this.overflow() === 'scroll' && !this.vertical());
    protected readonly railScrolls = computed(() => this.overflow() === 'scroll' && this.vertical());
    /**
     * Who the strip answers to: a CDK dialog (the default — only the dialog
     * the pad is driving) or an overlay that owns input while it is up (any
     * time no dialog is open over it). See "Outside a dialog" above.
     *
     * `surface` is an overlay mounted INSIDE a full-view surface — the home
     * editor docked in the 3D view (ticket #1583). It behaves as an overlay
     * (Up/Down handed back, focus re-homed by the host), but answers while
     * the surface is the thing being driven, as a dialog's strip does: the
     * surface's own modal hold keeps "is a dialog open" true the whole time.
     */
    readonly owner = input<'dialog' | 'overlay' | 'surface'>('dialog');

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly documentRef = inject(DOCUMENT);
    private readonly gamepad = inject(LibGamepadService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly dialogs = inject(DialogService);
    private readonly bindings = inject(InputBindingsService);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);
    private readonly trans = inject(TranslationService);

    /** Public: the cue reads it, and so does every adopter's own hint row. */
    readonly inputDevice = inject(InputDeviceService);

    /**
     * Wrap and scroll put the ONE tablist in two different places (straight
     * in the row, or inside ngx-ui's scroll strip), so a switch between them
     * rebuilds every tab, and a focused tab goes with it. Settings starts as
     * a rail and becomes a phone's strip once its frame is measured, which
     * is just after the CDK's autofocus put focus on the Account tab: focus
     * fell to <body>, and the pad and the arrows had nothing to walk from
     * (nightly e2e, 2026-12-08). When focus was in the strip before the
     * switch, the selected tab takes it back after the rebuild. A view
     * effect runs before this view's template is refreshed, so focus is
     * read off the old tabs.
     */
    constructor() {
        this.keepFocusAcrossShape();
        // A shoulder pressed in the panel moves focus there, not to the tab,
        // so a scrolling rail brings the tab into view itself.
        afterRenderEffect(() => {
            if (!this.railScrolls()) return;
            const id = this.tabId(this.selected());
            this.tabs();
            untracked(() => {
                this.documentRef.getElementById(id)?.scrollIntoView?.({ block: 'nearest' });
                this.watchRail();
                this.measureRail();
            });
        });
        this.destroyRef.onDestroy(() => this.railObserver?.disconnect());
    }

    /** Tabs past the rail's top or bottom edge, for its ▴ and ▾. */
    protected readonly railMore = signal({ above: false, below: false });
    private railObserver: ResizeObserver | null = null;

    private railList(): HTMLElement | null {
        return this.host.nativeElement.querySelector<HTMLElement>('.rail-scrolls');
    }

    /** A pane that changes size changes what fits, with no scroll and no new tab to say so. */
    private watchRail(): void {
        const Observer = this.documentRef.defaultView?.ResizeObserver;
        const list = this.railList();
        if (!Observer || !list) return;
        this.railObserver ??= new Observer(() => this.measureRail());
        this.railObserver.disconnect();
        this.railObserver.observe(list);
    }

    protected measureRail(): void {
        const list = this.railList();
        if (!list) return;
        const above = list.scrollTop > 4;
        const below = list.scrollHeight - list.clientHeight - list.scrollTop > 4;
        const now = this.railMore();
        if (above !== now.above || below !== now.below) this.railMore.set({ above, below });
    }

    private keepFocusAcrossShape(): void {
        let shape: boolean | undefined;
        effect(() => {
            const scrolls = this.scrolls();
            const changed = shape !== undefined && shape !== scrolls;
            shape = scrolls;
            if (!changed || !untracked(() => this.holdsFocus())) return;
            afterNextRender(
                () => {
                    if (!this.holdsFocus()) this.focusSelectedTab();
                },
                { injector: this.injector },
            );
        });
    }

    private readonly seq = ++stripSeq;
    protected readonly hintId = `pmd-tabs-${this.seq}-hint`;

    /**
     * What to print either side of the strip, or null when there is nothing
     * to print: one tab (nothing to cycle to) or a touch device (no shoulder
     * on the deck, and the tabs are a tap away).
     */
    protected readonly cue = computed<{ prev: string; next: string } | null>(() => {
        if (this.tabs().length < 2) return null;
        const prev = this.inputDevice.binding(INPUT_ACTIONS.DIALOG_TAB_PREV);
        const next = this.inputDevice.binding(INPUT_ACTIONS.DIALOG_TAB_NEXT);
        return prev && next ? { prev, next } : null;
    });

    /** The device the cue glyphs draw for: the last key or pad one, through touch. */
    private readonly glyphDevice = inject(LIB_GAME_GLYPH_DEVICE);

    /**
     * On touch, the cues this strip already showed: drawn hidden, for the
     * device they last drew for, so the room they took stays taken (see
     * "Labels follow the device"). False on a strip that never showed them.
     */
    protected readonly cueHeld = computed(
        () => this.tabs().length >= 2 && this.inputDevice.device() === 'touch' && this.glyphDevice() !== null,
    );

    /** The bound inputs the cue glyphs draw; a remap re-labels them. */
    protected readonly prevKeys = computed(() => this.bindings.keysFor(INPUT_ACTIONS.DIALOG_TAB_PREV));
    protected readonly prevButtons = computed(() => this.bindings.buttonsFor(INPUT_ACTIONS.DIALOG_TAB_PREV));
    protected readonly nextKeys = computed(() => this.bindings.keysFor(INPUT_ACTIONS.DIALOG_TAB_NEXT));
    protected readonly nextButtons = computed(() => this.bindings.buttonsFor(INPUT_ACTIONS.DIALOG_TAB_NEXT));

    /** A key from the shared packs, for the scroll strip's arrow tooltips. */
    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }

    /**
     * The cue as one sentence for AT. On a pad it names the shoulders the way
     * the pad in hand prints them ("L1", "Left bumper"), not the glyph text.
     */
    protected readonly hint = computed(() => {
        if (!this.cue()) return '';
        return this.trans.instant('story.common.tabs.hint', {
            prev: this.inputDevice.spokenBinding(INPUT_ACTIONS.DIALOG_TAB_PREV, this.say),
            next: this.inputDevice.spokenBinding(INPUT_ACTIONS.DIALOG_TAB_NEXT, this.say),
        }) as string;
    });

    private readonly say: PadTranslate = (key, params) => {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    };

    /**
     * True from `ngOnInit` (the required inputs are bound) until destroy.
     * The document and pad listeners are global, so a press could otherwise
     * reach a strip whose `tabs` is not set yet, or one already torn down:
     * NG0950 from `cycle()` under `onDocumentKeydown` (PMD-ONLINE-1F,
     * launch day 2026-12-02).
     */
    private live = false;

    /**
     * The global listeners are armed here, not in the constructor: a
     * constructor runs before Angular binds `tabs` and `selected`, and a
     * keydown landing in between read them unset.
     */
    ngOnInit(): void {
        this.live = true;
        const holders = padHolders.get(this.gamepad) ?? 0;
        if (holders === 0) this.registerPad();
        padHolders.set(this.gamepad, holders + 1);

        const pad = this.gamepad.buttonEvents().subscribe(event => {
            if (!this.live || event.type !== 'down') return;
            if (event.action !== PAD.PREV && event.action !== PAD.NEXT) return;
            // Pad actions are global and every strip in the app sees this
            // one, so the dialog that the pad is actually driving is the
            // only one allowed to answer.
            if (!this.drives()) return;
            this.cycle(event.action === PAD.NEXT ? 1 : -1);
        });

        this.documentRef.addEventListener('keydown', this.onDocumentKeydown, true);
        this.destroyRef.onDestroy(() => {
            this.live = false;
            this.documentRef.removeEventListener('keydown', this.onDocumentKeydown, true);
            pad.unsubscribe();
            const left = (padHolders.get(this.gamepad) ?? 1) - 1;
            padHolders.set(this.gamepad, left);
            if (left === 0) {
                this.gamepad.unregisterAction(PAD.PREV);
                this.gamepad.unregisterAction(PAD.NEXT);
            }
        });
    }

    // ─── ids the panel wires itself to ───

    /** `aria-labelledby` for the panel this tab controls. */
    tabId(key: K): string {
        return `pmd-tabs-${this.seq}-tab-${key}`;
    }

    /** What the panel must carry as its `id`, so focus can land in it. */
    panelId(key: K): string {
        return `pmd-tabs-${this.seq}-panel-${key}`;
    }

    /**
     * Select a tab from INSIDE the current panel — a button there that names
     * another tab ("Go to Your stall"). The same switch as a shoulder pressed
     * in the panel: the host hears `selectedChange`, and focus lands in the
     * new panel rather than falling to the body with the button that was
     * pressed.
     */
    select(key: K): void {
        this.choose(key, false);
    }

    // ─── input ───

    /**
     * The strip's own keys, which are also the d-pad's: the tablist carries
     * `data-pmd-arrow-owner`, so `DialogService` hands it Left/Right rather
     * than walking the dialog's controls with them.
     *
     * Up/Down are handed BACK to that walk. A tab strip that clamps and eats
     * all four arrows is a 2.1.1 keyboard trap on a pad, which has no Tab.
     */
    protected onKeydown(event: KeyboardEvent): void {
        const tabs = this.tabs();
        if (this.vertical()) {
            this.onVerticalKeydown(event);
            return;
        }
        switch (event.key) {
            case 'ArrowRight':
                this.cycle(1, true);
                break;
            case 'ArrowLeft':
                this.cycle(-1, true);
                break;
            case 'Home':
                if (tabs.length > 0) this.choose(tabs[0].key, true);
                break;
            case 'End':
                if (tabs.length > 0) this.choose(tabs[tabs.length - 1].key, true);
                break;
            case 'ArrowUp':
            case 'ArrowDown':
                // An overlay steers its own lists with these; left unhandled
                // they bubble to it, which is the whole of "handed back".
                if (this.owner() !== 'dialog') return;
                this.dialogs.walkFocus(event.key === 'ArrowDown' ? 1 : -1);
                break;
            default:
                // Enter/Space belong to the focused tab button; taking them
                // here would double-fire the selection.
                return;
        }
        event.preventDefault();
        event.stopPropagation();
    }

    /** `onKeydown` for a rail: the axes swap, Home/End stay. */
    private onVerticalKeydown(event: KeyboardEvent): void {
        const tabs = this.tabs();
        switch (event.key) {
            case 'ArrowDown':
                this.cycle(1, true);
                break;
            case 'ArrowUp':
                this.cycle(-1, true);
                break;
            case 'Home':
                if (tabs.length > 0) this.choose(tabs[0].key, true);
                break;
            case 'End':
                if (tabs.length > 0) this.choose(tabs[tabs.length - 1].key, true);
                break;
            case 'ArrowLeft':
            case 'ArrowRight':
                if (this.owner() !== 'dialog') return;
                this.dialogs.walkFocus(event.key === 'ArrowRight' ? 1 : -1);
                break;
            default:
                return;
        }
        event.preventDefault();
        event.stopPropagation();
    }

    /**
     * The shoulders' keyboard half, listened for on the document because the
     * whole point is that it works from wherever the player is — the grid,
     * the footer, a details pane — and not only from the strip.
     *
     * Capture phase so a widget that stops propagation cannot silently eat
     * it, and declined on anything that takes typed text: `E` is a letter of
     * someone's team name before it is a shortcut (`acceptsTypedText`).
     */
    private readonly onDocumentKeydown = (event: KeyboardEvent): void => {
        if (!this.live || event.defaultPrevented || event.isComposing) return;
        if (!this.drives()) return;
        if (acceptsTypedText(event.target)) return;
        const action = this.bindings.actionFor(event, DIALOG_TAB_ACTIONS);
        if (!action) return;
        // A room walked in says what the same key does there ("E Sit down"), and then it does that.
        if (event.target instanceof Element && event.target.hasAttribute('data-pmd-interact-owner') && this.bindings.actionFor(event, [INPUT_ACTIONS.HOME_INTERACT])) return;
        event.preventDefault();
        event.stopPropagation();
        this.cycle(action === INPUT_ACTIONS.DIALOG_TAB_NEXT ? 1 : -1);
    };

    // ─── commands ───

    /** One tab along, wrapping — the ends are where a cycle is most useful. */
    private cycle(delta: 1 | -1, fromStrip = false): void {
        const tabs = this.tabs();
        if (tabs.length < 2) return;
        const at = tabs.findIndex(tab => tab.key === this.selected());
        const next = tabs[(Math.max(0, at) + delta + tabs.length) % tabs.length];
        this.choose(next.key, fromStrip || this.holdsFocus());
    }

    /**
     * Select a tab and put focus where the player can keep going from.
     *
     * `keepInStrip` is "the press came from the strip" — a click, an arrow on
     * a tab, a shoulder pressed while a tab had focus. Everything else came
     * from inside the panel that is about to be destroyed, and focus has to
     * be re-homed or it falls to `<body>` and the next press does nothing.
     */
    protected choose(key: K, keepInStrip: boolean): void {
        if (key === this.selected()) {
            if (keepInStrip) this.focusSelectedTab();
            return;
        }
        this.selectedChange.emit(key);
        this.blip();
        // After the next render, never now: the panel to focus into does not
        // exist yet — this press is what builds it.
        // An overlay re-homes focus itself (see "Outside a dialog").
        if (!keepInStrip && this.owner() !== 'dialog') return;
        afterNextRender(() => (keepInStrip ? this.focusSelectedTab() : this.focusPanel(key)), {
            injector: this.injector,
        });
    }

    // ─── internals ───

    /** Is this strip the one the player's input is for right now? */
    private drives(): boolean {
        return this.owner() === 'overlay'
            ? !this.dialogs.hasOpenDialogs()
            : this.dialogs.drivesInput(this.host.nativeElement);
    }

    private holdsFocus(): boolean {
        return this.host.nativeElement.contains(this.documentRef.activeElement);
    }

    private focusSelectedTab(): void {
        this.host.nativeElement
            .querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
            ?.focus();
    }

    /**
     * Into the new panel, on the first thing that can hold focus — for the
     * grid dialogs that is the grid's own roving cell, which is exactly where
     * the player was before the switch. The selected tab is the fallback, for
     * a panel that is still empty (a list whose data arrives from RxDB a beat
     * later) or holds nothing focusable at all.
     */
    private focusPanel(key: K): void {
        const panel = this.documentRef.getElementById(this.panelId(key));
        const target = panel?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        if (target) target.focus();
        else this.focusSelectedTab();
    }

    private registerPad(): void {
        this.gamepad.registerAction(PAD.PREV, {
            gamepad: { buttons: [...this.bindings.buttonsFor(INPUT_ACTIONS.DIALOG_TAB_PREV)] },
        });
        this.gamepad.registerAction(PAD.NEXT, {
            gamepad: { buttons: [...this.bindings.buttonsFor(INPUT_ACTIONS.DIALOG_TAB_NEXT)] },
        });
    }

    /** The same navigate blip the dialog walk and the game menus play. */
    private blip(): void {
        this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
    }
}
