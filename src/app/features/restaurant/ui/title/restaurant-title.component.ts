import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { CAFE_NAME_DEFAULT_KEY } from '../../lib/kitchen/cafe-sign';
import { PmdDialogFrameComponent } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { titleOptions } from './restaurant-title.model';
import type { RestaurantTitleChoice, RestaurantTitleData } from './restaurant-title.model';
import { CafeDishArtComponent } from '../dish-art/cafe-dish-art.component';
import { LibGameButtonDirective, LibIconComponent } from '@singularity/ngx-ui';
import { AssetService } from '../../../../core/services/asset.service';
import { CAFE_UI_PATH } from '../../config/restaurant/cafe-furniture';

/** The choices that start a day, large at the top; every other one is a tile under them. */
const COOKING: readonly RestaurantTitleChoice[] = ['continue', 'new'];

/** One picture a choice, all of them the game's own: the HUD's icons, a dish, an ngx-ui icon or the records board's cup. */
interface TitlePicture {
    readonly ui?: string;
    readonly dish?: string;
    readonly icon?: 'calendar_month' | 'settings';
    readonly glyph?: string;
}
const PICTURES: Readonly<Record<RestaurantTitleChoice, TitlePicture>> = {
    continue: { ui: 'hud_icon_flame' },
    new: { ui: 'hud_icon_knife' },
    together: { ui: 'hud_icon_table' },
    weekly: { icon: 'calendar_month' },
    recipes: { ui: 'hud_icon_pot' },
    juiceBar: { dish: 'dream_juice' },
    records: { glyph: '🏆' },
    settings: { icon: 'settings' },
};

