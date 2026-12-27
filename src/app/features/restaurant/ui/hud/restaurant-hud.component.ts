import { DOCUMENT } from '@angular/common';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    type ElementRef,
    afterRenderEffect,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { LibGameButtonDirective, LibToolTipDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../core/services/asset.service';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { CAFE_UI_PATH } from '../../config/restaurant/cafe-furniture';
import { CAFE_NAME_DEFAULT_KEY } from '../../lib/kitchen/cafe-sign';
import { RestaurantDayBadgeComponent } from '../day-card/restaurant-day-badge.component';
import { HeadChefMarkComponent } from '../head-chef/head-chef-mark.component';
import { RestaurantHudStore } from './restaurant-hud.store';
import { PATIENCE_SIGNALS } from '../../scenes/fx/fx-cues';
import { RestaurantAnnouncerComponent } from '../announcer/restaurant-announcer.component';
import { RestaurantTutorialCoachComponent } from '../tutorial-coach/restaurant-tutorial-coach.component';
import {
    HUD_STAGE_ICONS,
    hudChefs,
    hudClock,
    hudRun,
    hudScore,
    hudSync,
    hudTickets,
    hudUpgrades,
    hudWatching,
    railPlan,
    RAIL_GAP,
    RAIL_SIZES,
} from './restaurant-hud.model';
import { resolveIngredientParams } from '../../lib/kitchen/ingredient-text';
import type { HudText, RailSizes } from './restaurant-hud.model';
import { OrdersPanel } from './orders-panel';
import { OrdersPanelHandlesComponent } from './orders-panel-handles.component';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';

/** `.orders-column`'s own font size, design px: the `em` its saved size is in. */
const COLUMN_FONT = 16;
/** The row of fold, move and resize over the slips, with its gap, design px. */
const TOOLS_ROW = 44;

/**
 * Spinda's Café's HUD (doc 45 §4.5), in the owner-approved café art
 * (2026-11-06, `docs/design/cafe-art/hud-mockup.png`) — DOM over the
 * kitchen, in DESIGN space (mounted inside `.overlay-wrapper` like the
 * fishing and rhythm overlays): raw 1920×1080 px, `--ui-font-scale` on font
 * sizes only. The art is 1 art px to 4 design px, the room's own scale.
 *
 * - **Top bar** (over the room's back wall): the café's emblem and NAME (R18)
 *   in a wood frame with brass studs; the clock (m:ss, the 3-2-1) with the
 *   day on a red ribbon beside it and, in a run, the lost count against its
 *   limit, and the day's badge on its other side; the score (takings, tips, combo) with its
 *   coin, tip-jar and flame icons; and the coffee-cup menu button, which is
 *   the solo pause's (§12), as Esc and START are.
 * - **Order rail** (left): a cream ticket per open order — the table, the
 *   dish's picture and name, for a timed dish the doneness asked for (a word
 *   and a band icon whose shape, not only its colour, tells the band), the
 *   ingredients as pictures ticked as each exists somewhere in the kitchen
 *   (§16.3), the stations the dish goes through with the next one boxed and
 *   the ones behind it ticked (R23), and patience as a bar AND seconds AND a
 *   face. Every ticket's accessible name says all of it in words. Every open
 *   order is on the rail: past what fits whole, the later ones are one line
 *   each (`railPlan`). The column is the player's to move, size and fold
 *   (`OrdersPanel`, owner 2026-12-25).
 * - **Notices** (over the front wall): "Last orders!" at 0:30, the
 *   spectator's banner, and Spinda's coach.
 * - **Chips** (bottom right — the chat's composer has the bottom left):
 *   visible run upgrades, then one chip per chef — name, what they hold
 *   (word and picture), host / parked; the party's sync chip under the menu
 *   button.
 *
 * On a phone the café's camera goes close and this HUD steps aside for the
 * compact bar (`RestaurantCompactHudComponent`, screen space): both read
 * `RestaurantHudStore.compact`, which the camera sets.
 *
 * It is `pointer-events: none` whole — the HUD is read, never pressed, so it
 * can never eat a tap meant for the touch deck — bar the menu button and the
 * day's badge, which opt back in. Everything shown is derived by
 * `restaurant-hud.model.ts`; the frames are the café art's own PNGs as
 * `border-image` (`CAFE_UI_PATH`), over flat colours in the same palette
 * while those load.
 */
@Component({
    selector: 'app-restaurant-hud',
    standalone: true,
    imports: [LibToolTipDirective, HeadChefMarkComponent, HudIconComponent, OrdersPanelHandlesComponent, LibGameButtonDirective, RestaurantAnnouncerComponent, RestaurantDayBadgeComponent, RestaurantTutorialCoachComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[style.--cafe-frame]': 'frameUrl("hud_frame")',
        '[style.--cafe-ticket]': 'frameUrl("hud_ticket_frame")',
        '[style.--cafe-chip]': 'frameUrl("hud_chip_frame")',
    },
    template: `
        @if (feed(); as f) {
            @if (!compact()) {
                <section class="hud" [attr.aria-label]="t({ key: 'story.restaurant.hud.labelNamed', params: { name: cafeName() } })">
                    <!-- The top bar: ONE row over the room's back wall (R20), and nothing hangs under it.
                         The counters' pictures start right below (HUD_BANDS.top), so the day's ribbon
                         and its badge stand beside the clock (Discord 2026-12-24: they covered the crates). -->
                    <div class="top-bar" data-hud-obstacle>
                        <div class="side">
                            <div class="frame brand">
                                <img class="emblem" [src]="ui('emblem_32')" alt="" />
                                <p class="cafe-name">{{ cafeName() }}</p>
                            </div>
                            @if (run(); as r) {
                                <div class="ribbon" [class.danger]="r.danger">
                                    <span class="sr-only">{{ t({ key: 'story.restaurant.day.card', params: { day: r.day, title: t({ key: r.title }) } }) }}</span>
                                    <span aria-hidden="true">{{ t({ key: 'story.restaurant.hud.dayNumber', params: { day: r.day } }) }}</span>
                                    <span class="lost">{{ t({ key: 'story.restaurant.day.lost', params: { lost: r.lost, limit: r.limit } }) }}</span>
                                </div>
                            }
                        </div>
                        @if (clock().phase !== 'other') {
                            <div
                                class="frame clock"
                                [class.urgent]="clock().urgent"
                                role="timer"
                                [attr.aria-label]="t({ key: 'story.restaurant.hud.clockLabel', params: { seconds: clock().seconds } })"
                            >
                                @if (clock().phase === 'countdown') {
                                    {{ t({ key: 'story.restaurant.hud.getReady' }) }}
                                } @else {
                                    {{ clock().text }}
                                }
                            </div>
                        }
                        <div class="side">
                            <app-restaurant-day-badge class="day-badge"></app-restaurant-day-badge>
                            <dl class="frame score" [attr.aria-label]="t({ key: 'story.restaurant.hud.score' })">
                                <div>
                                    <dt><img class="icon" [src]="ui('hud_icon_coin')" alt="" /><span class="sr-only">{{ t({ key: 'story.restaurant.hud.takings' }) }}</span></dt>
                                    <dd>{{ score().takings }}</dd>
                                </div>
                                <div>
                                    <dt><img class="icon" [src]="ui('hud_icon_tip')" alt="" /><span class="sr-only">{{ t({ key: 'story.restaurant.hud.tips' }) }}</span></dt>
                                    <dd>{{ score().tips }}</dd>
                                </div>
                                <div>
                                    <dt><img class="icon" [src]="ui('hud_icon_flame')" alt="" /><span class="sr-only">{{ t({ key: 'story.restaurant.hud.combo' }) }}</span></dt>
                                    <dd>{{ score().combo }}</dd>
                                </div>
                            </dl>
                            @if (f.pausable) {
                                <button
                                    type="button"
                                    libGameBtn
                                    variant="ghost"
                                    class="menu"
                                    [attr.aria-label]="t({ key: 'story.restaurant.hud.menu' })"
                                    [libTooltip]="t({ key: 'story.restaurant.hud.menu' })" libTooltipPassEscape
                                    (click)="openMenu()"
                                >
                                    <img [src]="ui('hud_button_menu')" alt="" />
                                </button>
                            }
                        </div>
                    </div>

                    <!-- The orders, as a panel of the player's own: moved, sized and folded like the chat (owner 2026-12-25). -->
                    <div #column class="orders-column" [class.folded]="slips.folded()" [style]="slips.style()">
                    <div #columnIn class="orders-in">
                    <div class="slip-tools lib-game-focus-strong" role="group" [attr.aria-label]="t({ key: 'story.restaurant.hud.ordersShort' })">
                        @if (tickets().length > plan().shown) {
                            <!-- The ones with no room for a line are in the list for a screen reader. -->
                            <span class="more" aria-hidden="true">+{{ tickets().length - plan().shown }}</span>
                        }
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="slip-fold pmd-hud-btn"
                            [attr.aria-expanded]="!slips.folded()"
                            [attr.aria-label]="t({ key: slips.folded() ? 'story.restaurant.hud.slips.unfold' : 'story.restaurant.hud.slips.fold' })"
                            [libTooltip]="t({ key: slips.folded() ? 'story.restaurant.hud.slips.unfold' : 'story.restaurant.hud.slips.fold' })" libTooltipPassEscape
                            (click)="slips.toggleFold()"
                        >
                            <app-hud-icon [name]="slips.folded() ? 'chevron-down' : 'chevron-up'" />
                        </button>
                        <app-orders-panel-handles [panel]="slips" />
                    </div>
                    <ol #rail class="rail" [attr.aria-label]="t({ key: 'story.restaurant.hud.orders' })">
                        @for (ticket of tickets(); track ticket.id; let at = $index) {
                            <li
                                class="ticket"
                                [class.sr-only]="at >= plan().shown"
                                [class.short]="!whole().has(ticket.id)"
                                [class.impatient]="ticket.stage === 1"
                                [class.cross]="ticket.stage === 2"
                                [attr.aria-label]="
                                    t({
                                        key: 'story.restaurant.hud.ticketLabel',
                                        params: {
                                            table: ticket.table,
                                            dish: ticket.done
                                                ? t({ key: 'story.restaurant.hud.dishDone', params: { dish: t(ticket.dish), done: t(ticket.done.word) } })
                                                : t(ticket.dish),
                                            next: t(ticket.next),
                                            seconds: ticket.seconds,
                                            mood: t({ key: patience[ticket.stage].word }),
                                        },
                                    })
                                "
                            >
                                <div class="ticket-head" aria-hidden="true">
                                    <span class="table">{{ t({ key: 'story.restaurant.hud.tableShort', params: { table: ticket.table } }) }}</span>
                                    @if (ticket.icon; as icon) {
                                        <img class="dish-icon" [src]="asset(icon)" alt="" />
                                    }
                                    @if (whole().has(ticket.id)) {
                                        <img class="face" [src]="ui(faceIcons[ticket.stage])" alt="" />
                                    } @else {
                                        <span class="secs">{{ ticket.seconds }}s</span>
                                    }
                                    @if (!whole().has(ticket.id) && (ticket.stage > 0 || ticket.done)) {
                                        <span class="marks">
                                            @if (ticket.done; as done) {
                                                <svg viewBox="0 0 16 16">
                                                    <circle class="done-disc" cx="8" cy="8" r="6" />
                                                    <path [attr.d]="done.icon" [style.fill]="done.colour" />
                                                </svg>
                                            }
                                            @if (ticket.stage > 0) {
                                                <img [src]="ui(faceIcons[ticket.stage])" alt="" />
                                            }
                                        </span>
                                    }
                                </div>
                                @if (whole().has(ticket.id)) {
                                <p class="dish" aria-hidden="true">
                                    {{ t(ticket.dish) }}
                                    @if (ticket.critic) {
                                        <span class="critic">{{ t({ key: 'story.restaurant.hud.critic' }) }}</span>
                                    }
                                </p>
                                @if (ticket.done; as done) {
                                    <!-- What the customer asked for: the word, and the band as a shape in its colour (doc 45 section 6.3). -->
                                    <p class="doneness" aria-hidden="true">
                                        <svg class="done-icon" viewBox="0 0 16 16" aria-hidden="true">
                                            <circle class="done-disc" cx="8" cy="8" r="6" />
                                            <path [attr.d]="done.icon" [style.fill]="done.colour" />
                                        </svg>
                                        {{ t(done.word) }}
                                    </p>
                                }
                                <!-- What goes in it (section 16.3): a picture per ingredient, ticked once the kitchen has it. -->
                                <ul class="steps" aria-hidden="true">
                                    @for (step of ticket.steps; track $index) {
                                        <li [class.done]="step.done" [libTooltip]="t(step.label)" libTooltipPassEscape>
                                            @if (step.icon; as icon) {
                                                <img class="step-icon" [class.chopped]="step.chopped" [src]="asset(icon)" alt="" />
                                            } @else {
                                                <span class="step-word">{{ t(step.label) }}</span>
                                            }
                                            @if (step.count > 1) {
                                                <span class="times">×{{ step.count }}</span>
                                            }
                                            @if (step.done) {
                                                <img class="tick" [src]="ui('hud_icon_tick')" alt="" />
                                            }
                                        </li>
                                    }
                                </ul>
                                <!-- Where it goes (R23): a picture per station; the next one is boxed, the ones behind it ticked. -->
                                <ol class="chain" aria-hidden="true">
                                    @for (step of ticket.chain; track step.stage) {
                                        <li [class.done]="step.state === 'done'" [class.next]="step.state === 'next'" [libTooltip]="t(step.label)" libTooltipPassEscape>
                                            <img class="stage-icon" [src]="asset(stageIcons[step.stage])" alt="" />
                                            @if (step.state === 'done') {
                                                <img class="tick" [src]="ui('hud_icon_tick')" alt="" />
                                            }
                                        </li>
                                    }
                                </ol>
                                @if (nextLabel(ticket.chain); as next) {
                                    <p class="next-word" aria-hidden="true">{{ t(next) }}</p>
                                }
                                }
                                <div class="patience" aria-hidden="true">
                                    <span class="bar"><span class="fill" [style.width.%]="ticket.patience"></span></span>
                                    @if (whole().has(ticket.id)) {
                                        <span class="secs">{{ ticket.seconds }}s</span>
                                    }
                                </div>
                            </li>
                        } @empty {
                            @if (clock().phase !== 'countdown') {
                                <li class="ticket empty">{{ t({ key: 'story.restaurant.hud.noOrders' }) }}</li>
                            }
                        }
                    </ol>
                    </div>
                    </div>
                    <p class="sr-only" role="status" aria-live="polite">{{ said() }}</p>

                    <!-- Notices dock over the room's front wall, above the chef chips (R20). -->
                    <div class="notices" data-hud-obstacle>
                        @if (clock().phase === 'lastOrders') {
                            <div class="banner">{{ t({ key: 'story.restaurant.hud.lastOrders' }) }}</div>
                        }
                        @if (watching(); as w) {
                            <div class="banner watching" role="status">{{ t(w) }}</div>
                        }
                        <!-- The tutorial's coach, and in a run each new mechanic's coach mark. -->
                        <app-restaurant-tutorial-coach />
                    </div>

                    @if (clock().phase === 'countdown') {
                        <div class="countdown" aria-hidden="true">{{ clock().text }}</div>
                    }

                    <div class="chips">
                        @if (upgrades().length > 0) {
                            <ul class="upgrades" [attr.aria-label]="t({ key: 'story.restaurant.hud.upgrades' })">
                                @for (upgrade of upgrades(); track upgrade.key) {
                                    <li class="chip upgrade">{{ t(upgrade) }}</li>
                                }
                            </ul>
                        }
                        <ul class="chefs" [attr.aria-label]="t({ key: 'story.restaurant.hud.chefs' })">
                            @for (chef of chefs(); track chef.index) {
                                <li class="chip" [class.self]="chef.self" [class.parked]="chef.parked">
                                    <span class="name">{{ chef.self ? t({ key: 'story.restaurant.hud.you' }) : chef.name }}</span>
                                    @if (chef.host && chefs().length > 1) {
                                        <span class="tag head-chef"><app-head-chef-mark />{{ t({ key: 'story.restaurant.hud.headChef' }) }}</span>
                                    }
                                    @if (chef.parked) {
                                        <span class="tag">{{ t({ key: 'story.restaurant.hud.parked' }) }}</span>
                                    }
                                    @if (chef.heldIcon; as icon) {
                                        <img class="held-icon" [src]="asset(icon)" alt="" />
                                    }
                                    <span class="held" [class.sr-only]="!!chef.heldIcon">{{
                                        chef.held ? t(chef.held) : t({ key: 'story.restaurant.hud.emptyHands' })
                                    }}</span>
                                </li>
                            }
                        </ul>
                    </div>
                    @if (sync(); as link) {
                        <p class="sync chip" [class.trouble]="link.trouble">
                            <span>{{ t(link.text) }}</span>
                            @if (link.desyncs) {
                                <span class="tag">{{ t(link.desyncs) }}</span>
                            }
                        </p>
                    }
                </section>
            }
            <!-- The live regions speak in both layouts: the compact bar has no announcer of its own. -->
            <app-restaurant-announcer />
        }
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: none;
            }
            /* Design space: .overlay-wrapper already applied the UI scale, so
               raw px are scaled px and only font sizes take the font scale.
               No vh or vw in here. One art pixel is 4 design px (the room's
               x4), so every frame width below is a multiple of 4. */
            .hud {
                container: cafe-hud / inline-size;
                --cafe-ink: #282018;
                --cafe-ink-2: #483830;
                --cafe-cream: #f8f0c8;
                --cafe-parchment: #f0d898;
                --cafe-wood: #a87038;
                --cafe-wood-dark: #583818;
                --cafe-red: #a83830;
                --cafe-red-dark: #782828;
                --cafe-red-light: #d85848;
                --cafe-brass: #e8b030;
                --cafe-green: #308848;
                --cafe-green-light: #58b858;
                position: absolute;
                inset: 0;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: var(--cafe-ink);
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
                line-height: 1.1;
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

            /* The panel: ink edge, honey-oak bevel lit top-left, brass corner
               studs, a red inner trim and cream parchment (hud_frame, slice 5). */
            .frame {
                box-sizing: border-box;
                border: 20px solid var(--cafe-wood);
                border-image: var(--cafe-frame) 5 fill / 20px / 0 stretch;
                background: var(--cafe-cream);
                background-clip: padding-box;
            }
            .chip {
                box-sizing: border-box;
                border: 16px solid var(--cafe-wood);
                border-image: var(--cafe-chip) 4 fill / 16px / 0 stretch;
                background: var(--cafe-cream);
                background-clip: padding-box;
            }

            /* ── the top bar ── */
            /* The panel is 112px over a 20px frame, so its content box is
               72px tall. The emblem gets the same 8px of cream on the left
               as above and below it, so the logo never touches the frame's
               red trim. */
            .top-bar {
                position: absolute;
                top: 36px;
                left: max(12px, calc(50% - 948px));
                right: max(12px, calc(50% - 948px));
                display: flex;
                align-items: flex-start;
                gap: 12px;
            }
            /* Two equal sides hold the clock in the middle whatever is in them. */
            .side {
                flex: 1 1 0;
                min-width: 0;
                display: flex;
                align-items: flex-start;
                gap: 12px;
            }
            .brand {
                flex: 1 1 0;
                min-width: 0;
                height: 112px;
                display: flex;
                align-items: center;
                gap: 16px;
                padding: 0 12px 0 8px;
            }
            .emblem {
                width: 58px;
                height: 56px;
                flex: none;
            }
            .cafe-name {
                margin: 0;
                font-size: calc(21px * var(--ui-font-scale, 1));
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .clock {
                flex: none;
                min-width: 196px;
                height: 112px;
                display: grid;
                place-items: center;
                padding: 0 16px;
                font-size: calc(21px * var(--ui-font-scale, 1));
                white-space: nowrap;
            }
            /* Urgent is a heavier, doubled frame as well as red: colour is
               never the only signal (doc 45 section 6.3). */
            .clock.urgent {
                color: var(--cafe-red);
                outline: 8px double var(--cafe-red);
                outline-offset: -28px;
            }
            /* The day's ribbon: Spinda red, an ink edge, swallow-tailed ends. */
            .ribbon {
                flex: none;
                box-sizing: border-box;
                min-height: 112px;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                padding: 0 36px;
                line-height: 1;
                /* The palette's mid red: cream on its light one was 3.38:1. */
                background: var(--cafe-red);
                color: var(--cafe-cream);
                border-top: 4px solid var(--cafe-ink);
                border-bottom: 8px solid var(--cafe-red-dark);
                box-shadow: 0 4px 0 var(--cafe-ink);
                clip-path: polygon(0 0, 100% 0, calc(100% - 20px) 50%, 100% 100%, 0 100%, 20px 50%);
                font-size: calc(18px * var(--ui-font-scale, 1));
                white-space: nowrap;
            }
            .ribbon .lost {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }
            .ribbon.danger .lost {
                text-decoration: underline;
                color: var(--cafe-parchment);
            }
            .day-badge,
            .menu {
                flex: none;
            }
            .score {
                flex: 1 1 0;
                min-width: 0;
                height: 112px;
                margin: 0;
                box-sizing: border-box;
                display: flex;
                align-items: center;
                justify-content: space-around;
                padding: 0 8px;
                font-size: calc(21px * var(--ui-font-scale, 1));
            }
            .score div {
                display: flex;
                align-items: center;
                gap: 8px;
            }
            .score dt {
                display: flex;
            }
            .score dd {
                margin: 0;
            }
            .icon {
                width: 36px;
                height: 36px;
            }
            .menu {
                width: 132px;
                height: 132px;
                padding: 0;
                pointer-events: auto;
            }
            .menu img {
                width: 132px;
                height: 132px;
                display: block;
            }

            /* The largest text sizes draw everything in half the room: the
               café's name goes (it is on the title card), and the money, the
               tips and the combo take two rows rather than leave the screen. */
            @container cafe-hud (max-width: 1400px) {
                .brand {
                    display: none;
                }
                .side {
                    flex: 0 0 auto;
                }
                .side:last-child {
                    flex: 1 1 0;
                }
                .clock {
                    min-width: 0;
                }
                .score {
                    flex-wrap: wrap;
                    align-content: center;
                    gap: 0 12px;
                    font-size: calc(16px * var(--ui-font-scale, 1));
                }
                .score .icon {
                    width: 28px;
                    height: 28px;
                }
            }

            /* ── the order rail: cream slips (hud_ticket_frame, slice 7 3 4 3) ──
               The column stands beside the room until the player moves it
               (OrdersPanel writes its box inline); its font is fixed, so its
               saved size does not depend on the text size. */
            .orders-column {
                position: absolute;
                top: 156px;
                left: 8px;
                box-sizing: border-box;
                width: 184px;
                height: calc(var(--ui-box-h, 1080px) - 256px);
                font-size: 16px;
            }
            .orders-in {
                height: 100%;
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
            /* Folded, it is as tall as its lines, so it can stand anywhere. */
            .orders-column.folded,
            .folded > .orders-in {
                height: auto;
            }
            .folded .rail {
                flex: none;
            }
            .slip-tools {
                /* 24 real px at least, however small the design box is drawn. */
                --slip-tool-w: max(40px, calc(24px / var(--ui-scale, 1)));
                --slip-tool-h: var(--slip-tool-w);
                --slip-tool-icon: 24px;
                flex: none;
                display: flex;
                align-items: center;
                justify-content: flex-end;
                gap: 4px;
            }
            .slip-fold {
                pointer-events: auto;
                box-sizing: border-box;
                width: var(--slip-tool-w);
                height: var(--slip-tool-h);
                min-height: 0;
                padding: 0;
                --hud-icon-size: var(--slip-tool-icon);
            }
            .rail {
                flex: 1 1 0;
                min-height: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                overflow: hidden;
                margin: 0;
                padding: 0;
                list-style: none;
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            .rail > * {
                flex: none;
            }
            .more {
                margin-right: auto;
                padding: 4px;
                background: var(--cafe-ink);
                color: var(--cafe-cream);
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1;
            }
            .ticket {
                box-sizing: border-box;
                border-style: solid;
                border-color: var(--cafe-red-light) var(--cafe-ink) var(--cafe-ink);
                border-width: 28px 12px 16px;
                border-image: var(--cafe-ticket) 7 3 4 3 fill / 28px 12px 16px / 0 round;
                background: var(--cafe-cream);
                background-clip: padding-box;
                padding: 0 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
            .ticket.empty {
                font-size: calc(11px * var(--ui-font-scale, 1));
            }
            /* An order past what the rail has room for whole: table, dish, seconds. */
            .ticket.short {
                gap: 2px;
                border: 12px solid var(--cafe-wood);
                border-image: var(--cafe-chip) 4 fill / 12px / 0 stretch;
            }
            .ticket.short .dish-icon {
                width: 40px;
                height: 40px;
            }
            .ticket.short .bar {
                height: 12px;
            }
            .marks {
                position: absolute;
                left: 50%;
                bottom: -4px;
                display: flex;
            }
            .marks > * {
                width: 24px;
                height: 24px;
            }
            .ticket-head {
                position: relative;
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 4px;
            }
            /* The table's number, the first thing a chef with a plate looks for. */
            .table {
                padding: 4px 6px;
                background: var(--cafe-ink);
                color: var(--cafe-cream);
                font-size: calc(18px * var(--ui-font-scale, 1));
                line-height: 1;
            }
            .dish-icon {
                width: 48px;
                height: 48px;
            }
            .dish,
            .doneness,
            .next-word {
                margin: 0;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px;
            }
            .next-word {
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: var(--cafe-red);
            }
            .done-icon {
                width: 32px;
                height: 32px;
                flex: none;
            }
            .done-disc {
                fill: var(--cafe-ink);
                stroke: var(--cafe-cream);
                stroke-width: 1.5;
            }
            .critic {
                font-size: calc(10px * var(--ui-font-scale, 1));
                border: 4px solid var(--cafe-red);
                padding: 0 4px;
                color: var(--cafe-red);
            }
            .steps,
            .chain {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-wrap: wrap;
                align-items: flex-end;
                gap: 4px;
            }
            .steps li,
            .chain li {
                box-sizing: content-box;
                position: relative;
                display: inline-flex;
                align-items: flex-end;
                border: 4px solid transparent;
            }
            .step-icon {
                width: 32px;
                height: 32px;
            }
            /* Chopped: the slice sits on a cream board, so raw and cut never look alike (section 6.3). */
            .step-icon.chopped {
                background: var(--cafe-parchment);
                border-bottom: 4px solid var(--cafe-wood);
            }
            .step-word {
                font-size: calc(9px * var(--ui-font-scale, 1));
            }
            .times {
                font-size: calc(9px * var(--ui-font-scale, 1));
            }
            /* The whole way on one line: five stations at most, 9 px art at twice its size. */
            .chain {
                flex-wrap: nowrap;
            }
            .chain li {
                border-width: 3px;
            }
            .stage-icon {
                width: 18px;
                height: 18px;
            }
            .chain .tick {
                right: -5px;
                bottom: -5px;
                width: 14px;
                height: 14px;
            }
            .tick {
                position: absolute;
                right: -8px;
                bottom: -8px;
                width: 18px;
                height: 18px;
            }
            .steps li:not(.done) .step-icon,
            .chain li:not(.done, .next) .stage-icon {
                opacity: 0.55;
            }
            /* The next station: boxed in Spinda red, the box and its word both say it. */
            .chain li.next {
                border-color: var(--cafe-red);
                background: var(--cafe-parchment);
            }
            .patience {
                display: flex;
                align-items: center;
                gap: 8px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }
            .bar {
                flex: 1;
                box-sizing: border-box;
                height: 20px;
                border: 4px solid var(--cafe-ink);
                background: var(--cafe-parchment);
                overflow: hidden;
            }
            .fill {
                display: block;
                height: 100%;
                background: var(--cafe-green-light);
            }
            .impatient .fill {
                background: var(--cafe-brass);
            }
            .cross .fill {
                background: var(--cafe-red-light);
            }
            .face {
                width: 36px;
                height: 36px;
            }

            /* ── notices ── */
            .notices {
                position: absolute;
                left: 50%;
                bottom: 96px;
                transform: translateX(-50%);
                width: max-content;
                max-width: calc(100% - 400px);
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 8px;
            }
            /* hud_banner_last_orders, drawn in CSS so the words can be translated. */
            .banner {
                padding: 4px 24px;
                background: var(--cafe-red);
                color: var(--cafe-cream);
                border: 4px solid var(--cafe-ink);
                box-shadow:
                    inset 0 0 0 4px var(--cafe-brass),
                    inset 0 0 0 8px var(--cafe-red-dark);
                font-size: calc(20px * var(--ui-font-scale, 1));
            }
            .banner.watching {
                max-width: 560px;
                text-align: center;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }
            .countdown {
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                font-size: calc(120px * var(--ui-font-scale, 1));
                color: var(--cafe-cream);
                text-shadow:
                    8px 8px 0 var(--cafe-ink),
                    -4px -4px 0 var(--cafe-ink),
                    4px -4px 0 var(--cafe-ink),
                    -4px 4px 0 var(--cafe-ink);
            }

            /* ── chips ── */
            /* Right-aligned under the room's right half: the chat's resting
               composer owns the bottom-left corner. */
            .chips {
                position: absolute;
                right: max(12px, calc(50% - 760px));
                bottom: 4px;
                max-width: min(1000px, calc(100% - 220px));
                display: flex;
                justify-content: flex-end;
                gap: 24px;
            }
            .chefs,
            .upgrades {
                margin: 0;
                padding: 0;
                list-style: none;
                display: flex;
                gap: 24px;
            }
            .chip {
                display: flex;
                gap: 8px;
                align-items: center;
                min-height: 72px;
                padding: 0 8px;
                font-size: calc(16px * var(--ui-font-scale, 1));
                white-space: nowrap;
            }
            .upgrade {
                color: var(--cafe-red);
            }
            /* You: the gold fill (the mockup's), and the word "You" says it too. */
            .chip.self {
                background-color: var(--cafe-brass);
            }
            .chip.parked {
                opacity: 0.7;
            }
            .tag {
                font-size: calc(13px * var(--ui-font-scale, 1));
                padding: 0 8px;
                background: var(--cafe-red);
                color: var(--cafe-cream);
            }
            /* The head chef's toque by the words, in em off the tag's own font. */
            .tag.head-chef {
                display: inline-flex;
                align-items: center;
                gap: 0.3em;
            }
            .held {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }
            .held-icon {
                width: 36px;
                height: 36px;
            }
            /* The party's link, under the score, out of the chefs' row. */
            .sync {
                position: absolute;
                /* From the menu cup's right edge inward: its own words may be long, the screen's edge is near. */
                right: calc(50% - 944px);
                top: 176px;
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            .sync.trouble {
                color: var(--cafe-red);
            }
        `,
    ],
})
export class RestaurantHudComponent {
    private readonly store = inject(RestaurantHudStore);
    private readonly trans = inject(TranslationService);
    private readonly records = inject(RestaurantRecordsService);
    private readonly settings = inject(UiSettingsService);
    private readonly assets = inject(AssetService);
    private readonly column = viewChild<ElementRef<HTMLElement>>('column');
    private readonly columnIn = viewChild<ElementRef<HTMLElement>>('columnIn');
    private readonly rail = viewChild<ElementRef<HTMLElement>>('rail');
    protected readonly said = signal('');
    /** The column of slips as a panel the player can move, size and fold. */
    protected readonly slips: OrdersPanel = new OrdersPanel({
        settings: inject(UiSettingsService),
        document: inject(DOCUMENT),
        id: () => 'cafe-rail',
        panel: () => this.column()?.nativeElement ?? null,
        room: () => (this.column()?.nativeElement.offsetParent as HTMLElement | null) ?? null,
        clearTop: () => 152,
        content: () => (this.slips.folded() ? (this.columnIn()?.nativeElement ?? null) : null),
        fullHeightEm: () => this.columnHeight() / COLUMN_FONT,
        min: { widthEm: 11.5, heightEm: 14 },
        margin: 4,
        say: key => this.said.set(this.t({ key })),
    });

