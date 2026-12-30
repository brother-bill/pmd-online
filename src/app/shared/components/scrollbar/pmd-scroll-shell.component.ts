import {
    ChangeDetectionStrategy,
    Component,
    booleanAttribute,
    computed,
    contentChild,
    input,
} from '@angular/core';

import { BALANCE } from '../../config/balance.config';
import { PmdDialogScrollDirective, visibleHeight } from '../dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';

/**
 * Reserves a gutter beside one native scroll region and puts the keyboard
 * stop on the retro scrollbar in that gutter. The content keeps its native
 * overflow, wheel, touch and momentum behaviour; only the native vertical
 * rail is hidden.
 *
 * ## The gutter is stable
 *
 * The bar's column is reserved for as long as the region CAN scroll
 * (`appPmdDialogScroll` enabled), whether or not it overflows right now —
 * the custom-bar equivalent of `scrollbar-gutter: stable`, and identical in
 * every engine because it is plain grid layout. The bar itself, the focus
 * stop, still exists only while the region overflows; when it does not the
 * column stands empty.
 *
 * Owner, 2026-10-04: the column used to be `auto`, so it was 18px wide
 * while the bar was there and 0 when it was not, and every overflow flip
 * reflowed the content. Meowth's Casino showed it on every open: the dialog
 * opened short and overflowing, eased taller, the overflow ended, the bar
 * went and the text re-wrapped a second time.
 *
 * ## …and it sits at the container's edge
 *
 * `--pmd-scroll-shell-bleed` (inherited, default 0) is how much inline-end
 * padding of the container the bar may take: a reserving shell pulls its
 * end edge out by that much (negative margin) and hands the same amount
 * back to the content as the column gap. So the bar lands flush against
 * the container's border and the padding sits between the content and the
 * bar. The dialog frame sets it to its own horizontal padding; an enabled
 * scroll region resets it to 0 (`styles.scss`), so it only ever reaches a
 * shell that is the frame body's own child.
 *
 * ## …between what is pinned
 *
 * `--pmd-scroll-shell-inset-start` / `-end` (default 0) hold the bar clear of
 * a title and a footer pinned over the region's ends: a phone's filled dialog,
 * whose title and footer span its full width.
 */
