import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    afterRenderEffect,
    computed,
    contentChild,
    effect,
    inject,
    input,
    linkedSignal,
    untracked,
    viewChild,
} from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { MediaMatcher } from '@angular/cdk/layout';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { PmdDialogLists } from '../../cursor-list/pmd-dialog-lists';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { AutoScrollOverflowDirective } from '../../../directives/auto-scroll-overflow.directive';
import { applyDialogName } from '../../../../core/services/dialog/dialog-name';
import { UI_TEXT } from '../../../../core/services/i18n/ui-text';
import { FootPager } from './foot-pager';
import { PmdDialogFootRowDirective } from './pmd-dialog-foot-row.directive';
import { PmdDialogFrameName, PmdDialogScrollDirective, pinnedInsets, revealInRegion } from './pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../scrollbar/pmd-scroll-shell.component';
import { FrameHeightSmoother, PmdDialogFrameMotion } from './frame-height-smoother';
import { trackMediaQuery } from '../../hover-detail/pmd-pointer-media.service';
import { UI_DIALOG_FILL_QUERY, UI_SHORT_SCREEN_QUERY } from '../../../config/ui-scale.config';

/**
 * The one dialog panel. Every game dialog projects into this frame
 * instead of hand-rolling the chrome (edge, panel background, header and
 * footer bands, MD font) — restyling the game's dialogs means editing THIS
 * component, not seventeen copies. `variant="classic"` is the old green
 * 9-slice the main menu used to wear (no caller today); the default is the
 * modern panel (see the styles).
 *
 * It is a PANEL, not a dialog: the `role="dialog"` belongs to the CDK
 * container this frame sits inside, and so does the accessible name. Pass
 * the name as `label` (it falls back to `title`) and the frame forwards it
 * to the container — see `applyDialogName`. A frame used outside a CDK
 * dialog (the home editor's palette) carries its own role and is untouched
 * by this.
 *
 * Slots:
 * - `[pmdDialogHeader]` — projected above the body (tab strips, custom
 *   headers). For the common plain-title case pass the `title` input
 *   (and optional `subtitle`) instead.
 * - default — the body. It is the flex-grow scroll region, so a
 *   fixed-height dialog scrolls its content while the frame stays put.
 * - `[pmdDialogFooter]` — pinned below the body (confirm rows, hints).
 *   A footer that is only a live region with nothing in it right now (the
 *   Trade Post's notice line) sets `quietFooter`: the band is not drawn and
 *   takes no height, and the region stays in the DOM for the next notice.
 *
 * ## The pager in the footer
 *
 * A dialog's page rail (`app-pmd-cursor-rail`) stands in the footer when the
 * dialog has one with room for it (owner, 2026-12-22), as the shared pager of
 * a dialog with two lists always has. The consumer writes the rail under its
 * list and does nothing else: `FootPager` moves it, and has the conditions. A
 * dialog may also project a rail into the footer itself (the register, the
 * Guild Roll).
 *
 * The rail and what the dialog projects share ONE row (owner, 2026-12-31: the
 * footer "takes up way too much height ... perhaps the refresh button can be in
 * the same row?"): the rail in the middle of what is left, the buttons at the
 * end, on two rows only where they do not fit on one. A line that comes and
 * goes (a notice) would push the buttons about, so it says `data-pmd-foot-line`
 * and is a row of its own under them; so is a footer that is one paragraph.
 *
 * A footer with nothing to see in it, such as a rail of one page over an empty
 * notice, draws no band (`bare-foot`), as `quietFooter` does when the dialog
 * knows it beforehand.
 *
 * ## The X: the one Close
 *
 * Inside a CDK dialog the frame draws its own close button, an X in the
 * top-right corner (`data-pmd-frame-close`, named by `dialog_frame.close`).
 * So a consumer no longer projects a footer whose only job is "Close": that
 * is the X's, and two buttons named Close in one dialog is one too many for
 * a screen reader and for a Playwright locator alike (#3392). A footer
 * keeps the actions that DO something (Confirm, Buy, Leave the dungeon).
 *
 * - It sits IN the header row (owner, 2026-11-03: "The header of dialogs
 *   also needs to contain the 'X' close button. Right now the 'X' close
 *   button is floating separate of the header so its not aligned/scaling to
 *   the header correctly"): the frame is a grid, and the X takes the head
 *   row's second column, top-aligned to the row's FIRST line and sized in
 *   chrome px with it. A one-line header (a title) is centred on the X; a
 *   header of several rows (title, subtitle, tabs, a filter strip) keeps
 *   the X beside its first row instead of floating it to the middle. It still renders LAST in the template, after the foot: grid
 *   placement moves it on screen without moving it in the DOM, and DOM
 *   order is what keeps it out of the way: the CDK's `first-tabbable`
 *   autofocus and every `cdkFocusInitial` land where they always did, and
 *   Tab reaches the X after the footer.
 * - The d-pad and arrow walk skip it (`FOCUSABLE_SELECTOR` in
 *   `dialog.service.ts`): B and Escape already close, so a pad player never
 *   needs to stand on it. Tab, Shift+Tab and a pointer reach it. The one
 *   exception is `explicitClose` (below), where B closes nothing.
 * - It shows only under a `DialogRef`, with `closable` true and the
 *   dialog not opened with `disableClose`. A dialog that switches
 *   `disableClose` at runtime binds `[closable]` to the same state, because
 *   `DialogRef.disableClose` is no signal (the dungeon gate's entry step,
 *   the restaurant's editor, the story box, which is advanced, never
 *   closed). The press re-checks `disableClose` anyway, because
 *   `DialogRef.close()` itself ignores it.
 * - `explicitClose` is the dialog that must not close by accident but may
 *   close on purpose (the Expeditions In Progress dialog, #6130): it is
 *   opened with `disableClose`, so Escape, the pad's B and a backdrop click
 *   do nothing (the CDK's and `DialogService`'s handling of `disableClose`,
 *   untouched here), and the player leaves by one of its actions or the X.
 *   With `explicitClose` and `closable` both true the X shows under a
 *   `DialogRef` despite `disableClose`, a press calls `ref.close()`
 *   (result `undefined`) despite it, and the X carries
 *   `data-pmd-frame-close-walk`, which makes it a stop in the d-pad and
 *   arrow walk, because a pad player must still reach Close. It keeps
 *   `data-pmd-frame-close`, stays last in the DOM (so autofocus and the
 *   focus trap are unchanged) and draws the global game ring like any
 *   other control. With `explicitClose` false (the default) nothing here
 *   differs.
 * - Its column is its own, so a title never runs under it, and the body
 *   (with its scrollbar) always starts below the header row. A dialog that
 *   titles itself in the body has a header row holding only the X; passing
 *   `title` (Settings does) or moving its heading into `[pmdDialogHeader]`
 *   puts the title beside it. That is a rule, not advice: the hub audit of
 *   2026-11-06 found the Bank, Play Together and the Quiz Tent's confirm
 *   spending a ~70px phone row on the X alone. A dialog with no X is held
 *   to it too: on a phone the title row's band is drawn either way, over
 *   whatever the body starts with (the save dialogs' titles, 2027-01-01).
 *   `dialog-close-affordance.spec.ts` fails any frame whose heading is not
 *   a top-level `[pmdDialogHeader]` child or `title`.
 *
 * ## Who gets the height
 *
 * The body does. The chrome yields. That is a rule with teeth here, not a
 * hope: head and foot are wrapped in frame-owned regions that size to
 * their CONTENT and are capped at `30dvh` of the real viewport each, so a
 * body inside a frame at its own 92dvh cap can never be squeezed below
 * ~32dvh no matter what a consumer projects into the slots.
 *
 * Before that cap existed the chrome took its content size first and the
 * body got whatever was left, which on a landscape phone was measurably
 * nothing: Kangaskhan storage rendered a 91px footer over a 122px body and
 * its vault list showed ZERO rows (probe, 2026-09-12). A consumer that
 * wants a taller header still gets it — the cap is a ceiling, not a
 * reservation.
 *
 * Head and foot have a cap each, in two rules, so the foot's can come down
 * on its own once the footers allow it (#3392). It is still 30dvh, because
 * the tallest footer left after the footer sweep fills that already. Measured
 * 2026-11-04 on the e2e build at 2560x1440 and 844x390, English unless
 * named; the tallest state of each dialog:
 *
 * - the visit dialog, signed out in an account home with a door notice up:
 *   21.5dvh and 29.9dvh. In Spanish 22.4dvh and 31dvh, in Japanese 36dvh and
 *   50dvh, so the cap already clips Go home there;
 * - the Kecleon shops, Refresh's notice up: 14.4dvh and 19.9dvh;
 * - Kangaskhan storage: 9.3dvh and 12.8dvh;
 * - the Play Yard at a chess game: 8.1dvh and 11.2dvh (15dvh in Japanese);
 * - Spinda's lobby, seated at the table: 7.6dvh and 10.5dvh.
 *
 * Before the sweep the tallest measured footer was ~24dvh. The visit
 * dialog's owner row (`.visited`, an async account visit only) was not
 * among the states measured then.
 *
 * The X costs at most its own header row (none when the dialog has a
 * title, which is at least as tall), so moving a dialog's Close out of its
 * footer and into the X gives the body that footer's height back.
 *
 * The corollary for consumers: a footer must not reserve a fixed block for
 * text it does not currently hold. Size it to its content (a `max-height`
 * for the longest case, `flex: 0 1 auto` so it yields) and let it collapse
 * when it is empty.
 *
 * `--pmd-dialog-chrome-max` on the frame element raises the cap, and
 * **nothing in the app sets it** — `dialog-chrome-budget.spec.ts` asserts
 * that the list of dialogs raising it is empty, and a new one has to argue
 * for itself there.
 *
 * The argument to beat is the one that did not survive contact.
 * `team-management-dialog` raised it on the grounds that its header is a
 * control panel — eight filters, a tab strip, a rank card, all interactive
 * — and that clipping a control puts it out of reach, which is worse than a
 * short list. Both halves are true and the conclusion was still wrong:
 * uncapping the chrome did not make the controls reachable, it made the
 * LIST unreachable. Measured on a build of that code, the roster body was
 * 28 device px at 1920x1080 and exactly 0 on a landscape phone — a panel of
 * filters over a list with no rows in it. The fix was to stop asking the
 * header to hold eight controls (they fold into the body behind one
 * disclosure), not to let the header have the screen. If a header genuinely
 * cannot fit, that is the shape to reach for first.
 *
 * Scroll ownership is structural, not conventional: exactly one element
 * per dialog owns vertical scrolling, declared via the `scroll` input.
 * `scroll="body"` (default) — the frame body is the scroller and no body
 * child may be one. `scroll="child"` — a consumer element inside the body
 * (`flex: 1; min-height: 0; overflow-y: auto`) owns it and the frame
 * forces the body to `overflow-y: hidden`, so a second (double) vertical
 * scrollbar cannot appear no matter how the available space rounds —
 * inside a zoomed pane the computed heights are fractional and used to
 * round the body a pixel past its content, growing a phantom body bar
 * next to the child's. `scroll="none"` — nothing in the dialog scrolls at
 * all, because a cursor list windows its rows instead of scrolling them
 * (docs/design/29-retro-lists.md). `dialog-scroll-ownership.spec.ts`
 * audits every consumer against this contract.
 *
 * A body that owns the scroll also AUTO-scrolls it: the frame binds
 * `appAutoScrollOverflow` to `scroll === 'body'`, so a body taller than its
 * frame dwells, travels to the bottom, dwells, and rewinds, instead of
 * hiding its tail behind a scrollbar nobody noticed. The binding — rather
 * than a bare attribute — is what keeps the other two modes intact: with it
 * false the directive writes no inline overflow at all, and the `hidden`
 * this component's stylesheet gives `scroll="child"`/`scroll="none"` stands.
 * A `scroll="child"` consumer that wants the same behaviour puts the
 * directive on its own scroller; the frame cannot see inside projection.
 *
 * …and the one scroller is also keyboard-operable (WCAG 2.1.1): its custom
 * scrollbar is the focus stop, and the d-pad and arrow keys move the native
 * scroll position through `DialogService`. The content container itself never
 * takes focus or receives a focus ring. The frame wraps its body in
 * `PmdScrollShellComponent`; a `scroll="child"` consumer wraps its own
 * `appPmdDialogScroll` region the same way. `dialog-scroll-ownership.spec.ts`
 * holds each dialog to one owner.
 *
 * Sizing stays with each dialog: style the `app-pmd-dialog-frame`
 * element (width/height/max-*) from the consuming component's own css.
 * The frame owns look, never layout size.
 *
 * ## `size="full"` — the dialog that is a WORKSPACE
 *
 * The exception to the line above, and it is one modifier rather than a
 * per-dialog override because "take the screen" is not a size, it is a
 * KIND of dialog. A board game, a map, an editor canvas: surfaces whose
 * content has a shape of its own and wants every pixel the viewport can
 * spare. `size="full"` sets width/height to the frame's OWN caps — the
 * same `--pmd-dialog-room-w/h` (96dvw x 92dvh within the overlay gutter,
 * x `--ui-dialog-zoom-inv`) expressions max-width and
 * max-height already carry — so a full dialog claims exactly the space the
 * frame was always willing to give it, and adding a cap in one place still
 * moves both.
 *
 * It also cuts the frame's `14px 18px` padding to `6px 8px`. On a content
 * dialog that padding is the breathing room around a list; on a full one
 * it is 36px of the width the consumer asked for, doubled by the pane zoom
 * — the Play Yard's chess board was the report ("the regular dialog
 * padding gives us not much space to work with", playtest 2026-09-20).
 *
 * `size="screen"` is the same workspace with no margin left at all: the
 * whole viewport, for the 3D editors of the Dev tools. Everything said of
 * `full` here and below holds for it.
 *
 * `size="place"` is `screen` without the window: see the input.
 *
 * Opt IN per state, not per dialog: `table-dialog` binds it to the board
 * phase only, because a full-screen panel holding four menu buttons reads
 * as broken. The input is a string union rather than a boolean for exactly
 * that reason — `[size]="onBoard() ? 'full' : 'auto'"` says what each state
 * is, and leaves room for a third kind without a second flag.
 *
 * ## Filling a phone's screen
 *
 * The owner, on an iPhone 13 Pro held sideways (2026-12-01): Sudowoodo's
 * Wares, the Kecleon shop "and many other places" had no room, because a
 * title, a tab strip and a footer each kept their row while the list between
 * them got what was left. "At a certain height level, maybe we should just
 * allow scrolling the entire contents of the dialog [...] the x button and
 * header title can remain, that would be the only fixed spot [...] maybe
 * make them take up the entire screen space too instead of having padding".
 *
 * So on a screen `UI_DIALOG_FILL_QUERY` matches (500px of height or width or
 * less: a phone either way up; the constant's doc has the arithmetic), every
 * dialog's frame is in FILL mode (`pmd-frame-fill` on the host):
 *
 * - It is the whole safe area: `--pmd-dialog-fill-w/h` (styles.scss, the
 *   viewport less each `env(safe-area-inset-*)`), and the overlay wrapper
 *   drops its 16px gutter for the insets alone, so nothing of the scene
 *   shows round it and nothing of it is under a notch or the home bar. It
 *   sits over the touch deck and the chat (every dialog does: the CDK's
 *   overlay is above both in `--pmd-z-*`).
 * - Held upright, the title, the X and the footer stay put (the footer since the owner's
 *   2026-12-29: "header and footer span the full width; when the dialog fills
 *   the screen the footer is at the bottom of the screen and the body takes
 *   the space between; when the content is taller, the body scrolls between a
 *   fixed header and footer"). The head, the body and the foot are
 *   wrapped in one column (`.frame-column`, `display: contents` everywhere
 *   else, so the grid above is untouched there), and in fill mode that
 *   column is the dialog's ONE scroller: a money line, a tab strip such as
 *   Buy / Sell and the content go by together. The title, the
 *   frame's own or the heading the dialog projects as a top-level
 *   `[pmdDialogHeader]` child, pins to the column's top; the X is outside
 *   the column on the title's row and never scrolls. A header child whose
 *   heading has a block of its own beside something else names itself the
 *   title row with `data-pmd-frame-pin`, and that whole row pins (Set Out:
 *   the title, and List / Map beside it or under it).
 *   A row that holds the heading AND a tab strip, so a wide screen has them
 *   on one line, says `data-pmd-frame-split` (the Register). Held upright,
 *   it gives up its box: the heading alone pins beside the X, and what was
 *   with it is a row of its own under that, the column's full width. Pinned
 *   whole, the tabs had only the room left of the X and the title sat out of
 *   line with it (owner, 2026-12-23). On its side the row stays one line. A
 *   strip that is a `[pmdDialogHeader]` child of its own, as most dialogs
 *   have it, is that full-width row already and needs nothing.
 *   A dialog's own `:host` width does not reach the frame, but it does
 *   size the pane, so a host that caps its width gives it up in fill mode
 *   (the handbook's `JournalDialogComponent`).
 * - The footer sticks to the column's bottom edge as the title sticks to its
 *   top, and the scrollbar runs between the two, so both are the screen's
 *   full width. The column's scroll padding is their two heights, measured
 *   (`trackPinned`), so what takes focus stops clear of both.
 *   Both bands go on past the safe area to the screen's own edges, under a
 *   notch, a round corner and the home bar, while what is in them stays
 *   inside it (`::before` and `::after`).
 *   Where the two would take more than `PINNED_MAX_SHARE` of the height
 *   between them (the largest text), the footer comes after the content and
 *   scrolls with it. It is still at the foot of the screen when the content
 *   is short.
 *   Buttons that end a dialog but have to stay in its body (a form's Save)
 *   say `appPmdDialogFootRow`, and are that footer there.
 * - On a SHORT screen (`fill-low`: `UI_SHORT_SCREEN_QUERY`, a phone held
 *   sideways) only the X stays put. The title row, the header's extras, the
 *   body and the footer all scroll in the one column, whatever share they
 *   take (owner 2027-01-01, of Set Out held sideways: "can't scroll the
 *   middle section much. At low heights, i thought we made our dialogs like
 *   this make the footer included in the scrollable content instead"). Until
 *   then this hung on `PINNED_MAX_SHARE`, and the slimmer footers of
 *   2026-12-31 had put every dialog back under it. The title is
 *   `position: sticky` there too, with no `top`, so it does not stick and is
 *   still the row `pinnedRow` measures. What takes focus stops below the X
 *   (`--pmd-frame-pin-cover`), and a phone turned either way keeps what has
 *   focus in view, in the content or the footer, where it was in view before
 *   the turn. An editor or a place (`size="screen"`,
 *   `size="place"`) is one screen already and keeps its rows.
 * - The column is `appPmdDialogScroll`, so its bar is the custom one, a
 *   focus stop, and the d-pad and arrows scroll it (`DialogService`) like
 *   any body; the body's own region and its auto-scroll stand down.
 * - A body that scrolls (`scroll="body"`) or owns a child scroller
 *   (`scroll="child"`) is its content's height. A cursor list
 *   (`scroll="none"`) or a workspace
 *   (`size="full"`) windows itself to a definite box, so its body is exactly
 *   the screen between the title and the footer: scroll down to it and every
 *   row it shows is on screen. A workspace whose action row is
 *   part of the work (a shelf and the button that unpacks it) says
 *   `fillBody="rest"` instead: its body takes what the column has left, so
 *   the whole dialog is one screen, down to a floor it states.
 *   A workspace that is a scroller of
 *   its own (`size="full"` with `scroll="child"`, the handbook's reader)
 *   takes only what is left under the title and the header's extras
 *   instead, so the column does not scroll at all: one scroller, one bar.
 *   On a short screen the footer is no part of that one screen: it is the
 *   next thing down, and the body has its room. A body that scrolls there
 *   (`scroll` "body" or "child") is its content's height instead.
 * - A dialog whose footer is its next step says `pinFooter`: held upright the
 *   footer then stays put even over that share
 *   (Spinda's Café: Solo, Open the doors, Plan day 2).
 * - A dialog that is not a panel opts out with `phoneLayout="keep"`: the
 *   story box, which sits at the bottom of the scene it narrates.
 *
 * It is a class from a `MediaMatcher` signal rather than a media query in
 * the stylesheet, because the scroll regions are directive state, and one
 * source keeps the two from disagreeing for a frame.
 *
 * ## Height changes: held, then eased once
 *
 * The owner, 2026-09-29: "All dialogs in pmd online are a little jarring
 * when switching tabs/content takes up different space when items are
 * loading in. It makes the dialog container flicker as it expands to fit
 * the content." A tab switch destroys one panel and mounts the next empty; a
 * store fills it a frame or three later; each of those was a resize, and the
 * frame — centred in its pane — jumped at both edges for every one.
 *
 * So inside a CDK dialog the frame HOLDS its height while its content
 * changes, waits for the content to go quiet, and then eases (180ms
 * ease-out) to where it settled, in one move. Growth goes as soon as the
 * content is quiet; shrinking waits a little longer, because a panel is
 * most often short because it has not loaded yet. Under
 * `prefers-reduced-motion` it is the same hold and the same wait with the
 * ease taken out: one change instead of several, never an animation.
 * `FrameHeightSmoother` is the machine and `DIALOG_RESIZE`
 * (`shared/config/dialog-motion.config.ts`) holds its numbers.
 *
 * The approach — animate to each settled height — was chosen over the
 * other obvious one, holding the frame at the tallest height it has ever
 * shown for the life of the dialog. That one never moves on a tab switch,
 * but a dialog with phases (the Play Yard's menu, then its full-screen
 * board, then the menu again) would keep four buttons in a board-sized
 * panel, which reads as broken; and it cannot help the first time a panel
 * loads, which is the growth the owner reported.
 *
 * What it costs consumers: nothing, and nothing to opt into. The frame
 * measures what its stylesheet — and yours — would make it, with its own
 * inline height lifted, so a fixed-height dialog measures the same every
 * time and never moves, `size="full"` measures its caps, and a dialog that
 * switches between those states eases between them. Two consequences worth
 * knowing:
 * - for up to ~200ms after content grows, the body is shorter than its
 *   content. The scroll region holds its scrollbar where it was until the
 *   frame settles (`PmdDialogFrameMotion`), so that moment never grows a
 *   bar or re-wraps the text;
 * - the frame carries an inline `height`. Style it from your stylesheet as
 *   before; that is exactly what gets measured.
 */
