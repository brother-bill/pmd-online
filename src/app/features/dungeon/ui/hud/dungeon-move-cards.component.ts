import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibRovingToolbarDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';
import { DungeonTurnStore } from '../../lib/turn-system';
import type { MoveSlotSnapshot } from '../../lib/turn-system';
import { floorMoveReach } from '../../lib/turn-system/floor-conditions';
import {
    moveDetails,
    moveRangeShortKey,
    moveRankAria,
    moveRankProgressFor,
    MOVE_RANGE_SHORT_KEYS,
    type MoveDetails,
    type MoveRankProgress,
    type PMDMoveRange,
} from '../../../../shared/lib/pokemon-data';
import { MoveRankMeterComponent } from '../../../../shared/components/move-rank/move-rank-meter.component';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { FriendlyFireGuardService } from '../../services/friendly-fire-guard.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { UiSfxService } from '../../../../core/services/ui-sfx/ui-sfx.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { PhoneLayoutService } from '../../services/phone-layout/phone-layout.service';
import { DUNGEON_MOVE_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';
import { moveCategoryKey } from '../../../../shared/components/move-details/move-details.component';
import { TypeIconComponent } from '../../../../shared/components/type-icon/type-icon.component';
import { typeTint, type TypeTint } from '../../../../shared/config/type-colours.config';
import { DHUD_PANEL_BG } from '../../../../shared/config/ui-colours.config';
import { UI_SFX_VOLUME } from '../../../../shared/config/ui-sfx.config';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import {
    castMoveSlot,
    MOVE_LOCK_REASON_KEYS,
    MOVE_LOCK_WORD_KEYS,
    moveCastRefusal,
    type MoveCastOutcome,
    type MoveCastRefusal,
} from './move-cast';
import type { HudBarPlan } from './hud-fit';

/** The card's short range word, by range (the long one is the details panel's). */
export const MOVE_CARD_RANGE_KEYS = MOVE_RANGE_SHORT_KEYS;

/**
 * A card's move facts with the range this floor gives the leader's use
 * (`floorMoveReach`, doc 83 §3.13): Expanding Force reads Room on Psychic
 * Terrain and Grassy Glide reads 2 tiles on Grassy Terrain, under a grounded
 * leader, so the card says what the press will do.
 */
export function liveDetails(
    moveName: string,
    leader: Parameters<typeof floorMoveReach>[1] | undefined,
    conditions: Parameters<typeof floorMoveReach>[2],
): MoveDetails {
    const details = moveDetails(moveName);
    const reach = leader && conditions.length > 0 ? floorMoveReach(moveName, leader, conditions) : undefined;
    return reach ? { ...details, range: reach.range, target: reach.target } : details;
}

/** How many pips a card's PP row draws: a share of the bar, not one per PP. */
export const MOVE_CARD_PIPS = 10;

/** Filled pips for `current` of `max` PP: never zero while any PP is left. */
export function ppPips(current: number, max: number, pips = MOVE_CARD_PIPS): number {
    if (max <= 0 || current <= 0) return 0;
    return Math.max(1, Math.min(pips, Math.round((current / max) * pips)));
}

/** A dry card pressed: the overlay opens its move's restore page (#6373). */
export interface MoveRestorePress {
    /** The card's slot, 0-based. */
    readonly index: number;
    readonly moveName: string;
}

/** One card's model: the slot and the facts the card prints. */
interface MoveCard {
    readonly index: number;
    readonly slot: MoveSlotSnapshot | null;
    readonly details: MoveDetails | null;
    readonly refusal: MoveCastRefusal | null;
    readonly alliesInBlast: number;
    readonly pips: readonly boolean[];
    /** The card's colours from its move's type (null for an empty slot). */
    readonly tint: TypeTint | null;
    /** The move's rank chip and bar (doc 87 §7), or null where none shows. */
    readonly rank: MoveRankProgress | null;
}

/**
 * The leader's four move cards, the bottom bar's centre (doc 69 §3 [H],
 * ticket H3): slot key and name, type chip and range, category and power,
 * PP and its pips, and the states a card can be in, each said in words as
 * well as drawn (sealed, shut by a status, no PP, allies in range, linked).
 * After its type and range, the move's rank: the move lists' chip and exp bar
 * (`MoveRankMeterComponent`, compact; player request 2026-12-18, owner
 * 2026-12-19), drawn only where the slot carries the team's rank points and
 * the move ranks, and said in the card's name after its PP.
 *
 * Click, tap or the slot's key (1-4 by default, `dhud.move-*`, handled by
 * the overlay) casts it through `castMoveSlot`, the one guard the move
 * wheel shares, so a sealed or empty slot is refused by the same rule and
 * a room-wide move asks the same friendly-fire question. A card out of PP
 * (and only that: sealed, locked and empty still refuse) casts nothing and
 * emits `restore` instead, which the overlay answers with the ground menu's
 * "Restore ‹move›'s PP" page (#6373 part 2, option A). The wheel stays:
 * it is the pad's path and the phone's (the cards fold away on a phone
 * until the phone bar variant, H10).
 *
 * Each card is a `libGameBtn` in a `libRovingToolbar` named "Moves"; its
 * accessible name is the whole card in order ("1, Tackle, Normal, Front,
 * Physical · 35, 35 of 35 PP, Rank 2 of 5, 32 of 50 points"). A refused card stays focusable and says why
 * in its name, `aria-disabled`, so a screen reader can still read it. A dry
 * card is not disabled, because pressing it does something: its state word
 * stays "No PP", and its name adds "press to restore". A
 * pointer press never takes focus (mousedown is cancelled), so Space after
 * a click is still the walker's attack and not this card again.
 */
@Component({
    selector: 'app-dungeon-move-cards',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        LibRovingToolbarDirective,
        LibRovingToolbarItemDirective,
        TypeIconComponent,
        HudIconComponent,
        MoveRankMeterComponent,
    ],
    host: { '[class.slim]': 'slim()', '[class.paired]': 'paired()', '[class.lean]': "row() === 'lean'", '[class.tall]': "row() === 'tall'", '[class.wide]': 'wide()', '[class.upright]': 'upright() !== null', '[class.beside]': "upright() === 'beside'" },
    template: `
        <div class="cards" data-hud-obstacle data-screen-notice-avoid libRovingToolbar [attr.aria-label]="t('dungeon.hud.moves.aria')">
            @for (card of shownCards(); track card.index) {
            @if (card.slot && card.details; as details) {
            <button
                type="button"
                libGameBtn
                variant="card"
                libRovingToolbarItem
                class="card"
                [class.short]="short()"
                [class.sealed]="card.refusal === 'sealed'"
                [class.no-pp]="card.refusal === 'no-pp' || card.refusal === 'locked'"
                [class.allies]="card.alliesInBlast > 0"
                [attr.data-slot]="card.index + 1"
                [attr.data-type]="details.type"
                [style.--tint-top]="card.tint?.top"
                [style.--tint-body]="card.tint?.body"
                [style.--tint-hover]="card.tint?.hover"
                [style.--tint-accent]="card.tint?.accent"
                [attr.aria-disabled]="card.refusal !== null && card.refusal !== 'no-pp' ? 'true' : null"
                [attr.data-restore]="card.refusal === 'no-pp' ? '' : null"
                [attr.aria-label]="cardLabel(card)"
                (mousedown)="$event.preventDefault()"
                (click)="cast(card.index)">
                @if (slim()) {
                <!-- A phone on its side: the move, its type and its PP, or
                     the word for why it cannot be used now. The name still
                     says the whole card. -->
                <span class="name" aria-hidden="true" lang="en">{{ card.slot.name }}</span>
                <span class="slim-facts" aria-hidden="true">
                    @if (upright() !== null) {
                    <span class="key">{{ card.index + 1 }}</span>
                    }
                    <app-type-icon class="type-badge" [type]="details.type" />
                    @if (card.refusal === 'sealed') {
                    <span class="state">{{ t('dungeon.hud.moves.sealed') }}</span>
                    } @else if (card.refusal === 'locked' && card.slot.lockedBy) {
                    <span class="state">{{ t(lockWordKeys[card.slot.lockedBy]) }}</span>
                    } @else {
                    <span class="pp">{{ card.slot.currentPp }}/{{ card.slot.maxPp }}</span>
                    }
                </span>
                } @else {
                <!-- Three rows that never wrap (owner 2026-11-04: "The
                     attack move cards, Physical/power and PP numbers should
                     all fit on the same row"): key, name and the type's
                     badge; the type and range words with any state; then
                     category, power and PP together. The pips run along the
                     foot. A wider card buys the bar its lost height. The
                     move's rank closes the second row, its words in the
                     card's name: the first row's name has no room to give. -->
                <span class="row head">
                    <span class="key" aria-hidden="true">{{ slotKey(card.index) }}</span>
                    <span class="name" lang="en">{{ card.slot.name }}</span>
                    <app-type-icon class="type-badge" [type]="details.type" />
                </span>
                <span class="row sub" aria-hidden="true">
                    <span class="words"><span class="type-word">{{ details.type }}</span> · {{ t(rangeKey(details.range)) }}</span>
                    @if (card.rank; as rank) {
                    <app-move-rank-meter class="rank" compact [progress]="rank" />
                    }
                    @if (card.refusal === 'sealed') {
                    <span class="state">{{ t('dungeon.hud.moves.sealed') }}</span>
                    } @else if (card.refusal === 'locked' && card.slot.lockedBy) {
                    <span class="state">{{ t(lockWordKeys[card.slot.lockedBy]) }}</span>
                    } @else if (card.refusal === 'no-pp') {
                    <span class="state">{{ t('dungeon.hud.moves.no_pp') }}</span>
                    } @else if (card.alliesInBlast > 0) {
                    <span class="state warn">{{ t('dungeon.hud.moves.allies') }}</span>
                    } @else if (card.slot.linkedToNext) {
                    <span class="flag linked"><app-hud-icon name="link" /><span class="flag-word">{{ t('dungeon.hud.moves.linked') }}</span></span>
                    }
                </span>
                <span class="row stats" aria-hidden="true">
                    <span class="category">{{ categoryText(details) }}</span>
                    <span class="power">{{ details.basePower > 0 ? details.basePower : '—' }}</span>
                    <span class="pp"><span class="pp-key">{{ t('dungeon.hud.moves.pp') }}</span>&ngsp;<b>{{ card.slot.currentPp }}</b>/{{ card.slot.maxPp }}</span>
                </span>
                <span class="pips" aria-hidden="true">
                    @for (on of card.pips; track $index) {
                    <span class="pip" [class.on]="on"></span>
                    }
                </span>
                }
            </button>
            } @else {
            <div class="card empty" [attr.data-slot]="card.index + 1">
                <span class="key" aria-hidden="true">{{ slotKey(card.index) }}</span>
                <span class="name">{{ t('dungeon.hud.moves.empty') }}</span>
            </div>
            } }
            @if (compact()) {
            <!-- A landscape phone's bar (doc 69 §7): two cards and More,
                 which opens the move wheel with all four. -->
            <button
                type="button"
                libGameBtn
                variant="card"
                libRovingToolbarItem
                class="card more"
                data-move-more
                [attr.aria-label]="t('dungeon.hud.moves.more_aria')"
                (mousedown)="$event.preventDefault()"
                (click)="openWheel()">
                <app-hud-icon class="more-glyph" name="wheel" />
                <span class="name" aria-hidden="true">{{ t('dungeon.hud.moves.more') }}</span>
            </button>
            }
        </div>
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            /* Design space: raw 1920x1080 px, fonts times --ui-font-scale,
               colours from the tokens. A cell of the bottom bar: the bar
               draws the panel, each card is ngx-ui's card button (focus and
               pressed are ngx-ui's, never this file's; the card only sets
               the button's own colour tokens to its type's tint). */
            :host {
                display: block;
                height: 100%;
                pointer-events: none;
            }

            .cards {
                display: flex;
                align-items: stretch;
                gap: 8px;
                height: 100%;
                box-sizing: border-box;
                padding: 7px 8px;
                min-width: 0;
            }

            /* Wider and shorter (owner 2026-11-04: "It's fine if the cards
               are a little wider to make sure we save on height"): three
               rows, the bar's fixed height. The type's tint is faint over
               the panel's night blue (typeTint, held to AA by its spec),
               lit at the top corner, with a strong edge of the type's
               colour down the left. */
            .card {
                pointer-events: auto;
                display: grid;
                /* One full-width column: the card variant's
                   justify-content (flex-start) would otherwise shrink the
                   track to its content. */
                grid-template-columns: minmax(0, 1fr);
                grid-template-rows: auto auto auto 1fr;
                align-content: start;
                row-gap: 2px;
                box-sizing: border-box;
                /* A width, not just a basis: a basis does not count toward
                   the bar's intrinsic size. */
                flex: 0 1 auto;
                width: 236px;
                min-width: 150px;
                height: 100%;
                min-height: 0;
                padding: 6px 10px 6px 14px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                text-align: left;
                color: var(--dhud-text);
                --lib-game-btn-bg: linear-gradient(160deg, var(--tint-top, var(--dhud-panel-top)) 0%, var(--tint-body, var(--dhud-panel-bg)) 62%);
                --lib-game-btn-bg-hover: var(--tint-hover, var(--dhud-panel-top));
                --lib-game-btn-bg-active: var(--tint-hover, var(--dhud-panel-top));
                --lib-game-btn-border-color: var(--dhud-frame-soft);
                --lib-game-btn-radius: 10px;
                box-shadow: inset 4px 0 0 var(--tint-accent, var(--dhud-frame));
            }

            .row {
                display: flex;
                align-items: center;
                gap: 6px;
                min-width: 0;
                white-space: nowrap;
            }

            /* Words may ellipsize; the key ring, the badge and the numbers
               never clip. */
            .name,
            .words,
            .category {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            .key,
            .rank,
            .type-badge,
            .power,
            .pp,
            .state,
            .flag {
                flex: none;
            }

            /* The slot's key, in a ring like the reference's numbered dot */
            .key {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                min-width: 1.5em;
                height: 1.5em;
                padding: 0 2px;
                box-sizing: border-box;
                border: 1px solid var(--dhud-frame);
                border-radius: 999px;
                background: var(--dhud-track);
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .name {
                flex: 1 1 auto;
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .type-badge {
                --type-icon-size: calc(13px * var(--ui-font-scale, 1));
                margin-left: auto;
            }

            .sub {
                justify-content: space-between;
                font-size: calc(9px * var(--ui-font-scale, 1));
                color: var(--dhud-text-dim);
            }

            .words {
                flex: 0 1 auto;
            }

            /* The rank keeps the row's right end, before any state word,
               and the type and range words give way to it. */
            .rank {
                margin-left: auto;
            }

            .type-word {
                color: var(--dhud-text);
            }

            /* Category and power read as one fact, PP at the far end */
            .stats {
                font-variant-numeric: tabular-nums;
            }

            .category {
                flex: 0 1 auto;
                color: var(--dhud-text-dim);
            }

            .power {
                font-weight: bold;
            }

            .pp {
                margin-left: auto;
            }

            .pp-key {
                color: var(--dhud-text-dim);
            }

            .pips {
                display: flex;
                align-self: end;
                gap: 2px;
            }

            .pip {
                flex: 1 1 0;
                height: calc(3px * var(--ui-font-scale, 1));
                border-radius: 2px;
                background: var(--dhud-track);
                border: 1px solid var(--dhud-track-edge);
            }

            .pip.on {
                background: var(--dhud-exp);
            }

            .flag {
                display: inline-flex;
                align-items: center;
                gap: 3px;
                --hud-icon-size: 1em;
                color: var(--pmd-info);
            }

            /* A state is a word first; the colour and the strike repeat it */
            .state {
                font-weight: bold;
                color: var(--dhud-text);
            }

            .state.warn {
                color: var(--pmd-warn);
            }

            .card.sealed .name {
                text-decoration: line-through;
            }

            /* No PP, or shut by a status (it carries .no-pp too, and names
               the status in its state word): dimmed to the text floor (the
               dim token holds AA), not to an opacity a bright floor could
               wash out */
            .card.no-pp .name,
            .card.no-pp .pp {
                color: var(--dhud-text-dim);
            }

            .card.allies {
                --lib-game-btn-border-color: var(--pmd-warn);
            }

            /* An empty slot is a dashed card that says so, not a gap */
            .card.empty {
                display: flex;
                flex-direction: row;
                align-items: center;
                justify-content: flex-start;
                gap: 8px;
                width: 150px;
                min-width: 110px;
                padding: 6px 12px;
                border: 1px dashed var(--dhud-frame-soft);
                border-radius: 10px;
                background: transparent;
                box-shadow: none;
                color: var(--dhud-text-dim);
            }

            .card.empty .name {
                flex: 0 1 auto;
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            /* Two by two in the same height, for a text size that leaves the
               bar short of room (hud-fit.ts): the name on the first line,
               the key, the type's badge and the PP on the second. What a
               press would refuse or warn of takes the PP's place, as on the
               slim row. The rest is in the card's name, as ever. */
            :host(.paired),
            :host(.lean) {
                .cards {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 236px));
                    grid-template-rows: repeat(2, minmax(0, 1fr));
                    gap: 6px;
                    padding: 5px 6px;
                }

                .card.card {
                    display: grid;
                    grid-template-columns: auto auto minmax(0, 1fr);
                    grid-template-rows: auto auto;
                    align-content: center;
                    align-items: center;
                    gap: 2px 6px;
                    width: auto;
                    min-width: 0;
                    height: auto;
                    padding: 2px 6px 2px 10px;
                }

                .row {
                    display: contents;
                }

                .words,
                .category,
                .power,
                .pp-key,
                .rank,
                .pips,
                .flag-word,
                .card:has(.state) .pp {
                    display: none;
                }

                .name {
                    grid-area: 1 / 1 / 2 / -1;
                    font-size: calc(10px * var(--ui-font-scale, 1));
                    line-height: 0.8;
                }

                .key {
                    grid-area: 2 / 1;
                    min-width: 1.2em;
                    height: 1.2em;
                }

                .type-badge {
                    --type-icon-size: calc(10px * var(--ui-font-scale, 1));
                    grid-area: 2 / 2;
                    margin-left: 0;
                }

                .pp,
                .state,
                .flag {
                    grid-area: 2 / 3;
                    margin-left: 0;
                    line-height: 1;
                }

                .pp {
                    justify-self: end;
                }

                .flag {
                    justify-self: start;
                }

                .state {
                    min-width: 0;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }

                .card.empty .key {
                    grid-area: 1 / 1 / -1 / 2;
                }

                .card.empty .name {
                    grid-area: 1 / 2 / -1 / -1;
                }
            }

            /* The layouts on trial (HudBarPlan): four in one row, the name
               always a line of its own. Lean is the paired card, with its
               type and range words where it is wide enough for them. */
            :host(.lean),
            :host(.tall) {
                .cards.cards {
                    display: grid;
                    grid-template-columns: repeat(4, minmax(0, 236px));
                    grid-template-rows: minmax(0, 1fr);
                    gap: 6px;
                    padding: 6px;
                }

                .card.card {
                    container-type: inline-size;
                    flex: none;
                    width: auto;
                    min-width: 0;
                    height: auto;
                    min-height: var(--ui-target-min, 24px);
                }

                .name {
                    text-overflow: clip;
                }
            }

            :host(.tall.wide) .cards.cards {
                grid-template-columns: repeat(4, minmax(0, 270px));
            }

            :host(.lean) {
                .card.card {
                    grid-template-rows: auto auto;
                    padding: 2px 5px 2px 9px;
                }

                /* Two lines before a name is cut, at the largest text only */
                .name {
                    display: -webkit-box;
                    -webkit-box-orient: vertical;
                    -webkit-line-clamp: 2;
                    white-space: normal;
                    overflow-wrap: anywhere;
                    font-size: calc(min(10px, 0.0085 * var(--ui-box-w, 1920px)) * var(--ui-font-scale, 1));
                }

                .pp,
                .state {
                    grid-column: 4;
                }

                .card.card {
                    grid-template-columns: auto auto minmax(0, 1fr) auto;
                }

                .card.empty .name {
                    grid-area: 1 / 2 / -1 / -1;
                }

                @container (max-width: 128px) {
                    .key {
                        margin-right: -4px;
                    }

                    .pp {
                        margin-left: -8px;
                    }

                    .key,
                    .pp,
                    .state {
                        font-size: calc(7.5px * var(--ui-font-scale, 1));
                    }

                    .type-badge {
                        --type-icon-size: calc(8px * var(--ui-font-scale, 1));
                    }
                }

                @container (min-width: 165px) {
                    .power {
                        display: inline;
                        grid-area: 2 / 3;
                        color: var(--dhud-text-dim);
                    }
                }
            }

            :host(.tall) {
                .card.card {
                    grid-template-columns: auto auto minmax(0, 1fr) auto;
                    grid-template-rows: auto auto auto minmax(0, 1fr);
                    align-items: center;
                    gap: 2px 6px;
                    padding: 5px 6px 5px 11px;
                }

                .row {
                    display: contents;
                }

                .name {
                    grid-area: 1 / 1 / 2 / -1;
                    font-size: calc(10px * var(--ui-font-scale, 1));
                    line-height: 1;
                }

                .key {
                    grid-area: 2 / 1;
                }

                .type-badge {
                    --type-icon-size: calc(11px * var(--ui-font-scale, 1));
                    grid-area: 2 / 2;
                    margin-left: 0;
                }

                .words {
                    grid-area: 2 / 3;
                    font-size: calc(9px * var(--ui-font-scale, 1));
                    color: var(--dhud-text-dim);
                }

                .card:has(.state) .words,
                .flag-word {
                    display: none;
                }

                .state {
                    grid-area: 2 / 3 / 3 / -1;
                    min-width: 0;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    font-size: calc(9px * var(--ui-font-scale, 1));
                }

                .category {
                    display: none;
                }

                .power {
                    grid-area: 3 / 1 / 4 / 3;
                }

                .pp {
                    justify-self: end;
                }

                .pips {
                    grid-area: 4 / 1 / 5 / -1;
                    align-self: end;
                }

                .rank {
                    display: none;
                }

                /* The rank ends the name's line where a card is wide enough
                   for the two; the card's name says it at any width. */
                @container (min-width: 205px) {
                    .rank {
                        display: inline-flex;
                        grid-area: 1 / 4;
                        margin: 0;
                    }

                    .card:not(.empty) .name {
                        grid-area: 1 / 1 / 2 / 4;
                    }
                }

                .pp {
                    grid-area: 3 / 4;
                }

                .words {
                    grid-area: 2 / 3 / 3 / -1;
                }

                .flag {
                    grid-area: 3 / 3;
                }

                @container (max-width: 195px) {
                    .pp-key {
                        display: none;
                    }

                    .power {
                        grid-area: 3 / 1;
                    }

                    .pp {
                        grid-area: 3 / 2 / 4 / -1;
                    }
                }

                @container (max-width: 150px) {
                    .words {
                        display: none;
                    }
                }

                @container (max-width: 118px) {
                    .name {
                        font-size: calc(8.5px * var(--ui-font-scale, 1));
                    }
                }
            }

            /* Phone, landscape (doc 69 §7): two cards and More, narrower */
            :host-context(.phone) .cards {
                gap: 6px;
                padding: 6px;
            }

            :host-context(.phone) .card {
                flex: 0 1 200px;
                min-width: 130px;
            }

            /* A phone card is too narrow for "Physical 150 PP 35/35" (owner
               2026-11-04: card 2 read "Phys···"), and a wider one runs the
               bar under the touch deck's buttons. The PP word goes instead:
               the count sits on its pips, and the card's name still says
               "35 of 35 PP". */
            :host-context(.phone) .stats {
                gap: 4px;
            }

            :host-context(.phone) .pp-key {
                display: none;
            }

            .card.more,
            :host-context(.phone) .card.more {
                display: flex;
                flex-direction: column;
                flex: 0 0 auto;
                width: auto;
                min-width: 72px;
                padding: 6px 10px;
                align-items: center;
                justify-content: center;
                gap: 4px;
                text-align: center;
                box-shadow: none;
            }

            .card.more .name {
                flex: none;
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .more-glyph {
                --hud-icon-size: calc(18px * var(--ui-font-scale, 1));
            }

            /* The slim row (a touch phone on its side, doc 69 §7): one
               finger's height, the move's name over its type and PP. The
               text is the HUD's floor, said in design space over the
               scale, so it never drops under it, and grows with the HUD
               size over it. A long name takes two lines rather than being
               cut ("Dynamic / Punch": owner 2026-12-23), where the HUD size
               leaves the button that tall (.short is where it does not). */
            :host(.slim) {
                $gap: calc(3 * var(--ui-real-px, 1px));
                height: auto;

                .cards {
                    gap: $gap;
                    padding: 0;
                }

                .card.card {
                    display: flex;
                    flex-direction: column;
                    align-items: stretch;
                    justify-content: center;
                    flex: 0 1 auto;
                    width: max(194px, calc(78 * var(--ui-real-px, 1px)));
                    min-width: chrome.$slim-control;
                    height: chrome.$slim-control;
                    padding: 0 calc(2 * var(--ui-real-px, 1px)) 0 calc(5 * var(--ui-real-px, 1px));
                    row-gap: calc(2 * var(--ui-real-px, 1px));
                    font-size: max(28px, calc(var(--pmd-hud-text-floor, 12px) / var(--ui-scale, 1)));
                    line-height: 0.75;
                }

                .name {
                    flex: none;
                    font-size: 1em;
                    text-align: left;
                    display: -webkit-box;
                    -webkit-box-orient: vertical;
                    -webkit-line-clamp: 2;
                    white-space: normal;
                    /* One long word ("Flamethrower") breaks before it is cut */
                    overflow-wrap: anywhere;
                    line-height: 0.68;
                }

                .card.short .name {
                    -webkit-line-clamp: 1;
                }

                .slim-facts {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: calc(2 * var(--ui-real-px, 1px));
                    min-width: 0;
                }

                .slim-facts .type-badge {
                    --type-icon-size: max(32px, calc(10 * var(--ui-real-px, 1px)));
                }

                .slim-facts .pp,
                .slim-facts .state {
                    min-width: 0;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                    font-size: 1em;
                    font-variant-numeric: tabular-nums;
                }
            }

            /* Phone, portrait: Bag and Menu only; moves by the wheel */
            :host-context(.phone.portrait) {
                display: none;
            }

            /* A layout on trial (HudBarPlan.uprightMoves): the slim row's
               buttons, the phone bar's one height, in a row of their own or
               first in the row the items scroll in. */
            :host(.slim.upright.upright.upright) {
                display: block;
                flex: none;
                width: 100%;

                .card.card {
                    container-type: inline-size;
                    flex: 1 1 0;
                    width: auto;
                    min-width: 0;
                    height: chrome.$phone-control;
                    padding: 0 calc(2 * var(--ui-real-px, 1px)) 0 calc(4 * var(--ui-real-px, 1px));
                    row-gap: calc(1 * var(--ui-real-px, 1px));
                    font-size: clamp(
                        calc(12 * var(--ui-real-px, 1px)),
                        38px,
                        calc(20 * var(--ui-real-px, 1px))
                    );
                }

                /* As much of the name as fits: cut, not dotted, which would
                   take two letters more */
                .name.name {
                    display: block;
                    overflow: hidden;
                    white-space: nowrap;
                    text-overflow: clip;
                }

                .slim-facts {
                    gap: calc(1 * var(--ui-real-px, 1px));
                }

                .slim-facts .type-badge {
                    --type-icon-size: clamp(calc(9 * var(--ui-real-px, 1px)), 28px, calc(16 * var(--ui-real-px, 1px)));
                }

                .key {
                    min-width: 1.05em;
                    height: 1.05em;
                    padding: 0;
                    font-size: 0.8em;
                }

                .slim-facts .pp {
                    margin-left: auto;
                }

                /* The type's icon, the count and as much of the name as fits
                   come before the number, which only a keyboard presses */
                @container (max-width: 118px) {
                    .key {
                        display: none;
                    }
                }
            }

            :host(.slim.upright.beside.beside.beside) {
                width: 61%;
            }
        `,
    ],
})
export class DungeonMoveCardsComponent {
    protected readonly store = inject(DungeonTurnStore);
    /** The word a status-locked card shows in place of its range state. */
    protected readonly lockWordKeys = MOVE_LOCK_WORD_KEYS;
    private readonly actions = inject(DungeonActionService);
    private readonly dialog = inject(DialogService);
    private readonly friendlyFire = inject(FriendlyFireGuardService);
    private readonly uiSfx = inject(UiSfxService);
    private readonly bindings = inject(InputBindingsService);
    private readonly trans = inject(TranslationService);

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    private readonly layout = inject(PhoneLayoutService);