    /** A face and a word per patience stage — colour is never the only signal (§6.3, the audit's table). */
    protected readonly patience = PATIENCE_SIGNALS;
    /** The face per patience stage, as the café art draws it (happy / okay / cross). */
    protected readonly faceIcons = ['hud_icon_happy', 'hud_icon_okay', 'hud_icon_cross'] as const;
    protected readonly stageIcons = HUD_STAGE_ICONS;
    protected readonly feed = this.store.feed;
    protected readonly compact = this.store.compact;

    protected readonly clock = computed(() => {
        const feed = this.feed();
        return feed ? hudClock(feed.state) : { text: '', phase: 'other' as const, urgent: false, seconds: 0 };
    });
    protected readonly score = computed(() => {
        const feed = this.feed();
        return feed ? hudScore(feed.state) : { takings: 0, tips: 0, combo: '×1.0', served: 0 };
    });
    protected readonly run = computed(() => {
        const feed = this.feed();
        return feed ? hudRun(feed.state) : null;
    });
    protected readonly tickets = computed(() => {
        const feed = this.feed();
        return feed ? hudTickets(feed.state, feed.tables) : [];
    });
    /** The rail as measured: its own height, and the tallest slip of each kind at this text size. */
    private readonly sizes = signal<RailSizes & { readonly font: string }>({ ...RAIL_SIZES, font: '' });
    protected readonly plan = computed(() => railPlan(this.tickets(), this.sizes(), this.slips.folded()));
    /** The orders whose slip is whole; the rest are one line (`railPlan`). */
    protected readonly whole = computed(() => this.plan().whole);
    /** What the slips' heights hang on: which are drawn how, and the longest line on each. */
    private readonly drawn = computed(() =>
        this.tickets()
            .map(ticket => `${ticket.id}${this.whole().has(ticket.id) ? '!' : ''}${ticket.next.key}`)
            .join(),
    );
    protected readonly chefs = computed(() => {
        const feed = this.feed();
        return feed ? hudChefs(feed) : [];
    });
    protected readonly upgrades = computed(() => {
        const feed = this.feed();
        return feed ? hudUpgrades(feed.state) : [];
    });
    protected readonly sync = computed(() => {
        const feed = this.feed();
        return feed ? hudSync(feed) : null;
    });
    protected readonly watching = computed(() => {
        const feed = this.feed();
        return feed ? hudWatching(feed) : null;
    });

