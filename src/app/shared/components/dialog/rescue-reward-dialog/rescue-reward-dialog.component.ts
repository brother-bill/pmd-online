import { ChangeDetectionStrategy, Component, computed, inject, viewChild } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { describeItem } from '../../../config/item-registry';
import { AutoScrollOverflowDirective } from '../../../directives/auto-scroll-overflow.directive';

/** One offerable item: where it comes from decides where it's deducted. */
export interface RescueRewardOption {
    itemKey: string;
    name: string;
    count: number;
    source: 'run' | 'storage';
}

export interface RescueRewardData {
    options: RescueRewardOption[];
}

/** The picked option, or null/undefined when the player skips. */
export type RescueRewardResult = RescueRewardOption | null;

/**
 * SOS thank-you picker (2026-07-21): after choosing to post a rescue, the
 * fallen player may attach ONE item from their frozen run inventory or
 * from Kangaskhan storage. It's deducted immediately and paid to whoever
 * completes the rescue; if the SOS expires or is withdrawn it refunds to
 * storage.
 *
 * ## A windowed chooser in a SMALL dialog (doc 29 §7a / §7b)
 *
 * A row is a name, a source and ONE Offer button, so this is an
 * `appPmdCursorList`; the frame declares `scroll="none"` and an
 * `app-pmd-cursor-rail` replaces the bar.
 *
 * `pageSize="auto"` needs a list box that is NOT derived from the list's own
 * rows (§3.6's third trap), and the two shipped adopters got that by giving
 * the whole PANEL a definite height. That is the wrong trade here: this is a
 * three-item pick inside a modal that interrupts a run, and a 92dvh panel
 * holding three rows would be mostly empty. The requirement is only that the
 * box be definite, so it is the `.pane` that states a height and the panel
 * stays content-sized around it.
 */
@Component({
    selector: 'app-rescue-reward-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdDialogFrameComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        AutoScrollOverflowDirective,
    ],
    template: `
        <app-pmd-dialog-frame label="Attach a thank-you reward" scroll="none">
            <h2 class="title" pmdDialogHeader>Attach a thank-you?</h2>
            <p class="hint" pmdDialogHeader>
                Offer one item to whoever rescues you. It's set aside now — and returned to
                storage if no rescue comes.
            </p>

            <div class="pane">
                <ul
                    class="rows"
                    [appPmdCursorList]="data.options"
                    pageSize="auto"
                    #list="appPmdCursorList"
                    ariaLabel="Items you can offer">
                    @for (slot of list.window(); track slot.item.source + slot.item.itemKey) {
                    @let opt = slot.item;
                    <li class="row" [appPmdCursorRow]="slot">
                        <span class="name" appAutoScrollLine>{{ opt.name }} <small>×{{ opt.count }}</small></span>
                        <span class="source" appAutoScrollLine>{{ opt.source === 'run' ? 'satchel' : 'storage' }}</span>
                        <button
                            type="button"
                            class="pmd-button action"
                            [attr.aria-label]="'Offer one ' + opt.name"
                            [attr.aria-current]="slot.active ? 'true' : null"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            (pointerenter)="hoverRow($event, slot.index)"
                            (focus)="list.pointTo(slot.index)"
                            (click)="dialogRef.close(opt)">
                            Offer
                        </button>
                    </li>
                    } @empty {
                    <li class="row empty">Nothing to offer — the SOS goes out as-is.</li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="list" />
            </div>

            <div class="info" role="note" pmdDialogFooter>{{ infoText() }}</div>
            <button
                type="button"
                class="pmd-button close"
                pmdDialogFooter
                (click)="dialogRef.close(null)">
                No reward — just send the SOS
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 420px;
                max-height: calc(80dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            /* The list's box, stated here rather than on the panel. A
               measured window cannot be derived from the rows it measures
               (doc 29 §3.6) — that is circular and settles on one row — but
               "definite" is all it needs, and a definite PANE keeps this
               modal the size of the choice it interrupts a run to ask. The
               dvh cap is the short-viewport half: on a landscape phone the
               220px would be most of the screen. */
            .pane {
                display: flex;
                flex-direction: column;
                height: calc(220px * var(--ui-font-scale, 1));
                max-height: calc(45dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            .title {
                margin: 0 0 4px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint {
                margin: 0 0 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.7;
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                /* No scroller and no flex of its own: the directive
                   host-binds overflow: hidden plus flex: 1 1 0 and renders
                   exactly the rows that fit. */
            }

            /* Uniform by arithmetic, never by a clip (doc 29 §6.1):

                 button  11 x 1 + 12 padding + 2 border = 25
                 row     25 + 6 padding + 2 border      = 33
                 stride  33 + 2 margin                  = 35 */
            .row {
                display: flex;
                align-items: center;
                gap: 8px;
                box-sizing: border-box;
                min-height: calc(33px * var(--ui-font-scale, 1));
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 3px 8px;
                margin-bottom: 2px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .row.pmd-cursor-active {
                background: rgba(128, 216, 255, 0.18);
                border-color: rgba(128, 216, 255, 0.5);
            }

            .name {
                flex: 1;
                /* A flex item's automatic minimum is min-content, which is
                   wide enough for the whole unbroken name — without this the
                   name never overflows at all and the ROW grows instead,
                   which is the one thing a measured window cannot survive. */
                min-width: 0;
            }

            /* One line each: a wrapped line is a taller row, and one taller
               row desynchronises the measured window from what it measured.
               Panned rather than ellipsed — appAutoScrollLine owns the
               overflow of both, because the item name IS the choice here. */
            .name,
            .source {
                white-space: nowrap;
                line-height: 1;
            }

            .source {
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: var(--pmd-info);
            }

            .action {
                font-size: calc(11px * var(--ui-font-scale, 1));
                /* Stated: screen space re-resolves AND re-rounds 'normal' at
                   every used font size (ui-scale.config.ts). */
                line-height: 1;
                padding: 6px 10px;
            }

            .row.empty {
                justify-content: flex-start;
                opacity: 0.75;
            }

            .info {
                flex: 0 0 auto;
                height: calc(3 * 1.35 * 11px * var(--ui-font-scale, 1) + 6px);
                overflow: hidden;
                margin-top: 6px;
                padding-top: 4px;
                border-top: 1px solid rgba(255, 255, 255, 0.25);
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
                opacity: 0.85;
            }

            .close {
                margin-top: 6px;
                align-self: flex-end;
                padding: 6px 14px;
            }
        `,
    ],
})
export class RescueRewardDialogComponent {
    protected readonly dialogRef = inject<DialogRef<RescueRewardResult>>(DialogRef);
    protected readonly data = inject<RescueRewardData>(DIALOG_DATA);

    private readonly list = viewChild(PmdCursorListDirective);

    /**
     * What the CURSOR is on, not what the mouse last touched. The old
     * `hovered` signal only a pointer could move meant a player arrowing
     * through the offers never saw this pane change — the same defect doc 29
     * §7 filed against the shop.
     */
    protected readonly infoText = computed(() => {
        const options = this.data.options;
        if (options.length === 0) return '';
        const index = Math.min(this.list()?.cursor() ?? 0, options.length - 1);
        return describeItem(options[index].itemKey);
    });

    /**
     * Mouse hover moves the cursor; a TAP does not (doc 29 §3.4). A phantom
     * preview before the tap's own activation is the double-fire that gate
     * exists to stop.
     */
    protected hoverRow(event: PointerEvent, index: number): void {
        if (event.pointerType !== 'mouse') return;
        this.list()?.pointTo(index);
    }
}