/** The most of an upright phone's screen the fixed title and footer may take between them. */
export const PINNED_MAX_SHARE = 0.5;

@Component({
    selector: 'app-pmd-dialog-frame',
    standalone: true,
    imports: [
        PmdCursorRailComponent,
        AutoScrollOverflowDirective,
        PmdDialogScrollDirective,
        PmdScrollShellComponent,
        LibGameButtonDirective,
    ],
    providers: [PmdDialogLists, PmdDialogFrameName, PmdDialogFrameMotion],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.scroll-child]': "scroll() === 'child'",
        '[class.scroll-none]': "scroll() === 'none'",
        '[class.size-full]': "size() !== 'auto' && size() !== 'panel'",
        '[class.size-screen]': "whole()",
        '[class.size-place]': "size() === 'place'",
        '[class.size-panel]': "size() === 'panel'",
        '[class.closable]': 'showClose()',
        '[class.classic]': "variant() === 'classic'",
        '[class.quiet-foot]': 'quietFooter()',
        '[class.foot-pager]': 'lists.footPager()',
        '[class.foot-shared]': 'lists.footPager() || (lists.multiple() && lists.pageCount() > 1)',
        // A phone's screen, filled (UI_DIALOG_FILL_QUERY): see "Filling a
        // phone's screen". styles.scss keys the overlay wrapper's gutter on it.
        '[class.pmd-frame-fill]': 'filled()',
        '[class.fill-body-rest]': "fillBody() === 'rest'",
        '[class.body-foot]': 'filled() && !!footRow()',
        '[class.fill-upright]': 'filled() && upright()',
        '[class.fill-low]': 'low()',
        // The height is still settling (held or easing, `FrameHeightSmoother`).
        // An attribute, not a class: the smoother watches its own classes.
        // A boss scene reads it to frame around the box it is going to be
        // (`storyBoxAtRest`, scene-covers.ts).
        '[attr.data-settling]': "motion.settling() ? '' : null",
    },
    template: `
        <!-- The column: display: contents (no box at all) until the frame
             fills a phone's screen, where it is the ONE scroller and the
             title pins to its top (see "Filling a phone's screen"). -->
        <app-pmd-scroll-shell class="frame-column-shell" fill>
            <div #column class="frame-column" [appPmdDialogScroll]="filled() && size() !== 'place' && !(whole() && scroll() === 'child')">
                <div class="frame-head">
                    @if (title()) {
                        <h2 class="frame-title">{{ title() }}</h2>
                    }
                    @if (subtitle()) {
                        <p class="frame-subtitle">{{ subtitle() }}</p>
                    }
                    <ng-content select="[pmdDialogHeader]" />
                </div>
                <div class="frame-head-band" aria-hidden="true"></div>
                <app-pmd-scroll-shell class="frame-body-shell" fill>
                    <div
                        class="frame-body"
                        [appAutoScrollOverflow]="scroll() === 'body' && !filled()"
                        [appPmdDialogScroll]="scroll() === 'body' && !filled()">
                        <ng-content />
                    </div>
                </app-pmd-scroll-shell>
                <div #foot class="frame-foot">
                    @if (lists.multiple()) {
                        @if (lists.active(); as active) {
                            <app-pmd-cursor-rail
                                [list]="active"
                                [label]="active.ariaLabel()"
                                [consolidated]="true" />
                        }
                    }
                    <ng-content select="[pmdDialogFooter]" />
                </div>
            </div>
        </app-pmd-scroll-shell>
        @if (showClose()) {
            <button
                type="button"
                libGameBtn
                variant="ghost"
                class="frame-close"
                data-pmd-frame-close
                [attr.data-pmd-frame-close-walk]="explicitClose() ? '' : null"
                [attr.aria-label]="closeLabel()"
                (click)="closeFromX()">
                <svg class="frame-close-glyph" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
                    <path
                        d="M2 2 10 10M10 2 2 10"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="square" />
                </svg>
            </button>
        }
    `,
    // Two sheets, because the 12 kB anyComponentStyle budget (angular.json) is
    // each sheet's and not the component's: the panel, then what a phone's
    // screen, a place, a docked panel and the shared footer row change in it.
    // The second comes after the first in the page, so it wins at equal weight.
    styles: [
        `
            :host {
                /* A grid, not a flex column, for ONE reason: the X. It sits
                   in the header row (column 2), top-aligned to the first
                   line and sized with it, while staying LAST in the DOM
                   (see "The X: the one Close" for why DOM order matters).
                   Rows: head / body / foot. The body's 1fr row is what the
                   max-height clamps: grid re-resolves flexible tracks
                   against a max-height (css-grid §12.7.1), so the body
                   still takes all the free space and the chrome still
                   yields, as the flex column did. */
                display: grid;
                grid-template-columns: minmax(0, 1fr) auto;
                grid-template-rows: auto minmax(0, 1fr) auto;
                grid-template-areas:
                    'head close'
                    'body body'
                    'foot foot';
                column-gap: var(--ui-space-4, 8px);
                box-sizing: border-box;
                /* Never wider or taller than the real viewport.
                 *
                 * Consumers set a fixed px width (440px is the common one) and
                 * the pane then multiplies it by the pane zoom
                 * (--ui-magnification — see shared/config/ui-scale.config.ts).
                 * On a portrait phone that is at the legibility floor, 1.3,
                 * so a 440px dialog renders at 572 CSS px — into
                 * a 390px-wide screen. It overflowed off the right edge with
                 * nothing to scroll, which is why portrait was unusable while
                 * landscape (844px wide) looked fine.
                 *
                 * max-width beats the consumer's width, so this caps all of
                 * them from one place. The caps are 96dvw x 92dvh, less
                 * wherever the overlay gutter and a notch's safe area take
                 * more (--pmd-dialog-room-w/h, styles.scss), so a capped
                 * dialog fits inside its padded overlay wrapper. Viewport
                 * lengths are multiplied by the zoom inside a zoomed pane,
                 * hence the --ui-dialog-zoom-inv factor. */
                max-width: calc(var(--pmd-dialog-room-w, 96dvw) * var(--ui-dialog-zoom-inv, 0.3333));
                max-height: calc(var(--pmd-dialog-room-h, 92dvh) * var(--ui-dialog-zoom-inv, 0.3333));
                /* Positioning context for floated adornments (speaker
                   portraits, advance hints) — they anchor to the frame and
                   escape the body scroll clip */
                position: relative;
                /* The modern panel (owner, 2026-11-03: "a more nice subtle
                   outline and rounded corners"): a soft hairline, a rounded
                   corner and a gentle navy gradient. Every length is CHROME
                   (styles.scss --ui-chrome), so a 1440p pane draws a 2px
                   edge rather than a 4px one. --pmd-dialog-frame-bg still
                   overrides the fill (the story text box runs 0.95). The
                   ornate 9-slice is variant="classic". */
                --pmd-frame-edge: calc(1px * var(--ui-chrome, 1));
                --pmd-frame-radius: calc(12px * var(--ui-chrome, 1));
                --pmd-frame-pad-y: calc(12px * var(--ui-chrome, 1));
                background: var(
                    --pmd-dialog-frame-bg,
                    linear-gradient(180deg, rgba(28, 42, 84, 0.98), rgba(14, 21, 44, 0.98))
                );
                border: var(--pmd-frame-edge) solid rgba(168, 192, 255, 0.4);
                border-radius: var(--pmd-frame-radius);
                box-shadow:
                    0 calc(6px * var(--ui-chrome, 1)) calc(24px * var(--ui-chrome, 1)) rgba(0, 0, 0, 0.5),
                    inset 0 var(--pmd-frame-edge) 0 rgba(255, 255, 255, 0.06);
                padding: var(--pmd-frame-pad-y) var(--pmd-dialog-pad-x);
                /* The horizontal half of that padding, restated for the body's
                   scroll shell, which takes the inline-end side of it and puts
                   it between the content and the bar so the bar can sit
                   against the border. A consumer that restyles the frame's
                   padding restates this with it (story-text-dialog). */
                --pmd-dialog-pad-x: calc(16px * var(--ui-chrome, 1));
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: white;
                image-rendering: pixelated;
                /* The X's square: chrome-sized so it matches the header row
                   at every magnification, never under the WCAG 2.5.8 24 CSS
                   px minimum (--ui-target-min is stated in real px). */
                --pmd-frame-close-size: max(var(--ui-target-min, 24px), calc(28px * var(--ui-chrome, 1)));
            }

            /* The ornate frame (the main menu's 9-slice), for a surface that
               belongs to the main menu scene or the personality quiz. */
            :host(.classic) {
                --pmd-frame-radius: 8px;
                --pmd-frame-pad-y: 14px;
                --pmd-dialog-pad-x: 18px;
                background: var(--pmd-dialog-frame-bg, rgba(16, 24, 48, 0.97));
                /* Solid white is the fallback until the ui-overlay asset
                   loader publishes --pmd-menu-border (the old green 9-slice) */
                border: 6px solid #f8f8f8;
                border-image: var(--pmd-menu-border);
                box-shadow: none;
            }

            /* A finger gets the full 44 CSS px (2.5.5), not the 24px minimum. */
            @media (pointer: coarse) {
                :host {
                    --pmd-frame-close-size: max(calc(44 * var(--ui-real-px, 1px)), calc(28px * var(--ui-chrome, 1)));
                }
            }

            /* size="full": claim the caps above instead of sizing to the
               content. Deliberately the SAME two expressions, zoom
               correction included — the caps are still what bounds the
               dialog, this only stops it asking for less than them, so the
               pair can never disagree about what "as big as allowed" is.

               (width/height, not min-*: a consumer's own
               app-pmd-dialog-frame { width: … } rule is element+attribute
               specificity and would otherwise still win. A consumer that
               sizes itself for its OTHER states writes that rule as
               :not(.size-full) — table-dialog does — so the two are never
               both trying to be true.)

               The padding cut is the other half: 14px 18px is right around
               a list and is pure loss around a board, and inside a pane at
               zoom 3 those 18px are 54 device px per side. */
            :host(.size-full) {
                width: calc(var(--pmd-dialog-room-w, 96dvw) * var(--ui-dialog-zoom-inv, 0.3333));
                height: calc(var(--pmd-dialog-room-h, 92dvh) * var(--ui-dialog-zoom-inv, 0.3333));
                --pmd-frame-pad-y: calc(6px * var(--ui-chrome, 1));
                --pmd-dialog-pad-x: calc(8px * var(--ui-chrome, 1));
                --pmd-frame-foot-pad: var(--ui-space-2, 4px);
            }

            /* The column and its shell are no boxes at all here: their
               children are the grid's items, as if neither existed. They
               become the one scroller only in fill mode (the last rules). */
            .frame-column-shell,
            .frame-column {
                display: contents;
            }

            /* The scrollbar sits at the frame's edge, not inside its padding
               (owner, 2026-10-04). The body's shell takes the inline-end
               padding (--pmd-scroll-shell-bleed, see PmdScrollShellComponent)
               and gives it back as the gap between the content and the bar.

               scroll="body": the shell reserves the bar's column and bleeds.
               scroll="child": the frame body is no scroll region, so its
               shell reserves nothing; instead the shell reaches the border
               and the body keeps the padding on the inside, which is the
               room the consumer's own shell, a child of the body, inherits
               the bleed for. Everything else in the body stays exactly
               where the frame's padding put it.
               scroll="none": no region, so no shell reserves or bleeds. */
            .frame-body-shell {
                --pmd-scroll-shell-bleed: var(--pmd-dialog-pad-x);
            }

            :host(.scroll-child) .frame-body-shell {
                margin-inline-end: calc(-1 * var(--pmd-dialog-pad-x));
            }

            :host(.scroll-child) .frame-body {
                padding-inline-end: var(--pmd-dialog-pad-x);
            }

            /* The chrome regions. Both size to their CONTENT (flex-basis
               auto) and both are CAPPED, which is the whole of this
               component's answer to "the header and footer ate the list".
               Three deliberate choices:

               - flex-shrink: 0, so chrome never shrinks below what it
                 holds. A clipped Close button or half a tab strip is worse
                 than a shorter list, and a shrinking footer is what a
                 flex: 1 1 auto body would produce every time its content
                 overflowed — i.e. constantly.
               - max-height in dvh, so the cap is a fraction of the
                 SCREEN rather than of the panel: it is the same idiom (and
                 the same --ui-dialog-zoom-inv correction) the frame's own
                 max-height uses, and a percentage would resolve against an
                 auto height and be dropped. 30dvh each against the frame's
                 92dvh leaves the body ~32dvh in the worst case.
               - overflow: CLIP (not hidden), so the cap clips instead of
                 letting the overflow paint over the body — while
                 overflow-clip-margin still lets a focus ring out. Every
                 .lib-game-btn draws focus at outline-offset: 2px, and a
                 footer region wraps its buttons tightly, so plain hidden
                 would shave the ring off the app's footer buttons (2.4.11).

               An empty region collapses to nothing on its own: no padding,
               no min-height, no :empty special case to forget. */
            .frame-head,
            .frame-foot {
                display: flex;
                flex-direction: column;
                flex: 0 0 auto;
                min-height: 0;
                min-width: 0;
                overflow: clip;
                overflow-clip-margin: 4px;
            }

            /* The caps, one rule each, so either can move alone. */
            .frame-head {
                max-height: var(
                    --pmd-dialog-chrome-max,
                    calc(30dvh * var(--ui-dialog-zoom-inv, 0.3333))
                );
            }

            /* Not lower, because the visit dialog's footer is 29.9dvh on a
               landscape phone (the class doc has the measurements), and below
               that the cap would clip its Go home. Lower it when that footer
               shrinks, and never raise it past 30dvh. */
            .frame-foot {
                max-height: var(
                    --pmd-dialog-chrome-max,
                    calc(30dvh * var(--ui-dialog-zoom-inv, 0.3333))
                );
            }

            .frame-head {
                grid-area: head;
                align-self: center;
                position: relative;
                z-index: 1;
            }

            .frame-body-shell {
                grid-area: body;
            }

            /* The header BAND (owner, 2026-11-03: "The footer and header for
               dialogs should be a little more apparent"): a faint lighter
               wash under the whole header row, title and X alike, bled to
               the frame's edges with the frame's own top corners and a
               divider under it. A separate element so it can span both
               columns while the head and the X keep theirs. It shows
               whenever the row has anything in it: a title, a projected
               header, or the X alone. */
            .frame-head-band {
                grid-row: 1;
                grid-column: 1 / -1;
                margin: calc(-1 * var(--pmd-frame-pad-y)) calc(-1 * var(--pmd-dialog-pad-x)) 0;
                border-radius: calc(var(--pmd-frame-radius) - var(--pmd-frame-edge))
                    calc(var(--pmd-frame-radius) - var(--pmd-frame-edge)) 0 0;
                background: rgba(255, 255, 255, 0.06);
                border-bottom: var(--pmd-frame-edge) solid rgba(168, 192, 255, 0.28);
                pointer-events: none;
            }

            /* The row's own breathing room, which the band covers: item
               margins count toward a grid track, so the band (stretched to
               the track) ends below them. */
            .frame-head,
            .frame-close {
                margin-block: 0 var(--ui-space-4, 8px);
            }

            /* Nothing in the row at all (no title, no header, no X): no band,
               no row. */
            :host(:not(.closable)) .frame-head:empty,
            :host(:not(.closable)) .frame-head:empty + .frame-head-band {
                display: none;
            }

            /* The body starts a step below the band. */
            .frame-body-shell {
                margin-top: var(--ui-space-4, 8px);
            }

            :host(:not(.closable)) .frame-head:empty ~ .frame-body-shell {
                margin-top: 0;
            }

            /* The footer band: the same wash and divider, above it, bled to
               the frame's bottom corners. An empty footer collapses and
               draws nothing. It is as tall as its row of buttons and a
               little air: the rest of the height is the list's. */
            .frame-foot {
                grid-area: foot;
            }

            .frame-foot:not(:empty) {
                margin: var(--pmd-frame-foot-pad, var(--ui-space-3, 6px)) calc(-1 * var(--pmd-dialog-pad-x))
                    calc(-1 * var(--pmd-frame-pad-y));
                padding: var(--pmd-frame-foot-pad, var(--ui-space-3, 6px)) var(--pmd-dialog-pad-x);
                border-top: var(--pmd-frame-edge) solid rgba(168, 192, 255, 0.28);
                border-radius: 0 0 calc(var(--pmd-frame-radius) - var(--pmd-frame-edge))
                    calc(var(--pmd-frame-radius) - var(--pmd-frame-edge));
                background: rgba(255, 255, 255, 0.04);
            }

            /* quietFooter: a footer with nothing to show draws no band and
               gives the body its height; what it projects stays in place
               (a live region must be in the DOM before its text arrives). The
               classic frame has no footer band either. */
            :host(:is(.quiet-foot, .bare-foot, .classic)) .frame-foot:not(:empty) {
                margin: 0;
                padding: 0;
                border: 0;
                background: none;
            }

            /* The classic frame keeps its old flat chrome: no bands. */
            :host(:is(.classic, .pmd-frame-fill)) .frame-head-band {
                display: none;
            }

            /* The X (see "The X: the one Close"): in the header row's own
               column, at the TOP of the row, so it stays beside the first
               line when the head holds several rows (a title over tabs).
               A one-line head is shorter than the X, and the head's own
               align-self: center then centres the title on it, so the
               common case still lines up and scales with the title. The look is the
               lib ghost button's (hover gives it the secondary wash) and the
               focus ring is the lib's; nothing here styles a state. The
               padding is only the inset ring's room, so the ring is never
               painted on the glyph. */
            .frame-close {
                grid-area: close;
                align-self: start;
                justify-self: end;
                position: relative;
                z-index: 1;
                width: var(--pmd-frame-close-size);
                height: var(--pmd-frame-close-size);
                min-height: 0;
                box-sizing: border-box;
                padding: var(--lib-game-ring-clearance);
                border-radius: var(--ui-radius-sm, 4px);
                color: inherit;
            }

            /* The glyph fills the content box, so it grows with the button
               at every scale (Pokemon-MD has no multiplication sign). */
            .frame-close-glyph {
                display: block;
                width: 100%;
                height: 100%;
            }

            /* Its size and weight are every window title's (styles.scss). */
            .frame-title {
                margin: 0;
                /* Screen space re-rounds 'normal' at every used size
                   (ui-scale.config.ts): state the box. */
                line-height: 1.1;
            }

            .frame-subtitle {
                margin: var(--ui-space-2, 4px) 0 0;
                font-size: max(var(--ui-text-floor, 0px), 11px);
                opacity: 0.75;
            }

            .frame-body {
                /* flex: 1 is 1 1 0%: the body claims ALL the free space
                   and contributes nothing to the frame's own shrinking. That
                   is only safe because the chrome above is capped — with
                   uncapped chrome, "free space" is whatever the header and
                   footer did not want, and a body with a zero basis takes
                   exactly that, down to nothing. */
                flex: 1;
                min-height: 0;
                overflow-y: auto;
                /* Now that the frame is capped to the viewport, anything with
                 * an irreducible width (grid tables, long unbroken names) has
                 * to be reachable by panning rather than clipped off-screen. */
                overflow-x: auto;
                /* Momentum scrolling + don't hand the gesture to the page
                 * behind the dialog when the body hits its end. */
                -webkit-overflow-scrolling: touch;
                overscroll-behavior: contain;
                /* The CDK pane sets touch-action on the backdrop; the body
                 * must still take vertical drags or the dialog is unreadable
                 * on a phone (the reported "can't scroll to the content"). */
                touch-action: pan-x pan-y;
                /* Flex column so a body child can itself own the scroll
                   (flex: 1; min-height: 0; overflow-y: auto in the
                   consumer's styles) when part of the body must stay
                   pinned — e.g. a title living inside an @if branch that
                   content projection can't lift into the header slot.
                   Such a consumer must declare scroll="child" (below). */
                display: flex;
                flex-direction: column;
                grid-column: 1;
                grid-row: 1;
                /* border-box: scroll="child" pads the inline end (above). */
                box-sizing: border-box;
                width: 100%;
                height: 100%;
            }

            /* scroll="child": a body child owns vertical scrolling, so the
               body itself must never grow a scrollbar. hidden (not auto):
               fractional heights from the pane zoom can round the body a
               pixel past its content, and with auto that pixel is a second
               scrollbar — with hidden it is clipped. Horizontal panning
               stays with the body either way. */
            :host(.scroll-child) .frame-body {
                overflow-y: hidden;
            }

            /* scroll="none": NOTHING in this dialog scrolls vertically — a
               cursor list renders a window of rows and moves the window with
               the cursor instead (docs/design/29-retro-lists.md), so there is
               no scroll position to own and no bar to style. Same lockdown as
               scroll-child, deliberately stated as its OWN rule rather than
               grouped with it: dialog-scroll-ownership.spec.ts asserts each
               mode's rule with a per-selector regex, and a grouped selector
               would make both assertions pass for the wrong reason. */
            :host(.scroll-none) .frame-body {
                overflow-y: hidden;
                /* …and NOT sideways either. This is the one mode where the
                   base rule's overflow-x: auto is wrong: doc 29 §2.2 makes
                   the absence of a scrollbar structural rather than cosmetic
                   ("the list is overflow: hidden and so is the frame body, and
                   no bar can appear at any zoom"), so a cursor-list dialog
                   that grows a horizontal bar has broken the contract it
                   declared. What the escape hatch auto is FOR — a data table
                   with an irreducible width — belongs to scroll="body",
                   which keeps it. Playtest 2026-09-15: the home editor's rail
                   was 74px wider than its pane and the body duly grew a bar
                   under "Page 1 / 1". */
                overflow-x: hidden;
            }
        `,
        `
            /* ── fill: a phone's screen (see "Filling a phone's screen") ──
               The whole safe area (styles.scss --pmd-dialog-fill-w/h, x
               the pane zoom's inverse like every viewport length here),
               every one of min, max and the size itself, so neither a
               consumer's own width nor size="full" can leave a gutter.
               Last in the sheet: it outranks :host(.size-full) on order.
               No edge, corner or shadow: there is nothing behind it to lift
               it off. */
            :host(.pmd-frame-fill) {
                --pmd-frame-fill-w: calc(var(--pmd-dialog-fill-w, 100dvw) * var(--ui-dialog-zoom-inv, 0.3333));
                --pmd-frame-fill-h: calc(var(--pmd-dialog-fill-h, 100dvh) * var(--ui-dialog-zoom-inv, 0.3333));
                /* The pinned title row's least height: the X's square and
                   the padding above and below it. --pmd-frame-pin-h is the
                   row as drawn, which the frame measures and writes inline
                   (a second line, a button in the row); until then, this. */
                --pmd-frame-pin-min: calc(var(--pmd-frame-close-size) + 2 * var(--pmd-frame-pad-y));
                --pmd-frame-pin-h: var(--pmd-frame-pin-min);
                /* What is behind the title row, the X and the footer. */
                --pmd-frame-pin-color: var(--pmd-dialog-frame-pin-bg, rgb(36, 50, 92));
                /* Where the title row sticks, and how much of the column's
                   top is under something that stays: here, that row. */
                --pmd-frame-pin-top: 0px;
                --pmd-frame-pin-cover: var(--pmd-frame-pin-h);
                width: var(--pmd-frame-fill-w);
                min-width: var(--pmd-frame-fill-w);
                max-width: var(--pmd-frame-fill-w);
                height: var(--pmd-frame-fill-h);
                min-height: var(--pmd-frame-fill-h);
                max-height: var(--pmd-frame-fill-h);
                padding: 0;
                border: 0;
                border-radius: 0;
                --pmd-frame-radius: var(--pmd-frame-edge);
                /* Beside a notch and under the home bar the frame goes on,
                   not the game, in one color, so no edge shows where the
                   safe area ends (owner 2026-12-27). */
                background: rgb(22, 33, 68);
                box-shadow: 0 0 0 100vmax rgb(22, 33, 68);
                position: relative;
                /* For the footer's band, which is behind what is in it. */
                isolation: isolate;
                --pmd-frame-foot-pad: var(--ui-space-2, 4px);
                grid-template-columns: minmax(0, 1fr) auto;
                grid-template-rows: minmax(0, 1fr);
                grid-template-areas: none;
                column-gap: 0;
            }

            /* The column is the ONE scroller: the header's extras (a money
               line, the tab strip), the body and the footer, top to bottom.
               Its bar runs the frame's full right edge. */
            :host(.pmd-frame-fill) .frame-column-shell {
                display: grid;
                grid-area: 1 / 1 / 2 / 3;
                min-height: 0;
                --pmd-scroll-shell-bleed: 0px;
                /* The bar stands over the column's own end padding, between
                   the title and the footer, so those two are the frame's
                   full width. */
                --pmd-frame-pad-end: var(--pmd-dialog-pad-x);
                --pmd-scroll-shell-inset-start: var(--pmd-frame-pin-cover);
                --pmd-scroll-shell-inset-end: var(--pmd-frame-foot-h, 0px);
            }

            :host(.pmd-frame-fill) .frame-column-shell.pmd-scroll-shell--gutter {
                --pmd-frame-pad-end: calc(var(--pmd-dialog-pad-x) + var(--pmd-scrollbar-w));
            }

            :host(.pmd-frame-fill) .frame-column {
                display: flex;
                flex-direction: column;
                min-width: 0;
                min-height: 0;
                box-sizing: border-box;
                grid-column: 1 / -1;
                padding: 0 var(--pmd-frame-pad-end) var(--pmd-frame-pad-y) var(--pmd-dialog-pad-x);
                --pmd-scroll-shell-inset-start: 0px;
                --pmd-scroll-shell-inset-end: 0px;
                overflow-x: hidden;
                overflow-y: auto;
                overscroll-behavior: contain;
                -webkit-overflow-scrolling: touch;
                touch-action: pan-x pan-y;
                /* Focus brought into view lands between the pinned title and
                   the pinned footer, not under either. */
                scroll-padding-block: var(--pmd-frame-pin-cover) var(--pmd-frame-foot-h, 0px);
            }

            /* The head's own box goes, so each thing in it is a row of the
               column: the title pins, the rest scrolls. */
            :host(.pmd-frame-fill) .frame-head {
                display: contents;
            }

            /* A header block whose heading sits a level further down (the
               register's two rows, the Trade Post's title row) gives up its
               box too, so the row that holds the heading is a row of the
               column, and only that row pins. */
            :host(.pmd-frame-fill) .frame-head ::ng-deep > :has(> * > :is(h1, h2, h3)):not(:has(> :is(h1, h2, h3))):not([data-pmd-frame-pin]) {
                display: contents;
            }

            /* The title that stays: the frame's own, or the heading a dialog
               projects as a top-level header child (every closable dialog
               has one, dialog-close-affordance.spec.ts), or the row that
               holds it, or a header child that names itself the title row
               with data-pmd-frame-pin (Set Out's, whose List and Map go
               under the title where they do not fit beside it). The :where
               keeps the last of these under the split row's rule below. Never a heading that is a reader's only. Bled to the
               frame's edges and opaque, so what scrolls goes under it; its
               inline end leaves the X's square. One line is centered on the
               X (1lh is its own line box). */
            :host(.pmd-frame-fill) .frame-title,
            :host(.pmd-frame-fill) .frame-head ::ng-deep > [data-pmd-frame-pin],
            :host(.fill-upright) .frame-head ::ng-deep [data-pmd-frame-split] > :is(h1, h2, h3),
            :host(.pmd-frame-fill) .frame-head ::ng-deep > :is(h1, h2, h3):not(.sr-only, .cdk-visually-hidden),
            :host(.pmd-frame-fill) .frame-head ::ng-deep > :has(> :is(h1, h2, h3):not(.sr-only, .cdk-visually-hidden)),
            :host(.pmd-frame-fill)
                .frame-head
                ::ng-deep
                > :has(> * > :is(h1, h2, h3)):not(:has(> :is(h1, h2, h3))):not(:where([data-pmd-frame-pin]))
                > :has(> :is(h1, h2, h3):not(.sr-only, .cdk-visually-hidden)) {
                position: sticky;
                top: var(--pmd-frame-pin-top);
                z-index: 2;
                flex: 0 0 auto;
                box-sizing: border-box;
                min-height: var(--pmd-frame-pin-min);
                margin: 0 calc(-1 * var(--pmd-frame-pad-end)) var(--ui-space-4, 8px) calc(-1 * var(--pmd-dialog-pad-x));
                /* --pmd-frame-pin-pad: a pinned row as tall as the X by itself. */
                padding-block: var(
                    --pmd-frame-pin-pad,
                    max(var(--pmd-frame-pad-y), calc(var(--pmd-frame-pad-y) + (var(--pmd-frame-close-size) - 1lh) / 2))
                );
                padding-inline: var(--pmd-dialog-pad-x)
                    calc(
                        var(--pmd-frame-close-size) + var(--ui-space-4, 8px) +
                            max(var(--pmd-dialog-pad-x), var(--lib-game-scrollbar-size, 10px) + var(--ui-space-2, 4px))
                    );
                background: var(--pmd-frame-pin-color);
                border-bottom: var(--pmd-frame-edge) solid rgba(168, 192, 255, 0.28);
            }

            /* A split title row held upright (data-pmd-frame-split): no box
               of its own, so its heading is the pinned row (above) and the
               rest of it, a tab strip, a full-width row under that. Both
               classes, to outrank the rule that pins the row whole. */
            :host(.pmd-frame-fill.fill-upright) .frame-head ::ng-deep [data-pmd-frame-split] {
                display: contents;
                position: static;
            }

            :host(.fill-upright) .frame-head ::ng-deep [data-pmd-frame-split] > :not(h1, h2, h3) {
                flex: 0 0 auto;
                margin-bottom: var(--ui-space-4, 8px);
            }

            /* Everything else in the column sits in flow: no cap, no clip. */
            :host(.pmd-frame-fill) .frame-foot {
                flex: 0 0 auto;
                max-height: none;
                overflow: visible;
            }

            /* No tint: it would end at the safe area, short of the screen's edge. */
            :host(.pmd-frame-fill) .frame-foot:not(:empty) {
                background: none;
            }

            :host(.pmd-frame-fill) .frame-body-shell {
                flex: 0 0 auto;
            }

            /* The footer is at the foot of the screen under a short body,
               not halfway up it, and as wide as the screen: the projected
               one, and a body's own last row that names itself one
               (appPmdDialogFootRow). Opaque like the pinned title, since the
               content goes under it. Its box is the same pinned or not, so
               pinning it never changes the height that decides it. */
            :host(.pmd-frame-fill:not(.quiet-foot, .bare-foot)) > .frame-column-shell > .frame-column > .frame-foot:not(:empty),
            :host(.pmd-frame-fill) .frame-body ::ng-deep .pmd-frame-foot-row {
                flex: 0 0 auto;
                margin: auto calc(-1 * var(--pmd-frame-pad-end)) calc(-1 * var(--pmd-frame-pad-y))
                    calc(-1 * var(--pmd-dialog-pad-x));
                padding: var(--pmd-frame-foot-pad) var(--pmd-frame-pad-end) var(--pmd-frame-foot-pad) var(--pmd-dialog-pad-x);
                border-top: var(--pmd-frame-edge) solid rgba(168, 192, 255, 0.28);
                border-radius: 0;
                background: var(--pmd-frame-pin-color);
            }

            /* The gap above it is the body's here, since an auto margin is 0
               once the column scrolls. A windowed list whose pager moved into
               the footer ends flush on it. */
            :host(.pmd-frame-fill:not(.quiet-foot, .bare-foot))
                > .frame-column-shell
                > .frame-column
                > .frame-body-shell:has(+ .frame-foot:not(:empty)) {
                margin-bottom: var(--pmd-frame-foot-gap, var(--ui-space-4, 8px));
            }

            :host(.pmd-frame-fill.foot-pager:is(.scroll-none, .size-full)) {
                --pmd-frame-foot-gap: 0px;
            }

            /* A foot row in the body: the body is the column's rest, and so
               is what holds the row in it (a form), so the row has the
               screen's foot to stand on. No scroll box of the body's own,
               which would be what the row sticks to. */
            :host(.pmd-frame-fill.body-foot) .frame-body-shell {
                flex: 1 0 auto;
            }

            :host(.pmd-frame-fill.body-foot) .frame-body {
                overflow: visible;
            }

            :host(.pmd-frame-fill.body-foot) .frame-body ::ng-deep > :has(.pmd-frame-foot-row) {
                flex: 1 0 auto;
            }

            /* A body that scrolls or owns a child scroller is its content's
               height here: the column scrolls it. */
            :host(.pmd-frame-fill) .frame-body {
                height: auto;
                /* A drag that starts on the body scrolls the column: the
                   body is no longer the end of the line, so it must not
                   hold the gesture back (contain stops a chain even where
                   the box has nothing to scroll). */
                overscroll-behavior: auto;
            }

            /* A cursor list (scroll="none") and a workspace (size="full")
               window themselves to a DEFINITE box, so their body is exactly
               the screen under the title: scroll down to it and it is all
               in view, the footer below it. */
            :host(.pmd-frame-fill:is(.scroll-none, .size-full)) .frame-body-shell {
                height: calc(
                    100% - var(--pmd-frame-pin-h) - var(--ui-space-4, 8px) - var(--pmd-frame-foot-h, 0px)
                );
            }

            :host(.pmd-frame-fill:is(.scroll-none, .size-full)) .frame-body {
                height: 100%;
            }

            /* fillBody="rest": the windowed body is what the column has
               LEFT once the pinned title, the header's extras and the
               footer have their rows, so the whole dialog is one screen
               and nothing scrolls. Never under its floor, which the
               consumer states (--pmd-frame-fill-body-min, half the screen
               under the title by default): below it the column scrolls,
               as every fill column does. It sits a tile's gap under the
               header's extras rather than the band's step: a workspace
               spends its chrome on its own rows (at 844x300 the 4px are
               what keep Storage's unpack row on the first screen). After
               the rule above, which it outranks on order. */
            :host(.pmd-frame-fill.fill-body-rest) .frame-body-shell {
                flex: 1 1 0;
                height: auto;
                margin-top: var(--ui-space-2, 4px);
                min-height: var(--pmd-frame-fill-body-min, calc((100% - var(--pmd-frame-pin-h)) / 2));
            }

            :host(.pmd-frame-fill.fill-body-rest) .frame-body {
                height: 100%;
            }

            /* ...and on a short screen, the footer's room too: the footer is
               the next thing down. Its margin gives its own height back, so it
               takes none of the body's, and the column scrolls to it. */
            :host(.fill-low.fill-body-rest:is(.size-full, .scroll-none):not(.quiet-foot, .bare-foot)) > .frame-column-shell > .frame-column > .frame-foot:not(:empty) {
                margin-bottom: calc(-1 * (var(--pmd-frame-foot-own, 0px) + var(--pmd-frame-pad-y)));
            }

            /* A body there that windows nothing is its content's height, or
               the rest where that is more: no scroller inside the column. */
            :host(.pmd-frame-fill.fill-low.fill-body-rest:not(.size-full, .scroll-none)) .frame-body-shell {
                flex: 1 0 auto;
                min-height: 0;
            }

            :host(.pmd-frame-fill.fill-low.fill-body-rest:not(.size-full, .scroll-none)) .frame-body {
                height: auto;
            }

            /* ...except a workspace that scrolls ITSELF (size="full" with
               scroll="child": the handbook's reader). It takes what is left
               under the title and the header's extras, so the column has
               nothing to scroll and there is one scroller and one bar: two
               bars side by side at the frame's edge put the reader's under
               the column's 24px hit column, where no finger could reach it.
               A view that fills its screen and scrolls nothing (a home to walk
               through) is the same, so no bar shows beside it. */
            :host(.pmd-frame-fill:is(.size-full.scroll-child, .size-screen.scroll-none)) .frame-body-shell {
                flex: 1 1 0;
                height: auto;
                min-height: 0;
            }

            :host(.size-place) {
                --pmd-frame-pad-y: 0px;
                --pmd-dialog-pad-x: 0px;
                --pmd-frame-edge: 0px;
                --pmd-frame-radius: 0px;
                background: #000;
                border: 0;
                box-shadow: none;
            }

            :host(.size-place) .frame-head,
            :host(.size-place) .frame-head-band {
                display: none;
            }

            :host(.size-panel) {
                flex: 1 1 auto;
                width: auto;
                min-width: 0;
                max-width: none;
                height: auto;
                min-height: 0;
                max-height: none;
                padding: 0;
                border: 0;
                border-radius: 0;
                background: none;
                box-shadow: none;
                --pmd-frame-edge: 0px;
                --pmd-frame-pad-y: 0px;
                --pmd-dialog-pad-x: 0px;
            }

            /* The frame around a panel has these class names too, and its
               fill and place rules reach in: the class is repeated to
               outrank them. */
            :host(.size-panel.size-panel.size-panel.size-panel) .frame-column-shell,
            :host(.size-panel.size-panel.size-panel.size-panel) .frame-column {
                display: contents;
            }

            :host(.size-panel.size-panel.size-panel.size-panel) .frame-head {
                display: flex;
                flex-flow: row wrap;
                align-items: center;
                column-gap: var(--ui-space-4, 8px);
            }

            :host(.size-panel.size-panel.size-panel.size-panel) .frame-head-band {
                display: none;
            }

            :host(.size-panel) .frame-foot {
                border: 0;
                background: none;
            }

            :host(.size-panel.size-panel.size-panel.size-panel) .frame-body-shell {
                height: auto;
                min-height: 0;
                margin-top: 0;
            }

            :host(.size-panel.size-panel.size-panel.size-panel) .frame-body {
                height: 100%;
            }

            /* An editor (size="screen") windows itself to the box it is
               given, so the column has no bar to leave room for. */
            :host(.pmd-frame-fill.size-screen:is(.scroll-child, .scroll-none)) .frame-column {
                overflow-y: hidden;
            }

            /* The footer stays on the screen's bottom edge while the rest
               scrolls under it (trackPinned: wherever it has room). */
            :host(.pmd-frame-fill.pin-foot) > .frame-column-shell > .frame-column > .frame-foot:not(:empty),
            :host(.pmd-frame-fill.pin-foot) .frame-body ::ng-deep .pmd-frame-foot-row {
                position: sticky;
                bottom: calc(-1 * var(--pmd-frame-pad-y));
                z-index: 2;
            }

            /* The column's scroll padding keeps focus clear of the footer, and
               would count the footer's own buttons as hidden: a dialog that
               opens with one focused would start scrolled. So for scrolling
               into view, each stands its footer's height higher than it is. */
            :host(.pmd-frame-fill.pin-foot) > .frame-column-shell > .frame-column > .frame-foot ::ng-deep *,
            :host(.pmd-frame-fill.pin-foot) .frame-body ::ng-deep .pmd-frame-foot-row * {
                scroll-margin-block: var(--pmd-frame-foot-h, 0px) calc(-1 * var(--pmd-frame-foot-h, 0px));
            }

            /* The X never scrolls: it is the frame's, outside the column, on
               the pinned title's row, clear of the column's bar. */
            :host(.pmd-frame-fill) .frame-close {
                grid-area: 1 / 2 / 2 / 3;
                align-self: start;
                margin: var(--pmd-frame-pad-y)
                    calc(var(--lib-game-scrollbar-size, 10px) + var(--ui-space-2, 4px)) 0 0;
                z-index: 3;
            }

            /* A short screen: nothing sticks but the X, which has the title
               row's color behind it for what goes by under it. */
            :host(.fill-low) {
                --pmd-frame-pin-top: auto;
                --pmd-frame-pin-cover: 0px;
            }

            :host(.fill-low.closable) {
                --pmd-frame-pin-cover: var(--pmd-frame-pin-min);
            }

            :where(:host(.fill-low)) .frame-close {
                background-color: var(--pmd-frame-pin-color);
            }

            /* The page rail and the dialog's own buttons on one row (see
               "The pager in the footer"). The rail takes nearly all the room
               there is over, so it is centered in it; alone on a row, either
               takes the whole of it. */
            :host(.foot-shared) .frame-foot {
                flex-flow: row wrap;
                align-items: center;
                gap: var(--ui-space-2, 4px) var(--ui-space-4, 8px);
                --pmd-rail-gap: 0px;
                --pmd-rail-counter: auto;
                --pmd-rail-counter-min: 5em;
            }

            :host(.foot-shared) .frame-foot ::ng-deep > * {
                flex: 1 1 auto;
                min-width: 0;
            }

            :host(.foot-shared) .frame-foot ::ng-deep > app-pmd-cursor-rail {
                flex-grow: 1000;
            }

            :host(.foot-shared) .frame-foot ::ng-deep > :is(p, :has(app-pmd-cursor-rail)),
            :host(.foot-shared) .frame-foot ::ng-deep [data-pmd-foot-line] {
                flex-basis: 100%;
            }

            /* A live region stays in the DOM with nothing in it: no gap for it then. */
            :host(.foot-shared) .frame-foot ::ng-deep :is(p, [data-pmd-foot-line]):empty {
                margin-top: calc(-1 * var(--ui-space-2, 4px));
            }

            /* What holds such a line gives up its box, so the line and the
               buttons beside it are each the footer's own. */
            :host(.foot-shared) .frame-foot ::ng-deep > :has(> [data-pmd-foot-line]) {
                display: contents;
            }

            :host(.foot-shared) .frame-foot ::ng-deep > * > [data-pmd-foot-line] {
                order: 1;
            }

            /* The title row's band, on past the safe area to the screen's
               top and both sides: further than any phone's inset, and what
               is off the screen is not drawn. */
            :host(.pmd-frame-fill:not(.size-place, .size-panel))::before {
                content: '';
                position: absolute;
                top: -100px;
                left: -100px;
                right: -100px;
                height: calc(var(--pmd-frame-head-seen, var(--pmd-frame-pin-h)) + 100px);
                box-sizing: border-box;
                background: var(--pmd-frame-pin-color);
                border-bottom: var(--pmd-frame-edge) solid rgba(168, 192, 255, 0.28);
            }

            /* ...and the footer's, to the bottom and both sides: as tall as
               what shows of the footer (trackPinned), which is all of it but
               where it scrolls with the content. */
            :host(.pmd-frame-fill.foot-band:not(.size-place, .size-panel))::after {
                content: '';
                position: absolute;
                z-index: -1;
                bottom: -100px;
                left: -100px;
                right: -100px;
                height: calc(var(--pmd-frame-foot-seen, 0px) + 100px);
                box-sizing: border-box;
                background: var(--pmd-frame-pin-color);
                border-top: var(--pmd-frame-edge) solid rgba(168, 192, 255, 0.28);
            }
        `,
    ],
})
export class PmdDialogFrameComponent {
    /** Multiple lists share one footer; Left/Right switches their focus. */
    protected readonly lists = inject(PmdDialogLists);
    /** Convenience plain-text title; use the header slot for anything richer. */
    readonly title = input<string>('');
    /**
     * The dialog's accessible name, forwarded to the CDK container (the
     * element that carries `role="dialog"`). Defaults to `title`, so a
     * dialog that passes a plain title is named for free. Dialogs that
     * render their own heading — most of them — pass it explicitly.
     */
    readonly label = input<string>('');
    /** Muted line under the title. */
    readonly subtitle = input<string>('');
    /**
     * Who owns vertical scrolling — the single scroll owner per dialog.
     * 'body' (default): the frame body scrolls; the consumer must not put
     * a vertical scroller in the body. 'child': one consumer element in
     * the body scrolls and the body is forced to overflow-y: hidden.
     * 'none': nobody scrolls — the body is pinned shut and the content
     * windows itself (an `appPmdCursorList`).
     */
    readonly scroll = input<'body' | 'child' | 'none'>('body');
    /**
     * How the frame sizes itself. 'auto' (default): the consuming dialog
     * decides, by styling the `app-pmd-dialog-frame` element. 'full': the
     * frame takes its own viewport caps and trims its padding — for a
     * dialog whose content is a workspace (a board, a canvas, a map)
     * rather than a column of controls. See the class doc. 'screen': the
     * whole safe area on every device, as a phone's fill is: for an editor,
     * which wants all the room there is (owner 2026-12-21). 'place': the
     * same with no window about it at all, for somewhere the player walks
     * (owner 2026-12-26): no edge, header row or X, and black behind it. Its
     * content has the way out. 'panel': one dialog's content shown inside
     * another's, in the box it is given and with nothing of a window.
     */
    readonly size = input<'auto' | 'full' | 'screen' | 'place' | 'panel'>('auto');
    protected readonly whole = computed(() => this.size() === 'screen' || this.size() === 'place');
    /**
     * The panel's look. 'modern' (default): a soft hairline edge, rounded
     * corners, and a header and footer band. 'classic': the main menu's
     * ornate 9-slice, for a surface that belongs to the main menu scene or
     * the personality quiz (owner, 2026-11-03: "It's fine in the main menu
     * scene and personality quiz").
     */
    readonly variant = input<'modern' | 'classic'>('modern');
    /**
     * Whether the header X may show. A dialog that switches `disableClose`
     * at runtime binds this to the same state; one opened with
     * `disableClose` needs nothing. See "The X: the one Close".
     */
    readonly closable = input(true);
    /**
     * The X closes even a dialog opened with `disableClose`, and is a stop
     * in the pad's walk; Escape, B and the backdrop still do nothing. For a
     * dialog the player leaves only by an action or the X (#6130). See
     * "The X: the one Close".
     */
    readonly explicitClose = input(false);
    /**
     * The projected footer has nothing to show right now (an empty live
     * region): draw no footer band, so the body gets its height. The
     * consumer keeps its footer element in place and collapses its own
     * contents to nothing while this is true.
     */
    readonly quietFooter = input(false);
    /**
     * What the frame does on a phone's screen (`UI_DIALOG_FILL_QUERY`).
     * 'fill' (default): it fills the safe area and scrolls as one column
     * under a pinned title and the X (see "Filling a phone's screen").
     * 'keep': its own size and layout there too, for a box that is not a
     * modal panel at all: the story box, which sits at the bottom over the
     * scene it narrates and sizes itself to the touch deck's free band.
     */
    readonly phoneLayout = input<'fill' | 'keep'>('fill');
    /**
     * How tall a windowed body (`scroll="none"` or `size="full"`) is when
     * the frame fills a phone's screen. 'screen' (default): the screen
     * under the pinned title, so scrolled down to, every row it shows is on
     * screen and the footer is under it. 'rest': what the column has left
     * after the title, the header's extras and the footer, so the dialog is
     * one screen with its action row in it, never under the floor the
     * consumer states as `--pmd-frame-fill-body-min` (Kangaskhan Storage,
     * whose deposit row sits under its shelf: on 'screen' it was 45 px
     * below the fold at 844x390).
     */
    readonly fillBody = input<'screen' | 'rest'>('screen');