/**
 * Spinda's Café's title card (doc 45 §13.1, §16.5) — what walking in shows:
 * the logotype, then *Continue — Day N* (when there is a run to continue),
 * *New run*, *Cook together*, *Weekly Shift*, *Recipes*, *Juice Bar*,
 * *Records* and *Settings*.
 *
 * Every choice is in view at once, on a phone too (owner, 2026-12-24: it was
 * a column of eight equal rows, three of them showing on a computer): the one
 * or two that cook large, the first filled, and the rest as tiles.
 *
 * A CDK dialog in the `PmdDialogFrame` chrome (screen space): all of them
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
    imports: [CafeDishArtComponent, LibGameButtonDirective, LibIconComponent, NgTemplateOutlet, PmdDialogFrameComponent],
    template: `
        <!-- A choice's picture on the café's parchment, as a dish has. Decoration: the words name the choice. -->
        <ng-template #art let-picture>
            @if (picture.dish; as dish) {
                <app-cafe-dish-art class="art" [dish]="dish" />
            } @else {
                <span class="art plate" aria-hidden="true">
                    @if (picture.ui; as name) {
                        <img [src]="ui(name)" alt="" (error)="hide($event)" />
                    } @else if (picture.icon; as name) {
                        <lib-icon [name]="name" />
                    } @else {
                        {{ picture.glyph }}
                    }
                </span>
            }
        </ng-template>
        <app-pmd-dialog-frame [label]="cafeName()" [pinFooter]="true">
            <div class="mark" pmdDialogHeader>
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
                <p class="tagline">{{ t('story.restaurant.title.tagline') }}</p>
            </div>
            <!-- Cooking first and large, the rest as tiles: every choice in view at once.
                 One group and one order, so the d-pad walks it as it reads. -->
            <div class="menu" role="group" [attr.aria-label]="t('story.restaurant.title.menu')">
                <div class="cook">
                    @for (row of cooking; track row.choice; let first = $first) {
                        <button
                            type="button"
                            libGameBtn [variant]="first ? 'primary' : 'card'" class="row"
                            [class.lead]="first"
                            [attr.data-choice]="row.choice"
                            [attr.cdkFocusInitial]="first ? '' : null"
                            (click)="pick(row.choice)"
                        >
                            <ng-container [ngTemplateOutlet]="art" [ngTemplateOutletContext]="{ $implicit: pictures[row.choice] }" />
                            <span class="lines">
                                <span>{{ t(row.labelKey, row.params) }}</span>
                                @if (row.detailKey) {
                                    <span class="detail">{{ t(row.detailKey) }}</span>
                                }
                                @if (row.noteKey) {
                                    <span class="detail"><span class="coin" aria-hidden="true">💰</span>{{ t(row.noteKey, row.noteParams) }}</span>
                                }
                            </span>
                        </button>
                    }
                </div>
                <div class="tiles">
                    @for (row of tiles; track row.choice) {
                        <button type="button" libGameBtn variant="card" class="row tile" [attr.data-choice]="row.choice" (click)="pick(row.choice)">
                            <ng-container [ngTemplateOutlet]="art" [ngTemplateOutletContext]="{ $implicit: pictures[row.choice] }" />
                            <span class="lines">{{ t(row.labelKey, row.params) }}</span>
                        </button>
                    }
                </div>
            </div>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" (click)="dialogRef.close()">
                    {{ t('story.restaurant.title.lookAround') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styleUrl: '../cafe-panel.scss',
    styles: [
        `
            app-pmd-dialog-frame {
                width: min(540px, calc(94vw * var(--ui-dialog-zoom-inv, 1)));
            }
            /* The emblem beside the name and its line. The heading is the row's own
               child, so a phone pins the row whole; its line height is the X's,
               which is what the frame pads that row by. */
            .mark {
                display: grid;
                grid-template-columns: auto auto;
                align-items: center;
                justify-content: center;
                gap: 0 12px;
                line-height: var(--pmd-frame-close-size, 1.2);
            }
            /* The emblem's 32 px art at a whole number of screen pixels on a 1080p screen. */
            .emblem {
                width: calc(32px * 4 / 3);
                height: calc(31px * 4 / 3);
                grid-row: 1 / 3;
                image-rendering: pixelated;
            }
            /* The wordmark: cream face, Spinda-red rim, ink edge, dark-wood drop. */
            .logotype {
                margin: 0;
                font-size: 1.625rem;
                line-height: 1.1;
                letter-spacing: 2px;
                overflow-wrap: anywhere;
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
                font-size: var(--cafe-body);
                line-height: 1.25;
            }
            .menu {
                container-type: inline-size;
                display: grid;
                gap: var(--ui-space-4);
            }
            .cook,
            .tiles {
                display: grid;
                gap: var(--ui-space-3);
            }
            .tiles {
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }
            .row {
                box-sizing: border-box;
                width: 100%;
                height: 100%;
                display: flex;
                flex-direction: row;
                align-items: center;
                justify-content: flex-start;
                gap: var(--ui-space-4);
                min-height: max(40px, var(--ui-target-min, 24px));
                padding: var(--ui-space-3) var(--ui-space-4);
                font-size: 0.9375rem;
                line-height: 1.2;
                text-align: left;
            }
            .cook .row {
                min-height: 48px;
                font-size: 1.0625rem;
            }
            .lines {
                display: grid;
                gap: 2px;
                min-width: 0;
                overflow-wrap: anywhere;
            }
            .detail {
                font-size: var(--cafe-body);
            }
            .art {
                --cafe-dish-size: 28px;
                flex: none;
            }
            .plate {
                display: grid;
                place-items: center;
                box-sizing: border-box;
                width: 28px;
                height: 28px;
                border: 1px solid #583818;
                border-radius: 3px;
                background: #f0d898;
                color: #282018;
                font-size: 1.125rem;
                line-height: 1;
            }
            /* 9 px art at twice its size. */
            .plate img {
                width: 18px;
                height: 18px;
                image-rendering: pixelated;
            }
            .actions {
                justify-content: center;
            }
            @container (min-width: 400px) {
                .cook:has(> :nth-child(2)) {
                    grid-template-columns: 3fr 2fr;
                }
                .tiles {
                    grid-template-columns: repeat(3, minmax(0, 1fr));
                }
            }
            /* A phone on its side: all eight over the footer, with no scroll. */
            @media (max-height: 500px) {
                .emblem {
                    width: 32px;
                    height: 31px;
                }
                .logotype {
                    font-size: 1.25rem;
                }
                .tagline {
                    margin-top: 4px;
                }
                .row,
                .cook .row {
                    min-height: var(--ui-target-min, 24px);
                    padding-block: 2px;
                }
            }
        `,
    ],
})
export class RestaurantTitleComponent {
    protected readonly dialogRef = inject<DialogRef<RestaurantTitleChoice>>(DialogRef);
    private readonly data = inject<RestaurantTitleData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);
    private readonly records = inject(RestaurantRecordsService);
    private readonly assets = inject(AssetService);

    private readonly rows = titleOptions(this.data);
    /** Continue and New run (or Spinda's first shift), the first of them the card's one filled button. */
    protected readonly cooking = this.rows.filter(row => COOKING.includes(row.choice));
    protected readonly tiles = this.rows.filter(row => !COOKING.includes(row.choice));
    protected readonly pictures = PICTURES;
    /** Spinda's emblem, the café art's (`CAFE_UI_PATH`); the wordmark beside it is live text. */
    protected readonly emblem = this.ui('emblem_32');
    /** The emblem's image failed to load: the card draws its vector stand-in instead. */
    protected readonly emblemFailed = signal(false);

    /** The logotype is the café's own name (R18) — Spinda's until the player hangs another. */
    protected cafeName(): string {
        return this.records.cafeName() ?? this.t(CAFE_NAME_DEFAULT_KEY);
    }

    protected ui(name: string): string {
        return this.assets.getAssetUrl(`${CAFE_UI_PATH}/${name}.png`);
    }

    /** A picture that did not load leaves its plate empty, never the browser's broken-image box. */
    protected hide(event: Event): void {
        (event.target as HTMLElement).hidden = true;
    }

    protected pick(choice: RestaurantTitleChoice): void {
        this.dialogRef.close(choice);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
