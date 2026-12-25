import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterRenderEffect, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { MediaMatcher } from '@angular/cdk/layout';
import { LibGameButtonDirective, LibGameScrollStripComponent, LibIconComponent, LibToolTipDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../core/services/asset.service';
import { trackMediaQuery } from '../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { COMPACT_BAR } from '../../scenes/room/cafe-camera';
import { PATIENCE_SIGNALS } from '../../scenes/fx/fx-cues';
import { CAFE_UI_PATH } from '../../config/restaurant/cafe-furniture';
import { RestaurantTutorialCoachComponent } from '../tutorial-coach/restaurant-tutorial-coach.component';
import { HUD_STAGE_ICONS, hudChefs, hudClock, hudRun, hudScore, hudTickets } from './restaurant-hud.model';
import { resolveIngredientParams } from '../../lib/kitchen/ingredient-text';
import type { HudText, HudTicket } from './restaurant-hud.model';
import { RestaurantHudStore } from './restaurant-hud.store';
import { cafeSlipPlace, OrdersPanel } from './orders-panel';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import { OrdersPanelHandlesComponent } from './orders-panel-handles.component';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';
import type { FloatingPanelId } from '../../../../core/services/ui-settings/panel-prefs';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';

/** The slip's paper edge, top and bottom, px. */
const SLIP_FRAME = 22;
/** A notice of one line and its hint with the gaps around it, px; and how far it stands above START on a phone on its side. */
const NOTICE = 58;
const NOTICE_FOOT = 56;

/**
 * The café's HUD on a phone (the owner, 2026-11-06: "will probably be hard
 * to see most things, need to consolidate there"). Up while the café's
 * camera is close (`RestaurantHudStore.compact`, set by `CafeCamera`); the
 * design-space HUD steps aside for it.
 *
 * ONE bar over the top of the canvas, either way up — never in the deck's
 * corners, where the stick and the face buttons are. Held upright the orders
 * take a row of their own under the rest (`COMPACT_BAR`): beside it there was
 * room for one of them (2026-12-25).
 *
 * - the clock and the day;
 * - the orders as a strip of chips (`lib-game-scroll-strip`, a swipe or its
 *   arrows when they overflow): each the dish's picture, a doneness badge
 *   whose shape tells the band, and a patience ring with a face once the
 *   customer is impatient. A tap opens that order's whole ticket — the dish and doneness in words, the ingredients ticked, the
 *   stations with the next boxed and named, the seconds left — and a second
 *   tap (or Escape) closes it. The ticket is a panel of the player's own
 *   (`OrdersPanel`, owner 2026-12-25): it opens low, over the floor, a tap on
 *   its head folds it to one line, and it is moved and sized like the chat. Each chip's accessible name says it all;
 * - the takings;
 * - **Glance**: the close camera shows the whole room while it is pressed in;
 * - the coffee-cup menu, the solo pause's (§12).
 *
 * The other chefs fold into one row of avatars under the bar's end (their
 * initial and what they hold), only when there are others.
 *
 * A canvas SIBLING (`phaser-game.component.html`, inside the canvas box):
 * one font size magnified off `--ui-magnification` on the host, every other
 * length in `em` off it, tap targets a real 44 px.
 */
@Component({
    selector: 'app-restaurant-compact-hud',
    standalone: true,
    imports: [LibToolTipDirective, LibGameButtonDirective, LibGameScrollStripComponent, LibIconComponent, HudIconComponent, OrdersPanelHandlesComponent, RestaurantTutorialCoachComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.up]': 'shown()',
        '[class.two-rows]': 'twoRows()',
        '[class.deck-corners]': 'deck.corners()',
        '[style.--cafe-bar-h.px]': 'barPx()',
        '[style.--cafe-chip]': 'frameUrl("hud_chip_frame")',
        '[style.--cafe-ticket]': 'frameUrl("hud_ticket_frame")',
    },
    template: `
        @if (shown()) {
            <section class="compact" [attr.aria-label]="t({ key: 'story.restaurant.hud.label' })">
                <div class="bar">
                    @if (clock().phase !== 'other') {
                        <p
                            class="clock"
                            [class.urgent]="clock().urgent"
                            role="timer"
                            [attr.aria-label]="t({ key: 'story.restaurant.hud.clockLabel', params: { seconds: clock().seconds } })"
                        >
                            {{ clock().text }}
                        </p>
                    }
                    @if (run(); as r) {
                        <p class="day" [class.danger]="r.danger">
                            {{ t({ key: 'story.restaurant.hud.dayNumber', params: { day: r.day } }) }}
                            <span class="lost">{{ t({ key: 'story.restaurant.day.lost', params: { lost: r.lost, limit: r.limit } }) }}</span>
                        </p>
                    }
                    <lib-game-scroll-strip
                        class="orders"
                        [attr.aria-label]="t({ key: 'story.restaurant.hud.orders' })"
                        [prevLabel]="t({ key: 'scroll_strip.back' })"
                        [nextLabel]="t({ key: 'scroll_strip.on' })"
                    >
                        @for (ticket of tickets(); track ticket.id) {
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                class="order"
                                [class.impatient]="ticket.stage === 1"
                                [class.cross]="ticket.stage === 2"
                                [attr.aria-expanded]="open() === ticket.id"
                                aria-controls="cafe-compact-ticket"
                                [attr.aria-label]="ticketLabel(ticket)"
                                (click)="toggle(ticket.id)"
                                (keydown.escape)="open.set(null)"
                            >
                                <svg class="ring" viewBox="0 0 44 44" aria-hidden="true">
                                    <circle class="ring-track" cx="22" cy="22" r="19" />
                                    <circle class="ring-fill" cx="22" cy="22" r="19" [attr.stroke-dasharray]="ringDash(ticket.patience)" />
                                </svg>
                                @if (ticket.icon; as icon) {
                                    <img class="dish" [src]="asset(icon)" alt="" />
                                }
                                <span class="table" aria-hidden="true">{{ ticket.table }}</span>
                                @if (ticket.done; as done) {
                                    <svg class="done" viewBox="0 0 16 16" aria-hidden="true">
                                        <circle class="done-disc" cx="8" cy="8" r="7" />
                                        <path [attr.d]="done.icon" [style.fill]="done.colour" />
                                    </svg>
                                }
                                @if (ticket.stage > 0) {
                                    <img class="face" [src]="ui(faceIcons[ticket.stage])" alt="" />
                                }
                            </button>
                        } @empty {
                            <span class="none">{{ t({ key: 'story.restaurant.hud.noOrders' }) }}</span>
                        }
                    </lib-game-scroll-strip>
                    <p class="coins">
                        <img [src]="ui('hud_icon_coin')" alt="" />
                        <span class="sr-only">{{ t({ key: 'story.restaurant.hud.takings' }) }}</span>
                        {{ score().takings }}
                    </p>
                    <button
                        type="button"
                        libGameBtn
                        variant="ghost"
                        class="tool"
                        [attr.aria-pressed]="glance()"
                        [attr.aria-label]="t({ key: 'story.restaurant.hud.glance' })"
                        [libTooltip]="t({ key: 'story.restaurant.hud.glance' })" libTooltipPassEscape
                        (click)="toggleGlance()"
                    >
                        <lib-icon name="visibility" />
                    </button>
                    @if (pausable()) {
                        <button
                            type="button"
                            libGameBtn
                            variant="ghost"
                            class="tool menu"
                            [attr.aria-label]="t({ key: 'story.restaurant.hud.menu' })"
                            [libTooltip]="t({ key: 'story.restaurant.hud.menu' })" libTooltipPassEscape
                            (click)="openMenu()"
                        >
                            <img [src]="ui('hud_button_menu')" alt="" />
                        </button>
                    }
                </div>

                @if (others().length > 0) {
                    <ul class="avatars" [attr.aria-label]="t({ key: 'story.restaurant.hud.chefs' })">
                        @for (chef of others(); track chef.index) {
                            <li [class.parked]="chef.parked" [libTooltip]="chef.name" libTooltipPassEscape>
                                <span class="initial" aria-hidden="true">{{ chef.name.slice(0, 1) }}</span>
                                <span class="sr-only">{{ chef.name }}{{ chef.held ? ': ' + t(chef.held) : '' }}</span>
                                @if (chef.heldIcon; as icon) {
                                    <img [src]="asset(icon)" alt="" />
                                }
                            </li>
                        }
                    </ul>
                }

                <!-- The station the chef faces, and what a press does there: on a
                     phone the bar says it, rather than a label over the art
                     (#1341's review: "Plate rack" over "Plates", "Juice press"
                     over the chef). An open slip keeps below this line. -->
                @if (facing(); as name) {
                    <p class="facing" [class.beside-avatars]="others().length > 0">
                        <span class="facing-name">{{ name }}</span>
                        @if (facingPrompt(); as prompt) {
                            <span class="facing-prompt">{{ prompt }}</span>
                        }
                    </p>
                }

                <!-- The open order's slip, a panel of the player's own (owner
                     2026-12-25): it opens over the floor, clear of the crates and
                     the stoves, and is moved, sized and folded like the chat. -->
                @if (openTicket(); as ticket) {
                    <div
                        #slip
                        id="cafe-compact-ticket"
                        class="ticket"
                        [class.folded]="slips.folded()"
                        [style]="slips.style()"
                        role="region"
                        [attr.aria-label]="ticketLabel(ticket)"
                    >
                        <div #slipContent class="ticket-in">
                            <div class="ticket-head">
                                <button
                                    type="button"
                                    libGameBtn
                                    variant="ghost"
                                    class="ticket-fold"
                                    [attr.aria-expanded]="!slips.folded()"
                                    [libTooltip]="t({ key: slips.folded() ? 'story.restaurant.hud.slips.unfold' : 'story.restaurant.hud.slips.fold' })" libTooltipPassEscape
                                    (click)="slips.toggleFold()"
                                >
                                    <app-hud-icon class="chevron" [name]="slips.folded() ? 'chevron-up' : 'chevron-down'" />
                                    <span class="ticket-dish">
                                        <span class="ticket-table">{{ t({ key: 'story.restaurant.hud.tableShort', params: { table: ticket.table } }) }}</span>
                                        <span>{{ t(ticket.dish) }}</span>
                                        @if (ticket.done; as done) {
                                            <span class="word">· {{ t(done.word) }}</span>
                                        }
                                    </span>
                                    <span class="patience">
                                        <span class="track"><span class="fill" [class.impatient]="ticket.stage === 1" [class.cross]="ticket.stage === 2" [style.width.%]="ticket.patience"></span></span>
                                        <span>{{ ticket.seconds }}s<span [class.sr-only]="slips.folded()"> · {{ t({ key: patience[ticket.stage].word }) }}</span></span>
                                    </span>
                                </button>
                                <app-orders-panel-handles variant="ghost" [panel]="slips" [resizable]="!slips.folded()" />
                            </div>
                            @if (!slips.folded()) {
                                <ul class="steps">
                                    @for (step of ticket.steps; track $index) {
                                        <li [class.done]="step.done">
                                            @if (step.icon; as icon) {
                                                <img [src]="asset(icon)" [class.chopped]="step.chopped" alt="" />
                                            }
                                            <span>{{ t(step.label) }}</span>
                                            @if (step.done) {
                                                <img class="tick" [src]="ui('hud_icon_tick')" alt="" />
                                            }
                                        </li>
                                    }
                                </ul>
                                <ol class="chain">
                                    @for (step of ticket.chain; track step.stage) {
                                        <li [class.done]="step.state === 'done'" [class.next]="step.state === 'next'">
                                            <img [src]="asset(stageIcons[step.stage])" alt="" />
                                            @if (step.state === 'next') {
                                                <span>{{ t(step.label) }}</span>
                                            }
                                        </li>
                                    }
                                </ol>
                            }
                        </div>
                    </div>
                }
                <p class="sr-only" role="status" aria-live="polite">{{ said() }}</p>

                <div class="notices" data-hud-obstacle>
                    @if (clock().phase === 'lastOrders') {
                        <p class="banner">{{ t({ key: 'story.restaurant.hud.lastOrders' }) }}</p>
                    }
                    <app-restaurant-tutorial-coach />
                </div>
                @if (clock().phase === 'countdown') {
                    <p class="countdown" aria-hidden="true">{{ clock().text }}</p>
                }
            </section>
        }
    `,
    styles: [
        `
            /* A canvas sibling: one font size off --ui-magnification, the
               rest in em off it (ui-scale.config.ts). Real px only for the
               44px tap floor and the safe-area insets. */
            :host {
                position: absolute;
                inset: 0;
                display: block;
                pointer-events: none;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
                line-height: 1.15;
                color: #282018;
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
                z-index: 2;
            }
            img {
                image-rendering: pixelated;
            }
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
            }
            p {
                margin: 0;
            }
            .bar {
                box-sizing: border-box;
                display: flex;
                align-items: center;
                gap: 0.35em;
                height: var(--cafe-bar-h);
                padding: 0 calc(4px + env(safe-area-inset-right)) 0 calc(4px + env(safe-area-inset-left));
                border-bottom: 8px solid #583818;
                border-image: var(--cafe-chip) 4 fill / 8px / 0 stretch;
                background: #f8f0c8;
                background-clip: padding-box;
                pointer-events: auto;
            }
            .clock {
                flex: none;
                font-size: 1.35em;
                min-width: 2.6em;
                text-align: center;
            }
            .clock.urgent {
                color: #a83830;
                text-decoration: underline;
            }
            .day {
                flex: none;
                display: grid;
                justify-items: center;
                padding: 0.1em 0.45em;
                background: #a83830;
                color: #f8f0c8;
                border: 2px solid #282018;
                white-space: nowrap;
            }
            .day .lost {
                font-size: max(12px, 0.8em);
            }
            /* Two lines in a bar 56px tall, whatever the text size. */
            .day {
                font-size: min(1em, 20px);
                line-height: 1.1;
            }
            .day.danger .lost {
                text-decoration: underline;
            }
            .orders {
                flex: 1 1 0;
                min-width: 0;
                height: 48px;
                --lib-game-scroll-strip-gap: 4px;
                --lib-game-scroll-strip-arrow-width: 28px;
            }
            /* The strip's arrows are a ghost button's white, 1.1:1 on the bar's cream. */
            .orders ::ng-deep .lib-game-scroll-strip__arrow {
                color: #282018;
            }
            :host(.two-rows) .bar {
                flex-wrap: wrap;
                align-content: center;
                row-gap: 0;
            }
            :host(.two-rows) .orders {
                order: 1;
                flex: 1 0 100%;
            }
            :host(.two-rows) .coins {
                margin-inline-start: auto;
            }
            .order {
                position: relative;
                width: 48px;
                height: 48px;
                min-height: 48px;
                padding: 0;
                flex: none;
            }
            .ring {
                position: absolute;
                inset: 2px;
                width: 44px;
                height: 44px;
                transform: rotate(-90deg);
            }
            .ring-track {
                fill: #f8f0c8;
                stroke: #c8b078;
                stroke-width: 4;
            }
            .ring-fill {
                fill: none;
                stroke: #58b858;
                stroke-width: 4;
            }
            .order.impatient .ring-fill {
                stroke: #e8b030;
            }
            .order.cross .ring-fill {
                stroke: #d85848;
            }
            .order .dish {
                position: absolute;
                left: 10px;
                top: 10px;
                width: 28px;
                height: 28px;
            }
            /* Inside the chip's box: the strip scrolls sideways, so it clips
               anything past its own height, and a badge lifted 2px above
               the chip was cut to a sliver over every order (#1341's review). */
            .order .table {
                position: absolute;
                left: 0;
                top: 0;
                font-size: max(14px, 0.95em);
                line-height: 1;
                padding: 1px 3px;
                background: #282018;
                color: #f8f0c8;
            }
            .order .done {
                position: absolute;
                right: 0;
                bottom: 0;
                width: 18px;
                height: 18px;
            }
            .done-disc {
                fill: #282018;
                stroke: #f8f0c8;
                stroke-width: 1.5;
            }
            .order .face {
                position: absolute;
                left: 0;
                bottom: 0;
                width: 18px;
                height: 18px;
            }
            .none {
                font-size: max(12px, 0.8em);
                align-self: center;
            }
            .coins {
                flex: none;
                display: flex;
                align-items: center;
                gap: 0.2em;
            }
            .coins img {
                width: 18px;
                height: 18px;
            }
            .tool {
                flex: none;
                width: 44px;
                height: 44px;
                min-height: 44px;
                padding: 0;
                /* The bar's ink: the button's own white was 1.1:1 on its cream. */
                color: #282018;
            }
            .menu img {
                width: 40px;
                height: 40px;
            }
            .avatars {
                position: absolute;
                top: calc(var(--cafe-bar-h) + 4px);
                right: calc(6px + env(safe-area-inset-right));
                display: flex;
                gap: 4px;
                margin: 0;
                padding: 0;
                list-style: none;
            }
            .avatars li {
                display: flex;
                align-items: center;
                gap: 2px;
                padding: 2px 6px;
                background: #f8f0c8;
                border: 2px solid #282018;
            }
            .avatars li.parked {
                opacity: 0.7;
            }
            .avatars img {
                width: 18px;
                height: 18px;
            }
            .facing {
                position: absolute;
                top: calc(var(--cafe-bar-h) + 4px);
                /* Beside the chat's icon where that has this corner (HUD_DOCK_TOP_START_VAR). */
                left: calc(6px + max(env(safe-area-inset-left), var(--hud-dock-top-start, 0px)));
                box-sizing: border-box;
                max-width: calc(100% - 12px - var(--hud-dock-top-start, 0px));
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 0 0.5em;
                padding: 0.1em 0.5em;
                background: #f8f0c8;
                border: 2px solid #282018;
            }
            .facing.beside-avatars {
                max-width: 55%;
            }
            .facing-prompt {
                color: #583818;
            }
            .ticket {
                position: absolute;
                /* OrdersPanel writes its box inline (cafeSlipPlace until the player moves it). */
                box-sizing: border-box;
                padding: 0 0.3em;
                border-style: solid;
                border-color: #d85848 #282018 #282018;
                border-width: 14px 6px 8px;
                border-image: var(--cafe-ticket) 7 3 4 3 fill / 14px 6px 8px / 0 round;
                background: #f8f0c8;
                background-clip: padding-box;
                pointer-events: auto;
            }
            .ticket-in {
                display: grid;
                gap: 0.3em;
            }
            .ticket-head {
                --slip-tool-w: 44px;
                --slip-tool-h: 44px;
                --slip-tool-icon: 20px;
                display: flex;
                align-items: center;
                gap: 2px;
            }
            /* The slip's one line, and the press that folds it to that. */
            .ticket-fold {
                flex: 1 1 0;
                min-width: 0;
                min-height: 44px;
                display: grid;
                grid-template-columns: auto 1fr;
                align-content: center;
                align-items: center;
                justify-items: stretch;
                gap: 0.2em 0.4em;
                /* Clear of the focus ring, which is drawn inside its edge. */
                padding: 0 6px;
                --hud-icon-size: 1em;
                --lib-game-btn-bg-hover: #f0d898;
                --lib-game-btn-bg-active: #f0d898;
                color: #282018;
                font-size: inherit;
                line-height: 1.1;
                text-align: left;
                text-shadow: none;
            }
            .chevron {
                grid-row: 1 / 3;
            }
            /* Folded: whose it is, what it is and how long there is, on one line. */
            .folded .ticket-fold {
                grid-template-columns: auto minmax(0, 1fr) auto;
            }
            .folded .chevron {
                grid-row: 1;
            }
            .folded .track {
                flex: none;
                width: 2.2em;
            }
            .folded .word {
                display: none;
            }
            .ticket-dish {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 0 0.35em;
                overflow-wrap: anywhere;
            }
            .ticket-table {
                padding: 0 0.3em;
                background: #282018;
                color: #f8f0c8;
            }
            .steps,
            .chain {
                display: flex;
                flex-wrap: wrap;
                gap: 0.25em 0.6em;
                margin: 0;
                padding: 0;
                list-style: none;
            }
            .steps li,
            .chain li {
                position: relative;
                display: inline-flex;
                align-items: center;
                gap: 0.2em;
            }
            .steps img {
                width: 24px;
                height: 24px;
            }
            .steps img.chopped {
                background: #f0d898;
            }
            .steps .tick {
                width: 14px;
                height: 14px;
            }
            .chain img {
                width: 18px;
                height: 18px;
            }
            .chain li:not(.done, .next) img {
                opacity: 0.55;
            }
            .chain li.next {
                padding: 0 0.2em;
                border: 2px solid #a83830;
                background: #f0d898;
            }
            .patience {
                display: flex;
                align-items: center;
                gap: 0.4em;
            }
            .track {
                flex: 1;
                height: 8px;
                border: 2px solid #282018;
                background: #f0d898;
            }
            .fill {
                display: block;
                height: 100%;
                background: #58b858;
            }
            .fill.impatient {
                background: #e8b030;
            }
            .fill.cross {
                background: #d85848;
            }
            /* On its side, START and "!" stand at the foot of the screen: the notice keeps above them. */
            :host(.deck-corners) .notices {
                bottom: calc(62px + env(safe-area-inset-bottom));
            }
            .notices {
                position: absolute;
                left: 50%;
                bottom: calc(6px + env(safe-area-inset-bottom));
                transform: translateX(-50%);
                width: max-content;
                max-width: calc(100% - 12px);
                display: grid;
                justify-items: center;
                gap: 4px;
            }
            .banner {
                padding: 0.1em 0.6em;
                background: #a83830;
                color: #f8f0c8;
                border: 2px solid #282018;
                box-shadow: inset 0 0 0 2px #e8b030;
            }
            .countdown {
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                font-size: 3em;
                color: #f8f0c8;
                text-shadow:
                    3px 3px 0 #282018,
                    -2px -2px 0 #282018,
                    2px -2px 0 #282018,
                    -2px 2px 0 #282018;
            }
        `,
    ],
})
export class RestaurantCompactHudComponent {
    private readonly store = inject(RestaurantHudStore);
    private readonly trans = inject(TranslationService);
    private readonly assets = inject(AssetService);

