import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    input,
    linkedSignal,
    output,
    signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { PortraitLoaderService } from '../../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { SpeciesArtCache } from '../../../species-art-note/species-art-cache';
import { MoveDetailsComponent } from '../../../move-details/move-details.component';
import { TypeChipComponent } from '../../../type-chip/type-chip.component';
import {
    ARMY_PICKER_CARD_COLUMNS,
    ARMY_PICKER_GAP_PX,
    ARMY_PICKER_OFFERS_KEYS,
    ARMY_PICKER_SOURCE_KEYS,
    armyPickerGrid,
    cardDexName,
    cardTypes,
    pickLimit,
    togglePick,
    type ArmyPickerCard,
    type ArmyPickerView,
} from './colosseum-army-picker.model';

let nextPickerId = 0;

/**
 * The army picker (doc 64 v2 §1.3): the new Pokémon after every bout, 1 of
 * the offers or (after a win) a defeated foe, with your army in the left
 * column, the offers in the middle and the next opponent on the right.
 *
 * Presentational: it takes the cards, the army, the picks allowed and a busy
 * flag, and emits the cards chosen. It calls no service but the portrait
 * loader; the HUD owns the run.
 *
 * - Each card is a portrait (by dex number, `SpeciesArtCache`; "?" when there
 *   is none), the species, its source, its types as type chips, the level and
 *   the copies (an opponent's two of a kind; one of each needs no number).
 *   An offer's card is a `libGameBtn variant="card"` with
 *   `aria-pressed` for picked; the army's and the opponent's are not controls.
 * - Each move is its own `libGameBtn`. Focus (Tab, the arrows, the pad's
 *   walk) and pointerenter both show it in the one details pane under the
 *   columns, which every move button names in `aria-describedby`. The pane
 *   is always there, so nothing is hover-only and nothing reflows.
 * - The columns are a fixed-width grid that never wraps, and a card's level
 *   and copies sit in fixed-width columns of their own, so they line up
 *   down a column and across the three.
 *
 * Pad and keyboard: every control is a native button, so Tab, Enter and Space
 * work as they do anywhere, and the HUD's input claim walks the d-pad and the
 * arrows through them and clicks on A, as it does for the phase panel.
 */