@Component({
    selector: 'app-pmd-scroll-shell',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.pmd-scroll-shell--fill]': 'fill()',
        '[class.pmd-scroll-shell--gutter]': 'reserved()',
        '[class.pmd-scroll-shell--thin]': 'thin()',
    },
    template: `
        <ng-content />
        @if (region(); as scrollRegion) {
            @if (reserved() && scrollRegion.overflowing()) {
                <div
                    class="pmd-scrollbar"
                    data-pmd-scrollbar-control
                    role="scrollbar"
                    [attr.tabindex]="barStop() ? 0 : -1"
                    aria-orientation="vertical"
                    aria-valuemin="0"
                    aria-valuemax="100"
                    [attr.aria-controls]="scrollRegion.targetId()"
                    [attr.aria-label]="scrollRegion.accessibleName()"
                    [attr.aria-valuenow]="scrollRegion.valueNow()"
                    [attr.aria-valuetext]="scrollRegion.valueText()"
                    (pointerdown)="pointerDown($event, scrollRegion)"
                    (pointermove)="pointerMove($event)"
                    (pointerup)="pointerEnd($event)"
                    (pointercancel)="pointerEnd($event)">
                    <span class="pmd-scrollbar-track" aria-hidden="true">
                        <span
                            class="pmd-scrollbar-thumb"
                            [style.height.px]="scrollRegion.thumbHeightPx()"
                            [style.top.px]="scrollRegion.thumbTopPx()"></span>
                    </span>
                </div>
            }
        }
    `,
    styles: [
        `
            :host {
                display: grid;
                grid-template-columns: minmax(0, 1fr);
                grid-template-rows: minmax(0, 1fr);
                min-width: 0;
                min-height: 0;
            }

            /* A FIXED column, not auto: the content's width must not depend
               on whether the bar is showing (see the class doc). */
            /* The bar's look and width are ngx-ui's game scrollbar tokens
               (_game-scrollbar.scss, declared in styles.scss), the same ones
               every native scrollbar in the game reads, so the two never
               drift. The width is CHROME (--ui-chrome): an 18px bar was 62
               CSS px at 1440p (owner, 2026-11-03). The column stays FIXED
               while the bar is reserved, not auto: the content's width must
               not depend on whether the bar is showing (see the class doc). */
            :host {
                --pmd-scrollbar-w: var(--lib-game-scrollbar-size, 10px);
            }

            :host(.pmd-scroll-shell--thin) {
                --pmd-scrollbar-w: var(--lib-game-scrollbar-size-thin, 6px);
            }

            :host(.pmd-scroll-shell--gutter) {
                grid-template-columns: minmax(0, 1fr) var(--pmd-scrollbar-w);
                column-gap: var(--pmd-scroll-shell-bleed, 0px);
                margin-inline-end: calc(-1 * var(--pmd-scroll-shell-bleed, 0px));
            }

            :host(.pmd-scroll-shell--fill) {
                flex: 1 1 auto;
            }

            /* The control is the whole column (a 24 CSS px wide hit area at
               least, SC 2.5.8, centred on the drawn bar), so a thin bar is
               still an easy target. */
            .pmd-scrollbar {
                box-sizing: border-box;
                position: relative;
                grid-column: 2;
                grid-row: 1;
                width: var(--pmd-scrollbar-w);
                min-height: var(--ui-target-min, 24px);
                margin-block: var(--pmd-scroll-shell-inset-start, 0px) var(--pmd-scroll-shell-inset-end, 0px);
                padding: 0;
                touch-action: none;
                user-select: none;
                cursor: pointer;
                border: 0;
                border-radius: var(--lib-game-scrollbar-radius, 4px);
                background: none;
            }

            /* The hit column stays at WCAG AA's 24 CSS px on a touch screen
               too, where --ui-target-min is a finger's 44 (styles.scss "Phone
               floors"): wider, it would reach 19px over the list beside it and
               take the taps meant for a row's own buttons, and a finger
               scrolls the region itself. Stated in real px, like the token. */
            .pmd-scrollbar::before {
                content: '';
                position: absolute;
                inset-block: 0;
                inset-inline: calc((var(--pmd-scrollbar-w) - max(var(--pmd-scrollbar-w), calc(24 * var(--ui-real-px, 1px)))) / 2);
            }

            .pmd-scrollbar-track {
                position: absolute;
                inset: 0;
                display: block;
                box-sizing: border-box;
                border: calc(1px * var(--ui-chrome, 1)) solid var(--lib-game-scrollbar-track-edge, rgba(227, 202, 130, 0.55));
                border-radius: inherit;
                background: var(--lib-game-scrollbar-track, rgba(0, 0, 0, 0.45));
            }

            .pmd-scrollbar-thumb {
                position: absolute;
                inset-inline: calc(1px * var(--ui-chrome, 1));
                box-sizing: border-box;
                display: block;
                min-height: var(--ui-space-5, 12px);
                border: calc(1px * var(--ui-chrome, 1)) solid var(--lib-game-scrollbar-thumb-edge, rgba(72, 43, 30, 0.9));
                border-radius: inherit;
                background: var(--lib-game-scrollbar-thumb, #f6d66f);
            }

            .pmd-scrollbar:hover .pmd-scrollbar-thumb,
            .pmd-scrollbar:active .pmd-scrollbar-thumb {
                background: var(--lib-game-scrollbar-thumb-hover, #fff0a6);
            }

            /* A slim bar has no room for the thumb's inset and side edges:
               four chrome px of a 6px bar left its gold fill 0.3 screen px
               wide, and none at a 2x text size (measured 2026-11-06), so the
               thumb read as a dark line on a dark track. A slim thumb fills
               the track's inside and keeps its dark edge at the ends only. */
            :host(.pmd-scroll-shell--thin) .pmd-scrollbar-thumb {
                inset-inline: 0;
                border-inline-width: 0;
            }

            /* A touch-only screen draws the slim bar in every shell (owner,
               2026-11-06: on an iPhone the regular bar took almost a third of
               the width). A finger drags the content, not the bar, so only
               what is drawn changes: the control keeps its 24 CSS px hit
               area, its focus stop and its keyboard and pad driving. A mouse
               or a hybrid with a fine pointer keeps the regular bar. Last in
               the sheet, so its thumb rule wins over the regular one. */
            @media (hover: none) and (pointer: coarse) {
                :host {
                    --pmd-scrollbar-w: var(--lib-game-scrollbar-size-thin, 6px);
                }

                .pmd-scrollbar-thumb {
                    inset-inline: 0;
                    border-inline-width: 0;
                }
            }
        `,
    ],
})
export class PmdScrollShellComponent {
    /** Let a scroll owner claim the remaining height in its flex column. */
    readonly fill = input(false, { transform: booleanAttribute });
    /** The slim bar (`--lib-game-scrollbar-size-thin`), for a HUD list or a tight panel. */
    readonly thin = input(false, { transform: booleanAttribute });

