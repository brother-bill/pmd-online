import {
    ChangeDetectionStrategy,
    Component,
    booleanAttribute,
    computed,
    contentChild,
    input,
} from '@angular/core';

import { PmdDialogScrollDirective } from '../dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';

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
 */
@Component({
    selector: 'app-pmd-scroll-shell',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.pmd-scroll-shell--fill]': 'fill()',
        '[class.pmd-scroll-shell--gutter]': 'reserved()',
    },
    template: `
        <ng-content />
        @if (region(); as scrollRegion) {
            @if (reserved() && scrollRegion.overflowing()) {
                <div
                    class="pmd-scrollbar"
                    data-pmd-scrollbar-control
                    role="scrollbar"
                    tabindex="0"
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
            :host(.pmd-scroll-shell--gutter) {
                grid-template-columns: minmax(0, 1fr) 18px;
                column-gap: var(--pmd-scroll-shell-bleed, 0px);
                margin-inline-end: calc(-1 * var(--pmd-scroll-shell-bleed, 0px));
            }

            :host(.pmd-scroll-shell--fill) {
                flex: 1 1 auto;
            }

            .pmd-scrollbar {
                box-sizing: border-box;
                position: relative;
                grid-column: 2;
                grid-row: 1;
                width: 18px;
                min-height: 24px;
                padding: 0;
                touch-action: none;
                user-select: none;
                cursor: pointer;
                image-rendering: pixelated;
                border: 0;
                border-radius: 0;
                background:
                    linear-gradient(rgba(6, 12, 29, 0.9), rgba(6, 12, 29, 0.9)),
                    repeating-linear-gradient(
                        0deg,
                        rgba(255, 255, 255, 0.12) 0 2px,
                        transparent 2px 4px
                    );
            }

            .pmd-scrollbar-track {
                position: absolute;
                inset: 0;
                display: block;
                border: 2px solid #e3ca82;
                background: rgba(0, 0, 0, 0.55);
            }

            .pmd-scrollbar-thumb {
                position: absolute;
                inset-inline: 1px;
                box-sizing: border-box;
                display: block;
                min-height: 12px;
                border: 2px solid #482b1e;
                background: var(--pmd-gold-bright, #f6d66f);
                box-shadow: inset 0 0 0 1px #fff3be;
            }

            .pmd-scrollbar:active .pmd-scrollbar-thumb {
                background: #fff0a6;
            }
        `,
    ],
})
export class PmdScrollShellComponent {
    /** Let a scroll owner claim the remaining height in its flex column. */
    readonly fill = input(false, { transform: booleanAttribute });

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
        const onThumb = !!(event.target as Element | null)?.closest('.pmd-scrollbar-thumb');
        this.pointer = {
            id: event.pointerId,
            region,
            top: trackRect.top,
            height: trackRect.height,
            thumbHeight: thumbRect.height || region.thumbHeightPx(),
            thumbOffset: onThumb ? event.clientY - thumbRect.top : (thumbRect.height || 0) / 2,
        };
        host.focus();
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
