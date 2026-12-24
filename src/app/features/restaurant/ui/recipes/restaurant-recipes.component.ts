import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../core/services/asset.service';
import { PAGE_LANGUAGE } from '../../../../core/services/i18n/page-language';
import { PmdDialogFrameComponent } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { ItemIconComponent } from '../../../../shared/components/item-icon/item-icon.component';
import { itemNameLang, itemNameText } from '../../../../shared/lib/items/item-name';
import { CAFE_UI_PATH } from '../../config/restaurant/cafe-furniture';
import { recipeSections } from './restaurant-recipes.model';
import type { RecipeIngredient, RestaurantRecipesData } from './restaurant-recipes.model';

/**
 * Spinda's Café's Recipes page: a card per dish, with its picture, its pay
 * and its numbered steps, each a station's picture over pictures of what
 * goes in it. Opened from the title card and the solo pause; closing it goes
 * back to the one it came from.
 *
 * It is read, never pressed: the frame's body scrolls by the arrows, the
 * d-pad, the wheel or a finger, and B, Escape or the X leave it, like the
 * records board. Every picture has its word beside it, so an image that does
 * not arrive only leaves the word (`missing`), and no color says anything
 * alone. The cards are the café's cream order slips.
 */
@Component({
    selector: 'app-restaurant-recipes',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, PmdDialogFrameComponent],
    host: { '[style.--cafe-ticket]': 'ticketFrame' },
    template: `
        <app-pmd-dialog-frame [label]="t('story.restaurant.recipes.title')">
            <h2 class="title" pmdDialogHeader tabindex="-1" data-lib-focus-target cdkFocusInitial>
                {{ t('story.restaurant.recipes.title') }}
            </h2>
            <p class="intro">{{ t('story.restaurant.recipes.intro') }}</p>
            @for (section of sections; track section.id) {
                <section [attr.aria-labelledby]="'recipes-' + section.id">
                    <h3 [id]="'recipes-' + section.id">{{ t(section.headingKey) }}</h3>
                    <ul class="cards" role="list">
                        @for (card of section.cards; track card.id) {
                            <li class="card" [attr.data-dish]="card.id">
                                <div class="head">
                                    <span class="dish" aria-hidden="true">
                                        @if (!missing().has(card.icon)) {
                                            <img [src]="url(card.icon)" alt="" (error)="miss(card.icon)" />
                                        }
                                    </span>
                                    <h4>{{ t(card.nameKey) }}</h4>
                                    <span class="pay">
                                        @if (!missing().has(coin)) {
                                            <img [src]="url(coin)" alt="" (error)="miss(coin)" />
                                        }
                                        {{ t('story.restaurant.recipes.pay', { money: card.pay }) }}
                                    </span>
                                </div>
                                @if (card.opensAt !== null) {
                                    <p class="opens">{{ t('story.restaurant.planning.shop.status.locked', { level: card.opensAt }) }}</p>
                                }
                                <ol class="steps" role="list">
                                    @for (step of card.steps; track step.stage; let n = $index) {
                                        <li>
                                            <span class="stage">
                                                <span class="n">{{ n + 1 }}</span>
                                                @if (!missing().has(step.icon)) {
                                                    <img [src]="url(step.icon)" alt="" (error)="miss(step.icon)" />
                                                }
                                                <span>{{ t(step.labelKey) }}</span>
                                            </span>
                                            @if (step.ingredients.length > 0) {
                                                <ul class="goes-in" role="list">
                                                    @for (food of step.ingredients; track $index) {
                                                        <li>
                                                            <span class="food" [class.chopped]="food.chopped" aria-hidden="true">
                                                                @if (food.paint; as paint) {
                                                                    <svg viewBox="0 0 16 16"><ellipse cx="8" cy="9" rx="6" ry="4.5" class="raw" [style.fill]="paint" /></svg>
                                                                } @else {
                                                                    <app-item-icon [itemId]="food.item" />
                                                                }
                                                            </span>
                                                            <span [attr.lang]="food.chopped ? null : nameLang(food.item)">{{ foodText(food) }}</span>
                                                        </li>
                                                    }
                                                </ul>
                                            }
                                            @if (step.bands.length > 0) {
                                                <ul class="bands" role="list">
                                                    @for (band of step.bands; track band.wordKey) {
                                                        <li>
                                                            <svg viewBox="0 0 16 16" aria-hidden="true">
                                                                <circle class="disc" cx="8" cy="8" r="7" />
                                                                @if (band.icon) {
                                                                    <path [attr.d]="band.icon" [style.fill]="band.colour" />
                                                                } @else {
                                                                    <path class="cross" d="M5 5L11 11M11 5L5 11" />
                                                                }
                                                            </svg>
                                                            <span>{{ t(band.wordKey) }}</span>
                                                            <span class="secs">{{ t('story.restaurant.recipes.seconds', { seconds: band.seconds }) }}</span>
                                                        </li>
                                                    }
                                                </ul>
                                                <p class="timed">{{ t('story.restaurant.recipes.timed') }}</p>
                                            }
                                        </li>
                                    }
                                </ol>
                            </li>
                        }
                    </ul>
                </section>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane, zoomed): explicit line-heights.
               Type in rem, held to the phone's text floor. */
            app-pmd-dialog-frame {
                --cafe-ink: #282018;
                --cafe-cream: #f8f0c8;
                --cafe-parchment: #f0d898;
                --cafe-wood: #a87038;
                --cafe-wood-dark: #583818;
                --cafe-red: #a83830;
                width: min(600px, calc(94vw * var(--ui-dialog-zoom-inv, 1)));
            }
            .title {
                margin: 0;
                font-size: 1.125rem;
            }
            .intro {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), 0.75rem);
                line-height: 1.35;
            }
            h3 {
                margin: 10px 0 6px;
                font-size: 0.875rem;
                line-height: 1.3;
                color: var(--pmd-gold, #f8d030);
            }
            ul,
            ol {
                list-style: none;
                margin: 0;
                padding: 0;
            }
            img {
                image-rendering: pixelated;
            }
            .cards {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(min(250px, 100%), 1fr));
                gap: 8px;
            }
            /* The order slip the HUD hangs its tickets on, over a flat stand-in while it loads. */
            .card {
                box-sizing: border-box;
                min-width: 0;
                padding: 0 4px 2px;
                border-style: solid;
                border-color: var(--cafe-red) var(--cafe-ink) var(--cafe-ink);
                border-width: 14px 6px 8px;
                border-image: var(--cafe-ticket) 7 3 4 3 fill / 14px 6px 8px / 0 round;
                background: var(--cafe-cream);
                background-clip: padding-box;
                image-rendering: pixelated;
                color: var(--cafe-ink);
                text-shadow: none;
                font-size: max(var(--ui-text-floor, 0px), 0.75rem);
                line-height: 1.25;
            }
            .head {
                display: flex;
                align-items: center;
                gap: 8px;
            }
            .dish {
                flex: none;
                box-sizing: border-box;
                width: 38px;
                height: 38px;
                padding: 1px;
                border: 2px solid var(--cafe-wood-dark);
                background: var(--cafe-parchment);
            }
            .dish img {
                display: block;
                width: 32px;
                height: 32px;
                object-fit: contain;
            }
            h4 {
                flex: 1 1 auto;
                min-width: 0;
                margin: 0;
                font-size: 0.9375rem;
                line-height: 1.2;
                font-weight: normal;
                overflow-wrap: anywhere;
            }
            .pay {
                flex: none;
                display: inline-flex;
                align-items: center;
                gap: 4px;
            }
            .pay img,
            .stage img {
                flex: none;
                width: 18px;
                height: 18px;
            }
            .opens {
                width: fit-content;
                margin: 4px 0 0;
                padding: 1px 6px;
                background: var(--cafe-red);
                color: var(--cafe-cream);
            }
            .steps {
                display: grid;
                margin-top: 6px;
            }
            .steps > li {
                padding: 5px 0;
                border-top: 2px dotted var(--cafe-wood);
            }
            .stage {
                display: flex;
                align-items: center;
                gap: 6px;
            }
            .n {
                flex: none;
                min-width: 18px;
                box-sizing: border-box;
                padding: 2px 3px;
                background: var(--cafe-wood-dark);
                color: var(--cafe-cream);
                text-align: center;
            }
            .goes-in,
            .bands {
                display: flex;
                flex-wrap: wrap;
                gap: 4px 10px;
                margin: 4px 0 0 24px;
            }
            .goes-in li,
            .bands li {
                display: inline-flex;
                align-items: center;
                gap: 4px;
            }
            .food {
                flex: none;
                box-sizing: border-box;
                width: 24px;
                height: 24px;
            }
            .food > * {
                display: block;
                width: 100%;
                height: 100%;
            }
            /* Chopped sits on a board, as on the tickets; the word says it too. */
            .food.chopped {
                background: var(--cafe-parchment);
                border-bottom: 3px solid var(--cafe-wood);
            }
            /* Pale batter on a cream card needs its edge. */
            .raw {
                stroke: var(--cafe-wood-dark);
                stroke-width: 1.5;
            }
            .bands svg {
                flex: none;
                width: 16px;
                height: 16px;
            }
            .disc {
                fill: var(--cafe-ink);
            }
            .cross {
                fill: none;
                stroke: var(--cafe-cream);
                stroke-width: 2;
            }
            .secs {
                color: var(--cafe-red);
            }
            .timed {
                margin: 4px 0 0 24px;
            }
        `,
    ],
})
export class RestaurantRecipesComponent {
    private readonly trans = inject(TranslationService);
    private readonly assets = inject(AssetService);
    private readonly language = inject(PAGE_LANGUAGE);

    protected readonly sections = recipeSections(inject<RestaurantRecipesData>(DIALOG_DATA));
    protected readonly coin = `${CAFE_UI_PATH}/hud_icon_coin.png`;
    protected readonly ticketFrame = `url("${this.url(`${CAFE_UI_PATH}/hud_ticket_frame.png`)}")`;
    /** Pictures that did not load: their words stand alone, never the browser's broken-image box. */
    protected readonly missing = signal<ReadonlySet<string>>(new Set());

    protected miss(path: string): void {
        this.missing.update(paths => new Set(paths).add(path));
    }

    protected url(path: string): string {
        return this.assets.getAssetUrl(path);
    }

    /** "2× Oran Berry", "Chopped Apple". */
    protected foodText(food: RecipeIngredient): string {
        const name = itemNameText(food.item, (key, params) => this.t(key, params));
        const item = food.count > 1 ? `${food.count}× ${name}` : name;
        return food.chopped ? this.t('story.restaurant.hud.step.chopped', { item }) : item;
    }

    protected nameLang(item: string): 'en' | null {
        return itemNameLang(item, this.language());
    }

    protected t(key: string, params?: object): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