    /**
     * On a phone's filled screen held upright, keep the footer on the screen's bottom edge
     * even where it and the title take more than `PINNED_MAX_SHARE` of it:
     * for a dialog whose footer is the
     * next step (Spinda's Café's chef's table, planning and day results).
     * One short row of buttons only, since it takes its height from the
     * content. On a short screen it scrolls like every footer. Off a phone it
     * changes nothing: the footer is always in view.
     */
    readonly pinFooter = input(false);

    /**
     * On a phone's filled screen held upright, the least height (the pane's own px) the
     * content needs between the title and the footer. With less, the footer
     * goes with the content, as it always does on a short screen: for a dialog
     * whose rows have to be on screen together (the Kecleon counter's item,
     * its number and its buttons, at the largest size).
     */
    readonly pinRoom = input(0);

    /** True from the first time the footer went quiet: it comes and goes, so no pager moves into it. */
    private readonly fleetingFooter = linkedSignal<boolean, boolean>({
        source: this.quietFooter,
        computation: (quiet, previous) => quiet || (previous?.value ?? false),
    });
    private readonly foot = viewChild.required<ElementRef<HTMLElement>>('foot');
    /** The body's own last row, where that is the dialog's footer (`appPmdDialogFootRow`). */
    protected readonly footRow = contentChild(PmdDialogFootRowDirective, { descendants: true });
    /** The column, a scroll region in fill mode only. */
    private readonly columnRegion = viewChild.required('column', { read: PmdDialogScrollDirective });
    private readonly column = viewChild.required<ElementRef<HTMLElement>>('column');