@Component({
    selector: 'app-colosseum-army-picker',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgTemplateOutlet, TranslatePipe, LibGameButtonDirective, MoveDetailsComponent, TypeChipComponent],
    template: `
        <section class="picker lib-game-focus-strong"
            data-testid="colosseum-army-picker"
            [attr.data-mode]="view().mode"
            [attr.aria-busy]="busy() || null"
            [attr.aria-labelledby]="ids.title">
            <h2 class="picker-title" [id]="ids.title">{{ offersKey() | translate }}</h2>

            <div class="columns"
                data-testid="army-picker-columns"
                [style.grid-template-columns]="gridColumns()"
                [style.column-gap.px]="gap">
                <section class="column" data-column="army" [attr.aria-labelledby]="ids.army">
                    <h3 class="column-title" [id]="ids.army">{{ 'story.colosseum.picker.army' | translate }}</h3>
                    @if (army().length === 0) {
                        <p class="empty">{{ 'story.colosseum.picker.armyEmpty' | translate }}</p>
                    } @else {
                        <ul class="cards">
                            @for (card of army(); track card.id) {
                                <li class="card" [attr.data-card]="card.id">
                                    <div class="head" [style.grid-template-columns]="cardColumns">
                                        <ng-container [ngTemplateOutlet]="headTpl" [ngTemplateOutletContext]="{ $implicit: card }" />
                                    </div>
                                    <ng-container [ngTemplateOutlet]="movesTpl" [ngTemplateOutletContext]="{ $implicit: card }" />
                                </li>
                            }
                        </ul>
                    }
                </section>

                <section class="column" data-column="offers" [attr.aria-labelledby]="ids.offers">
                    <h3 class="column-title" [id]="ids.offers">{{ 'story.colosseum.picker.pickCount' | translate: { count: limit() } }}</h3>
                    <ul class="cards">
                        @for (card of view().offers; track card.id) {
                            <li class="card" [attr.data-card]="card.id">
                                <button type="button"
                                    libGameBtn variant="card"
                                    class="head"
                                    [style.grid-template-columns]="cardColumns"
                                    [attr.aria-pressed]="isPicked(card.id)"
                                    [attr.aria-disabled]="blocked(card.id) || null"
                                    [attr.data-testid]="'army-picker-offer-' + card.id"
                                    (click)="toggle(card.id)">
                                    <ng-container [ngTemplateOutlet]="headTpl" [ngTemplateOutletContext]="{ $implicit: card }" />
                                </button>
                                <ng-container [ngTemplateOutlet]="movesTpl" [ngTemplateOutletContext]="{ $implicit: card }" />
                            </li>
                        }
                    </ul>
                </section>

                @if (view().opponent; as opponent) {
                    <section class="column" data-column="opponent" [attr.aria-labelledby]="ids.opponent">
                        <h3 class="column-title" [id]="ids.opponent">{{ 'story.colosseum.picker.opponent' | translate }}</h3>
                        <ul class="cards">
                            @for (card of opponent; track card.id) {
                                <li class="card" [attr.data-card]="card.id">
                                    <div class="head" [style.grid-template-columns]="cardColumns">
                                        <ng-container [ngTemplateOutlet]="headTpl" [ngTemplateOutletContext]="{ $implicit: card }" />
                                    </div>
                                    <ng-container [ngTemplateOutlet]="movesTpl" [ngTemplateOutletContext]="{ $implicit: card }" />
                                </li>
                            }
                        </ul>
                    </section>
                }
            </div>

            <div class="details" data-testid="army-picker-details">
                <app-move-details [id]="ids.details" [move]="activeMove()" />
            </div>

            <div class="foot">
                <p class="status" role="status" data-testid="army-picker-status">
                    @if (busy()) {
                        {{ 'story.colosseum.picker.busy' | translate }}
                    } @else {
                        {{ 'story.colosseum.picker.picked' | translate: { picked: picked().length, limit: limit() } }}
                    }
                </p>
                <button type="button"
                    libGameBtn
                    data-testid="army-picker-confirm"
                    [attr.aria-disabled]="!canConfirm() || null"
                    (click)="confirm()">
                    {{ 'story.colosseum.picker.confirm' | translate }}
                </button>
            </div>
        </section>

        <ng-template #headTpl let-card>
            <span class="portrait" aria-hidden="true" data-testid="army-picker-portrait">
                @if (portrait(card); as url) {
                    <img [src]="url" alt="" width="64" height="64" />
                } @else {
                    <span class="placeholder">?</span>
                }
            </span>
            <span class="who">
                <span class="species" lang="en">{{ card.fighter.species }}</span>
                <span class="tags">
                    <span class="tag" data-testid="army-picker-source">{{ sourceKey(card) | translate }}</span>
                    @if (card.fighter.shiny) {
                        <span class="tag">{{ 'story.colosseum.picker.shiny' | translate }}</span>
                    }
                    @if (card.fighter.mega; as mega) {
                        <span class="tag" lang="en">{{ mega }}</span>
                    }
                </span>
                @if (types(card).length > 0) {
                    <span class="types"
                        role="img"
                        data-testid="army-picker-types"
                        [attr.aria-label]="'story.colosseum.scout.types' | translate: { types: types(card).join(' / ') }">
                        @for (type of types(card); track type) {
                            <app-type-chip [type]="type" />
                        }
                    </span>
                }
            </span>
            <span class="num level" data-testid="army-picker-level">{{ 'story.colosseum.picker.level' | translate: { level: card.fighter.level } }}</span>
            <span class="num count" data-testid="army-picker-count">
                @if ((card.count ?? 1) > 1) {
                    {{ 'story.colosseum.picker.count' | translate: { count: card.count } }}
                }
            </span>
        </ng-template>

        <ng-template #movesTpl let-card>
            <ul class="moves" [attr.aria-label]="'story.colosseum.picker.moves' | translate: { species: card.fighter.species }">
                @for (move of card.fighter.moves; track $index) {
                    <li>
                        <button type="button"
                            libGameBtn variant="secondary"
                            class="move"
                            lang="en"
                            [attr.data-move]="move"
                            [attr.aria-describedby]="ids.details"
                            (focus)="showMove(move)"
                            (pointerenter)="showMove(move)"
                            (click)="showMove(move)">
                            {{ move }}
                        </button>
                    </li>
                }
            </ul>
        </ng-template>
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: auto;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: #fff;
            }
            .picker {
                box-sizing: border-box;
                width: max-content;
                max-width: 1888px;
                padding: 16px 20px;
                display: flex;
                flex-direction: column;
                gap: 14px;
                background: rgba(16, 24, 48, 0.97);
                border: 6px solid #f8f8f8;
                border-image: var(--pmd-menu-border);
                border-radius: 8px;
                text-shadow: var(--hud-text-shadow, 1px 1px 0 rgba(0, 0, 0, 0.85));
                -webkit-font-smoothing: none;
            }
            .picker-title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: var(--pmd-gold, #f8d030);
            }
            /* A fixed grid: the template is set from the model (fixed px
               columns), it never wraps, and the row is as wide as the columns. */
            .columns {
                display: grid;
                grid-auto-flow: column;
                align-items: start;
            }
            .column {
                min-width: 0;
                display: flex;
                flex-direction: column;
                gap: 8px;
                max-height: 560px;
                overflow-y: auto;
            }
            .column-title {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: var(--pmd-gold, #f8d030);
            }
            .cards,
            .moves {
                list-style: none;
                margin: 0;
                padding: 0;
            }
            .cards {
                display: flex;
                flex-direction: column;
                gap: 10px;
            }
            .card {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }
            .head {
                box-sizing: border-box;
                width: 100%;
                display: grid;
                align-items: center;
                column-gap: 10px;
                padding: 6px 10px;
                text-align: start;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
            div.head {
                border: var(--hud-panel-border, 2px solid rgba(255, 255, 255, 0.28));
                border-radius: 6px;
            }
            .portrait {
                width: 64px;
                height: 64px;
                display: grid;
                place-items: center;
                background: rgba(0, 0, 0, 0.35);
                border-radius: 4px;
                overflow: hidden;
            }
            .portrait img {
                width: 64px;
                height: 64px;
                image-rendering: pixelated;
            }
            .placeholder {
                font-size: calc(24px * var(--ui-font-scale, 1));
                opacity: 0.7;
            }
            .who {
                min-width: 0;
                display: flex;
                flex-direction: column;
                gap: 3px;
            }
            .species {
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            .tags {
                display: flex;
                gap: 6px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.85;
            }
            .types {
                display: inline-flex;
                gap: 4px;
            }
            .num {
                text-align: end;
                white-space: nowrap;
                font-variant-numeric: tabular-nums;
            }
            .moves {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 4px;
            }
            .move {
                box-sizing: border-box;
                width: 100%;
                padding: 4px 8px;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
            .empty {
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                opacity: 0.8;
            }
            .details {
                box-sizing: border-box;
                min-height: 132px;
                padding: 10px 12px;
                border: var(--hud-panel-border, 2px solid rgba(255, 255, 255, 0.28));
                border-radius: 6px;
            }
            .foot {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 16px;
            }
            .status {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
        `,
    ],
})
export class ColosseumArmyPickerComponent {
    /** The offers, the screen, and the next opponent when it is revealed. */
    readonly view = input.required<ArmyPickerView>();
    /** The army as it stands, one card a Pokémon. */
    readonly army = input<readonly ArmyPickerCard[]>([]);
    /** How many offers make a pick (1 for a recruit). */
    readonly picks = input(1);
    /** A save is in flight: nothing can be picked or confirmed. */
    readonly busy = input(false);

