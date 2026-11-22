import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { MARKET } from '../../../../../shared/config/balance.config';
import { VaultWithdrawalService } from '../../../services/vault-withdrawal.service';
import type { WithdrawalDelivery } from '../../../services/vault-withdrawal.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { TradePostStore } from './trade-post-store';
import { withdrawalLabel } from './trade-post-labels';
import { MarketCounterComponent, MarketCounterState } from './market-counter/market-counter.component';
import { StallCounterComponent, StallCounterState } from './stall-counter/stall-counter.component';
import { VaultCounterComponent } from './vault-counter/vault-counter.component';
import { ImportsCounterComponent, ImportsCounterState } from './imports-counter/imports-counter.component';
import { ParcelsCounterComponent, ParcelsCounterState } from './parcels-counter/parcels-counter.component';

type PostTab = 'market' | 'stall' | 'vault' | 'imports' | 'parcels';

/**
 * Pelipper's Trade Post (design doc 24 §5–§8).
 *
 * Five counters behind one tab strip: browse the Market, list goods and run
 * your stall under Sell, empty the Vault, deal with Kecleon Imports, and
 * send/receive Parcels. Every good
 * on every tab is a SERVER-side Vault good — the List and Compose pickers
 * read `market.vault()` and nothing else, so a bag stack or a roster member
 * is not merely disallowed here, it is unreachable. The only traffic in the
 * other direction is Withdraw, which hands the claimed withdrawal to
 * `VaultWithdrawalService.deliver` — into the save at most once per id, then
 * acked — and every visit starts by recovering any withdrawal an earlier one
 * claimed but never acked.
 *
 * Offline the Post still opens: the Market shows the last page the server
 * really served, marked as such, with Pelipper's "the courier is delayed"
 * line. Nothing is ever simulated.
 *
 * This is the shell: the frame, the tab strip, the guest and frozen notes,
 * the footer's live region, the poll and the entry-time recovery. Each
 * counter is its own component (`*-counter/`) that loads and acts for
 * itself, over the `TradePostStore` provided here; what a counter keeps
 * between visits to its tab is its `*CounterState`, provided here too, so a
 * tab switch never drops the page, the query or a half-filled form.
 */
@Component({
    selector: 'app-trade-post-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        MarketCounterComponent,
        StallCounterComponent,
        VaultCounterComponent,
        ImportsCounterComponent,
        ParcelsCounterComponent,
    ],
    providers: [
        TradePostStore,
        MarketCounterState,
        StallCounterState,
        ImportsCounterState,
        ParcelsCounterState,
    ],
    template: `
        <!-- Three of the five counters window their rows and nothing
             scrolls; the Market's sortable table and the Parcels desk keep
             the body scroll (doc 29 §7b — the same two-mode shape the dojo
             uses across its tab strip). Each counter says which it is. -->
        <app-pmd-dialog-frame
            [label]="t('story.market.title')"
            [scroll]="store.scroll()">
            <h2 class="title" pmdDialogHeader>{{ t('story.market.title') }}</h2>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs"
                [selected]="tab()"
                (selectedChange)="selectTab($event)"
                [ariaLabel]="t('story.market.title')" />

            <div
                class="tab-panel"
                role="tabpanel"
                [id]="strip.panelId(tab())"
                [attr.aria-labelledby]="strip.tabId(tab())">
                @if (!signedIn()) {
                <p class="empty">{{ t('story.market.guest.signin') }}</p>
                <p class="empty hint">{{ t('story.market.guest.hint') }}</p>
                }
                @if (frozen()) {
                <p class="note" role="note">{{ t('story.market.vault.frozen') }}</p>
                }

                @switch (tab()) {
                @case ('market') {
                <app-trade-post-market-counter />
                }
                @case ('stall') {
                <app-trade-post-stall-counter />
                }
                @case ('vault') {
                <app-trade-post-vault-counter />
                }
                @case ('imports') {
                <app-trade-post-imports-counter />
                }
                @case ('parcels') {
                <app-trade-post-parcels-counter />
                }
                }
            </div>

            <div class="footer" pmdDialogFooter>
                <!-- One live region for every counter: results are ANNOUNCED,
                     not only shown (doc 24 §8). -->
                <div role="status" aria-live="polite">
                    <p class="notice">{{ notice() }}</p>
                    @if (source() === 'local') {
                    <p class="delayed" role="note">{{
                        t(store.market.rateLimited() ? 'story.market.rateLimited' : 'story.square.post.delayed')
                    }}</p>
                    }
                </div>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 520px;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: block;
                margin-bottom: 8px;
            }

            /* A DEFINITE height, so switching counters never resizes the
               frame AND the windowed tabs have a box to measure that does not
               come from the rows in it (doc 29 §3.6 — a content-sized panel
               is circular and settles on one row). The two tabs that keep
               the body scroll get their scrolling from the frame, not from
               here: one scroll owner per dialog, always.

               70dvh rather than the 52 this used to cap at. Measured on the
               built app at 1440x900 (scripts/probe-list-keys.cjs): 52dvh is
               ~208 authored px, and the Stall counter puts TWO railed lists
               and a heading in it — about 40px of list each, which one row
               fits and a three-line "nothing listed yet" does not. The probe
               reported that as a rendered row with nothing visible, which is
               exactly the clip doc 29 §3.6 exists to prevent.

               Each counter's host is display: contents
               (trade-post-counter.scss), so its panes are this panel's flex
               children, as they were before the counters were split out. */
            .tab-panel {
                display: flex;
                flex-direction: column;
                height: calc(70dvh * var(--ui-dialog-zoom-inv, 0.3333));
                min-height: 0;
            }

            .hint {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .note {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.85;
                line-height: 1.4;
            }

            .empty {
                margin: 0 0 6px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                opacity: 0.8;
                line-height: 1.5;
            }

            .footer {
                display: flex;
                flex-direction: column;
                gap: 4px;
                margin-top: 8px;
            }

            .notice {
                margin: 0;
                min-height: calc(14px * var(--ui-font-scale, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .delayed {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-gold-bright, #ffd54f);
            }
        `,
    ],
})
export class TradePostDialogComponent {
    protected readonly store = inject(TradePostStore);
    private readonly withdrawals = inject(VaultWithdrawalService);

