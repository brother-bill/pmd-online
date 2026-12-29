import { DIALOG_DATA } from '@angular/cdk/dialog';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { LibGameButtonDirective, LibGamePopoverComponent } from '@singularity/ngx-ui';
import { BALANCE, MARKET } from '../../../../../shared/config/balance.config';
import { VaultWithdrawalService } from '../../../services/vault-withdrawal.service';
import type { WithdrawalDelivery } from '../../../services/vault-withdrawal.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { SignInDialogComponent } from '../../../../../shared/components/dialog/sign-in-dialog/sign-in-dialog.component';
import { PmdTradeSummaryComponent } from '../../../../../shared/components/trade-summary/trade-summary.component';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { TradePostStore } from './trade-post-store';
import type { CounterScroll, PostTab } from './trade-post-store';
import { withdrawalLabel } from './trade-post-labels';
import { MarketCounterComponent, MarketCounterState } from './market-counter/market-counter.component';
import { StallCounterComponent, StallCounterState } from './stall-counter/stall-counter.component';
import { VaultCounterComponent } from './vault-counter/vault-counter.component';
import { ImportsCounterComponent, ImportsCounterState } from './imports-counter/imports-counter.component';
import { ParcelsCounterComponent, ParcelsCounterState } from './parcels-counter/parcels-counter.component';

export type { PostTab } from './trade-post-store';

/**
 * The counters in the order a trade goes: see what is for sale, put your
 * own goods up, take out what you hold, deal with the brothers, and send
 * goods to one team. Each is named by what it is, so the stall and the
 * brothers' buy-back are no longer two tabs both called "Sell".
 */
export const POST_TABS: readonly PostTab[] = ['market', 'stall', 'vault', 'imports', 'parcels'];

/** Each counter's tab label and the subtitle that says what it is for. */
const TAB_TEXT: Readonly<Record<PostTab, { readonly label: string; readonly subtitle: string }>> = {
    market: { label: 'story.market.tabs.market', subtitle: 'story.market.subtitle.market' },
    stall: { label: 'story.market.tabs.stall', subtitle: 'story.market.subtitle.stall' },
    vault: { label: 'story.market.tabs.vault', subtitle: 'story.market.subtitle.vault' },
    imports: { label: 'story.market.tabs.imports', subtitle: 'story.market.subtitle.imports' },
    parcels: { label: 'story.market.tabs.parcels', subtitle: 'story.market.subtitle.parcels' },
};

/**
 * The counters whose reads are public (`GET /pmd/market`, `GET /pmd/import`),
 * which a guest may browse. The other three read the player's own vault,
 * stall or parcels, so a guest gets the sign-in state there instead.
 */
export const GUEST_BROWSABLE_TABS: ReadonlySet<PostTab> = new Set<PostTab>(['market', 'imports']);

/**
 * What the Post is opened with: the counter it opens on (doc 87 §2.1). The
 * Pelipper Post Office has two birds behind one counter, and each opens the
 * Post on his own side: the postmaster on the Market, the sorter on the
 * Vault. The strip still shows all five, so nothing is behind the wrong
 * bird. No data (every other caller) opens on the Market.
 */
export interface TradePostDialogData {
    readonly tab?: PostTab;
}

/**
 * Where focus opens: on the open counter's tab, as at the Kecleon shop and
 * Kangaskhan Storage. The first control in this header is How the Post works,
 * an aside and not where a visit starts. For the opener's `autoFocus`.
 */
export const TRADE_POST_AUTO_FOCUS = '[role="tab"][aria-selected="true"]';

/** The counter a `TradePostDialogData` opens on: its own when it names one of the five, else the Market. */
export function openingPostTab(data: TradePostDialogData | null | undefined): PostTab {
    const tab = data?.tab;
    return tab && POST_TABS.includes(tab) ? tab : 'market';
}

let nextId = 0;