    /**
     * A card out of PP was pressed (a click, a tap, or its slot key through
     * the overlay): nothing was cast, and the overlay opens the ground
     * menu's restore page for its move (`offerMoveRestore`), which makes its
     * own sound, the confirm or, with nothing to offer, the cancel.
     */
    readonly restore = output<MoveRestorePress>();

    /** The slim row of a touch phone on its side (doc 69 §7): every known move, drawn small. */
    readonly slim = input(false);

    /** The slim row is too low for a name on two lines (`slimRowShort`). */
    readonly short = input(false);

    /** `tall` cards that take the room the log gave up, for the range in full. */
    readonly wide = input(false);

    /** An upright phone's moves in a layout on trial (`HudBarPlan.uprightMoves`), drawn with `slim`. */
    readonly upright = input<HudBarPlan['uprightMoves']>(null);

    /** A bar short of room (`hudBarStep`): the four cards two by two. */
    readonly paired = input(false);

    /** A layout on trial (`HudBarPlan.cards`): all four in one row. */
    readonly row = input<HudBarPlan['cards']>(null);

    /** A phone's bar: two cards and a More card (doc 69 §7). */
    protected readonly compact = computed(() => this.layout.phone() && !this.slim() && this.row() === null);

    /** The cards drawn: all four, a phone's first two, or on the slim row the moves there are. */
    protected readonly shownCards = computed(() => {
        if (this.slim()) return this.cards().filter(card => card.slot !== null);
        return this.compact() ? this.cards().slice(0, 2) : this.cards();
    });

