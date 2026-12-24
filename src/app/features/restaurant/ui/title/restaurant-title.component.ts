import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { CAFE_NAME_DEFAULT_KEY } from '../../lib/kitchen/cafe-sign';
import { PmdDialogFrameComponent } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { titleOptions } from './restaurant-title.model';
import type { RestaurantTitleChoice, RestaurantTitleData } from './restaurant-title.model';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { AssetService } from '../../../../core/services/asset.service';
import { CAFE_UI_PATH } from '../../config/restaurant/cafe-furniture';

/**
 * Spinda's Café's title card (doc 45 §13.1, §16.5) — what walking in shows:
 * the logotype, then *Continue — Day N* (when there is a run to continue),
 * *New run*, *Cook together*, *Weekly Shift*, *Recipes*, *Juice Bar*,
 * *Records* and *Settings*.
 *
 * A CDK dialog in the `PmdDialogFrame` chrome (screen space): a column of
 * `.lib-game-btn`s, so the pad's d-pad walks them through `DialogService`'s
 * bridge, A presses, B / Escape / the ✕ close the card and leave the player
 * standing in the café — the chef's table and Spinda are still there to walk
 * up to. Closes with the `RestaurantTitleChoice`, or undefined.
 *
 * The logo is the approved café art's (2026-11-06, `facade-logo.png`):
 * Spinda's emblem beside the café's name, and the name crisp DOM text in the
 * art's wordmark treatment — a cream face, a Spinda-red rim, an ink edge and
 * a dark-wood drop — never a raster, so R18's own names and every language
 * letter in it.
 */
@Component({
    selector: 'app-restaurant-title',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="cafeName()">
            <div class="logo" pmdDialogHeader>
                <div class="mark">
                    @if (emblemFailed()) {
                        <!-- The emblem's own file has not reached the CDN (or the
                             CDN is down): Spinda's spotted face in vectors, never
                             the browser's broken-image box. -->
                        <svg class="emblem" viewBox="0 0 32 31" aria-hidden="true" focusable="false" data-testid="cafe-emblem-fallback">
                            <circle cx="16" cy="15.5" r="14.25" fill="#f8f0c8" stroke="#583818" stroke-width="2" />
                            <circle cx="16" cy="15.5" r="11.75" fill="none" stroke="#d85848" stroke-width="1.5" />
                            <ellipse cx="11" cy="11" rx="3.5" ry="3" fill="#d85848" />
                            <ellipse cx="21.5" cy="19.5" rx="4" ry="3.5" fill="#d85848" />
                            <ellipse cx="12.5" cy="21" rx="2" ry="1.8" fill="#d85848" />
                            <circle cx="13" cy="15" r="1.2" fill="#282018" />
                            <circle cx="19" cy="15" r="1.2" fill="#282018" />
                        </svg>
                    } @else {
                        <img class="emblem" [src]="emblem" alt="" (error)="emblemFailed.set(true)" />
                    }
                    <h2 class="logotype">{{ cafeName() }}</h2>
                </div>
                <p class="tagline">{{ t('story.restaurant.title.tagline') }}</p>
            </div>
            <div class="menu" role="group" [attr.aria-label]="t('story.restaurant.title.menu')">
                @for (row of rows; track row.choice; let first = $first) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="row"
                        [class.lead]="first"
                        [attr.data-choice]="row.choice"
                        [attr.cdkFocusInitial]="first ? '' : null"
                        (click)="pick(row.choice)"
                    >
                        <span>{{ t(row.labelKey, row.params) }}</span>
                        @if (row.detailKey) {
                            <span class="detail">{{ t(row.detailKey) }}</span>
                        }
                        @if (row.noteKey) {
                            <span class="detail"><span class="coin" aria-hidden="true">💰</span>{{ t(row.noteKey, row.noteParams) }}</span>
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
            .mark {
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 12px;
            }
            /* The emblem at x2 of its 32 px art, pixel-crisp. */
            .emblem {
                width: 64px;
                height: 62px;
                flex: none;
                image-rendering: pixelated;
            }
            /* The wordmark: cream face, Spinda-red rim, ink edge, dark-wood drop. */
            .logotype {
                margin: 0;
                font-size: 30px;
                line-height: 1.1;
                letter-spacing: 2px;
                overflow-wrap: anywhere;
                text-align: left;
                color: #f8f0c8;
                text-shadow:
                    -2px 0 0 #d85848,
                    2px 0 0 #d85848,
                    0 -2px 0 #d85848,
                    0 2px 0 #d85848,
                    -3px 0 0 #282018,
                    3px 0 0 #282018,
                    0 -3px 0 #282018,
                    0 3px 0 #282018,
                    3px 5px 0 #583818;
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
            /* The shops' Poké icon, beside the word it stands for. */
            .coin {
                margin-right: 4px;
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
    /** Spinda's emblem, the café art's (`CAFE_UI_PATH`); the wordmark beside it is live text. */
    protected readonly emblem = inject(AssetService).getAssetUrl(`${CAFE_UI_PATH}/emblem_32.png`);
    /** The emblem's image failed to load: the card draws its vector stand-in instead. */
    protected readonly emblemFailed = signal(false);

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
