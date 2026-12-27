import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { CafeSettings } from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { RestaurantRecordsService } from '../../../services/restaurant-records.service';
import { ZosmaCafeMealService } from '../../../services/zosma-cafe-meal.service';
import { ZosmaCafePromptsService } from '../../../services/zosma-cafe-prompts.service';
import { ZosmaCafeService } from '../../../services/zosma-cafe.service';
import { ZosmaCafeKitchenService } from '../../../services/zosma-cafe-kitchen.service';
import { zosmaCafeTheme } from '../../../config/zosma-cafe.config';
import { unlockedDishes } from '../../../lib/economy/restaurant-records';
import { cafeCanOrder, cafeCanWithdraw, isOpenOrder } from '../../../lib/kitchen/zosma-cafe';
import {
    cafeChefLine,
    cafeCountdownSpoken,
    cafeIsServing,
    cafeOpenLine,
    cafeSecondsLeft,
    cafeSignName,
    cafeStatusLine,
    cafeWaitLine,
    ownedZosmaThemes,
    type CafeLine,
} from '../../../lib/kitchen/zosma-cafe-view';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { ZosmaCafeChefPanelComponent, type ChefPanelCrewEvent } from './zosma-cafe-chef-panel.component';
import { ZosmaCafeOrderBoardComponent } from './zosma-cafe-order-board.component';
import { ZosmaCafeOrdersComponent, type CafeMarkEvent } from './zosma-cafe-orders.component';

export interface ZosmaCafeDialogData {
    /**
     * This player may cook at all (doc 75 §2.3): the café's Charter row is
     * remembered and Spinda's tutorial is done. Without it there is no
     * Volunteer and no Ask to cook; ordering needs neither.
     */
    eligible: boolean;
}

/** How often the countdowns on the counter re-read the clock. */
const TICK_MS = 500;

/**
 * The Zosma café's counter (#4189, doc 75 §6.2): one walk-up for everyone in
 * the café room, its body following who the player is to the café.
 *
 * - **The sign**, for all: the café's name (the dialog's title), who runs
 *   it ("Run by Bea", "Bea is reconnecting", "No head chef"), Open or Closed
 *   in words, and the theme's look.
 * - **The hand-over**, for all: the claim window's countdown, who it is
 *   offered to, last orders and the tenure, the visible waitlist ("You're
 *   #3 of 5 in line") with every name in order.
 * - **A visitor**: Volunteer as head chef (or Withdraw), Accept or Decline
 *   when offered (the same as the unasked prompt), Ask to cook, and the
 *   order board while the café is serving.
 * - **A cook**: the order book with its marks, and Leave the crew.
 * - **The head chef**: the panel (`ZosmaCafeChefPanelComponent`) and the
 *   order book.
 * - **Report café name**, for anyone but the head chef, after a confirm.
 *
 * Accessibility: every action is a native `libGameBtn` button (Tab, the
 * pad's walk, a tap, Enter or Space), lists are listboxes, and nothing is
 * said by colour or time alone. One polite live region speaks what changed:
 * the result of a press, and a countdown at its marks (each minute, then
 * 30, 10 and 5 seconds, `cafeCountdownSpoken`), never every second. The
 * offer itself is the prompts service's assertive alert.
 */
