import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';

/**
 * Bulletin board shell (doc 08 §2). The daily seeded mission board and
 * rescue jobs arrive with M6/M8 — this is the walk-up surface they plug into.
 */
@Component({
    selector: 'app-bulletin-board-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="panel" role="dialog" aria-label="Bulletin board">
            <h2 class="title">Bulletin Board</h2>
            <div class="tabs" role="tablist">
                @for (t of tabs; track t.key) {
                <button
                    type="button"
                    role="tab"
                    class="tab"
                    [attr.aria-selected]="tab() === t.key"
                    [class.active]="tab() === t.key"
                    (click)="tab.set(t.key)">
                    {{ t.label }}
                </button>
                }
            </div>
            <p class="empty">
                @switch (tab()) { @case ('daily') { The day's mission board is being pinned up —
                daily missions arrive with the mission system. } @case ('rescue') { No rescue jobs
                posted yet. Fallen teams will appear here. } @case ('accepted') { You haven't
                accepted any missions. } }
            </p>
            <button type="button" class="action close" (click)="dialogRef.close()">Close</button>
        </div>
    `,
    styles: [
        `
            .panel {
                width: 420px;
                background: rgba(16, 24, 48, 0.97);
                border: 3px solid #f8f8f8;
                border-radius: 8px;
                padding: 14px;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
                display: flex;
                flex-direction: column;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: flex;
                gap: 4px;
                margin-bottom: 8px;
            }

            .tab {
                flex: 1;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: 4px 4px 0 0;
                color: inherit;
                font: inherit;
                font-size: calc(12px * var(--ui-font-scale, 1));
                padding: 4px;
                cursor: pointer;
            }

            .tab.active {
                background: rgba(255, 255, 255, 0.25);
            }

            .empty {
                min-height: 80px;
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                opacity: 0.75;
                line-height: 1.5;
            }

            .action.close {
                margin-top: 10px;
                align-self: flex-end;
                background: rgba(255, 255, 255, 0.12);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                padding: 4px 14px;
                cursor: pointer;
            }
        `,
    ],
})
export class BulletinBoardDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly tabs = [
        { key: 'daily' as const, label: 'Daily' },
        { key: 'rescue' as const, label: 'Rescues' },
        { key: 'accepted' as const, label: 'Accepted' },
    ];
    protected readonly tab = signal<'daily' | 'rescue' | 'accepted'>('daily');
}