    private readonly regionName = inject(PmdDialogFrameName);
    protected readonly motion = inject(PmdDialogFrameMotion);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    /** Null when the frame is used outside a CDK dialog (home editor). */
    private readonly dialogRef = inject<DialogRef<unknown> | null>(DialogRef, {
        optional: true,
    });
    private readonly text = inject(UI_TEXT);
    private readonly phoneScreen = trackMediaQuery(inject(MediaMatcher), inject(DestroyRef), UI_DIALOG_FILL_QUERY);
    private readonly shortScreen = trackMediaQuery(inject(MediaMatcher), inject(DestroyRef), UI_SHORT_SCREEN_QUERY);
    /** Taller than wide: where a split title row comes apart (`data-pmd-frame-split`). */
    protected readonly upright = trackMediaQuery(inject(MediaMatcher), inject(DestroyRef), '(orientation: portrait)');

    /**
     * The frame fills a phone's screen: a dialog's own frame (a frame
     * outside a CDK dialog, the home editor's palette, is laid out by its
     * host), on a screen `UI_DIALOG_FILL_QUERY` matches, unless it keeps
     * its layout (`phoneLayout`).
     */
    protected readonly filled = computed(
        () => !!this.dialogRef && (this.whole() || (this.phoneLayout() === 'fill' && this.phoneScreen())),
    );