/**
 * Pelipper's Trade Post (design doc 24 §5–§8).
 *
 * Five counters behind one tab strip: browse the Market, list goods and run
 * your stall, empty the Vault, deal with Kecleon Imports, and send/receive
 * Parcels. Every good on every tab is a SERVER-side Vault good — the List
 * and Compose pickers read `market.vault()` and nothing else, so a bag stack
 * or a roster member is not merely disallowed here, it is unreachable. The
 * only traffic in the other direction is Withdraw, which hands the claimed
 * withdrawal to `VaultWithdrawalService.deliver` — into the save at most
 * once per id, then acked — and every visit starts by recovering any
 * withdrawal an earlier one claimed but never acked.
 *
 * Offline the Post still opens: the Market shows the last page the server
 * really served, marked as such, with Pelipper's "the courier is delayed"
 * line. Nothing is ever simulated.
 *
 * ## The shell (the Kecleon shop's chrome)
 *
 * This component is the frame and what is the same on every counter; each
 * counter is its own component (`*-counter/`) that loads and acts for
 * itself, over the `TradePostStore` provided here, and what a counter keeps
 * between visits to its tab is its `*CounterState`, provided here too, so a
 * tab switch never drops the page, the query or a half-filled form.
 *
 * - **Frame:** `size="full"`, as the Kecleon shop: a counter is a workspace.
 *   The scroll mode is the open counter's (`store.scroll`): all five are
 *   the shop's shelf of tiles since 2026-11-22 and window their rows, so
 *   nothing scrolls (doc 29 §7b). The sign-in state is plain body text and
 *   keeps the body scroll.
 * - **Header:** the title, "How the Post works", and the Post wallet as a
 *   `role="status"` line on every counter. The wallet is read once as the
 *   Post opens and after every write (`store.loadWallet` / `afterWrite`),
 *   and says in words that it is Post money, apart from carried Poké and
 *   the bank. A frozen account gets Pelipper's line here, once.
 * - **How the Post works:** ngx-ui's `lib-game-popover`, in flow at the top
 *   of the body (the header is a capped chrome region and would clip it).
 *   Focus moves in on open; Escape, the pad's B (a `claimInput` while focus
 *   is inside) or Got it close it, and focus goes back to its button.
 * - **Under the tabs:** the counter's subtitle (what this counter is for,
 *   which also describes the tab panel) and the step header,
 *   `app-pmd-trade-summary`, from `store.summary()`; nothing while a counter
 *   has not set one. The subtitle is read and not drawn (`.sr-only`, still
 *   the panel's description) on a short window (`UI_SHORT_WINDOW_QUERY`, so
 *   the Market's shelf keeps a second row of tiles at 1280x720), and on any
 *   landscape window while a step header is up, which takes its place
 *   under the tabs. On a landscape window the step header is also
 *   `compact`. Every 16:9 screen gives the pane the same ~331 authored px of
 *   height, so "landscape" is the short case, 1080p included: there the
 *   stall's pick shelf held one row of tiles, two stacks a page, under the
 *   subtitle and four 73.6 px cards (operator, 2026-11-23).
 *   `stall-counter/stall-shelf-room.spec.ts` holds the arithmetic. A portrait
 *   window (`PmdPointerMediaService.portraitDetail`) has the height and
 *   keeps both as they were.
 * - **Guests:** the Market and Imports stay browsable (their reads are
 *   public) with no write controls; the other three show one authored
 *   sign-in state with the Sign in button, in place of the counter.
 * - **Footer:** the one live region: results, and the offline or
 *   rate-limited line.
 */