@Component({
    selector: 'app-zosma-cafe-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        PmdDialogFrameComponent,
        ZosmaCafeChefPanelComponent,
        ZosmaCafeOrderBoardComponent,
        ZosmaCafeOrdersComponent,
    ],
    template: `
        <app-pmd-dialog-frame [title]="signName()" [label]="t('story.zosma.cafe.title', { name: signName() })">
            @if (cafe(); as c) {
                <section class="sign" [attr.aria-label]="t('story.zosma.cafe.sign.heading')">
                    <p class="line">{{ line(chefLine()) }}</p>
                    <p class="line">
                        <span aria-hidden="true">{{ serving() ? '●' : '○' }}</span>
                        {{ line(openLine()) }}
                    </p>
                    <p class="line look">{{ themeLook() }}</p>
                </section>

                @if (statusLine(); as status) {
                    <p class="status">{{ line(status) }}</p>
                }
                @if (waitLine(); as wait) {
                    <p class="line">{{ line(wait) }}</p>
                }
                @if (c.waitlist.length > 0) {
                    <h3 class="heading" [id]="waitHeadingId">{{ t('story.zosma.cafe.wait.heading') }}</h3>
                    <ol class="waitlist" [attr.aria-labelledby]="waitHeadingId">
                        @for (peer of c.waitlist; track peer) {
                            <li>{{ peer === self() ? t('story.zosma.cafe.wait.youRow', { name: alias(peer) }) : alias(peer) }}</li>
                        }
                    </ol>
                }

                @if (role() !== 'headChef') {
                    <div class="actions">
                        @if (offered()) {
                            <button type="button" libGameBtn (click)="accept()">{{ t('story.zosma.cafe.offer.accept') }}</button>
                            <button type="button" libGameBtn variant="secondary" (click)="decline()">
                                {{ t('story.zosma.cafe.offer.decline') }}
                            </button>
                        } @else if (canWithdraw()) {
                            <button type="button" libGameBtn variant="secondary" (click)="withdraw()">
                                {{ t('story.zosma.cafe.volunteer.withdraw') }}
                            </button>
                        } @else if (data.eligible && cafeSvc.canVolunteer()) {
                            <button type="button" libGameBtn (click)="volunteer()">
                                {{ t('story.zosma.cafe.volunteer.button') }}
                            </button>
                        }
                        @if (role() === 'cook') {
                            <button type="button" libGameBtn variant="secondary" (click)="leaveCrew()">
                                {{ t('story.zosma.cafe.crew.leave') }}
                            </button>
                        } @else if (data.eligible && cafeSvc.canRequestCrew()) {
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                [attr.aria-disabled]="asked() || null"
                                (click)="askToCook()">
                                {{ t(asked() ? 'story.zosma.cafe.crew.asked' : 'story.zosma.cafe.crew.ask') }}
                            </button>
                        }
                    </div>
                    @if (!data.eligible) {
                        <p class="note">{{ t('story.zosma.cafe.volunteer.ineligible') }}</p>
                    }
                }

                @if (role() !== 'visitor') {
                    <div class="actions">
                        @if (kitchen.canJoinCrew()) {
                            <button type="button" libGameBtn (click)="joinKitchen()">
                                {{ t('story.zosma.cafe.kitchen.join') }}
                            </button>
                        } @else if (kitchen.inCrewKitchen()) {
                            <p class="note">{{ t('story.zosma.cafe.kitchen.inside') }}</p>
                        }
                    </div>
                }

                @switch (role()) {
                    @case ('headChef') {
                        <app-zosma-cafe-chef-panel
                            [settings]="c.settings"
                            [unlocked]="unlocked()"
                            [ownedThemes]="ownedThemes()"
                            [presetName]="presetName()"
                            [crew]="c.crew"
                            [requests]="c.requests ?? []"
                            [self]="self() ?? ''"
                            [aliasOf]="aliasFn"
                            (apply)="applySettings($event)"
                            (rename)="rename($event)"
                            (crewChange)="crewChange($event)" />
                        <app-zosma-cafe-orders [orders]="c.orders" [aliasOf]="aliasFn" (markOrder)="mark($event)" />
                    }
                    @case ('cook') {
                        <app-zosma-cafe-orders [orders]="c.orders" [aliasOf]="aliasFn" (markOrder)="mark($event)" />
                    }
                    @default {
                        @if (!serving()) {
                            <p class="note">{{ t('story.zosma.cafe.board.closed') }}</p>
                        }
                        <!-- An order already on the book outlives the café closing: it stays in view, with its Cancel. -->
                        @if (serving() || hasOpenOrder()) {
                            <app-zosma-cafe-order-board
                                [menu]="cafeSvc.menu()"
                                [myOrder]="cafeSvc.myOrder()"
                                [canOrderDish]="canOrderFn"
                                [money]="meals.money()"
                                [lastMeal]="meals.lastMeal()"
                                (order)="order($event)"
                                (cancelOrder)="cancel($event)" />
                        }
                    }
                }
            } @else {
                <p class="note">{{ t('story.zosma.cafe.gone') }}</p>
            }
            <p class="sr-only announce" aria-live="polite" aria-atomic="true">{{ spoken() }}</p>
            @if (canReport()) {
                <div class="foot" pmdDialogFooter>
                    <button type="button" libGameBtn variant="secondary" class="report" (click)="report()">
                        {{ t('story.zosma.cafe.report.button') }}
                    </button>
                </div>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): type in rem (the player's own font size) over the phone's text floor, explicit line-heights. */
            app-pmd-dialog-frame {
                width: 460px;
            }
            .sign {
                margin-bottom: 6px;
            }
            .line,
            .status,
            .note {
                margin: 0 0 4px;
                font-size: max(var(--ui-text-floor, 0px), 0.75rem);
                line-height: 1.5;
            }
            .look {
                opacity: 0.85;
            }
            .status {
                color: var(--pmd-warn);
            }
            .heading {
                margin: 8px 0 2px;
                font-size: max(var(--ui-text-floor, 0px), 0.75rem);
                line-height: 1.4;
                color: var(--pmd-gold);
            }
            .waitlist {
                margin: 0 0 6px;
                padding-left: 1.6em;
                font-size: max(var(--ui-text-floor, 0px), 0.75rem);
                line-height: 1.5;
            }
            .actions,
            .foot {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                margin: 6px 0;
            }
            .foot {
                justify-content: flex-end;
                margin: 0;
            }
            [aria-disabled='true'] {
                opacity: 0.5;
                cursor: default;
            }
        `,
    ],
})
export class ZosmaCafeDialogComponent {
    protected readonly data = inject<ZosmaCafeDialogData>(DIALOG_DATA);
    protected readonly cafeSvc = inject(ZosmaCafeService);
    /** The crew's room and the shift that cooks the orders (doc 75 §3.2). */
    protected readonly kitchen = inject(ZosmaCafeKitchenService);
    private readonly prompts = inject(ZosmaCafePromptsService);
    /** The visitor's Poké against the price, and what their last served meal came to (doc 75 §2.6). */
    protected readonly meals = inject(ZosmaCafeMealService);
    private readonly records = inject(RestaurantRecordsService);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);
    private readonly crashReports = inject(CrashReportService);

    protected readonly cafe = this.cafeSvc.cafe;
    protected readonly self = this.cafeSvc.self;
    protected readonly role = this.cafeSvc.role;

    private readonly now = signal(this.prompts.now());
    /** What the live region says now (see the class doc). */
    protected readonly spoken = signal('');
    /** Ask to cook was pressed: the relay tells only the head chef who asked, so this client remembers. */
    protected readonly asked = signal(false);

    protected readonly waitHeadingId = 'zosma-cafe-waitlist';
    protected readonly aliasFn = (peer: string): string => this.prompts.aliasOf(peer);
    protected readonly canOrderFn = (dish: string): boolean => {
        const cafe = this.cafe();
        const self = this.self();
        return cafe !== null && self !== null && cafeCanOrder(cafe, self, dish);
    };

    protected readonly signName = computed(() => {
        const cafe = this.cafe();
        if (!cafe) return this.t(zosmaCafeTheme(undefined).nameKey);
        const sign = cafeSignName(cafe);
        return 'name' in sign ? sign.name : this.t(sign.defaultKey);
    });
    protected readonly chefLine = computed(() => {
        const cafe = this.cafe();
        return cafe ? cafeChefLine(cafe, peer => this.prompts.aliasOf(peer)) : null;
    });
    protected readonly openLine = computed(() => {
        const cafe = this.cafe();
        return cafe ? cafeOpenLine(cafe) : null;
    });
    protected readonly serving = computed(() => {
        const cafe = this.cafe();
        return cafe !== null && cafeIsServing(cafe);
    });
    protected readonly hasOpenOrder = computed(() => {
        const order = this.cafeSvc.myOrder();
        return order !== null && isOpenOrder(order);
    });
    protected readonly themeLook = computed(() => this.t(zosmaCafeTheme(this.cafe()?.settings.theme).lookKey));
    protected readonly statusLine = computed(() => {
        const cafe = this.cafe();
        const self = this.self();
        return cafe && self !== null ? cafeStatusLine(cafe, self, this.now(), peer => this.prompts.aliasOf(peer)) : null;
    });
    protected readonly waitLine = computed(() => {
        const cafe = this.cafe();
        const self = this.self();
        return cafe && self !== null ? cafeWaitLine(cafe, self) : null;
    });
    protected readonly offered = computed(() => this.cafeSvc.offerUntil() !== null);
    protected readonly canWithdraw = computed(() => {
        const cafe = this.cafe();
        const self = this.self();
        return cafe !== null && self !== null && cafeCanWithdraw(cafe, self);
    });
    protected readonly canReport = computed(() => {
        const role = this.role();
        return role !== null && role !== 'headChef' && this.cafe()?.chef != null;
    });
    protected readonly unlocked = computed(() => unlockedDishes(this.records.record()));
    protected readonly ownedThemes = computed(() => ownedZosmaThemes(this.records.record()));
    protected readonly presetName = computed(() => this.records.record().cafeName ?? null);

    /** The countdown on screen now, in seconds, for the live region's marks. */
    private readonly countdown = computed(() => {
        const cafe = this.cafe();
        if (!cafe) return null;
        const now = this.now();
        if (cafe.status === 'claiming') return cafeSecondsLeft(cafe.claimUntil, now);
        if (cafe.status === 'offering') return cafeSecondsLeft(cafe.offer?.until, now);
        const chef = cafe.chef;
        if (cafe.status === 'held' && chef?.lastOrdersAt !== undefined && now >= chef.lastOrdersAt) {
            return cafeSecondsLeft(chef.tenureEndsAt, now);
        }
        return null;
    });

    constructor() {
        const timer = setInterval(() => this.now.set(this.prompts.now()), TICK_MS);
        inject(DestroyRef).onDestroy(() => clearInterval(timer));
        this.records.load().catch(this.crashReports.reportRejection('ZosmaCafeDialog.records'));
        this.meals.refreshMoney().catch(this.crashReports.reportRejection('ZosmaCafeDialog.money'));

        let lastCountdown: number | null = null;
        effect(() => {
            const seconds = this.countdown();
            untracked(() => {
                // Spoken only once it is running: the first read is on screen already.
                if (seconds !== null && lastCountdown !== null && cafeCountdownSpoken(lastCountdown, seconds)) {
                    const status = this.statusLine();
                    if (status) this.say(this.line(status));
                }
                lastCountdown = seconds;
            });
        });
        // A request answered (accepted onto the crew, or the café changing hands) forgets the ask.
        effect(() => {
            const role = this.role();
            const chef = this.cafe()?.chef?.peer ?? null;
            untracked(() => {
                if (role !== 'visitor' || chef === null) this.asked.set(false);
            });
        });
    }

    protected line(line: CafeLine | null): string {
        return line ? this.t(line.key, line.params) : '';
    }

    protected alias(peer: string): string {
        return this.prompts.aliasOf(peer);
    }

    protected volunteer(): void {
        this.result(this.cafeSvc.volunteer(), 'story.zosma.cafe.said.volunteered');
    }

    protected withdraw(): void {
        this.result(this.cafeSvc.withdraw(), 'story.zosma.cafe.said.withdrew');
    }

    protected accept(): void {
        this.result(this.cafeSvc.acceptOffer(), 'story.zosma.cafe.said.accepted');
    }

    protected decline(): void {
        this.result(this.cafeSvc.declineOffer(), 'story.zosma.cafe.said.declined');
    }

    protected askToCook(): void {
        if (this.asked()) return;
        const sent = this.cafeSvc.requestCrew();
        if (sent) this.asked.set(true);
        this.result(sent, 'story.zosma.cafe.said.asked');
    }

    protected leaveCrew(): void {
        this.result(this.cafeSvc.leaveCrew(), 'story.zosma.cafe.said.leftCrew');
    }

    /** Go to the crew's kitchen: its P2P room, after "You'll leave your party" (doc 75 §3.2). */
    protected joinKitchen(): void {
        this.kitchen
            .joinCrew()
            .then(joined => {
                if (joined) this.say(this.t('story.zosma.cafe.said.kitchenJoined'));
            })
            .catch(this.crashReports.reportRejection('ZosmaCafeDialog.joinKitchen'));
    }

    protected order(dish: string): void {
        this.result(this.cafeSvc.order(dish), 'story.zosma.cafe.said.ordered');
    }

    protected cancel(orderId: string): void {
        this.result(this.cafeSvc.cancelOrder(orderId), 'story.zosma.cafe.said.canceled');
    }

    protected mark(event: CafeMarkEvent): void {
        this.result(this.cafeSvc.markOrder(event.order, event.st), 'story.zosma.cafe.said.marked');
    }

    protected crewChange(event: ChefPanelCrewEvent): void {
        const sent = event.action === 'accept' ? this.cafeSvc.acceptCrew(event.peer) : this.cafeSvc.removeCrew(event.peer);
        this.result(sent, event.action === 'accept' ? 'story.zosma.cafe.said.crewAccepted' : 'story.zosma.cafe.said.crewRemoved', {
            name: this.alias(event.peer),
        });
    }

    /** Put settings up, and keep their menu and theme as this player's preset (doc 75 §2.4). */
    protected applySettings(settings: CafeSettings): void {
        const sent = this.cafeSvc.setSettings(settings);
        this.result(sent, 'story.zosma.cafe.said.settings');
        if (!sent) return;
        this.records
            .saveZosmaPreset({ menu: settings.menu, theme: settings.theme })
            .catch(this.crashReports.reportRejection('ZosmaCafeDialog.saveZosmaPreset'));
    }

    /** Hang a new name: saved as the player's one café name, and put up (`''` is the theme's default). */
    protected rename(raw: string): void {
        this.records
            .renameCafe(raw)
            .then(outcome => {
                const cafe = this.cafe();
                if (!outcome.ok || !cafe || !this.cafeSvc.isHeadChef()) return;
                const name = outcome.name ?? this.t(zosmaCafeTheme(cafe.settings.theme).nameKey);
                this.cafeSvc.setSettings({ ...cafe.settings, name });
            })
            .catch(this.crashReports.reportRejection('ZosmaCafeDialog.rename'));
    }

    protected async report(): Promise<void> {
        const yes = await this.dialogs.confirm({
            title: this.t('story.zosma.cafe.report.title'),
            body: this.t('story.zosma.cafe.report.body', { name: this.signName() }),
            confirmLabel: this.t('story.zosma.cafe.report.confirm'),
            cancelLabel: this.t('story.zosma.cafe.report.cancel'),
            defaultTo: 'cancel',
        });
        if (yes) this.result(this.cafeSvc.reportName(), 'story.zosma.cafe.said.reported');
    }

    /** Say what a press did, or that it could not be sent (offline, or the café moved on first). */
    private result(sent: boolean, key: string, params?: object): void {
        this.say(this.t(sent ? key : 'story.zosma.cafe.said.failed', params));
    }

    private say(text: string): void {
        // The same words twice in a row would not be re-read: clear first.
        this.spoken.set('');
        queueMicrotask(() => this.spoken.set(text));
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }
}
