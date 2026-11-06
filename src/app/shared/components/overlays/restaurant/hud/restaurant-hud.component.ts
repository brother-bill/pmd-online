import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { RestaurantRecordsService } from '../../../../../core/services/restaurant/restaurant-records.service';
import { CAFE_NAME_DEFAULT_KEY } from '../../../../lib/kitchen/cafe-sign';
import { RestaurantDayBadgeComponent } from '../day-card/restaurant-day-badge.component';
import { RestaurantHudStore } from './restaurant-hud.store';
import { PATIENCE_SIGNALS } from '../../../../../core/scenes/restaurant/fx/fx-cues';
import { RestaurantAnnouncerComponent } from '../announcer/restaurant-announcer.component';
import { RestaurantTutorialCoachComponent } from '../tutorial-coach/restaurant-tutorial-coach.component';
import { hudChefs, hudClock, hudRun, hudScore, hudSync, hudTickets, hudUpgrades, hudWatching } from './restaurant-hud.model';
import type { HudStage, HudText } from './restaurant-hud.model';


/**
 * Spinda's Café's HUD (doc 45 §4.5) — DOM over the kitchen, in DESIGN space
 * (mounted inside `.overlay-wrapper` like the fishing and rhythm overlays):
 * raw 1920×1080 px, `--ui-font-scale` on font sizes only, the `--hud-*`
 * panel language.
 *
 * - **Order rail** (top-left): a ticket per open order — dish, table, for a
 *   timed dish the doneness asked for (a word and a band icon whose shape,
 *   not only its colour, tells the band), the ingredients, ticked as each exists somewhere in the kitchen (§16.3),
 *   the stations the dish goes through with the next one boxed (R23:
 *   crate → board → pan → plate → table), and patience as a bar AND seconds
 *   AND a face with its word.
 * - **Clock** (top-centre, ONE row over the room's back wall — R20): the
 *   café's name and, in a run, the day number and the lost count against its
 *   limit; m:ss and the 3-2-1; then the day's badge, which carries its name.
 * - **Notices** (bottom-centre, over the front wall): "Last orders!" at 0:30,
 *   the spectator's banner, and Spinda's coach (the tutorial shift's steps, a run's coach marks).
 * - **Score** (top-right): takings, tips, the combo multiplier.
 * - **Chips** (bottom): visible run upgrades, then one chip per chef — name,
 *   what they hold, host / parked.
 *
 * It owns its visibility: nothing renders until the café scene publishes a
 * service to `RestaurantHudStore`, and it is `pointer-events: none` whole —
 * the HUD is read, never pressed, so it can never eat a tap meant for the
 * touch deck. Everything shown is derived by `restaurant-hud.model.ts`.
 */
const STAGE_ICONS: Readonly<Record<HudStage, string>> = {
    // A slatted box.
    crate: 'M2 5h12v9H2z M2 8.5h12 M2 11.5h12',
    // A board, and the knife over it.
    board: 'M1.5 7.5h10v6h-10z M9.5 2.5l5 5l-2 1l-4-4z',
    // A skillet from above, its long handle out to the right.
    pan: 'M6 5a4.5 4.5 0 1 0 0.01 0z M10.5 9.5h5',
    // A pot from the side: rim, body, two ears.
    pot: 'M2.5 6h11 M3.5 6v6.5q0 1.5 1.5 1.5h6q1.5 0 1.5-1.5v-6 M1 8h2.5 M12.5 8h2.5',
    // A reamer on its cup.
    press: 'M3.5 9.5h9l-1.5 4.5h-6z M8 2l3.5 7.5h-7z',
    // A plate, rim and well.
    plate: 'M1 10a7 3.5 0 1 0 14 0a7 3.5 0 1 0-14 0z M4.5 10a3.5 1.5 0 1 0 7 0a3.5 1.5 0 1 0-7 0z',
    // A table: top and two legs.
    table: 'M1 6h14v2.5H1z M3.5 8.5v6 M12.5 8.5v6',
};

