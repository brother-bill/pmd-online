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
import { cafeSecondsLeft, zosmaPresetSettings } from '../lib/kitchen/zosma-cafe-view';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { RestaurantRecordsService } from './restaurant-records.service';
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

    private readonly open = new Map<
        ZosmaCafePromptKind,
        { ref: DialogRef<ZosmaCafePromptAnswer, ZosmaCafePromptDialogComponent>; until: number }
    >();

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
                if (lastNews !== undefined && news !== null && news !== lastNews && order) {
                    const dish = getDish(order.dish);
                    this.say(ORDER_NEWS_KEYS[order.st], { dish: dish ? this.t(dish.nameKey) : order.dish });
                }
                lastNews = this.cafe.cafe() === null ? undefined : news;
            });
        });
    }

    /** The relay's clock as this client best knows it. */
    now(): number {
        return this.clock.now().getTime();
    }

    /**
     * A world peer's name, never one a café payload carries: a party-mate's
     * team name, anyone else's pseudonym (`worldPeerName`).
     */
    aliasOf(peer: string): string {
        return this.party.worldPeerName(peer) ?? '…';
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
        this.announcer.announce(this.t(key, params), 'polite').catch(() => undefined);
    }

    private t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }
}