    constructor() {
        // The column up, or the player's choice for it changed: find its place.
        afterRenderEffect(() => {
            this.column();
            this.slips.folded();
            this.settings.panel('cafe-rail');
            untracked(() => this.slips.solve());
        });
        // How many whole slips fit is measured, not guessed: the player's text
        // size and a long dish name both make them taller.
        afterRenderEffect(() => {
            this.drawn();
            this.slips.style();
            const rail = this.rail()?.nativeElement;
            if (rail) untracked(() => this.measure(rail));
        });
        const destroyRef = inject(DestroyRef);
        if (typeof ResizeObserver !== 'undefined') {
            const watch = new ResizeObserver(() => {
                const rail = this.rail()?.nativeElement;
                if (rail) this.measure(rail);
            });
            effect(() => {
                const rail = this.rail()?.nativeElement;
                watch.disconnect();
                if (rail) watch.observe(rail);
            });
            destroyRef.onDestroy(() => watch.disconnect());
        }
        destroyRef.onDestroy(() => this.slips.destroy());
    }

    /** How tall the column is unfolded, design px: the player's size, or its stylesheet's. */
    private columnHeight(): number {
        const saved = this.settings.panel('cafe-rail').layout;
        if (saved) return saved.heightEm * COLUMN_FONT;
        const room = this.column()?.nativeElement.offsetParent?.clientHeight ?? 0;
        return room > 0 ? room - 256 : RAIL_SIZES.rail + TOOLS_ROW;
    }