    protected readonly patience = PATIENCE_SIGNALS;
    protected readonly faceIcons = ['hud_icon_happy', 'hud_icon_okay', 'hud_icon_cross'] as const;
    protected readonly stageIcons = HUD_STAGE_ICONS;
    protected readonly glance = this.store.glance;
    protected readonly facing = this.store.facing;
    protected readonly facingPrompt = this.store.facingPrompt;
    /** The ticket open under the bar, by order id. */
    protected readonly open = signal<number | null>(null);

    /** A narrow screen: the orders under the rest of the bar. The camera asks its canvas the same (`compactBarCssPx`). */
    protected readonly twoRows = trackMediaQuery(
        inject(MediaMatcher),
        inject(DestroyRef),
        `(max-width: ${COMPACT_BAR.twoRowsUpTo}px)`,
    );
    protected readonly barPx = computed(() => (this.twoRows() ? COMPACT_BAR.twoRows : COMPACT_BAR.oneRow));

    /** Which way up: the slip keeps a place for each. */
    private readonly upright = trackMediaQuery(inject(MediaMatcher), inject(DestroyRef), '(orientation: portrait)');
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly slip = viewChild<ElementRef<HTMLElement>>('slip');
    private readonly slipContent = viewChild<ElementRef<HTMLElement>>('slipContent');
    private readonly settings = inject(UiSettingsService);
    protected readonly deck = inject(TouchDeckService);
    protected readonly said = signal('');
    private readonly slipId = computed(() => (this.upright() ? 'cafe-upright' : 'cafe-sideways') as FloatingPanelId);
    /** The open order's slip as a panel the player can move, size and fold. */
    protected readonly slips = new OrdersPanel({
        settings: this.settings,
        document: inject(DOCUMENT),
        id: () => this.slipId(),
        panel: () => this.slip()?.nativeElement ?? null,
        content: () => this.slipContent()?.nativeElement ?? null,
        room: () => this.host.nativeElement,
        // The bar, and the line under it that says what a press does.
        clearTop: () => this.barPx() + this.facingLine(),
        min: { widthEm: 16, heightEm: 2 },
        margin: 4,
        place: (bounds, height, emPx) => cafeSlipPlace(bounds, height, emPx, this.upright()),
        say: key => this.said.set(this.t({ key })),
    });

