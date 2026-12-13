import { Injectable, computed, inject, isDevMode, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { stallSlotsForTier } from '@singularity/pmd-contracts';
import type { VaultItem, VaultPokemon } from '@singularity/pmd-contracts';
import { rankForRp } from '../../../../dungeon/lib/progression';
import { MarketService, refusalLine } from '../../../services/market.service';
import type { MarketRefusal, MarketSource } from '../../../services/market.service';
import type { WithdrawalDelivery } from '../../../services/vault-withdrawal.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { StoryStateService } from '../../../../story/services/story-state.service';
import type {
    TradeSummaryLine,
    TradeSummaryStatus,
    TradeSummaryStep,
} from '../../../../../shared/components/trade-summary/trade-summary.component';
import { portraitOf } from '../../../../../shared/lib/portraits/species-portrait';
import { pickLabel } from './trade-post-labels';
import type { PostLabelContext, VaultPick } from './trade-post-labels';

export type { VaultPick } from './trade-post-labels';

/**
 * A withdrawable vault row: the wallet, or one of `vaultPicks`.
 *
 * The Vault counter's shelf draws one tile a row, the wallet's first (its
 * coin and "250 P"), with `pick: null` marking it, so the wallet is one
 * more tile on the same grid and rail rather than a list of its own.
 */
export interface VaultRow {
    key: string;
    label: string;
    pick: VaultPick | null;
}

/** The Post's five counters, one tab each. */
export type PostTab = 'market' | 'stall' | 'vault' | 'imports' | 'parcels';

/** The vault answer's four fields, which every counter but the Market reads. */
export interface VaultState {
    items: VaultItem[];
    pokemon: VaultPokemon[];
    wallet: number;
    frozen: boolean;
}

/**
 * One counter's read. `current()` says whether this read is still the latest
 * one, and the loader answers false when it was not, applying nothing.
 */
export type CounterLoader = (current: () => boolean) => Promise<boolean>;

/** The frame's scroll mode, which each counter chooses for itself (doc 29 §7b). */
export type CounterScroll = 'none' | 'body';

/**
 * A counter's step header: the inputs of `app-pmd-trade-summary`, which the
 * shell renders under the tabs. Only `status` is required; a side left out
 * reads the summary's own empty line.
 */
export interface TradePostSummary {
    readonly give?: readonly TradeSummaryLine[];
    readonly get?: readonly TradeSummaryLine[];
    readonly with?: string | null;
    readonly status: TradeSummaryStatus;
    readonly step?: TradeSummaryStep | null;
    readonly emptyGive?: string | null;
    readonly emptyGet?: string | null;
}

/**
 * What the Trade Post's shell and its five counters share (doc 24 §5–§8):
 * the Vault the pickers read, where the last answer came from, the footer's
 * notice, and the one version counter that keeps an older read from landing
 * over a newer one. Provided by the shell, so it lives exactly as long as the
 * dialog.
 *
 * A counter attaches its own loader when it opens; the shell's poll and every
 * action's refresh run whichever loader is attached.
 */
@Injectable()
export class TradePostStore {
    readonly market = inject(MarketService);
    private readonly save = inject(SaveService);
    private readonly storyState = inject(StoryStateService);
    private readonly trans = inject(TranslationService);

    /** What the labels read; handed to every helper in `trade-post-labels.ts`. */
    readonly labels: PostLabelContext = {
        t: (key, params) => this.t(key, params),
        speciesName: species => this.storyState.speciesName(species),
    };

    readonly notice = signal('');
    readonly source = signal<MarketSource>('server');
    /**
     * The frame's `[scroll]`. Each counter sets it when it opens: all five
     * window their rows (the shop's shelf) and say `'none'`. `'body'` until
     * one does; the Market, the tab the Post opens on, sets `'none'` as it
     * opens.
     */
    readonly scroll = signal<CounterScroll>('body');
    /**
     * The step header the shell draws under the tabs (`app-pmd-trade-summary`).
     * A counter that has one sets it when it opens; `null`, the default and
     * what every tab switch puts back, draws nothing, so the counters adopt
     * the header one at a time.
     */
    readonly summary = signal<TradePostSummary | null>(null);

    /** The shell's tab switch, handed over as it builds (`handleCounterSwitch`). */
    private counterSwitch: ((tab: PostTab) => void) | null = null;

    /** The shell says how a counter opens another one: its own tab strip. */
    handleCounterSwitch(open: (tab: PostTab) => void): void {
        this.counterSwitch = open;
    }

    /**
     * Go to another counter from inside this one, as choosing its tab does,
     * with focus re-homed into the new counter (the empty Market's two
     * buttons, which name the counters to try).
     */
    openCounter(tab: PostTab): void {
        this.counterSwitch?.(tab);
    }

    /**
     * The Post wallet as the header says it: the balance from the last vault
     * read the SERVER answered (`loadWallet`), or `null` while there has been
     * none. Kept apart from `wallet`, which every counter's own read sets,
     * because an unreachable Post answers that read with an empty vault, and
     * a header that then said "0 Poké" would be stating a balance it does not
     * know.
     */
    readonly postWallet = signal<number | null>(null);

    /**
     * Live, not a snapshot. A `signal(this.market.signedIn)` read once at
     * construction froze whatever auth happened to say at open time, so a
     * Post opened before the session resolved — or before the player signed
     * in from the main menu — kept showing the guest note for the life of the
     * dialog. Reading through the getter inside a computed tracks the auth
     * signal behind it.
     */
    readonly signedIn = computed(() => this.market.signedIn);

    readonly vaultItems = signal<VaultItem[]>([]);
    readonly vaultPokemon = signal<VaultPokemon[]>([]);
    readonly wallet = signal(0);
    /** A sanctioned account browses, holds and withdraws; it does not trade. */
    readonly frozen = signal(false);
    /** Listings this team may keep open — the Post's own rule (`stallSlotsForTier`). */
    readonly stallCap = signal(stallSlotsForTier(1));

    /**
     * Every vault row the pickers may offer. A row that is already on a
     * listing or escrowed in a parcel is held under a different `holder` and
     * is not in this answer at all, so there is nothing to filter out.
     */
    readonly vaultPicks = computed<VaultPick[]>(() => [
        ...this.vaultItems().map(
            (item): VaultPick => ({
                key: `item:${item.id}`,
                kind: 'item',
                itemId: item.itemId,
                qty: item.qty,
            }),
        ),
        ...this.vaultPokemon().map(
            (mon): VaultPick => ({
                key: `mon:${mon.id}`,
                kind: 'pokemon',
                pokemonId: mon.id,
                species: mon.species,
                level: mon.mirror?.level ?? null,
                portrait: portraitOf(mon),
            }),
        ),
    ]);

    /** The wallet, then every withdrawable pick — one shelf, one rail. */
    readonly vaultRows = computed<VaultRow[]>(() => {
        const rows: VaultRow[] = [];
        if (this.wallet() > 0) {
            rows.push({
                key: 'wallet',
                label: this.t('story.market.good.poke', { amount: this.wallet() }),
                pick: null,
            });
        }
        for (const pick of this.vaultPicks()) {
            rows.push({ key: pick.key, label: pickLabel(this.labels, pick), pick });
        }
        return rows;
    });

    private reloadVersion = 0;
    private walletReads = 0;
    private busy = false;
    private loader: CounterLoader | null = null;
    private settleFirstLoad!: (loaded: Promise<void>) => void;
    /**
     * The first counter's first load. Entry-time recovery is narrated after
     * it, because that load clears the notice when it lands.
     */
    readonly firstLoad = new Promise<void>(resolve => {
        this.settleFirstLoad = resolve;
    });

    /** A read is in flight; the shell's poll waits its turn. */
    get loading(): boolean {
        return this.busy;
    }

    t(key: string, params?: Record<string, string | number>): string {
        return String(this.trans.instant(key, params));
    }

    /** Size the stall from the team's rank. Called once, as the Post opens. */
    async loadStallCap(): Promise<void> {
        const profile = await this.save.getProfile();
        this.stallCap.set(stallSlotsForTier(rankForRp(profile.rankPoints).tier));
    }

    /**
     * Read the vault for the header's wallet and the frozen flag. The shell
     * calls it once as the Post opens (and again when a session turns up
     * later), and `afterWrite` after every write, so the Market, whose own
     * read never touches the vault, still shows the balance a purchase
     * spends. Only a server answer is applied, and only the latest one.
     */
    async loadWallet(): Promise<void> {
        if (!this.signedIn()) return;
        const read = ++this.walletReads;
        const { data, source } = await this.market.vault();
        if (read !== this.walletReads || source !== 'server') return;
        this.postWallet.set(data.wallet);
        this.frozen.set(data.frozen);
    }

    /**
     * After a write (a buy, a listing, a withdrawal, a parcel): the counter's
     * own quiet refresh, and the header's wallet beside it.
     */
    async afterWrite(): Promise<void> {
        await Promise.all([this.reload(true), this.loadWallet()]);
    }

    /** A counter opens: its loader becomes the one every refresh runs, and runs now. */
    attach(loader: CounterLoader): Promise<void> {
        this.loader = loader;
        const loaded = this.reload();
        this.settleFirstLoad(loaded);
        return loaded;
    }

    /** A counter closes: its loader runs no more. */
    detach(loader: CounterLoader): void {
        if (this.loader === loader) this.loader = null;
    }

    /** Every read in flight is now stale: a tab switch, or the Post closing. */
    invalidate(): void {
        this.reloadVersion++;
    }

    /** @param quiet a poll tick — must never stomp a notice the player is reading. */
    async reload(quiet = false): Promise<void> {
        const load = this.loader;
        if (!load) return;
        const version = ++this.reloadVersion;
        this.busy = true;
        try {
            if (!(await load(() => version === this.reloadVersion))) return;
            if (!quiet) this.notice.set('');
        } finally {
            if (version === this.reloadVersion) this.busy = false;
        }
    }

    /**
     * Mouse hover moves the cursor; a TAP does not (doc 29 §3.4) — a phantom
     * cursor move before the tap's own activation is the double-fire that
     * gate exists to stop.
     */
    hoverRow(event: PointerEvent, list: { pointTo(index: number): void }, index: number): void {
        if (event.pointerType !== 'mouse') return;
        list.pointTo(index);
    }

    applyVault(vault: VaultState): void {
        this.vaultItems.set(vault.items);
        this.vaultPokemon.set(vault.pokemon);
        this.wallet.set(vault.wallet);
        this.frozen.set(vault.frozen);
    }

    /**
     * A failed write's line: what the Post actually said when it refused (the
     * code, keyed under `story.market.refusal.*`), else this counter's own
     * "did not go through" — which is then the truth, because nothing came
     * back to quote.
     */
    failLine(fallbackKey: string): string {
        const refusal = this.market.refusal();
        return refusal ? this.refusalText(refusal) : this.t(fallbackKey);
    }

    refusalText(refusal: MarketRefusal): string {
        const line = refusalLine(refusal, isDevMode());
        return this.t(line.key, line.params);
    }

    /**
     * The goods are in the save by the time an ack can be refused, so the
     * refusal is said AFTER the line that says so, never instead of it. Only a
     * refusal that names a code is quoted: an unknown one's line reads
     * "nothing changed hands", which is untrue here, and an unanswered ack is
     * simply finished by the next visit's recovery.
     */
    withAckRefusal(line: string, deliveries: readonly WithdrawalDelivery[]): string {
        const refusal = deliveries
            .map(({ ack }) => (ack && !ack.acked ? ack.refusal : null))
            .find(said => said?.code);
        return refusal ? `${line} ${this.refusalText(refusal)}` : line;
    }
}
