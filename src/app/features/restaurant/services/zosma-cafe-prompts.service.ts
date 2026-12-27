import { Injectable, computed, effect, inject, untracked } from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslationService } from '@singularity/ngx-utils';
import {
    ZosmaCafePromptDialogComponent,
    type ZosmaCafePromptAnswer,
    type ZosmaCafePromptData,
    type ZosmaCafePromptKind,
} from '../ui/dialog/zosma-cafe/zosma-cafe-prompt-dialog.component';
import { zosmaCafeTheme } from '../config/zosma-cafe.config';
import { getDish } from '../../../shared/config/cafe/recipes.config';
import { cafeCanceledOrder, cafeCrewNews, type CafeCrewNews, type CafeState } from '../lib/kitchen/zosma-cafe';
import { cafeSecondsLeft, zosmaPresetSettings } from '../lib/kitchen/zosma-cafe-view';
import { CAFE_MEAL_OUTCOME_KEYS } from '../ui/dialog/zosma-cafe/zosma-cafe-order-board.component';
import { BALANCE } from '../../../shared/config/balance.config';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { RestaurantRecordsService } from './restaurant-records.service';
import { RestaurantSessionService } from './restaurant-session.service';
import { ZosmaCafeMealService } from './zosma-cafe-meal.service';
import { ZosmaCafeService } from './zosma-cafe.service';

/** What the visitor hears as their order moves on, by state. Literal keys, so `validate:story-keys` sees each. */
const ORDER_NEWS_KEYS = {
    placed: 'story.zosma.cafe.news.placed',
    cooking: 'story.zosma.cafe.news.cooking',
    ready: 'story.zosma.cafe.news.ready',
    served: 'story.zosma.cafe.news.served',
} as const;

/**
 * The Zosma café's unasked moments (#4189, doc 75 §2.2, §6.2): what reaches
 * the player wherever they stand in the café room, not only at its counter.
 *
 * - **The offer.** When the relay offers this player the café, a prompt
 *   opens with its 15 s countdown (`ZosmaCafePromptDialogComponent`,
 *   assertive), and closes the moment the offer is gone (taken, passed on,
 *   timed out). Escape or the X declines, so the next in line is not kept
 *   waiting.
 * - **"Still cooking?"** When the relay prompts an idle head chef, the same
 *   dialog asks (polite); "Still cooking" answers `active` at once.
 * - **The preset.** On becoming head chef, this player's saved name, menu
 *   and theme (`RestaurantRecordsService`, doc 75 §2.4) go up as the café's
 *   settings, so nobody inherits the last chef's name.
 * - **News**, through the polite live announcer: the claim window opening,
 *   a new head chef, and the visitor's own order moving on.
 * - **What a player has to act on, or paid for, is on screen too**, as the
 *   screen notice (`ScreenNoticeService`, which reads itself out): the
 *   visitor's dish is ready, what it came to once it was served, and an
 *   order the café dropped (off the menu, or no head chef for a minute); to the
 *   crew, a new order (not while their kitchen cooks: the guest walks in
 *   there), somebody asking to cook, and being taken on. With a dialog open
 *   the line is only spoken, since the counter shows the same thing.
 *
 * Built by `RestaurantScene` (the café room is the only place the state
 * exists); every watch reads `ZosmaCafeService`, which is `null` outside a
 * world, outside the room, and with `BALANCE.worldCafe` off, so none of
 * this does anything there.
 */