    /**
     * The filled screen is a short one, so nothing but the X stays put (see
     * "Filling a phone's screen"). Not an editor or a place, which is one
     * screen and scrolls nothing.
     */
    protected readonly low = computed(() => this.filled() && !this.whole() && this.shortScreen());

    /**
     * `config` is read defensively: most dialog specs stand a DialogRef in
     * as `{ close: vi.fn() }`.
     */
    protected readonly showClose = computed(
        () =>
            !!this.dialogRef &&
            this.closable() &&
            this.size() !== 'place' &&
            (this.explicitClose() || !this.dialogRef.config?.disableClose),
    );

    /** The X's name (`UI_TEXT`: the key itself where no pack is provided). */
    protected closeLabel(): string {
        return this.text('dialog_frame.close');
    }

    /**
     * The row fill mode pins (the stylesheet's sticky title: the frame's own,
     * a projected heading or the row holding it), read off the computed
     * style so the stylesheet stays its only definition.
     */
    private pinnedRow(): HTMLElement | null {
        const head = this.host.querySelector(':scope > .frame-column-shell > .frame-column > .frame-head');
        if (!head) return null;
        const view = this.host.ownerDocument.defaultView;
        return (
            Array.from(
                head.querySelectorAll<HTMLElement>(':scope > *, :scope > * > *, [data-pmd-frame-split] > *'),
            ).find(el => view?.getComputedStyle(el).position === 'sticky') ?? null
        );
    }

