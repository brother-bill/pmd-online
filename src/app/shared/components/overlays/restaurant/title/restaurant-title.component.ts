import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { RestaurantRecordsService } from '../../../../../core/services/restaurant/restaurant-records.service';
import { CAFE_NAME_DEFAULT_KEY } from '../../../../lib/kitchen/cafe-sign';
import { PmdDialogFrameComponent } from '../../../dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { titleOptions } from './restaurant-title.model';
import type { RestaurantTitleChoice, RestaurantTitleData } from './restaurant-title.model';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * Spinda's Café's title card (doc 45 §13.1, §16.5) — what walking in shows:
 * the logotype, then *Continue — Day N* (when there is a run to continue),
 * *New run*, *Cook together*, *Records* and *Settings*.
 *
 * A CDK dialog in the `PmdDialogFrame` chrome (screen space): a column of
 * `.lib-game-btn`s, so the pad's d-pad walks them through `DialogService`'s
 * bridge, A presses, B / Escape / the ✕ close the card and leave the player
 * standing in the café — the chef's table and Spinda are still there to walk
 * up to. Closes with the `RestaurantTitleChoice`, or undefined.
 *
 * The logotype is crisp DOM text in the Stadium marquee's treatment — gold
 * face, a hard dark edge and a drop — never a raster.
 */
@Component({
    selector: 'app-restaurant-title',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="cafeName()">
            <div class="logo" pmdDialogHeader>
                <h2 class="logotype">{{ cafeName() }}</h2>
                <p class="tagline">{{ t('story.restaurant.title.tagline') }}</p>
            </div>
            <div class="menu" role="group" [attr.aria-label]="t('story.restaurant.title.menu')">
                @for (row of rows; track row.choice; let first = $first) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="row"
                        [class.lead]="first"
                        [attr.cdkFocusInitial]="first ? '' : null"
                        (click)="pick(row.choice)"
                    >
                        <span>{{ t(row.labelKey, row.params) }}</span>
                        @if (row.detailKey) {
                            <span class="detail">{{ t(row.detailKey) }}</span>
                        }
                    </button>
                }
            </div>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" (click)="dialogRef.close()">
                    {{ t('story.restaurant.title.lookAround') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: min(400px, calc(94vw * var(--ui-dialog-zoom-inv, 1)));
            }
            .logo {
                text-align: center;
                padding: 4px 0 8px;
            }
            .logotype {
                margin: 0;
                font-size: 30px;
                line-height: 1.1;
                letter-spacing: 2px;
                overflow-wrap: anywhere;
                color: var(--pmd-gold, #f8d030);
                text-shadow:
                    -2px 0 0 #3a2410,
                    2px 0 0 #3a2410,
                    0 -2px 0 #3a2410,
                    0 2px 0 #3a2410,
                    3px 4px 0 rgba(0, 0, 0, 0.55);
            }
            .tagline {
                margin: 6px 0 0;
                font-size: 13px;
                line-height: 1.3;
                opacity: 0.85;
            }
            .menu {
                display: grid;
                gap: 8px;
            }
            .row {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 2px;
                min-height: 44px;
                font-size: 15px;
                line-height: 1.25;
            }
            .row.lead {
                border-color: var(--pmd-gold, #f8d030);
            }
            .detail {
                font-size: 12px;
                opacity: 0.8;
            }
            .actions {
                display: flex;
                justify-content: center;
            }
        `,
    ],
})
export class RestaurantTitleComponent {
    protected readonly dialogRef = inject<DialogRef<RestaurantTitleChoice>>(DialogRef);
    private readonly data = inject<RestaurantTitleData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);
    private readonly records = inject(RestaurantRecordsService);

    protected readonly rows = titleOptions(this.data);

    /** The logotype is the café's own name (R18) — Spinda's until the player hangs another. */
    protected cafeName(): string {
        return this.records.cafeName() ?? this.t(CAFE_NAME_DEFAULT_KEY);
    }

    protected pick(choice: RestaurantTitleChoice): void {
        this.dialogRef.close(choice);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