    /** Labels resolved once: the strip prints strings, not keys. */
    protected readonly tabs = [
        { key: 'market' as const, label: this.t('story.market.tabs.market') },
        { key: 'stall' as const, label: this.t('story.market.tabs.stall') },
        { key: 'vault' as const, label: this.t('story.market.tabs.vault') },
        { key: 'imports' as const, label: this.t('story.market.tabs.imports') },
        { key: 'parcels' as const, label: this.t('story.market.tabs.parcels') },
    ];

    protected readonly tab = signal<PostTab>('market');
    protected readonly notice = this.store.notice;
    protected readonly source = this.store.source;
    protected readonly signedIn = this.store.signedIn;
    protected readonly frozen = this.store.frozen;

    constructor() {
        void this.store.loadStallCap();
        // Recovery starts with the visit, but is narrated only once the first
        // load is in: that load clears the notice when it lands, and would
        // otherwise wipe the line saying what arrived. The first load is the
        // Market counter's, which starts it as it opens.
        const recovering = this.withdrawals.recover();
        void this.store.firstLoad.then(async () => this.narrateRecovery(await recovering));
        // Dialog-scoped polling (doc 24 §6): the Post is a live market, but it
        // only breathes while a player is standing at the counter — nothing
        // polls once this dialog closes.
        const timer = setInterval(() => {
            if (!this.store.loading) void this.store.reload(true);
        }, MARKET.pollIntervalMs);
        inject(DestroyRef).onDestroy(() => {
            clearInterval(timer);
            this.store.invalidate();
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.store.t(key, params);
    }

    /**
     * A new counter opens with the new tab and starts its own load; every
     * read still in flight for the old one is stale from this moment.
     */
    protected selectTab(tab: PostTab): void {
        if (tab === this.tab()) return;
        this.tab.set(tab);
        this.notice.set('');
        this.store.invalidate();
    }

    /**
     * Entry-time recovery (doc 24 §3.5): a withdrawal an earlier visit claimed
     * but never acked is finished now. Only goods that actually landed THIS
     * time are news — a row the save already held is re-acked silently.
     */
    private narrateRecovery(deliveries: readonly WithdrawalDelivery[]): void {
        const landed = deliveries.filter(({ outcome }) => outcome.applied);
        if (landed.length === 0) return;
        const goods = landed.map(({ withdrawal }) =>
            withdrawalLabel(this.store.labels, withdrawal.payload),
        );
        const line = this.store.withAckRefusal(
            this.t('story.market.withdraw.recovered', { goods: goods.join(' · ') }),
            landed,
        );
        this.notice.update(current => (current ? `${current} ${line}` : line));
    }
}