    /**
     * Write the title row's height as `--pmd-frame-pin-h` and the footer's as
     * `--pmd-frame-foot-h` while the frame fills the screen, and pin the
     * footer where the two leave the content its share (`PINNED_MAX_SHARE`),
     * never on a short screen.
     * `offsetHeight` is in the pane's own px, the units the stylesheet
     * subtracts it in. The class is written here, not bound: it has to be on
     * before the dialog takes its first focus, which would scroll a footer
     * that is not pinned yet into view.
     *
     * `--pmd-frame-foot-seen` is how much of the footer is on screen, for its
     * band beside and under the safe area: all of a pinned one, and what has
     * scrolled into view of one that goes with the content.
     * `--pmd-frame-head-seen` is the same of a title row that scrolls, and
     * `--pmd-frame-foot-own` the footer's height, pinned or not.
     */
    private trackPinned(row: HTMLElement | null, foot: HTMLElement): void {
        this.stopPinned();
        const style = this.host.style;
        const column = this.column().nativeElement;
        const low = this.low();
        const see = () => {
            if (low && row) style.setProperty('--pmd-frame-head-seen', `${Math.max(0, row.offsetHeight - column.scrollTop)}px`);
            const height = foot.offsetHeight;
            const drawn = foot.getBoundingClientRect();
            const scale = height > 0 ? drawn.height / height : 0;
            const pinned = this.host.classList.contains('pin-foot');
            const below = pinned || !scale ? 0 : (drawn.bottom - this.host.getBoundingClientRect().bottom) / scale;
            const seen = Math.min(height, Math.max(0, height - below));
            style.setProperty('--pmd-frame-foot-seen', `${seen}px`);
            this.host.classList.toggle('foot-band', seen > 0);
        };
        const write = () => {
            const title = row?.offsetHeight ?? 0;
            const height = foot.offsetHeight;
            const screen = this.host.offsetHeight;
            const fits = height > 0 && title + height <= screen * PINNED_MAX_SHARE && screen - title - height >= this.pinRoom();
            const pinned = !low && (this.pinFooter() || fits);
            if (row) style.setProperty('--pmd-frame-pin-h', `${title}px`);
            style.setProperty('--pmd-frame-foot-h', pinned ? `${height}px` : '0px');
            style.setProperty('--pmd-frame-foot-own', `${height}px`);
            this.host.classList.toggle('pin-foot', pinned);
            this.columnRegion().remeasure();
            see();
        };
        // The column moves what has focus when its content changes (a tab's list
        // for another's) and when the phone is turned, which also takes the
        // footer off its edge or puts it back. What has focus is brought back
        // if the player could see it, never if they had scrolled off it. Not
        // in an editor or a place, whose column never scrolls.
        const focused = () => {
            const el = this.host.ownerDocument.activeElement;
            return el && !this.whole() && column.contains(el) ? el : null;
        };
        /** On the screen's edge whatever the column scrolls: in the pinned title or footer. */
        const fixed = (el: Element) => !low && (!!row?.contains(el) || (this.host.classList.contains('pin-foot') && foot.contains(el)));
        const shape = () => `${column.clientWidth}x${column.clientHeight}`;
        const noteFocus = () => {
            this.columnShape = shape();
            const el = focused();
            if (!el || fixed(el)) {
                this.focusSeen = !!el;
                return;
            }
            const at = el.getBoundingClientRect();
            const box = column.getBoundingClientRect();
            const scale = column.clientHeight > 0 ? box.height / column.clientHeight : 1;
            const cover = low ? { top: 0, bottom: 0 } : pinnedInsets(column);
            const top = box.top + cover.top * scale;
            const bottom = box.bottom - cover.bottom * scale;
            // All of it, or as much as there is room for.
            const shown = Math.min(at.bottom, bottom) - Math.max(at.top, top);
            this.focusSeen = shown >= Math.min(at.height, bottom - top) - 1;
        };
        const keepFocus = () => {
            this.columnShape = shape();
            const el = focused();
            if (this.focusSeen && el && !fixed(el)) revealInRegion(column, el);
        };
        const resized = () => {
            write();
            keepFocus();
        };
        const moved = () => {
            keepFocus();
            see();
        };
        const scrolled = () => {
            // A box of another size was scrolled by the turn, not by the player.
            if (this.columnShape === shape()) noteFocus();
            else keepFocus();
            see();
        };
        write();
        // Started again (the phone was turned): what was in view before it still is.
        if (this.focusSeen) moved();
        else noteFocus();
        column.addEventListener('scroll', scrolled, { passive: true });
        column.addEventListener('focusin', noteFocus);
        this.unseeFoot = () => {
            column.removeEventListener('scroll', scrolled);
            column.removeEventListener('focusin', noteFocus);
        };
        if (typeof ResizeObserver === 'undefined') return;
        this.pinObserver = new ResizeObserver(resized);
        for (const el of [row, foot, this.host]) if (el) this.pinObserver.observe(el, { box: 'border-box' });
        // What is above a footer that scrolls moves it by growing, with no scroll to hear.
        this.seenObserver = new ResizeObserver(moved);
        for (const el of column.querySelectorAll(':scope > .frame-head > *, :scope > .frame-body-shell')) this.seenObserver.observe(el);
    }

