import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { pauseOptions } from './restaurant-pause.model';
import type { RestaurantPauseChoice, RestaurantPauseData } from './restaurant-pause.model';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * The café's solo pause menu (doc 45 §12, §16.5): *Resume*, *Recipes*,
 * *Settings*, *Restart the day* and *Save & leave*. The kitchen's runner is stopped
 * while it is open, so no tick passes behind it.
 *
 * A CDK dialog in the `PmdDialogFrame` chrome; the pad's d-pad walks the
 * buttons, B / Escape / a tap on the backdrop is *Resume* (the dialog closes
 * with undefined, which the scene reads as resume). The two destructive rows
 * are only NAMED here — the scene asks `DialogService.confirm()` before
 * acting on either, with the safe answer as the default.
 */
@Component({
    selector: 'app-restaurant-pause',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.restaurant.pause.title')">
            <div pmdDialogHeader>
                <h2 class="title">{{ t('story.restaurant.pause.title') }}</h2>
                @if (data.day !== null && data.dayTitleKey) {
                    <p class="sub">{{ t('story.restaurant.day.card', { day: data.day, title: t(data.dayTitleKey) }) }}</p>
                }
            </div>
            <div class="menu" role="group" [attr.aria-label]="t('story.restaurant.pause.title')">
                @for (row of rows; track row.choice; let first = $first) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="row"
                        [attr.data-choice]="row.choice"
                        [attr.cdkFocusInitial]="first ? '' : null"
                        (click)="pick(row.choice)"
                    >
                        {{ t(row.labelKey) }}
                    </button>
                }
            </div>
            <p class="hint" pmdDialogFooter>{{ t('story.restaurant.pause.hint') }}</p>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: min(340px, calc(94vw * var(--ui-dialog-zoom-inv, 1)));
            }
            .title {
                margin: 0;
                font-size: 20px;
                text-align: center;
            }
            .sub {
                margin: 4px 0 8px;
                font-size: 13px;
                line-height: 1.3;
                text-align: center;
                color: var(--pmd-gold, #f8d030);
            }
            .menu {
                display: grid;
                gap: 6px;
            }
            /* Five rows and the header fit a 16:9 desktop; a finger keeps its 44px (--ui-target-min). */
            .row {
                min-height: max(38px, var(--ui-target-min, 44px));
                font-size: 15px;
                line-height: 1.25;
            }
            .hint {
                margin: 0;
                font-size: 12px;
                line-height: 1.3;
                text-align: center;
                opacity: 0.8;
            }
        `,
    ],
})
export class RestaurantPauseComponent {
    private readonly dialogRef = inject<DialogRef<RestaurantPauseChoice>>(DialogRef);
    protected readonly data = inject<RestaurantPauseData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);

    protected readonly rows = pauseOptions(this.data);

    protected pick(choice: RestaurantPauseChoice): void {
        this.dialogRef.close(choice);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
