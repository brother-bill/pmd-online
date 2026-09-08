import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { describeItem } from '../../../config/item-registry';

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
 */
@Component({
    selector: 'app-rescue-reward-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame role="dialog" aria-label="Attach a thank-you reward" scroll="child">
            <h2 class="title" pmdDialogHeader>Attach a thank-you?</h2>
            <p class="hint" pmdDialogHeader>
                Offer one item to whoever rescues you. It's set aside now — and returned to
                storage if no rescue comes.
            </p>

            <ul class="rows">
                @for (opt of data.options; track opt.source + opt.itemKey) {
                <li class="row">
                    <span class="name" (mouseenter)="hovered.set(opt.itemKey)">
                        {{ opt.name }} <small>×{{ opt.count }}</small>
                    </span>
                    <span class="source">{{ opt.source === 'run' ? 'satchel' : 'storage' }}</span>
                    <button
                        type="button"
                        class="pmd-button action"
                        [attr.aria-label]="'Offer one ' + opt.name"
                        (mouseenter)="hovered.set(opt.itemKey)"
                        (focus)="hovered.set(opt.itemKey)"
                        (click)="dialogRef.close(opt)">
                        Offer
                    </button>
                </li>
                } @empty {
                <li class="row">Nothing to offer — the SOS goes out as-is.</li>
                }
            </ul>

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

            .title {
                margin: 0 0 4px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .hint {
                margin: 0 0 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.7;
            }

            /* The option list owns the scroll (scroll="child" on the frame);
               it fills the body up to its cap and shrinks with it when the
               frame is viewport-clamped. */
            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                flex: 1;
                min-height: 64px;
                max-height: calc(40dvh * var(--ui-dialog-zoom-inv, 0.3333));
                overflow-y: auto;
            }

            .row {
                display: flex;
                align-items: center;
                gap: 8px;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 3px 8px;
                margin-bottom: 2px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .name {
                flex: 1;
            }

            .source {
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .action {
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 3px 10px;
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
                padding: 4px 14px;
            }
        `,
    ],
})
export class RescueRewardDialogComponent {
    protected readonly dialogRef = inject<DialogRef<RescueRewardResult>>(DialogRef);
    protected readonly data = inject<RescueRewardData>(DIALOG_DATA);

    protected readonly hovered = signal<string | null>(null);

    protected readonly infoText = computed(() => {
        const key = this.hovered();
        if (!key) return 'Hover an item for details.';
        return describeItem(key);
    });
}