    private stopPinned(): void {
        this.pinObserver?.disconnect();
        this.pinObserver = null;
        this.seenObserver?.disconnect();
        this.seenObserver = null;
        this.unseeFoot?.();
        this.unseeFoot = null;
        for (const name of ['foot-seen', 'head-seen', 'pin-h', 'foot-h', 'foot-own']) this.host.style.removeProperty(`--pmd-frame-${name}`);
        this.host.classList.remove('foot-band');
        this.host.classList.remove('pin-foot');
    }

    /**
     * `DialogRef.close()` ignores `disableClose`, so the X asks first,
     * unless the frame says the X is the explicit Close (`explicitClose`).
     */
    protected closeFromX(): void {
        const ref = this.dialogRef;
        if (!ref || (ref.disableClose && !this.explicitClose())) return;
        ref.close();
    }

    /** Whether the footer may take the pager at all (`FootPager`), as of the last render. */
    private footOpen = false;

    /** Measures the title row and the footer in fill mode (`trackPinned`). */
    private pinObserver: ResizeObserver | null = null;
    /** Follows what moves a footer that scrolls with the content (`trackPinned`). */
    private seenObserver: ResizeObserver | null = null;
    /** What has focus was in view when the player last moved the column or the focus (`trackPinned`). Outlives a turn. */
    private focusSeen = false;
    /** The column's own size then: a scroll in a column of another size is not the player's. */
    private columnShape = '';
    /** Stops following the column's scroll for the footer's band. */
    private unseeFoot: (() => void) | null = null;