    /** Room kept under the bar for the line that says what a press does, unless the slip needs it: the largest text on a phone on its side. */
    private facingLine(): number {
        const line = 2 * (Number.parseFloat(getComputedStyle(this.host.nativeElement).fontSize) || 12) + 8;
        const slip = (this.slipContent()?.nativeElement.offsetHeight ?? 0) + SLIP_FRAME;
        const foot = this.deck.corners() ? NOTICE_FOOT + NOTICE : NOTICE;
        return this.host.nativeElement.clientHeight - this.barPx() - line - foot >= slip ? line : 4;
    }

    protected readonly shown = computed(() => this.store.compact() && this.store.feed() !== null);
    protected readonly pausable = computed(() => this.store.feed()?.pausable === true);
    protected readonly clock = computed(() => {
        const feed = this.store.feed();
        return feed ? hudClock(feed.state) : { text: '', phase: 'other' as const, urgent: false, seconds: 0 };
    });
    protected readonly score = computed(() => {
        const feed = this.store.feed();
        return feed ? hudScore(feed.state) : { takings: 0, tips: 0, combo: '×1.0', served: 0 };
    });
    protected readonly run = computed(() => {
        const feed = this.store.feed();
        return feed ? hudRun(feed.state) : null;
    });
    protected readonly tickets = computed(() => {
        const feed = this.store.feed();
        return feed ? hudTickets(feed.state, feed.tables) : [];
    });
    protected readonly openTicket = computed(() => this.tickets().find(ticket => ticket.id === this.open()) ?? null);
    protected readonly others = computed(() => {
        const feed = this.store.feed();
        return feed ? hudChefs(feed).filter(chef => !chef.self) : [];
    });