    /**
     * Whether the bar is a keyboard and pad stop. Off only for a region whose
     * every row takes focus itself, so focus already brings all of it into
     * view: there the bar would be one more stop between the last row and the
     * next control, and Up/Down on it scroll instead of leaving. It still
     * shows, drags and pages for a pointer.
     */
    readonly barStop = input(true, { transform: booleanAttribute });

    protected readonly region = contentChild(PmdDialogScrollDirective);

    /** The bar's column is held whenever the region can scroll at all. */
    protected readonly reserved = computed(() => this.region()?.enabled() ?? false);

    private pointer: {
        id: number;
        region: PmdDialogScrollDirective;
        top: number;
        height: number;
        thumbHeight: number;
        thumbOffset: number;
    } | null = null;

    /**
     * A mouse press on the track jumps there and drags from there; a press
     * on the thumb drags it from where it was taken.
     *
     * A finger (or a pen) is different (player reports 2026-12-05, #5850):
     * the slim touch thumb is a few px wide and its hit column 24, so the
     * old "jump to the tapped spot" threw the list to wherever a fingertip
     * that meant to take the thumb happened to land. So a touch takes the
     * thumb anywhere in its own height, plus `BALANCE.scrollbarTouchThumbSlopPx`
     * above and below, and drags it from there; a touch elsewhere on the
     * track turns ONE page toward itself (the triggers' page,
     * `BALANCE.dialogScrollPageFraction`), as a native track does, and
     * drags nothing.
     */
    protected pointerDown(event: PointerEvent, region: PmdDialogScrollDirective): void {
        if (!event.isPrimary || event.button !== 0 || !region.overflowing()) return;
        const host = event.currentTarget as HTMLElement;
        const track = host.querySelector<HTMLElement>('.pmd-scrollbar-track');
        const thumb = host.querySelector<HTMLElement>('.pmd-scrollbar-thumb');
        if (!track || !thumb) return;

        event.preventDefault();
        event.stopPropagation();
        const trackRect = track.getBoundingClientRect();
        const thumbRect = thumb.getBoundingClientRect();
        const thumbHeight = thumbRect.height || region.thumbHeightPx();
        // A press on a bar that is no stop leaves the cursor on its row.
        if (this.barStop()) host.focus();
        if (event.pointerType === 'touch' || event.pointerType === 'pen') {
            const slop = BALANCE.scrollbarTouchThumbSlopPx;
            const thumbTop = thumbRect.height ? thumbRect.top : trackRect.top + region.thumbTopPx();
            if (event.clientY < thumbTop - slop || event.clientY > thumbTop + thumbHeight + slop) {
                const page = Math.max(1, visibleHeight(region.element) * BALANCE.dialogScrollPageFraction);
                region.setScrollTop(region.scrollTop() + (event.clientY < thumbTop ? -page : page));
                return;
            }
            this.pointer = {
                id: event.pointerId,
                region,
                top: trackRect.top,
                height: trackRect.height,
                thumbHeight,
                // Measured from the thumb even when the finger sits in the
                // slop just off it, so taking the thumb never moves the list.
                thumbOffset: event.clientY - thumbTop,
            };
            host.setPointerCapture?.(event.pointerId);
            return;
        }
        const onThumb = !!(event.target as Element | null)?.closest('.pmd-scrollbar-thumb');
        this.pointer = {
            id: event.pointerId,
            region,
            top: trackRect.top,
            height: trackRect.height,
            thumbHeight,
            thumbOffset: onThumb ? event.clientY - thumbRect.top : (thumbRect.height || 0) / 2,
        };
        host.setPointerCapture?.(event.pointerId);
        this.setScrollFromPointer(event.clientY);
    }

    protected pointerMove(event: PointerEvent): void {
        if (this.pointer?.id !== event.pointerId) return;
        event.preventDefault();
        event.stopPropagation();
        this.setScrollFromPointer(event.clientY);
    }

    protected pointerEnd(event: PointerEvent): void {
        if (this.pointer?.id !== event.pointerId) return;
        event.stopPropagation();
        this.pointer = null;
    }

    private setScrollFromPointer(clientY: number): void {
        const pointer = this.pointer;
        if (!pointer) return;
        const travel = Math.max(0, pointer.height - pointer.thumbHeight);
        const max = pointer.region.maxScrollTop();
        const ratio = travel > 0
            ? Math.max(0, Math.min(1, (clientY - pointer.top - pointer.thumbOffset) / travel))
            : 0;
        pointer.region.setScrollTop(ratio * max);
    }
}
