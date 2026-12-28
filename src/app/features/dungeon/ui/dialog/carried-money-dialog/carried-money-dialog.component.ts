import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGameCheckboxDirective, LibGameChoiceDirective } from '@singularity/ngx-ui';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';

/** What Set Out hands the warning: where the party is going, and the wallet it carries. */
export interface CarriedMoneyWarningData {
    place: string;
    money: number;
    /** Set Out goes back into a saved run, and `money` is what that run holds: its floor, and the purse the bank takes first. */
    saved?: { floor: number; purse: number };
}

/**
 * The player's answer. `snooze` is the "Don't show again for 24 hours" box,
 * honored whichever button was pressed; a dialog closed by Escape or the
 * frame's X closes with nothing, which is "Not yet" without a snooze.
 */
export interface CarriedMoneyWarningAnswer {
    go: boolean;
    snooze: boolean;
}

/**
 * Set Out's carried-Poké warning (owner 2026-12-06, split from #5850): the
 * wallet goes into the dungeon with the party, a collapse takes all of it,
 * and an in-dungeon shop or bazaar keeper takes it as payment. The side note
 * says so in a line of its own rather than a tooltip, so a pad, a keyboard
 * and a touch screen all read it without hovering anything.
 *
 * Its own small dialog rather than a confirm, because the confirm has no
 * room for a checkbox. Chrome is the dialog frame and ngx-ui's button and
 * choice row: focus rings and checked state are the library's. Focus opens
 * on "Not yet", as every prompt that guards a loss does.
 */
@Component({
    selector: 'app-carried-money-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibGameCheckboxDirective, LibGameChoiceDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="title">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
            @if (data.saved; as saved) {
            <p class="body">{{ t('set_out.carried_money.saved.body', { place: data.place, floor: saved.floor, money: data.money }) }}</p>
            @if (saved.purse > 0) {
            <p class="body">{{ t('set_out.carried_money.saved.purse', { purse: saved.purse }) }}</p>
            }
            } @else {
            <p class="body">{{ t('set_out.carried_money.body', { money: data.money }) }}</p>
            }
            <p class="note">{{ t('set_out.carried_money.shops') }}</p>
            <label libGameChoice class="snooze">
                <input
                    type="checkbox"
                    libGameCheckbox
                    data-testid="carried-money-snooze"
                    [checked]="snooze()"
                    (change)="onSnooze($event)"
                />
                {{ t('set_out.carried_money.snooze') }}
            </label>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" (click)="answer(true)">
                    {{ data.saved ? t('set_out.carried_money.saved.go') : t('set_out.carried_money.go') }}
                </button>
                <button type="button" libGameBtn variant="secondary" cdkFocusInitial (click)="answer(false)">
                    {{ t('set_out.carried_money.back') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 380px;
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
export class CarriedMoneyDialogComponent {
    private readonly dialogRef = inject<DialogRef<CarriedMoneyWarningAnswer>>(DialogRef);
    protected readonly data = inject<CarriedMoneyWarningData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);

    protected readonly snooze = signal(false);
    protected readonly title = this.data.saved
        ? this.t('set_out.carried_money.saved.title')
        : this.t('set_out.carried_money.title', { money: this.data.money, place: this.data.place });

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