    /** The offers picked, in the offers' order, when the player confirms. */
    readonly chosen = output<readonly ArmyPickerCard[]>();

    private readonly instance = nextPickerId++;
    protected readonly ids = {
        title: `colosseum-army-picker-${this.instance}-title`,
        army: `colosseum-army-picker-${this.instance}-army`,
        offers: `colosseum-army-picker-${this.instance}-offers`,
        opponent: `colosseum-army-picker-${this.instance}-opponent`,
        details: `colosseum-army-picker-${this.instance}-details`,
    };
    protected readonly cardColumns = ARMY_PICKER_CARD_COLUMNS;
    protected readonly gap = ARMY_PICKER_GAP_PX;

    protected readonly art = new SpeciesArtCache(inject(PortraitLoaderService));

    /** The picks, by card id; a new view starts them over. */
    protected readonly picked = linkedSignal<ArmyPickerView, readonly string[]>({
        source: this.view,
        computation: () => [],
    });

    /** The move the details pane shows: the last one focused or pointed at. */
    protected readonly activeMove = signal<string | null>(null);

    protected readonly limit = computed(() => pickLimit(this.picks(), this.view().offers.length));

    protected readonly offersKey = computed(() => ARMY_PICKER_OFFERS_KEYS[this.view().mode]);

    protected readonly gridColumns = computed(() => armyPickerGrid(this.view().opponent ? 3 : 2));

    protected readonly canConfirm = computed(
        () => !this.busy() && this.limit() > 0 && this.picked().length === this.limit(),
    );

    constructor() {
        effect(() => {
            const cards = [...this.army(), ...this.view().offers, ...(this.view().opponent ?? [])];
            void this.art.load(cards.map(card => ({ species: cardDexName(card.fighter), shiny: card.fighter.shiny === true })));
        });
    }

    protected portrait(card: ArmyPickerCard): string | null {
        return this.art.url(cardDexName(card.fighter), card.fighter.shiny === true);
    }

    protected types(card: ArmyPickerCard): readonly string[] {
        return cardTypes(card.fighter);
    }

    protected sourceKey(card: ArmyPickerCard): string {
        return ARMY_PICKER_SOURCE_KEYS[card.source];
    }

    protected isPicked(id: string): boolean {
        return this.picked().includes(id);
    }

    /** Activating this card would do nothing: busy, nothing to pick, or every pick taken. */
    protected blocked(id: string): boolean {
        if (this.busy() || this.limit() === 0) return true;
        if (this.isPicked(id) || this.limit() === 1) return false;
        return this.picked().length >= this.limit();
    }

    protected toggle(id: string): void {
        if (this.busy()) return;
        this.picked.set(togglePick(this.picked(), id, this.limit()));
    }

    protected showMove(move: string): void {
        this.activeMove.set(move);
    }

    protected confirm(): void {
        if (!this.canConfirm()) return;
        const picked = new Set(this.picked());
        this.chosen.emit(this.view().offers.filter(card => picked.has(card.id)));
    }
}
