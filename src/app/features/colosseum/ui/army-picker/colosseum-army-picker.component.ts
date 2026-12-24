import {
    ChangeDetectionStrategy,
    Component,
    type ElementRef,
    computed,
    effect,
    inject,
    input,
    linkedSignal,
    output,
    viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { SpeciesArtCache } from '../../../../shared/components/species-art-note/species-art-cache';
import { MovePreviewComponent } from '../../../../shared/components/move-details/move-preview.component';
import { MovePreviewDirective } from '../../../../shared/components/move-details/move-preview.directive';
import { TypeChipComponent } from '../../../../shared/components/type-chip/type-chip.component';
import { PmdBandSheetDirective } from '../../../../shared/directives/band-sheet.directive';
import {
    ARMY_PICKER_CARD_COLUMNS,
    ARMY_PICKER_GAP_PX,
    ARMY_PICKER_OFFERS_KEYS,
    ARMY_PICKER_SOURCE_KEYS,
    armyPickerColumns,
    armyPickerGrid,
    cardNickname,
    cardPortrait,
    cardTypes,
    pickLimit,
    togglePick,
    type ArmyPickerCard,
    type ArmyPickerOwn,
    type ArmyPickerView,
} from './colosseum-army-picker.model';

let nextPickerId = 0;

/**
 * The army picker (doc 64 v2 §1.2, §1.3): the starter before bout 1, 1 of
 * the starter offers, and the new Pokémon after every bout, 1 of the offers
 * or (after a win) a defeated foe, with your army in the left column (empty
 * before the starter), the offers in the middle and the next opponent on
 * the right.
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
 * - Bring your own (doc 64 §15.4) is a button under the offers while the pick
 *   has a seat for one (`own`). It only asks (`ownRequested`); the HUD opens
 *   the roster, and the one chosen there comes back as one more offer,
 *   already picked. Taking it still waits for Confirm.
 * - Each move is its own `libGameBtn` with `appMovePreview`: pointing at
 *   it, focusing it (Tab, the arrows, the pad's walk) or tapping it shows
 *   its details in the move preview card beside its card's move list
 *   (`app-move-preview`, which the HUD mounts over the whole overlay).
 * - The columns are a fixed-width grid that never wraps, and a card's level
 *   and copies sit in fixed-width columns of their own, so they line up
 *   down a column and across the three.
 *
 * Pad and keyboard: every control is a native button, so Tab, Enter and Space
 * work as they do anywhere, and the HUD's input claim walks the d-pad and the
 * arrows through them and clicks on A, as it does for the phase panel.
 *
 * ## On a phone held upright, a sheet under the canvas (`sheet`)
 *
 * The canvas is a strip about 180px tall there, and the three columns ran off
 * its side with Confirm on them: a player paid and could not go on (doc 64
 * polish, finding 1). So `PmdBandSheetDirective` draws the same panel in the
 * band under the deck's L / START / R row, in screen space (the hub menu's
 * recipe, `pmd-menu-panel.scss`): one column, the offers first, then the next
 * opponent, then the army. That column scrolls between the title and the foot,
 * so Confirm is always on screen. Rows are 44px or more and text 14px or more.
 * It covers the deck's B and has no Back, because the pick cannot be skipped.
 * The directive is in here, not round this component, so a pick made before
 * the phone turns is still made after it.
 */
@Component({
    selector: 'app-colosseum-army-picker',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrl: '../colosseum-sheet.scss',
    imports: [
        NgTemplateOutlet,
        TranslatePipe,
        LibGameButtonDirective,
        MovePreviewComponent,
        MovePreviewDirective,
        PmdBandSheetDirective,
        TypeChipComponent,
    ],
    template: `
        <!-- In place, or on a phone held upright a sheet in the band under
             the canvas (the class docblock). -->
        <ng-template [appPmdBandSheet]="sheet()">
        <section #panel class="picker lib-game-focus-strong"
            data-testid="colosseum-army-picker"
            [class.sheet]="sheet()"
            [class.colosseum-sheet]="sheet()"
            [class.pmd-band-sheet]="sheet()"
            [class.away]="away()"
            [attr.data-screen-notice-avoid]="sheet() ? '' : null"
            [attr.data-hud-obstacle]="sheet() ? '' : null"
            [attr.data-mode]="view().mode"
            [attr.aria-busy]="busy() || null"
            [attr.aria-labelledby]="ids.title">
            <h2 class="picker-title" [id]="ids.title">{{ offersKey() | translate }}</h2>

            <div class="body">
                <div class="columns"
                    data-testid="army-picker-columns"
                    [style.grid-template-columns]="gridColumns()"
                    [style.column-gap.px]="sheet() ? null : gap">
                    @for (column of columns(); track column) {
                        <section class="column" [class.with-own]="column === 'offers' && !!own()" [attr.data-column]="column" [attr.aria-labelledby]="ids[column]">
                            @switch (column) {
                                @case ('offers') {
                                    <h3 class="column-title" [id]="ids.offers">{{ 'story.colosseum.picker.pickCount' | translate: { count: limit() } }}</h3>
                                    <ul class="cards">
                                        @for (card of offers(); track card.id) {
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
                                    @if (own(); as mine) {
                                        <button type="button"
                                            libGameBtn variant="secondary"
                                            class="bring-own"
                                            data-testid="army-picker-own"
                                            aria-haspopup="dialog"
                                            [attr.aria-disabled]="busy() || null"
                                            (click)="askOwn()">
                                            <span>{{ 'story.colosseum.own.title' | translate }}</span>
                                            @if (mine.count !== null) {
                                                <span class="own-count" data-testid="army-picker-own-count">{{ 'story.colosseum.own.count' | translate: { count: mine.count } }}</span>
                                            }
                                        </button>
                                    }
                                }
                                @case ('army') {
                                    <h3 class="column-title" [id]="ids.army">{{ 'story.colosseum.picker.army' | translate }}</h3>
                                    @if (army().length === 0) {
                                        <p class="empty">{{ 'story.colosseum.picker.armyEmpty' | translate }}</p>
                                    } @else {
                                        <ng-container [ngTemplateOutlet]="shownTpl" [ngTemplateOutletContext]="{ $implicit: army() }" />
                                    }
                                }
                                @case ('opponent') {
                                    <h3 class="column-title" [id]="ids.opponent">{{ 'story.colosseum.picker.opponent' | translate }}</h3>
                                    <ng-container [ngTemplateOutlet]="shownTpl" [ngTemplateOutletContext]="{ $implicit: view().opponent }" />
                                }
                            }
                        </section>
                    }
                </div>
                @if (sheet()) {
                    <!-- The HUD's preview card is in the strip above, so the
                         sheet has its own, held between the title and the
                         foot: it never lies over Confirm. -->
                    <app-move-preview />
                }
            </div>

            @if (sheet() && refusal()) {
                <p class="refusal" data-testid="colosseum-refusal">{{ refusal() }}</p>
            }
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
                    class="confirm"
                    data-testid="army-picker-confirm"
                    [attr.aria-disabled]="!canConfirm() || null"
                    (click)="confirm()">
                    {{ 'story.colosseum.picker.confirm' | translate }}
                </button>
            </div>
        </section>
        </ng-template>

        <!-- Cards to look at, not to pick: the army's and the opponent's. -->
        <ng-template #shownTpl let-cards>
            <ul class="cards">
                @for (card of cards; track card.id) {
                    <li class="card" [attr.data-card]="card.id">
                        <div class="head" [style.grid-template-columns]="cardColumns">
                            <ng-container [ngTemplateOutlet]="headTpl" [ngTemplateOutletContext]="{ $implicit: card }" />
                        </div>
                        <ng-container [ngTemplateOutlet]="movesTpl" [ngTemplateOutletContext]="{ $implicit: card }" />
                    </li>
                }
            </ul>
        </ng-template>

        <ng-template #headTpl let-card>
            <span class="portrait" aria-hidden="true" data-testid="army-picker-portrait">
                @if (portrait(card); as url) {
                    <img [src]="url" alt="" width="64" height="64" />
                } @else {
                    <span class="placeholder">?</span>
                }
            </span>
            <span class="who">
                @if (nickname(card); as name) {
                    <span class="species">{{ name }}</span>
                } @else {
                    <span class="species" lang="en">{{ card.fighter.species }}</span>
                }
                <span class="tags">
                    @if (nickname(card)) {
                        <span class="tag" lang="en">{{ card.fighter.species }}</span>
                    }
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
            <ul class="moves" data-move-list [attr.aria-label]="'story.colosseum.picker.moves' | translate: { species: nickname(card) ?? card.fighter.species }">
                @for (move of card.fighter.moves; track $index) {
                    <li>
                        <button type="button"
                            libGameBtn variant="secondary"
                            class="move"
                            lang="en"
                            [attr.data-move]="move"
                            [appMovePreview]="move">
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
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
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
            /* Bring your own stays in sight under the offers: they scroll, not
               the column, which is taller by the button (a phone's sheet
               scrolls everything as one). */
            .picker:not(.sheet) .column.with-own {
                max-height: 624px;
                overflow: visible;
            }
            .picker:not(.sheet) .column.with-own .cards {
                min-height: 0;
                overflow-y: auto;
            }
            .picker:not(.sheet) .column.with-own .card {
                flex: none;
            }
            .bring-own {
                flex: none;
                box-sizing: border-box;
                width: 100%;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: space-between;
                gap: 4px 12px;
                padding: 8px 12px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
            .empty {
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                opacity: 0.8;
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

            /* The band under a portrait phone's canvas (the class docblock).
               The box is colosseum-sheet.scss's, shared with the other panels. */
            .picker.sheet {
                gap: 8px;
            }
            .sheet > * {
                flex: none;
            }
            /* What scrolls, and the box the move card is held to. */
            .sheet > .body {
                position: relative;
                flex: 1 1 0;
                min-height: 0;
            }
            .sheet .columns {
                height: 100%;
                display: flex;
                flex-direction: column;
                align-items: stretch;
                gap: 16px;
                overflow-y: auto;
                overscroll-behavior: contain;
            }
            .sheet .column {
                flex: none;
                max-height: none;
                overflow: visible;
            }
            .sheet .head {
                column-gap: 8px;
                padding: 6px 8px;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            .sheet .species {
                font-size: calc(16px * var(--ui-font-scale, 1));
            }
            .sheet .tags,
            .sheet .types {
                flex-wrap: wrap;
            }
            .sheet .move {
                min-height: 44px;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            .sheet .bring-own {
                min-height: 44px;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            .sheet .empty,
            .sheet .status,
            .sheet .refusal {
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            .sheet .refusal {
                margin: 0;
                line-height: 1.2;
                color: var(--pmd-warn, #ffb347);
            }
            .sheet .confirm {
                min-height: 44px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }
            /* The card's 440 design px are wider than a phone. */
            .picker.sheet app-move-preview {
                width: min(440px, 100%);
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
    /** Bring your own, and the one brought; null while the pick has no seat for one. */
    readonly own = input<ArmyPickerOwn | null>(null);
    /** A save is in flight: nothing can be picked or confirmed. */
    readonly busy = input(false);

    /** Draw it as a sheet in the band under a portrait phone's canvas (the class docblock). */
    readonly sheet = input(false);
    /** The sheet steps aside for an open panel (in place, the HUD hides its own box). */
    readonly away = input(false);
    /** Why the last press did nothing, shown over Confirm in the sheet (in place, the HUD's to show). */
    readonly refusal = input('');

    /** The offers picked, in the offers' order, when the player confirms. */
    readonly chosen = output<readonly ArmyPickerCard[]>();
    /** Bring your own was pressed: the HUD opens the roster. */
    readonly ownRequested = output<void>();

    private readonly instance = nextPickerId++;
    protected readonly ids = {
        title: `colosseum-army-picker-${this.instance}-title`,
        army: `colosseum-army-picker-${this.instance}-army`,
        offers: `colosseum-army-picker-${this.instance}-offers`,
        opponent: `colosseum-army-picker-${this.instance}-opponent`,
    };
    protected readonly cardColumns = ARMY_PICKER_CARD_COLUMNS;
    protected readonly gap = ARMY_PICKER_GAP_PX;

    protected readonly art = new SpeciesArtCache(inject(PortraitLoaderService));

    /** The card brought from the roster, by identity: a new choice is a new card. */
    private readonly ownCard = computed(() => this.own()?.card ?? null);

    /** Every card a pick is made from: the run's offers, then the one the player brought. */
    protected readonly offers = computed<readonly ArmyPickerCard[]>(() => {
        const card = this.ownCard();
        return card ? [...this.view().offers, card] : this.view().offers;
    });

    /**
     * The picks, by card id. One just brought from the roster arrives picked,
     * in place of any other; a new view starts them over; and a card that is
     * gone takes its pick with it.
     */
    protected readonly picked = linkedSignal<{ view: ArmyPickerView; card: ArmyPickerCard | null }, readonly string[]>({
        source: () => ({ view: this.view(), card: this.ownCard() }),
        computation: ({ view, card }, previous) => {
            if (card && card !== previous?.source.card) return [card.id];
            if (!previous || view !== previous.source.view) return [];
            return previous.value.filter(id => id === card?.id || view.offers.some(offer => offer.id === id));
        },
    });

    protected readonly limit = computed(() => pickLimit(this.picks(), this.offers().length));

    protected readonly offersKey = computed(() => ARMY_PICKER_OFFERS_KEYS[this.view().mode]);

    /** The panel, wherever it is drawn: in place, or the band sheet's pane. */
    readonly panel = viewChild<ElementRef<HTMLElement>>('panel');

    /** The columns in reading order, which is the DOM's, so focus walks them as they are seen. */
    protected readonly columns = computed(() => armyPickerColumns(this.sheet(), !!this.view().opponent));

    protected readonly gridColumns = computed(() => (this.sheet() ? null : armyPickerGrid(this.columns().length)));

    protected readonly canConfirm = computed(
        () => !this.busy() && this.limit() > 0 && this.picked().length === this.limit(),
    );

    constructor() {
        effect(() => {
            const cards = [...this.army(), ...this.offers(), ...(this.view().opponent ?? [])];
            void this.art.load(cards.map(cardPortrait));
        });
    }

    protected portrait(card: ArmyPickerCard): string | null {
        return this.art.url(cardPortrait(card));
    }

    protected types(card: ArmyPickerCard): readonly string[] {
        return cardTypes(card.fighter);
    }

    protected sourceKey(card: ArmyPickerCard): string {
        return ARMY_PICKER_SOURCE_KEYS[card.source];
    }

    protected nickname(card: ArmyPickerCard): string | null {
        return cardNickname(card);
    }

    protected askOwn(): void {
        if (!this.busy()) this.ownRequested.emit();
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

    protected confirm(): void {
        if (!this.canConfirm()) return;
        const picked = new Set(this.picked());
        this.chosen.emit(this.offers().filter(card => picked.has(card.id)));
    }
}