@Injectable({ providedIn: 'root' })
export class ZosmaCafePromptsService {
    private readonly cafe = inject(ZosmaCafeService);
    private readonly party = inject(PartySessionService);
    private readonly dialogs = inject(DialogService);
    private readonly records = inject(RestaurantRecordsService);
    private readonly clock = inject(ServerClock);
    private readonly trans = inject(TranslationService);
    private readonly announcer = inject(LiveAnnouncer);
    private readonly crashReports = inject(CrashReportService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly meals = inject(ZosmaCafeMealService);
    private readonly kitchen = inject(RestaurantSessionService);

    private readonly open = new Map<
        ZosmaCafePromptKind,
        { ref: DialogRef<ZosmaCafePromptAnswer, ZosmaCafePromptDialogComponent>; until: number }
    >();

    /** What the roster last called each player the café names (`noteNames`). */
    private readonly names = new Map<string, string>();

    private readonly status = computed(() => this.cafe.cafe()?.status ?? null);
    private readonly chefPeer = computed(() => this.cafe.cafe()?.chef?.peer ?? null);
    private readonly myOrderNews = computed(() => {
        const order = this.cafe.myOrder();
        return order ? `${order.id}:${order.st}` : null;
    });

    constructor() {
        effect(() => this.follow('offer', this.cafe.offerUntil()));
        effect(() => this.follow('idle', this.cafe.idlePromptUntil()));

        let wasHeadChef = false;
        effect(() => {
            const headChef = this.cafe.isHeadChef();
            if (headChef && !wasHeadChef) untracked(() => this.applyPreset());
            wasHeadChef = headChef;
        });

        let lastStatus: string | null = null;
        effect(() => {
            const status = this.status();
            untracked(() => {
                if (status === 'claiming' && lastStatus !== null && lastStatus !== 'claiming') {
                    const s = cafeSecondsLeft(this.cafe.cafe()?.claimUntil, this.now()) ?? 0;
                    this.say('story.zosma.cafe.news.claiming', { s });
                }
                lastStatus = status;
            });
        });

        let lastChef: string | null | undefined;
        effect(() => {
            const chef = this.chefPeer();
            untracked(() => {
                // Not on walking in (`undefined`): a snapshot is history, not news.
                if (lastChef !== undefined && chef !== null && chef !== lastChef) {
                    const self = chef === this.cafe.self();
                    this.say(self ? 'story.zosma.cafe.news.youRun' : 'story.zosma.cafe.news.newChef', {
                        name: this.aliasOf(chef),
                    });
                }
                lastChef = this.cafe.cafe() === null ? undefined : chef;
            });
        });

        let lastNews: string | null | undefined;
        effect(() => {
            const news = this.myOrderNews();
            untracked(() => {
                const order = this.cafe.myOrder();
                // Served is said with what it came to, once the meal is settled (below).
                if (lastNews !== undefined && news !== null && news !== lastNews && order && order.st !== 'served') {
                    const line = this.t(ORDER_NEWS_KEYS[order.st], { dish: this.dishName(order.dish) });
                    if (order.st === 'ready') this.tell(line);
                    else this.announce(line);
                }
                lastNews = this.cafe.cafe() === null ? undefined : news;
            });
        });

        // The last meal as this service was built is history, not news.
        let lastMeal = untracked(() => this.meals.lastMeal());
        effect(() => {
            const meal = this.meals.lastMeal();
            untracked(() => {
                if (meal === null || meal === lastMeal) return;
                lastMeal = meal;
                const served = this.t('story.zosma.cafe.news.served', { dish: this.dishName(meal.dish) });
                this.tell(`${served} ${this.t(CAFE_MEAL_OUTCOME_KEYS[meal.outcome], { price: BALANCE.cafeMeal.price })}`);
            });
        });

        // Before the news below, which names people; and again as the roster does.
        effect(() => {
            const cafe = this.cafe.cafe();
            if (cafe === null) this.names.clear();
            else this.noteNames(cafe);
        });

        let lastCafe: CafeState | null = null;
        effect(() => {
            const next = this.cafe.cafe();
            const self = this.cafe.self();
            untracked(() => {
                const prev = lastCafe;
                lastCafe = next;
                if (prev === null || next === null || self === null) return;
                for (const item of cafeCrewNews(prev, next, self)) this.tellCrew(item, self);
                // Their own press already said so at the counter.
                const canceled = cafeCanceledOrder(prev, next, self);
                if (canceled !== null && canceled !== this.cafe.canceledByUs()) this.tell(this.t('story.zosma.cafe.said.canceled'));
            });
        });
    }

    private tellCrew(news: CafeCrewNews, self: string): void {
        if (news.kind === 'request') {
            this.tell(this.t('story.zosma.cafe.chef.asks', { name: this.aliasOf(news.peer) }));
        } else if (news.kind === 'takenOn') {
            this.tell(this.t('story.zosma.cafe.said.crewAccepted', { name: this.aliasOf(self) }));
        } else if (!this.kitchen.active) {
            this.tell(
                this.t('story.zosma.cafe.orders.line', {
                    dish: this.dishName(news.order.dish),
                    name: this.aliasOf(news.order.from),
                    state: this.t('story.zosma.cafe.order.state.placed'),
                }),
            );
        }
    }

    /** The relay's clock as this client best knows it. */
    now(): number {
        return this.clock.now().getTime();
    }

    /**
     * A world peer's name, never one a café payload carries: a party-mate's
     * team name, anyone else's pseudonym (`worldPeerName`). A player whose
     * socket closed is off the roster at once, while the café keeps their
     * place for a grace: they go by the name the roster last had for them.
     */
    aliasOf(peer: string): string {
        return this.party.worldPeerName(peer) ?? this.names.get(peer) ?? '…';
    }

    /** Remember who the café names, while the roster still has them. */
    private noteNames(cafe: CafeState): void {
        const named = new Set([...cafe.crew, ...cafe.waitlist, ...cafe.orders.map(order => order.from)]);
        if (cafe.chef) named.add(cafe.chef.peer);
        for (const peer of [...this.names.keys()]) if (!named.has(peer)) this.names.delete(peer);
        for (const peer of named) {
            const name = this.party.worldPeerName(peer);
            if (name !== null) this.names.set(peer, name);
        }
    }

    /** Open, keep or close the `kind` prompt to match the relay's deadline for it. */
    private follow(kind: ZosmaCafePromptKind, until: number | null): void {
        untracked(() => {
            const current = this.open.get(kind);
            if (current && current.until === until) return;
            if (current) {
                this.open.delete(kind);
                current.ref.close();
            }
            if (until === null) return;
            const data: ZosmaCafePromptData = { kind, until, now: () => this.now() };
            const ref = this.dialogs.open<ZosmaCafePromptDialogComponent, ZosmaCafePromptData, ZosmaCafePromptAnswer>(
                ZosmaCafePromptDialogComponent,
                {
                    role: 'alertdialog',
                    data,
                    ariaDescribedBy: `zosma-cafe-${kind}-body zosma-cafe-${kind}-time`,
                },
                { prompt: true },
            );
            this.open.set(kind, { ref, until });
            ref.closed.subscribe(answer => {
                // Closed by `follow` itself: the deadline moved or went, nothing to answer.
                if (this.open.get(kind)?.ref !== ref) return;
                this.open.delete(kind);
                this.answered(kind, answer);
            });
        });
    }

    private answered(kind: ZosmaCafePromptKind, answer: ZosmaCafePromptAnswer | undefined): void {
        if (kind === 'idle') {
            if (answer === 'accept') this.cafe.stillCooking();
            return;
        }
        if (answer === 'accept') this.cafe.acceptOffer();
        else this.cafe.declineOffer();
    }

    /** Put this player's saved café up as the café's settings (doc 75 §2.4). */
    private applyPreset(): void {
        this.records
            .load()
            .then(record => {
                const cafe = this.cafe.cafe();
                if (!cafe || !this.cafe.isHeadChef()) return;
                const settings = zosmaPresetSettings(record, cafe.settings.open, theme =>
                    this.t(zosmaCafeTheme(theme).nameKey),
                );
                this.cafe.setSettings(settings);
            })
            .catch(this.crashReports.reportRejection('ZosmaCafePromptsService.applyPreset'));
    }

    private say(key: string, params?: object): void {
        this.announce(this.t(key, params));
    }

    private announce(line: string): void {
        this.announcer.announce(line, 'polite').catch(() => undefined);
    }

    /** Put `line` on screen, where it reads itself out; with a dialog up, only say it. */
    private tell(line: string): void {
        if (this.dialogs.hasOpenDialogs()) this.announce(line);
        else this.notices.show({ text: line, dismissLabel: this.t('story.zosma.party-world.dismiss') });
    }

    private dishName(id: string): string {
        const dish = getDish(id);
        return dish ? this.t(dish.nameKey) : id;
    }

    private t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }
}