    /** More: the move wheel, latched open (the phone's way to slots 3 and 4). */
    openWheel(): void {
        if (
            !this.store.dungeonActive() ||
            this.store.groundMenuOpen() ||
            this.store.moveWheelOpen() ||
            this.store.cutsceneActive() ||
            this.dialog.hasOpenDialogs()
        ) {
            return;
        }
        this.store.requestMoveWheel();
    }

    protected readonly cards = computed((): MoveCard[] => {
        const player = this.store.playerEntity();
        const slots = player?.moveSlots ?? [];
        const conditions = this.store.floorConditions().map(condition => condition.type);
        return [0, 1, 2, 3].map(index => {
            const slot = slots[index] ?? null;
            const filled = slot ? ppPips(slot.currentPp, slot.maxPp) : 0;
            const details = slot ? liveDetails(slot.name, player, conditions) : null;
            return {
                index,
                slot,
                details,
                refusal: moveCastRefusal(slot),
                alliesInBlast: slot?.alliesInBlast ?? 0,
                pips: Array.from({ length: MOVE_CARD_PIPS }, (_, i) => i < filled),
                tint: details ? typeTint(details.type, DHUD_PANEL_BG) : null,
                rank: slot ? moveRankProgressFor(slot.name, slot.rankPoints) : null,
            };
        });
    });