@Component({
    selector: 'app-trade-post-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        LibGamePopoverComponent,
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        PmdTradeSummaryComponent,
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
        <app-pmd-dialog-frame
            [label]="t('story.market.title')"
            size="full"
            [scroll]="frameScroll()"
            [quietFooter]="footerQuiet()">
            <div class="head" pmdDialogHeader>
                <div class="head-row">
                    <h2 class="title">{{ t('story.market.title') }}</h2>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="how"
                        [attr.aria-expanded]="howOpen()"
                        [attr.aria-controls]="howOpen() ? howId : null"
                        (click)="toggleHow()">
                        {{ t('story.market.how.button') }}
                    </button>
                </div>
                <!-- The Post wallet, on every counter: what a Market buy
                     spends, and what a sale or a withdrawal changes. -->
                <p class="wallet" role="status">
                    @if (!signedIn()) {
                    {{ t('story.market.wallet.guest') }}
                    } @else if (postWallet() !== null) {
                    <span class="coin" aria-hidden="true">💰</span>
                    <span class="amount">{{ t('story.market.wallet.line', { amount: postWallet()! }) }}</span>
                    <span class="apart">{{ t('story.market.wallet.apart') }}</span>
                    } @else {
                    {{ t('story.market.wallet.unknown') }}
                    }
                </p>
                @if (frozen()) {
                <p class="frozen" role="note">{{ t('story.market.vault.frozen') }}</p>
                }
            </div>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs"
                [selected]="tab()"
                (selectedChange)="selectTab($event)"
                [ariaLabel]="t('story.market.title')" />

            @if (howOpen()) {
            <lib-game-popover
                class="how-card"
                [attr.id]="howId"
                [ariaLabelledby]="howTitleId"
                focusOnOpen
                (dismiss)="closeHow()"
                (focusin)="claimPad($event)"
                (focusout)="releasePad($event)">
                <h3 class="how-title" [id]="howTitleId">{{ t('story.market.how.title') }}</h3>
                <ul class="how-lines">
                    <li>{{ t('story.market.how.1') }}</li>
                    <li>{{ t('story.market.how.2') }}</li>
                    <li>{{ t('story.market.how.3') }}</li>
                </ul>
                <button type="button" libGameBtn variant="secondary" class="how-close" (click)="closeHow()">
                    {{ t('story.market.how.close') }}
                </button>
            </lib-game-popover>
            }

            <div
                class="tab-panel"
                role="tabpanel"
                [class.windowed]="frameScroll() === 'none'"
                [id]="strip.panelId(tab())"
                [attr.aria-labelledby]="strip.tabId(tab())"
                [attr.aria-describedby]="subtitleId">
                <!-- On a short window (720p, a phone on its side), and on a
                     landscape one while the step header is up, the line is
                     folded: still the panel's description, but the rows it
                     took go to the counter's shelf. -->
                <p class="subtitle" [class.sr-only]="foldSubtitle()" [id]="subtitleId">{{ t(subtitleKey()) }}</p>
                @if (store.summary(); as summary) {
                <app-pmd-trade-summary
                    class="summary"
                    [compact]="landscape()"
                    [give]="summary.give ?? []"
                    [get]="summary.get ?? []"
                    [with]="summary.with ?? null"
                    [status]="summary.status"
                    [step]="summary.step ?? null"
                    [emptyGive]="summary.emptyGive ?? null"
                    [emptyGet]="summary.emptyGet ?? null" />
                }

                @if (guestLocked()) {
                <section class="guest" [attr.aria-labelledby]="guestHeadingId">
                    <h3 class="guest-heading" [id]="guestHeadingId">{{ t('story.market.guest.heading') }}</h3>
                    <p class="guest-body">{{ t('story.market.guest.body') }}</p>
                    <p class="guest-body hint">{{ t('story.market.guest.hint') }}</p>
                    <button type="button" libGameBtn class="sign-in" (click)="signIn()">
                        {{ t('story.market.guest.action') }}
                    </button>
                </section>
                } @else {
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
                }
            </div>

            <div class="footer" pmdDialogFooter [class.quiet]="footerQuiet()">
                <!-- One live region for every counter: results are ANNOUNCED,
                     not only shown (doc 24 §8). Always in the DOM; with
                     nothing in it the footer takes no height (footerQuiet). -->
                <div role="status" aria-live="polite">
                    <p class="notice">{{ notice() }}</p>
                    @if (delayed()) {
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
            /* size="full" (the Kecleon shop's frame): the caps ARE the
               definite height a windowed counter measures, so the old fixed
               520px width and 70dvh panel are gone with it. */

            .head {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-1, 2px);
                margin-bottom: var(--ui-space-3, 6px);
            }

            /* Line one: the title and "How the Post works". Line two: the
               wallet. A 390px phone keeps that shape, so the header is two
               lines at most (the frozen line is a state, under them). */
            .head-row {
                display: flex;
                align-items: center;
                gap: var(--ui-space-3, 6px);
            }

            .title {
                margin: 0;
                flex: 1 1 auto;
                min-width: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .how {
                flex: 0 0 auto;
                white-space: nowrap;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .wallet {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                column-gap: var(--ui-space-2, 4px);
                margin: 0;
                color: var(--pmd-gold-bright);
                font-size: calc(12px * var(--ui-font-scale, 1));
                /* 💰 is not in Pokemon-MD, so this line is sized by the
                   fallback face: state the box (ui-scale.config.ts). */
                line-height: 1.2;
            }

            .apart {
                color: var(--pmd-info);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                white-space: nowrap;
            }

            .apart::before {
                content: '· ';
            }

            .frozen {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                color: var(--pmd-warn);
            }

            .tabs {
                display: block;
                margin-bottom: var(--ui-space-3, 6px);
            }

            .how-card {
                flex: 0 0 auto;
                margin: 0 0 var(--ui-space-3, 6px);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
                --lib-game-popover-max-width: 36em;
            }

            .how-title {
                margin: 0 0 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: var(--pmd-gold);
            }

            .how-lines {
                margin: 0 0 8px;
                padding-inline-start: 1.2em;
            }

            /* The panel takes the rest of the body. Windowed counters
               (scroll none) measure what it has left, so it may shrink to
               the frame; a body-scroll counter grows past it and the frame
               body scrolls. Each counter's host is display: contents
               (trade-post-counter.scss), so its panes are this panel's flex
               children. */
            .tab-panel {
                display: flex;
                flex-direction: column;
                flex: 1 0 auto;
                min-height: 0;
            }

            .tab-panel.windowed {
                flex: 1 1 0;
            }

            .subtitle {
                flex: 0 0 auto;
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                color: var(--pmd-info);
            }

            .summary {
                flex: 0 0 auto;
                margin-bottom: 8px;
            }

            /* The compact step header's host class (landscape): half the
               space under it too, for the shelf. */
            .summary.compact {
                margin-bottom: 4px;
            }

            .guest {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 6px;
                padding: 8px 0;
            }

            .guest-heading {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .guest-body {
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.5;
                opacity: 0.85;
            }

            .hint {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .footer {
                display: flex;
                flex-direction: column;
                gap: 4px;
                margin-top: 8px;
            }

            /* Nothing to say: no band and no line (the frame's quietFooter
               drops the band), so the shelves and their panes get its
               height. */
            .footer.quiet {
                margin-top: 0;
            }

            .notice {
                margin: 0;
                min-height: calc(14px * var(--ui-font-scale, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .footer.quiet .notice {
                min-height: 0;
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
    /**
     * Online only (the Post is api-time's market): in the community build `DialogService.open`
     * shows the "not available in this build" notice instead
     * (`OnlineOnlyDialog`).
     */
    static readonly onlineOnly = { titleKey: 'story.market.title' } as const;

    protected readonly store = inject(TradePostStore);
    private readonly withdrawals = inject(VaultWithdrawalService);
    private readonly dialogs = inject(DialogService);

    /** Labels resolved once: the strip prints strings, not keys. */
    protected readonly tabs = POST_TABS.map(key => ({ key, label: this.t(TAB_TEXT[key].label) }));

    private readonly data = inject<TradePostDialogData | null>(DIALOG_DATA, { optional: true });
    protected readonly tab = signal<PostTab>(openingPostTab(this.data));
    private readonly strip = viewChild<PmdTabStripComponent<PostTab>>('strip');
    protected readonly notice = this.store.notice;
    protected readonly source = this.store.source;
    protected readonly signedIn = this.store.signedIn;
    protected readonly frozen = this.store.frozen;
    protected readonly postWallet = this.store.postWallet;

    protected readonly subtitleKey = computed(() => TAB_TEXT[this.tab()].subtitle);
    private readonly media = inject(PmdPointerMediaService);
    /**
     * Not a tall, narrow window (`portraitDetail`): the pane's ~331 authored
     * px of height, where the step header is compact and stands in for the
     * subtitle.
     */
    protected readonly landscape = computed(() => !this.media.portraitDetail());
    /**
     * The subtitle is read, not drawn: on a short window
     * (`UI_SHORT_WINDOW_QUERY`), and on a landscape one while a step header
     * is up.
     */
    protected readonly foldSubtitle = computed(
        () => this.media.shortWindow() || (this.landscape() && this.store.summary() !== null),
    );

    /** A guest on a counter that reads the player's own goods: the sign-in state. */
    protected readonly guestLocked = computed(
        () => !this.signedIn() && !GUEST_BROWSABLE_TABS.has(this.tab()),
    );
    /** The open counter's scroll mode; the sign-in state is plain body text. */
    protected readonly frameScroll = computed<CounterScroll>(() =>
        this.guestLocked() ? 'body' : this.store.scroll(),
    );

    /** The line that says the Post's server is slow and the shelf is a saved copy. */
    protected readonly delayed = computed(() => this.source() === 'local' && !this.guestLocked());

    /**
     * The footer has nothing to say: no notice and no delayed line. Its band
     * then takes no height and the counter's shelf and pane get it (about
     * 95 CSS px at 1920x1080, where Your stall's price form scrolled beside
     * that empty band; operator, 2026-11-23). A notice brings the band back,
     * and the shelves under it re-window to the box that leaves
     * (`remeasureWhenLayoutSettles`).
     */
    protected readonly footerQuiet = computed(() => !this.notice() && !this.delayed());

    /** "How the Post works" is open. */
    protected readonly howOpen = signal(false);
    private readonly instance = nextId++;
    protected readonly howId = `pmd-post-how-${this.instance}`;
    protected readonly howTitleId = `pmd-post-how-title-${this.instance}`;
    protected readonly subtitleId = `pmd-post-subtitle-${this.instance}`;
    protected readonly guestHeadingId = `pmd-post-guest-${this.instance}`;
    /** The pad's claim while focus is in the card, so B closes the card, not the Post. */
    private releaseHowClaim: (() => void) | null = null;

    constructor() {
        // A counter's own "go to that counter" button switches as its tab does.
        this.store.handleCounterSwitch(tab => this.strip()?.select(tab));
        void this.store.loadStallCap();
        // The header's wallet: read once as the Post opens, and again if the
        // session only resolves (or the player signs in) while it is open.
        effect(() => {
            if (this.signedIn()) untracked(() => void this.store.loadWallet());
        });
        // Recovery starts with the visit, but is narrated only once the first
        // load is in: that load clears the notice when it lands, and would
        // otherwise wipe the line saying what arrived. The first load is the
        // opening counter's (the Market's, or the one `TradePostDialogData`
        // names), which starts it as it opens.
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
            this.dropHowClaim();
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
        // A step header belongs to the counter that set it.
        this.store.summary.set(null);
        this.store.invalidate();
    }

    protected toggleHow(): void {
        if (this.howOpen()) this.closeHow();
        else this.howOpen.set(true);
    }

    /** Escape (the popover's own), B, Got it, or the button again. */
    protected closeHow(): void {
        this.dropHowClaim();
        this.howOpen.set(false);
    }

    /**
     * Focus came into the card: the pad's B and d-pad answer to it while it
     * holds focus (the player card's pattern), so B closes the card and
     * leaves the Post open.
     */
    protected claimPad(event: FocusEvent): void {
        const card = event.currentTarget;
        if (this.releaseHowClaim || !(card instanceof HTMLElement)) return;
        this.releaseHowClaim = this.dialogs.claimInput({ element: card, cancel: () => this.closeHow() });
    }

    /** Focus left the card for somewhere outside it: the pad is the Post's again. */
    protected releasePad(event: FocusEvent): void {
        const next = event.relatedTarget;
        const card = event.currentTarget;
        if (next instanceof Node && card instanceof Node && card.contains(next)) return;
        this.dropHowClaim();
    }

    private dropHowClaim(): void {
        this.releaseHowClaim?.();
        this.releaseHowClaim = null;
    }

    /** The guest state's one door: the game's sign-in dialog, over the Post. */
    protected signIn(): void {
        this.dialogs.open(SignInDialogComponent);
    }

    /**
     * Entry-time recovery (doc 24 §3.5): a withdrawal an earlier visit claimed
     * but never acked is finished now. Only goods that actually landed THIS
     * time are news — a row the save already held is re-acked silently.
     */
    private narrateRecovery(deliveries: readonly WithdrawalDelivery[]): void {
        const labels = (rows: readonly WithdrawalDelivery[]) =>
            rows.map(({ withdrawal }) => withdrawalLabel(this.store.labels, withdrawal.payload)).join(' · ');
        const landed = deliveries.filter(({ outcome }) => outcome.applied);
        // A Pokémon still waiting for a free roster place (doc 93 §5.3) is
        // said on every visit until it lands, so it is never forgotten there.
        const waiting = deliveries.filter(({ outcome }) => !outcome.applied && outcome.reason === 'roster-full');
        const lines = [
            ...(landed.length > 0
                ? [this.store.withAckRefusal(this.t('story.market.withdraw.recovered', { goods: labels(landed) }), landed)]
                : []),
            ...(waiting.length > 0
                ? [this.t('story.market.withdraw.roster-full', { good: labels(waiting), cap: BALANCE.rosterCap.toLocaleString() })]
                : []),
        ];
        if (lines.length === 0) return;
        const line = lines.join(' ');
        this.notice.update(current => (current ? `${current} ${line}` : line));
    }
}