    constructor() {
        // The deck's HUD dock sits under the bar while it is up (hud-dock reads the reserve on a phone on its side).
        effect(() => {
            const root = document.documentElement.style;
            if (this.shown()) root.setProperty('--pmd-hud-top-reserve', `${this.barPx()}px`);
            else root.removeProperty('--pmd-hud-top-reserve');
        });
        // Opened, folded, turned, the touch buttons up or the player's choice changed: find its place.
        afterRenderEffect(() => {
            this.slip();
            this.slips.folded();
            this.barPx();
            this.deck.shown();
            this.settings.panel(this.slipId());
            untracked(() => this.slips.solve());
        });
        inject(DestroyRef).onDestroy(() => this.slips.destroy());
        inject(DestroyRef).onDestroy(() => document.documentElement.style.removeProperty('--pmd-hud-top-reserve'));
    }

    /** The patience ring's dash: `patience`% of the circle (r 19). */
    protected ringDash(patience: number): string {
        const length = 2 * Math.PI * 19;
        return `${(length * patience) / 100} ${length}`;
    }

    protected toggle(id: number): void {
        this.open.update(open => (open === id ? null : id));
    }

    protected toggleGlance(): void {
        this.store.toggleGlance();
    }

    protected openMenu(): void {
        this.store.requestMenu();
    }

    protected ticketLabel(ticket: HudTicket): string {
        return this.t({
            key: 'story.restaurant.hud.ticketLabel',
            params: {
                table: ticket.table,
                dish: ticket.done
                    ? this.t({ key: 'story.restaurant.hud.dishDone', params: { dish: this.t(ticket.dish), done: this.t(ticket.done.word) } })
                    : this.t(ticket.dish),
                next: this.t(ticket.next),
                seconds: ticket.seconds,
                mood: this.t({ key: PATIENCE_SIGNALS[ticket.stage].word }),
            },
        });
    }

    protected asset(path: string): string {
        return this.assets.getAssetUrl(path);
    }

    protected ui(name: string): string {
        return this.assets.getAssetUrl(`${CAFE_UI_PATH}/${name}.png`);
    }

    protected frameUrl(name: string): string {
        return `url("${this.ui(name)}")`;
    }

    protected t(text: HudText): string {
        const params = text.params && resolveIngredientParams(text.params, key => this.t({ key }));
        const value = this.trans.instant(text.key, params);
        return typeof value === 'string' ? value : text.key;
    }
}