    protected rangeKey(range: PMDMoveRange): string {
        return moveRangeShortKey(range);
    }

    /** The bound key for slot `index`, as the Controls dialog names it. */
    protected slotKey(index: number): string {
        const token = this.bindings.keysFor(DUNGEON_MOVE_ACTIONS[index])[0];
        return token ? keyName(token, (key, params) => this.t(key, params)) : String(index + 1);
    }

    /** The category word alone ("Physical"), for the card's own column. */
    protected categoryText(details: MoveDetails): string {
        return this.t(moveCategoryKey(details.category));
    }

    /** "Physical · 35", or the bare category for a move with no power. */
    protected powerText(details: MoveDetails): string {
        const category = this.t(moveCategoryKey(details.category));
        return details.basePower > 0 ? this.t('dungeon.hud.moves.power', { category, power: details.basePower }) : category;
    }

    /** The whole card in reading order, its state included (doc 69 §6.1). */
    protected cardLabel(card: MoveCard): string {
        const slot = card.slot;
        const details = card.details;
        if (!slot || !details) return this.t('dungeon.hud.moves.empty_aria', { slot: this.slotKey(card.index) });
        const parts = [
            this.slotKey(card.index),
            slot.name,
            details.type,
            this.t(this.rangeKey(details.range)),
            this.powerText(details),
            this.t('dungeon.hud.moves.pp_aria', { current: slot.currentPp, max: slot.maxPp }),
        ];
        if (card.rank) {
            const { key, params } = moveRankAria(card.rank);
            parts.push(this.t(key, params));
        }
        if (card.refusal === 'sealed') parts.push(this.t('dungeon.hud.moves.sealed'));
        else if (card.refusal === 'locked' && slot.lockedBy) parts.push(this.t(MOVE_LOCK_REASON_KEYS[slot.lockedBy]));
        else if (card.refusal === 'no-pp') parts.push(this.t('dungeon.hud.moves.no_pp'), this.t('dungeon.hud.moves.restore_aria'));
        if (card.alliesInBlast > 0) parts.push(this.t('dungeon.hud.moves.allies'));
        if (slot.linkedToNext) parts.push(this.t('dungeon.hud.moves.linked'));
        return parts.join(', ');
    }