    constructor() {
        // Fill mode: the windowed body is sized to the screen under the
        // pinned title, so the title's real height is written for it.
        const injector = inject(Injector);
        effect(() => {
            // Turning the phone changes which row pins (a split title row).
            this.upright();
            this.low();
            const foot = this.footRow()?.element ?? this.foot().nativeElement;
            this.pinFooter();
            this.pinRoom();
            if (!this.filled()) {
                untracked(() => this.stopPinned());
                this.focusSeen = false;
                return;
            }
            // The write phase: before the CDK's focus trap, which waits for the later one.
            afterNextRender({ write: () => this.trackPinned(this.pinnedRow(), foot) }, { injector });
        });
        inject(DestroyRef).onDestroy(() => this.stopPinned());

        let footPager: FootPager | null = null;
        afterRenderEffect(() => {
            const windowed = this.scroll() === 'none' || this.size() === 'full';
            // A dialog's own frame: one outside a dialog (the home editor's palette) is laid out by its host.
            // On a short screen the footer is a scroll away from the list, so the pager stays with it.
            const open =
                !!this.dialogRef && !this.fleetingFooter() && !this.low() && !(this.filled() && windowed && this.fillBody() === 'screen');
            this.lists.multiple();
            for (const rail of this.lists.rails()) rail.shown();
            footPager ??= new FootPager(this.foot().nativeElement, this.lists, () => this.footOpen);
            this.footOpen = open;
            const pager = footPager;
            untracked(() => pager.place());
        });
        inject(DestroyRef).onDestroy(() => footPager?.destroy());

        // A footer that holds nothing to see draws no band. Its content box,
        // which its own padding is no part of, so the answer never moves itself.
        if (typeof ResizeObserver !== 'undefined') {
            const contents = new ResizeObserver(([entry]) => {
                if (entry) this.host.classList.toggle('bare-foot', entry.contentRect.height <= 0);
            });
            afterNextRender(() => contents.observe(this.foot().nativeElement));
            inject(DestroyRef).onDestroy(() => contents.disconnect());
        }

        // An effect, not a one-shot: the name is usually an i18n lookup or a
        // signal (a match outcome), and it has to follow them.
        // The scroll region takes the same name (`appPmdDialogScroll`).
        effect(() => {
            const name = this.label() || this.title();
            applyDialogName(this.dialogRef, name);
            this.regionName.value.set(name);
        });

        // Height smoothing is for DIALOGS — a panel whose height is its
        // content's. A frame outside one (the home editor's palette) is sized
        // by its own insets and has nothing to smooth. See "Height changes".
        if (this.dialogRef) {
            let smoother: FrameHeightSmoother | null = null;
            afterNextRender(() => {
                smoother = new FrameHeightSmoother(this.host, this.motion);
                smoother.start();
            });
            inject(DestroyRef).onDestroy(() => smoother?.destroy());
            let wasFilled: boolean | null = null;
            effect(() => {
                const filled = this.filled();
                if (wasFilled !== null && filled !== wasFilled) afterNextRender(() => smoother?.refit(), { injector });
                wasFilled = filled;
            });
        }
    }
}
