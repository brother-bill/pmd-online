import {
    Injectable,
    Injector,
    effect,
    inject,
    linkedSignal,
    signal,
    untracked,
    type WritableSignal,
} from '@angular/core';
import type { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import {
    TradeDialogComponent,
    type TradeBagStack,
    type TradeDialogData,
} from '../ui/dialog/trade-dialog/trade-dialog.component';
import {
    TradeRequestDialogComponent,
    type TradeRequestAnswer,
    type TradeRequestDialogData,
} from '../ui/dialog/trade-request-dialog/trade-request-dialog.component';
import { mayOpenTrade, type TradePhase, type TradeView } from '../lib/trade/trade-machine';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { ACCOUNT_RESTRICTION } from '../../../core/services/online/account-restriction';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { injectActivityBusy } from './activity-busy';
import { SaveService } from '../../../core/services/save/save.service';
import { TRADE_FURNITURE } from './trade-furniture';
import { TradeLedgerService } from './trade-ledger.service';
import { TradeSessionService, type TradeRequestOutcome } from './trade-session.service';

/**
 * Why the Play Together dialog's Trade buttons are off, before anything is
 * sent: we are busy (`activity-busy.ts`, cutscenes included), we already
 * have a trade open, `BALANCE.trade.maxPending` hand-overs are waiting, or
 * our account is restricted (`ACCOUNT_RESTRICTION`).
 */
export type TradeBlock = 'busy' | 'trading' | 'pending-full' | 'restricted';

/**
 * The trade's screens, wired to the session (doc 54 §6, TR-5).
 *
 * - **Being asked:** `TradeSessionService.onIncoming` opens
 *   `TradeRequestDialogComponent` as an `alertdialog` prompt. Look accepts
 *   and opens the table; No thanks, ESC or its own timeout declines. A
 *   prompt whose trade moved on without it (the asker cancelled, or the
 *   machine's own `askTimeoutMs` ran out first) is closed and answers
 *   nothing: the machine has already decided.
 * - **Asking:** `request(peerId)` is the Trade button's press. On `asked`
 *   it opens the table at once, which says "Waiting for ‹name›…" with a
 *   Cancel until the answer arrives.
 * - **The table:** `TradeDialogComponent` is presentational; this adapts
 *   its `TradeDialogActions` to the session (`setOffer` → `offer`,
 *   `toggleReady` → `ready`/`unready`, `cancel` → `cancel` then close,
 *   `done` → close). Every close is `dismiss()`, which cancels a trade
 *   still negotiating and leaves a hand-over to finish in the background.
 *   The bag it shows is re-read on every phase change, since the bag is
 *   not a signal and a hand-over is what changes it.
 *
 * A restriction closes trading: an ask is declined with a line on our own
 * screen saying why, and one that lands with a table open calls that trade
 * off while nothing has moved. A hand-over under way still finishes, since
 * stopping it would lose one side's goods.
 *
 * Built by `PhaserGameComponent`, not by whoever asks first: an `ask` can
 * land before this client has ever opened Play Together, and its
 * `start()` makes TR-4's boot call, `start()`, which rolls the ledger
 * forward before any gameplay can move a stack.
 */
@Injectable({ providedIn: 'root' })
export class TradePromptService {
    private readonly session = inject(TradeSessionService);
    private readonly ledger = inject(TradeLedgerService);
    private readonly save = inject(SaveService);
    private readonly dialogs = inject(DialogService);
    private readonly crashReports = inject(CrashReportService);
    private readonly injector = inject(Injector);
    private readonly furniture = inject(TRADE_FURNITURE);
    private readonly isBusy = injectActivityBusy();
    private readonly restriction = inject(ACCOUNT_RESTRICTION);
    private readonly notices = inject(ScreenNoticeService);
    private readonly trans = inject(TranslationService);

    /** The open request prompt and the trade it asks about. */
    private prompt: { id: string; ref: DialogRef<TradeRequestAnswer, TradeRequestDialogComponent> } | null = null;
    /** The open trade table. */
    private table: DialogRef<unknown, TradeDialogComponent> | null = null;

    /** The open escrows: the "unfinished trades" line (doc 54 §6.4). */
    readonly pending = this.ledger.pending;

    private started = false;

    /**
     * Start listening. Idempotent. The game host calls it once at boot
     * (`PhaserGameComponent`): building this service arms nothing.
     */
    start(): void {
        if (this.started) return;
        this.started = true;
        this.session.onIncoming = view => this.asked(view);
        this.session.onRestrictedAsk = name => this.notices.show({
            text: String(this.trans.instant('story.trade.restrictedAsk', { name })),
            dismissLabel: String(this.trans.instant('player_notices.notice.close')),
        });
        // Restricted with a trade still on the table: called off before anything moves.
        effect(() => {
            if (!this.restriction.restricted()) return;
            untracked(() => {
                if (this.session.live() !== null) void this.session.cancel();
            });
        }, { injector: this.injector });
        // A prompt whose trade left `asked` without it has nothing to answer.
        effect(() => {
            const live = this.session.live();
            const open = this.prompt;
            if (!open || (live?.id === open.id && live.phase === 'asked')) return;
            this.prompt = null;
            open.ref.close();
        }, { injector: this.injector });
        this.session.start().catch(this.crashReports.reportRejection('TradePromptService.start'));
    }

    /** Why a Trade button is off right now, or null when a press would send. */
    blocked(): TradeBlock | null {
        if (this.restriction.restricted()) return 'restricted';
        if (this.isBusy({ cutscene: true })) return 'busy';
        if (this.session.live() !== null) return 'trading';
        if (!mayOpenTrade(this.pending())) return 'pending-full';
        return null;
    }

    /** Ask a party member to trade, and open the table if it went out. */
    async request(peerId: string): Promise<TradeRequestOutcome> {
        const outcome = await this.session.request(peerId);
        const live = this.session.live();
        if (outcome === 'asked' && live) this.openTable(live.id);
        return outcome;
    }

    /**
     * "Take them back" (doc 54 §4.4). The caller has already confirmed; the
     * session (and the ledger under it) still refuses an escrow younger than
     * `reclaimAfterDays`.
     */
    reclaim(tradeId: string): Promise<void> {
        return this.session.reclaim(tradeId);
    }

    // ─── being asked ───

    private asked(view: TradeView): void {
        // A finished table still open is the trade before this one: the
        // session only lets an `ask` through once that one stopped moving.
        this.closeTable();
        this.closePrompt();
        const ref = this.dialogs.open<TradeRequestDialogComponent, TradeRequestDialogData, TradeRequestAnswer>(
            TradeRequestDialogComponent,
            { role: 'alertdialog', data: { name: view.peer.name } },
            { prompt: true },
        );
        const id = view.id;
        this.prompt = { id, ref };
        ref.closed.subscribe(answer => {
            if (this.prompt?.ref !== ref) return;
            this.prompt = null;
            if (answer === 'look') {
                void this.session.accept().then(() => {
                    const live = this.session.live();
                    if (live?.id === id && live.phase === 'open') this.openTable(id);
                });
            } else {
                void this.session.decline();
            }
        });
    }

    private closePrompt(): void {
        const open = this.prompt;
        this.prompt = null;
        open?.ref.close();
    }

    // ─── the table ───

    private openTable(id: string): void {
        this.closeTable();
        const first = this.session.live();
        if (first?.id !== id) return;
        // The view this table shows: the live one while it is this trade,
        // the last one seen once the session has moved on.
        const view = linkedSignal<TradeView | null, TradeView>({
            source: this.session.live,
            computation: (live, previous) => (live?.id === id ? live : (previous?.value ?? first)),
        });
        const bag = signal<readonly TradeBagStack[]>([]);
        const ref = this.dialogs.open<TradeDialogComponent, TradeDialogData, unknown>(TradeDialogComponent, {
            data: {
                view,
                bag,
                actions: {
                    setOffer: rows => void this.session.offer(rows),
                    toggleReady: () => void (view().myReady ? this.session.unready() : this.session.ready()),
                    cancel: () => {
                        void this.session.cancel();
                        ref.close();
                    },
                    done: () => ref.close(),
                },
            },
        });
        const watch = effect(
            () => {
                const phase = view().phase;
                untracked(() => this.readBag(bag, phase));
            },
            { injector: this.injector },
        );
        this.table = ref;
        ref.closed.subscribe(() => {
            watch.destroy();
            if (this.table === ref) this.table = null;
            // Only this trade's close is a dismiss: a newer live trade is not ours to end.
            if (this.session.live()?.id === id) void this.session.dismiss();
        });
    }

    private closeTable(): void {
        const open = this.table;
        this.table = null;
        open?.close();
    }

    /** Re-read the bag the table offers from. `phase` is why (a hand-over moves stacks), named in a failure's report. */
    private readBag(bag: WritableSignal<readonly TradeBagStack[]>, phase: TradePhase): void {
        this.save
            .getBag()
            .then(rows => bag.set(rows))
            .catch(this.crashReports.reportRejection(`TradePromptService.readBag(${phase})`));
        if (this.furniture.on()) this.furniture.load().catch(this.crashReports.reportRejection(`TradePromptService.furniture(${phase})`));
    }
}
