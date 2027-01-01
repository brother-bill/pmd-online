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
import { PmdDialogScrollDirective } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { PmdBandSheetDirective } from '../../../../shared/directives/band-sheet.directive';
import { joinNames } from '../../../../shared/lib/items/exclusive-team-helps';
import { documentLocale } from '../../../../shared/lib/util/intl-locale';
import {
    ARMY_PICKER_CARD_COLUMNS,
    ARMY_PICKER_OFFERS_GRID,
    ARMY_PICKER_OFFERS_KEYS,
    ARMY_PICKER_OFFER_COLUMNS,
    ARMY_PICKER_SOURCE_KEYS,
    armyPickerColumns,
    cardFit,
    cardNickname,
    cardPortrait,
    cardTypes,
    pickLimit,
    togglePick,
    type ArmyPickerCard,
    type ArmyPickerColumn,
    type ArmyPickerFit,
    type ArmyPickerOwn,
    type ArmyPickerView,
} from './colosseum-army-picker.model';

let nextPickerId = 0;

/**
 * The army picker (doc 64 v2 §1.2, §1.3): the starter before bout 1, 1 of
 * the starter offers, and the new Pokémon after every bout, 1 of the offers
 * or (after a win) a defeated foe. The offers stand on the left, three to a
 * row, so the three are always in view together (doc 64 polish, finding 8);
 * the next opponent, and under it your army (empty before the starter), are
 * in the side column on the right.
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
 * - An offer's card says in words which of the next opponent's Pokémon it is
 *   strong against and weak to, two of each at most and nothing when neither
 *   is so (`cardFit`; never odds, doc 64 §6). The lines are in the button, so
 *   they are part of its accessible name.
 * - Bring your own (doc 64 §15.4) is a button under the offers while the pick
 *   has a seat for one (`own`). It only asks (`ownRequested`); the HUD opens
 *   the roster, and the one chosen there comes back as one more offer,
 *   already picked and, unlike a pick made here, with the focus on it (the
 *   HUD's doing). Taking it still waits for Confirm.
 * - Each move is its own `libGameBtn` with `appMovePreview`: pointing at
 *   it, focusing it (Tab, the arrows, the pad's walk) or tapping it shows
 *   its details in the move preview card beside its card's move list
 *   (`app-move-preview`, which the HUD mounts over the whole overlay), and
 *   never over the bottom row, so a click on Confirm is always Confirm's.
 * - A card's level and copies sit in fixed-width columns of their own, so
 *   they line up down a column (an offer is always one, so it has no copies).
 * - The offers and the side column scroll apart, each with the game's
 *   scrollbar when it holds more than fits (a win's beaten species make up to
 *   eight choices). The title and Confirm are outside both, always on screen.
 *   Where the box is narrow (a small phone, a large UI size) the side column goes
 *   under the offers instead, and the two scroll as one.
 * - Making the last pick moves focus to Confirm, by key, pad or pointer: every
 *   move is a stop, so the walk there was up to 19 presses. The way back to
 *   the cards is Shift+Tab or the arrows. The press that picked never
 *   confirms: the HUD asks for a fresh one (`canConfirm`, `guardConfirm`).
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
        PmdDialogScrollDirective,
        PmdScrollShellComponent,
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
                @if (sheet()) {
                    <div class="columns" data-testid="army-picker-columns">
                        @for (column of columns(); track column) {
                            <ng-container [ngTemplateOutlet]="columnTpl" [ngTemplateOutletContext]="{ $implicit: column }" />
                        }
                    </div>
                    <!-- The HUD's preview card is in the strip above, so the
                         sheet has its own, held between the title and the
                         foot: it never lies over Confirm. -->
                    <app-move-preview />
                } @else {
                    <!-- Every card has stops of its own, so no bar is one. The
                         outer one shows only in a narrow box, where the two
                         regions are one column. -->
                    <app-pmd-scroll-shell class="stack" [barStop]="false">
                        <div class="columns" data-testid="army-picker-columns" appPmdDialogScroll [attr.aria-labelledby]="ids.title">
                            <ng-container [ngTemplateOutlet]="columnTpl" [ngTemplateOutletContext]="{ $implicit: 'offers' }" />
                            <app-pmd-scroll-shell class="region" data-region="sides" [barStop]="false">
                                <div class="scroll" appPmdDialogScroll [attr.aria-labelledby]="sidesLabel()">
                                    @for (column of sides(); track column) {
                                        <ng-container [ngTemplateOutlet]="columnTpl" [ngTemplateOutletContext]="{ $implicit: column }" />
                                    }
                                </div>
                            </app-pmd-scroll-shell>
                        </div>
                    </app-pmd-scroll-shell>
                }
            </div>

            @if (sheet() && refusal()) {
                <p class="refusal" data-testid="colosseum-refusal">{{ refusal() }}</p>
            }
            <div class="foot" data-move-preview-avoid>
                <p class="status" role="status" data-testid="army-picker-status">
                    @if (busy()) {
                        {{ 'story.colosseum.picker.busy' | translate }}
                    } @else {
                        {{ 'story.colosseum.picker.picked' | translate: { picked: picked().length, limit: limit() } }}
                    }
                </p>
                <button type="button"
                    #confirmButton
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

        <!-- One group of cards under its heading. -->
        <ng-template #columnTpl let-column>
            <section class="column" [attr.data-column]="column" [attr.aria-labelledby]="columnId(column)">
                @switch (column) {
                    @case ('offers') {
                        @if (sheet()) {
                            <ng-container [ngTemplateOutlet]="offersTpl" />
                        } @else {
                            <app-pmd-scroll-shell data-region="offers" [barStop]="false">
                                <div class="scroll" appPmdDialogScroll [attr.aria-labelledby]="ids.offers">
                                    <ng-container [ngTemplateOutlet]="offersTpl" />
                                </div>
                            </app-pmd-scroll-shell>
                        }
                        <ng-container [ngTemplateOutlet]="ownTpl" />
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
        </ng-template>

        <!-- The offers under their heading. -->
        <ng-template #offersTpl>
            <h3 class="column-title" [id]="ids.offers">{{ 'story.colosseum.picker.pickCount' | translate: { count: limit() } }}</h3>
            <ul class="cards offers" data-testid="army-picker-offers" [style.grid-template-columns]="sheet() ? null : offersGrid">
                @for (card of offers(); track card.id) {
                    <li class="card" [attr.data-card]="card.id">
                        <button type="button"
                            libGameBtn variant="card"
                            class="head"
                            [style.grid-template-columns]="offerColumns"
                            [attr.aria-pressed]="isPicked(card.id)"
                            [attr.aria-disabled]="blocked(card.id) || null"
                            [attr.data-testid]="'army-picker-offer-' + card.id"
                            (click)="toggle(card.id)">
                            <ng-container [ngTemplateOutlet]="headTpl" [ngTemplateOutletContext]="{ $implicit: card, offer: true }" />
                        </button>
                        <ng-container [ngTemplateOutlet]="movesTpl" [ngTemplateOutletContext]="{ $implicit: card }" />
                    </li>
                }
            </ul>
        </ng-template>

        <!-- Bring your own, under the offers. -->
        <ng-template #ownTpl>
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

        <ng-template #headTpl let-card let-offer="offer">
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
            @if (!offer) {
                <span class="num count" data-testid="army-picker-count">
                    @if ((card.count ?? 1) > 1) {
                        {{ 'story.colosseum.picker.count' | translate: { count: card.count } }}
                    }
                </span>
            } @else if (fits().get(card.id); as fit) {
                @if (fit.strong.length > 0) {
                    <span class="fit strong" data-testid="army-picker-strong">{{ 'story.colosseum.picker.fit.strong' | translate: { foes: names(fit.strong) } }}</span>
                }
                @if (fit.weak.length > 0) {
                    <span class="fit weak" data-testid="army-picker-weak">{{ 'story.colosseum.picker.fit.weak' | translate: { foes: names(fit.weak) } }}</span>
                }
            }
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
                            [appMovePreview]="move"
                            [movePreviewUser]="card.fighter">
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
                display: flex;
                flex-direction: column;
                min-height: 0;
                pointer-events: auto;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: #fff;
            }
            .picker {
                box-sizing: border-box;
                /* The HUD's box caps it (.picker-wrap): what is over that
                   scrolls in the body, between the title and Confirm. */
                min-height: 0;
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
                color: var(--pmd-gold);
            }
            .picker:not(.sheet) > * {
                flex: none;
            }
            .picker:not(.sheet) > .body {
                container: army-picker / inline-size;
                flex: 0 1 auto;
                min-height: 0;
                display: flex;
                flex-direction: column;
            }
            /* The offers and the side column, one row as tall as the taller
               of them and never past the body. */
            .stack {
                flex: 0 1 auto;
            }
            .picker:not(.sheet) .columns {
                display: grid;
                grid-template-columns: minmax(0, 5fr) minmax(0, 2fr);
                grid-template-rows: minmax(0, 1fr);
                column-gap: 20px;
            }
            .scroll {
                display: flex;
                flex-direction: column;
                gap: 16px;
                overflow-y: auto;
                overscroll-behavior: contain;
            }
            .scroll > .column {
                flex: none;
            }
            /* A side card's own row takes no focus, so the walk up to its
               moves brings the row above them along. */
            [data-region='sides'] .move {
                scroll-margin-top: 180px;
            }
            .column {
                min-width: 0;
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            .column-title {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: var(--pmd-gold);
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
            .picker:not(.sheet) .offers {
                display: grid;
                align-items: start;
                gap: 14px 16px;
            }
            .card {
                min-width: 0;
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
            /* Wrapped, never run on under the level beside them. */
            .tags,
            .types {
                flex-wrap: wrap;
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
            /* Under the portrait and the name, the card's whole width. */
            .fit {
                grid-column: 1 / -1;
                margin-top: 4px;
                overflow-wrap: anywhere;
            }
            .fit.strong {
                color: var(--pmd-ok);
            }
            .fit.weak {
                color: var(--pmd-warn);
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
               the button (a phone's sheet scrolls everything as one). */
            .picker:not(.sheet) .columns > .column {
                min-height: 0;
            }
            [data-region='offers'] .scroll {
                gap: 8px;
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

            /* A box too narrow for a side column beside three cards. */
            @container army-picker (max-width: 1400px) {
                .picker:not(.sheet) .columns {
                    display: flex;
                    flex-direction: column;
                    gap: 16px;
                    overflow-y: auto;
                    overscroll-behavior: contain;
                }
                .picker:not(.sheet) .region,
                .picker:not(.sheet) .columns > .column {
                    flex: none;
                }
                .picker:not(.sheet) .species {
                    white-space: normal;
                    overflow-wrap: anywhere;
                }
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
            }
            .sheet .head {
                column-gap: 8px;
                padding: 6px 8px;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            .sheet .species {
                font-size: calc(16px * var(--ui-font-scale, 1));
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
    protected readonly offerColumns = ARMY_PICKER_OFFER_COLUMNS;
    protected readonly offersGrid = ARMY_PICKER_OFFERS_GRID;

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

    /** What each offer's card says of the next fight, by card id; nothing while the opponent is not revealed. */
    protected readonly fits = computed<ReadonlyMap<string, ArmyPickerFit>>(() => {
        const opponent = this.view().opponent ?? [];
        return new Map(this.offers().map(card => [card.id, cardFit(card, opponent)]));
    });

    protected readonly limit = computed(() => pickLimit(this.picks(), this.offers().length));

    protected readonly offersKey = computed(() => ARMY_PICKER_OFFERS_KEYS[this.view().mode]);

    /** The panel, wherever it is drawn: in place, or the band sheet's pane. */
    readonly panel = viewChild<ElementRef<HTMLElement>>('panel');

    private readonly confirmButton = viewChild<ElementRef<HTMLElement>>('confirmButton');

    /** The groups in reading order, which is the DOM's, so focus walks them as they are seen. */
    protected readonly columns = computed(() => armyPickerColumns(!!this.view().opponent));

    /** The side column's groups: all but the offers. */
    protected readonly sides = computed(() => this.columns().filter(column => column !== 'offers'));

    protected readonly sidesLabel = computed(() => this.sides().map(column => this.ids[column]).join(' '));

    /** Every pick is made and nothing is in flight: Confirm would take it. */
    readonly canConfirm = computed(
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

    /** Foes' names as one phrase in the player's language. */
    protected names(species: readonly string[]): string {
        return joinNames(species, documentLocale());
    }

    protected columnId(column: ArmyPickerColumn): string {
        return this.ids[column];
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
        // Not on an unpick, nor on a card refused because the picks are full.
        if (this.isPicked(id) && this.canConfirm()) this.focusConfirm();
    }

    /** Confirm is outside everything that scrolls, so nothing has to move to show it. */
    focusConfirm(): void {
        this.confirmButton()?.nativeElement.focus({ preventScroll: true });
    }

    protected confirm(): void {
        if (!this.canConfirm()) return;
        const picked = new Set(this.picked());
        this.chosen.emit(this.offers().filter(card => picked.has(card.id)));
    }
}
