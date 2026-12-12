import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGameCheckboxDirective, LibGameChoiceDirective } from '@singularity/ngx-ui';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';

/** The move about to be cast (a registry name, shown as is) and how many teammates stand in its blast. */
export interface FriendlyFireWarningData {
    move: string;
    alliesInBlast: number;
}

/**
 * The player's answer. `snooze` is the "Don't ask again for 24 hours" box,
 * honored whichever button was pressed, as the carried-Poké warning's is.
 */
export interface FriendlyFireWarningAnswer {
    go: boolean;
    snooze: boolean;
}

/**
 * The "you're about to hit your own team" prompt (doc 07 §3.5: room-wide
 * moves hitting teammates is canon, so this asks rather than blocks). WHEN
 * it opens is `FriendlyFireGuardService`'s: once a dungeon run, never while
 * snoozed on this device, never with the setting off.
 *
 * Its own small dialog rather than a confirm, because the confirm has no
 * room for a checkbox (owner 2026-12-10: "Don't ask again for 24 hours",
 * like the carried-Poké warning, `CarriedMoneyDialogComponent`). Chrome is
 * the dialog frame and ngx-ui's button and choice row. Focus opens on
 * Cancel, as every prompt that guards a loss does.
 */
@Component({
    selector: 'app-friendly-fire-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibGameCheckboxDirective, LibGameChoiceDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="title">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
            <p class="body">{{ body }}</p>
            <p class="note">{{ t('dungeon.hud.friendlyFire.once') }}</p>
            <label libGameChoice class="snooze">
                <input
                    type="checkbox"
                    libGameCheckbox
                    data-testid="friendly-fire-snooze"
                    [checked]="snooze()"
                    (change)="onSnooze($event)"
                />
                {{ t('dungeon.hud.friendlyFire.snooze') }}
            </label>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" data-testid="friendly-fire-go" (click)="answer(true)">
                    {{ t('dungeon.hud.friendlyFire.confirm') }}
                </button>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    data-testid="friendly-fire-cancel"
                    cdkFocusInitial
                    (click)="answer(false)"
                >
                    {{ t('story.controls.cancel') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 360px;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .body {
                margin: 0 0 calc(10px * var(--ui-chrome, 1));
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .note {
                margin: 0 0 calc(10px * var(--ui-chrome, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                opacity: 0.85;
            }

            .snooze {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
                margin-bottom: calc(10px * var(--ui-chrome, 1));
            }

            .actions {
                display: flex;
                gap: var(--ui-space-4);
                justify-content: flex-end;
            }
        `,
    ],
})
export class FriendlyFireDialogComponent {
    private readonly dialogRef = inject<DialogRef<FriendlyFireWarningAnswer>>(DialogRef);
    protected readonly data = inject<FriendlyFireWarningData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);

    protected readonly snooze = signal(false);
    protected readonly title = this.t('dungeon.hud.friendlyFire.title');
    protected readonly body = this.t(
        this.data.alliesInBlast === 1 ? 'dungeon.hud.friendlyFire.body_one' : 'dungeon.hud.friendlyFire.body_many',
        { move: this.data.move, count: this.data.alliesInBlast },
    );

    protected onSnooze(event: Event): void {
        this.snooze.set((event.target as HTMLInputElement).checked);
    }

    protected answer(go: boolean): void {
        this.dialogRef.close({ go, snooze: this.snooze() });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