@Component({
    selector: 'app-restaurant-hud',
    standalone: true,
    imports: [RestaurantAnnouncerComponent, RestaurantDayBadgeComponent, RestaurantTutorialCoachComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (feed(); as f) {
            <section class="hud" [attr.aria-label]="t({ key: 'story.restaurant.hud.labelNamed', params: { name: cafeName() } })">
                <ol class="rail" [attr.aria-label]="t({ key: 'story.restaurant.hud.orders' })">
                    @for (ticket of tickets(); track ticket.id) {
                        <li
                            class="ticket"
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
                            <div class="ticket-head">
                                <span class="table">{{ t({ key: 'story.restaurant.hud.table', params: { table: ticket.table } }) }}</span>
                                <span class="dish">{{ t(ticket.dish) }}</span>
                                @if (ticket.done; as done) {
                                    <!-- What the customer asked for: the word, and the band as a shape in its colour (doc 45 section 6.3). -->
                                    <span class="doneness">
                                        <svg class="done-icon" viewBox="0 0 16 16" aria-hidden="true">
                                            <circle class="done-disc" cx="8" cy="8" r="6" />
                                            <path [attr.d]="done.icon" [style.fill]="done.colour" />
                                        </svg>
                                        {{ t(done.word) }}
                                    </span>
                                }
                                @if (ticket.critic) {
                                    <span class="critic">{{ t({ key: 'story.restaurant.hud.critic' }) }}</span>
                                }
                            </div>
                            <ul class="steps" aria-hidden="true">
                                @for (step of ticket.steps; track $index) {
                                    <li [class.done]="step.done">
                                        <span class="tick">{{ step.done ? '✓' : '·' }}</span>{{ t(step.label) }}
                                    </li>
                                }
                            </ul>
                            <!-- Where it goes (R23): a glyph per station; the next one is boxed and named, the ones behind it ticked. -->
                            <ol class="chain" aria-hidden="true">
                                @for (step of ticket.chain; track step.stage; let first = $first) {
                                    <li>
                                        @if (!first) {
                                            <span class="sep"></span>
                                        }
                                        <span class="step" [class.done]="step.state === 'done'" [class.next]="step.state === 'next'">
                                            <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
                                                <path [attr.d]="stageIcons[step.stage]" />
                                            </svg>
                                            @if (step.state === 'next') {
                                                <span class="stage">{{ t(step.label) }}</span>
                                            } @else if (step.state === 'done') {
                                                <span class="done-tick">✓</span>
                                            }
                                        </span>
                                    </li>
                                }
                            </ol>
                            <div class="patience" aria-hidden="true">
                                <span class="bar"><span class="fill" [style.width.%]="ticket.patience"></span></span>
                                <span class="secs">{{ ticket.seconds }}s</span>
                                <span class="face">{{ patience[ticket.stage].face }}</span>
                                <span class="mood">{{ t({ key: patience[ticket.stage].word }) }}</span>
                            </div>
                        </li>
                    } @empty {
                        @if (clock().phase !== 'countdown') {
                            <li class="ticket empty">{{ t({ key: 'story.restaurant.hud.noOrders' }) }}</li>
                        }
                    }
                </ol>

                <!-- One row, over the room's back wall and never below it (R20): the counters start under it. -->
                <div class="centre">
                    <div class="meta">
                        <!-- The café's name (R18) — the run's sign, the host's in a party. -->
                        <p class="cafe-name" aria-hidden="true">{{ cafeName() }}</p>
                        @if (run(); as r) {
                            <div class="run" [class.danger]="r.danger">
                                <span class="sr-only">{{ t({ key: 'story.restaurant.day.card', params: { day: r.day, title: t({ key: r.title }) } }) }}</span>
                                <span aria-hidden="true">{{ t({ key: 'story.restaurant.hud.dayNumber', params: { day: r.day } }) }}</span>
                                <span class="lost">{{ t({ key: 'story.restaurant.day.lost', params: { lost: r.lost, limit: r.limit } }) }}</span>
                            </div>
                        }
                    </div>
                    @if (clock().phase !== 'other') {
                        <div
                            class="clock"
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
                    <!-- The day's name lives on its badge (R15), docked here: the day card's rule, all day. -->
                    <app-restaurant-day-badge></app-restaurant-day-badge>
                </div>

                <!-- Notices dock over the room's front wall, above the chef chips (R20). -->
                <div class="notices">
                    @if (clock().phase === 'lastOrders') {
                        <div class="banner">{{ t({ key: 'story.restaurant.hud.lastOrders' }) }}</div>
                    }
                    @if (watching(); as w) {
                        <div class="banner watching" role="status">{{ t(w) }}</div>
                    }
                    <!-- The tutorial's coach, and in a run each new mechanic's coach mark. -->
                    <app-restaurant-tutorial-coach />
                </div>

                <dl class="score" [attr.aria-label]="t({ key: 'story.restaurant.hud.score' })">
                    <div>
                        <dt>{{ t({ key: 'story.restaurant.hud.takings' }) }}</dt>
                        <dd>{{ score().takings }}</dd>
                    </div>
                    <div>
                        <dt>{{ t({ key: 'story.restaurant.hud.tips' }) }}</dt>
                        <dd>{{ score().tips }}</dd>
                    </div>
                    <div>
                        <dt>{{ t({ key: 'story.restaurant.hud.combo' }) }}</dt>
                        <dd>{{ score().combo }}</dd>
                    </div>
                </dl>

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
                                    <span class="tag">{{ t({ key: 'story.restaurant.hud.host' }) }}</span>
                                }
                                @if (chef.parked) {
                                    <span class="tag">{{ t({ key: 'story.restaurant.hud.parked' }) }}</span>
                                }
                                <span class="held">{{ chef.held ? t(chef.held) : t({ key: 'story.restaurant.hud.emptyHands' }) }}</span>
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
                <app-restaurant-announcer />
            </section>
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
               No vh or vw in here. */
            .hud {
                --rh-panel-bg: var(--hud-panel-bg, rgba(0, 0, 0, 0.8));
                --rh-panel-border: var(--hud-panel-border, 2px solid rgba(255, 255, 255, 0.28));
                position: absolute;
                inset: 0;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: #fff;
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
                text-shadow: var(--hud-text-shadow, 1px 1px 0 rgba(0, 0, 0, 0.85));
                line-height: 1.15;
            }
            .rail,
            .clock,
            .run,
            .banner,
            .score,
            .chip {
                background: var(--rh-panel-bg);
                border: var(--rh-panel-border);
                border-radius: 4px;
            }

            .rail {
                position: absolute;
                top: 16px;
                left: 16px;
                width: 330px;
                max-height: calc(var(--ui-box-h, 1080px) - 140px);
                overflow: hidden;
                margin: 0;
                padding: 6px;
                list-style: none;
                display: flex;
                flex-direction: column;
                gap: 6px;
                background: transparent;
                border: none;
            }
            .ticket {
                background: var(--rh-panel-bg);
                border: var(--rh-panel-border);
                border-left: 6px solid var(--pmd-gold, #f8d030);
                border-radius: 4px;
                padding: 6px 10px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }
            .ticket.impatient {
                border-left-style: dashed;
            }
            .ticket.cross {
                border-left: 6px double #ff6a5a;
            }
            .ticket.empty {
                border-left-width: 2px;
                color: #dfe4f2;
            }
            .ticket-head {
                display: flex;
                gap: 8px;
                align-items: baseline;
                flex-wrap: wrap;
            }
            .table {
                color: var(--pmd-gold, #f8d030);
            }
            .doneness {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                padding: 0 6px 0 3px;
                border: 1px solid rgba(255, 255, 255, 0.6);
                border-radius: 3px;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1.15;
                white-space: nowrap;
            }
            .done-icon {
                width: calc(16px * var(--ui-font-scale, 1));
                height: calc(16px * var(--ui-font-scale, 1));
                flex: none;
            }
            .done-disc {
                fill: #1d1f2e;
                stroke: #fff;
                stroke-width: 1.5;
            }
            .critic {
                font-size: calc(14px * var(--ui-font-scale, 1));
                border: 1px solid currentColor;
                padding: 0 4px;
                border-radius: 3px;
            }
            .steps {
                list-style: none;
                margin: 4px 0;
                padding: 0;
                display: flex;
                flex-wrap: wrap;
                gap: 2px 10px;
                font-size: calc(14px * var(--ui-font-scale, 1));
                color: #dfe4f2;
            }
            .steps .done {
                color: #9be89b;
            }
            .chain {
                list-style: none;
                margin: 0 0 4px;
                padding: 0;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 2px 0;
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #dfe4f2;
            }
            .chain li {
                display: inline-flex;
                align-items: center;
            }
            .step {
                position: relative;
                display: inline-flex;
                align-items: center;
                gap: 2px;
                border: 2px solid transparent;
            }
            /* A chevron between two stations, drawn with borders: the game font has no arrow glyph. */
            .sep {
                width: 4px;
                height: 4px;
                margin: 0 4px 0 1px;
                border: solid #8f96ab;
                border-width: 0 2px 2px 0;
                transform: rotate(-45deg);
            }
            .step.done {
                color: #9be89b;
            }
            /* The tick rides the glyph's corner, so a done station costs no width. */
            .done-tick {
                position: absolute;
                right: -3px;
                bottom: -2px;
                font-size: calc(7px * var(--ui-font-scale, 1));
                line-height: 1;
            }
            .step.next {
                padding: 0 3px;
                color: #1d1f3e;
                background: var(--pmd-gold, #f8d030);
                border-color: #fff6c8;
                border-radius: 4px;
                font-weight: bold;
            }
            .chain .icon {
                width: calc(10px * var(--ui-font-scale, 1));
                height: calc(10px * var(--ui-font-scale, 1));
                fill: none;
                stroke: currentColor;
                stroke-width: 1.8;
                stroke-linejoin: round;
                stroke-linecap: round;
            }
            .tick {
                display: inline-block;
                width: 1em;
            }
            .patience {
                display: flex;
                align-items: center;
                gap: 8px;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            .bar {
                flex: 1;
                height: 8px;
                border: 1px solid rgba(255, 255, 255, 0.5);
                border-radius: 2px;
                overflow: hidden;
            }
            .fill {
                display: block;
                height: 100%;
                background: var(--pmd-gold, #f8d030);
            }
            .cross .fill {
                background: #ff6a5a;
            }

            /* The top row: the room is framed below HUD_RESERVE_PX (restaurant-map.ts),
               its back wall row is the band this row may use, and the station
               prompts over the top counters are drawn into that wall — so the row
               is one line high, never a column. */
            .centre {
                position: absolute;
                top: 12px;
                left: 50%;
                transform: translateX(-50%);
                display: flex;
                flex-direction: row;
                align-items: flex-start;
                gap: 12px;
            }
            .meta {
                display: flex;
                flex-direction: column;
                align-items: flex-end;
                gap: 4px;
            }
            .notices {
                position: absolute;
                left: 50%;
                bottom: 96px;
                transform: translateX(-50%);
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 6px;
            }
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
            }
            .cafe-name {
                margin: 0;
                padding: 0 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                letter-spacing: 1px;
                color: var(--pmd-gold, #f8d030);
                white-space: nowrap;
            }
            .clock {
                min-width: 150px;
                padding: 2px 16px;
                text-align: center;
                font-size: calc(30px * var(--ui-font-scale, 1));
                line-height: 1.1;
            }
            /* Urgent is a heavier, doubled frame as well as gold: colour is
               never the only signal (doc 45 section 6.3). */
            .clock.urgent {
                color: var(--pmd-gold, #f8d030);
                border: 4px double var(--pmd-gold, #f8d030);
            }
            .banner {
                padding: 2px 12px;
                font-size: calc(20px * var(--ui-font-scale, 1));
                color: var(--pmd-gold, #f8d030);
            }
            .banner.watching {
                color: #fff;
                max-width: 520px;
                text-align: center;
            }
            .run {
                position: relative;
                display: flex;
                gap: 12px;
                padding: 2px 12px;
                font-size: calc(14px * var(--ui-font-scale, 1));
                white-space: nowrap;
            }
            .run.danger .lost {
                color: #ff9a8a;
                text-decoration: underline;
            }

            .score {
                position: absolute;
                top: 16px;
                right: 16px;
                margin: 0;
                padding: 6px 14px;
                display: grid;
                gap: 2px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }
            .score div {
                display: flex;
                justify-content: space-between;
                gap: 18px;
            }
            .score dt {
                color: #dfe4f2;
            }
            .score dd {
                margin: 0;
                color: var(--pmd-gold, #f8d030);
            }

            .countdown {
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                font-size: calc(120px * var(--ui-font-scale, 1));
                color: var(--pmd-gold, #f8d030);
            }

            .chips {
                position: absolute;
                left: 50%;
                bottom: 16px;
                transform: translateX(-50%);
                display: flex;
                gap: 8px;
            }
            .chefs,
            .upgrades {
                margin: 0;
                padding: 0;
                list-style: none;
                display: flex;
                gap: 8px;
            }
            .upgrade {
                color: var(--pmd-gold, #f8d030);
            }
            .chip {
                display: flex;
                gap: 8px;
                align-items: baseline;
                padding: 4px 12px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }
            .chip.self {
                border-color: var(--pmd-gold, #f8d030);
            }
            .chip.parked {
                opacity: 0.7;
            }
            .tag {
                font-size: calc(13px * var(--ui-font-scale, 1));
                border: 1px solid currentColor;
                border-radius: 3px;
                padding: 0 4px;
            }
            .held {
                color: #dfe4f2;
            }
            /* The party's link, bottom-right, out of the chefs' row. */
            .sync {
                position: absolute;
                right: 16px;
                bottom: 16px;
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                color: #dfe4f2;
            }
            .sync.trouble {
                color: var(--pmd-gold, #f8d030);
            }
        `,
    ],
})
export class RestaurantHudComponent {
    private readonly store = inject(RestaurantHudStore);
    private readonly trans = inject(TranslationService);
    private readonly records = inject(RestaurantRecordsService);

    /** A face and a word per patience stage — colour is never the only signal (§6.3, the audit's table). */
    protected readonly patience = PATIENCE_SIGNALS;
    /** One stroked 16 px glyph per station on a ticket's chain (R23) — the kitchen has no DOM art of its own. */
    protected readonly stageIcons = STAGE_ICONS;
    protected readonly feed = this.store.feed;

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

    /** The café's name (R18): one signal, the records service's. */
    protected cafeName(): string {
        return this.records.cafeName() ?? this.t({ key: CAFE_NAME_DEFAULT_KEY });
    }

    protected t(text: HudText): string {
        const value = this.trans.instant(text.key, text.params);
        return typeof value === 'string' ? value : text.key;
    }
}