    private measure(rail: HTMLElement): void {
        if (rail.clientHeight <= 0) return; // no layout to read (a hidden HUD, jsdom)
        const font = `${getComputedStyle(rail).fontSize} ${rail.clientWidth}`;
        const had = this.sizes();
        const tallest = (selector: string, before: number) => {
            const heights = Array.from(rail.querySelectorAll<HTMLElement>(selector), slip => slip.offsetHeight + RAIL_GAP);
            // The tallest seen at this text size and width, so a slip that
            // grows by a line does not flip the plan back and forth.
            return heights.length === 0 ? before : Math.max(...heights, font === had.font ? before : 0);
        };
        const next = {
            font,
            // Folded, the rail is as tall as its lines: it plans over the height it opens to.
            rail: this.slips.folded() ? this.columnHeight() - TOOLS_ROW : rail.clientHeight,
            whole: tallest('.ticket:not(.short, .empty, .sr-only)', had.whole),
            short: tallest('.ticket.short:not(.sr-only)', had.short),
        };
        if (next.font !== had.font || next.rail !== had.rail || next.whole !== had.whole || next.short !== had.short) this.sizes.set(next);
    }

    /** The café's name (R18): one signal, the records service's. */
    protected cafeName(): string {
        return this.records.cafeName() ?? this.t({ key: CAFE_NAME_DEFAULT_KEY });
    }

    /** The next station's word, under the chain (the box alone would be colour and position only). */
    protected nextLabel(chain: readonly { state: string; label: HudText }[]): HudText | null {
        return chain.find(step => step.state === 'next')?.label ?? null;
    }

    protected openMenu(): void {
        this.store.requestMenu();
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