    /**
     * Cast slot `index` (a click, a tap, or its key through the overlay).
     * 'restore' for a slot out of PP, emitted as `restore`. 'blocked' when something else owns input right now: the ground menu,
     * the wheel, a dialog, a scripted scene, or no floor at all.
     */
    cast(index: number): MoveCastOutcome | 'blocked' {
        if (
            !this.store.dungeonActive() ||
            this.store.groundMenuOpen() ||
            this.store.moveWheelOpen() ||
            this.store.cutsceneActive() ||
            this.dialog.hasOpenDialogs()
        ) {
            return 'blocked';
        }
        const slot = this.store.playerEntity()?.moveSlots?.[index];
        const outcome = castMoveSlot(slot, { friendlyFire: this.friendlyFire, actions: this.actions });
        if (outcome === 'restore') {
            if (slot) this.restore.emit({ index, moveName: slot.name });
            return outcome;
        }
        this.playSound(outcome === 'refused' ? 'menuCancel' : 'menuConfirm');
        return outcome;
    }

    /** Through `UiSfxService`: never throws, and a blip the boot gave up on is loaded again. */
    private playSound(type: 'menuConfirm' | 'menuCancel'): void {
        this.uiSfx.play(type, { volume: UI_SFX_VOLUME.menuNav });
    }
}
