import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    mayOpenTrade,
    openTrade,
    orphanGiveReply,
    receiveTrade,
    restoreTrade,
    stepTrade,
    tradeView,
    type TradeCommand,
    type TradeEvent,
    type TradePhase,
    type TradeState,
    type TradeTarget,
    type TradeView,
} from '../lib/trade/trade-machine';
import {
    TRADE_LIMITS,
    deriveReplyKey,
    isBase64Url,
    mintTradeId,
    mintTradeSecret,
    type TradeAnswer,
    type TradeLedgerRow,
    type TradeMessage,
    type TradeMessageKind,
    type TradeRow,
} from '../lib/trade-protocol';
import { ChatService } from './chat.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { ACCOUNT_RESTRICTION } from '../../../core/services/online/account-restriction';
import { PartyGoodsService } from '../../../core/services/party-goods/party-goods.service';
import { injectActivityBusy } from './activity-busy';
import { MpEventLogService } from './mp-event-log.service';
import { PartySessionService } from './party-session.service';
import { wareOfRow } from '../../../shared/lib/items/ware-trade';
import { TRADE_FURNITURE } from './trade-furniture';
import { TradeLedgerService } from './trade-ledger.service';

/** Where the per-install trade secret lives (doc 54 §3.1). */
export const TRADE_SECRET_STORAGE_KEY = 'pmd.trade.secret';

/**
 * Why `request()` sent nothing:
 * - `not-started`: `start()` has not finished restoring the ledger;
 * - `absent`: that peer is not in the party (or is us);
 * - `busy`: WE are busy (`activity-busy.ts`, cutscenes included);
 * - `trading`: we already hold the one live negotiation;
 * - `pending-full`: `BALANCE.trade.maxPending` escrows are still open;
 * - `restricted`: our account is restricted (`ACCOUNT_RESTRICTION`).
 */
export type TradeRequestRefusal = 'not-started' | 'absent' | 'busy' | 'trading' | 'pending-full' | 'restricted';
export type TradeRequestOutcome = 'asked' | TradeRequestRefusal;

/** One trade this session knows: the machine's state and its counterparty's CURRENT peer id. */
interface Trade {
    state: TradeState;
    /** Null once their link went (or for a trade restored from the ledger): a reply then goes to its sender. */
    peerId: string | null;
}

/** Nothing has moved; either side may still walk away. */
const NEGOTIATING: readonly TradePhase[] = ['asking', 'asked', 'open'];
/** A trade in these phases is THE live negotiation: a second `ask` gets `busy`. */
const HOLDS_SLOT: readonly TradePhase[] = [...NEGOTIATING, 'escrowing', 'committing'];
/** Phases with a clock: the ask and Ready timeouts, and the `give` resend. */
const TICKING: readonly TradePhase[] = [...NEGOTIATING, 'escrowed'];
/** Only the counterparty negotiates. A third party can only ever have seen a broadcast `give`. */
const NEGOTIATION_KINDS: readonly TradeMessageKind[] = ['ask', 'ans', 'offer', 'ready', 'unready', 'cancel'];
/** A requester's `grant` + `mark` pair, as the ledger's own resolve call. */
const RESOLVE_BY_PHASE = { done: 'settle', refunded: 'refund', reclaimed: 'reclaim' } as const;

/**
 * Player trade over the party room (doc 54 §3, TR-4): the `trade` channel's
 * one consumer. It routes every message by trade id into TR-1's machine
 * (`trade-machine.ts`), hands the machine's ledger commands to TR-2's
 * `TradeLedgerService`, and turns its `peer` / `sender` / `party` targets
 * into peer ids.
 *
 * What it owns that the machine leaves to it (doc 54 §9):
 * - **one live negotiation** (`HOLDS_SLOT`): a second `ask` gets `busy`;
 * - **refusing an `ask`** before any machine exists: from someone with no
 *   presence yet (nobody to name: no answer, as the party invite does),
 *   inside `askMinGapMs` of the same peer's last one (dropped, no answer: a
 *   flood is owed nothing), with an id already seen this session (dropped,
 *   so a lost id is never rebuilt), from a muted team name (a silent
 *   `decline`: the chat mute is also a trade block, as it is an invite
 *   block), while our account is restricted (a `decline`, which tells the
 *   asker nothing about it; we are told by `onRestrictedAsk`), or while we
 *   are busy (`busy`);
 * - **`maxPending`** on our own requests (`mayOpenTrade`);
 * - **a `give` for an id it holds nothing for**: the ledger is asked first,
 *   and only with no row is it `orphanGiveReply`'s `void`. Every orphan
 *   answers that way, a bystander included; its key is not the one the
 *   requester holds, so only the row holder's reply counts (§3.1);
 * - **who may say what**: negotiation kinds only from the counterparty's
 *   current peer id; `give`/`take`/`void`/`fin` from anyone, because a
 *   reload changes the id and the reply key is the proof (§3.4).
 *
 * Everything runs on ONE chain — messages, local presses, ticks, peer
 * joins — so a machine is never stepped twice at once and a ledger write is
 * finished before the next event reads the state it left. Nothing is
 * accepted before `start()` has rolled the ledger forward and rebuilt a
 * machine for every row: an early `give` would otherwise be answered `void`
 * for a trade this side had in fact committed.
 *
 * The per-install secret behind every reply key lives in localStorage
 * (`pmd.trade.secret`). Where storage is blocked it lives for the page
 * only, and a reload then cannot prove itself to a waiting requester: that
 * escrow is held until its reclaim, never paid twice.
 */
@Injectable({ providedIn: 'root' })
export class TradeSessionService {
    private readonly session = inject(PartySessionService);
    private readonly ledger = inject(TradeLedgerService);
    private readonly chat = inject(ChatService);
    private readonly eventLog = inject(MpEventLogService);
    private readonly crashReports = inject(CrashReportService);
    private readonly goods = inject(PartyGoodsService);
    private readonly furniture = inject(TRADE_FURNITURE);
    private readonly restriction = inject(ACCOUNT_RESTRICTION);
    private readonly isBusy = injectActivityBusy();

    private readonly secret = loadTradeSecret();
    private readonly trades = new Map<string, Trade>();
    /** Every trade id this session has asked, been asked, restored or voided: never opened again. */
    private readonly seen = new Set<string>();
    /** When each peer's last counted `ask` arrived (`askMinGapMs`). */
    private readonly lastAsk = new Map<string, number>();
    private liveId: string | null = null;
    private readonly _live = signal<TradeView | null>(null);
    private chain: Promise<unknown> = Promise.resolve();
    private starting: Promise<void> | null = null;
    private started = false;
    private ticker?: ReturnType<typeof setInterval>;

    /**
     * The trade the dialog shows (TR-1's `TradeView`), or null. An incoming
     * `ask` becomes live at phase `asked` — the prompt — and the trade stays
     * live through settling until `dismiss()`, so the dialog can show how it
     * ended.
     */
    readonly live = this._live.asReadonly();

    /**
     * An `ask` passed every refusal and is now `live()` at phase `asked`:
     * open the request prompt (doc 54 §6.2) and answer with `accept()` or
     * `decline()`. Unanswered, the machine declines it after `askTimeoutMs`;
     * a `live()` that leaves `asked` is the prompt's cue to close.
     */
    onIncoming?: (view: TradeView) => void;

    /** `name` asked to trade and was declined, because our account is restricted. */
    onRestrictedAsk?: (name: string) => void;

    constructor() {
        this.session.onTradeMessage = (message, from) =>
            this.enqueue('receive', () => this.receive(message, from));
        this.session.onTradePeerJoin = () => this.enqueue('peerJoin', () => this.peerJoined());
        this.session.onTradePeerLeave = peerId => this.enqueue('peerLeave', () => this.peerLeft(peerId));
        this.session.onTradeSessionLeave = () => this.enqueue('sessionLeave', () => this.peerLeft(null));
        inject(DestroyRef).onDestroy(() => this.stopTicker());
    }

    /**
     * Roll the ledger forward (`TradeLedgerService.recover`) and rebuild a
     * machine for every row it kept, then start answering. Call it once at
     * boot, before the grant drain and before gameplay (TR-2's rule for
     * `recover`); later calls share the first. A failed start can be
     * retried.
     */
    start(): Promise<void> {
        if (!this.starting) {
            const run = this.serial(async () => {
                for (const row of await this.ledger.recover()) await this.restore(row);
                this.started = true;
                this.publish();
            });
            this.starting = run;
            run.catch(() => {
                if (this.starting === run) this.starting = null;
            });
        }
        return this.starting;
    }

    /** Resolves once everything queued so far has run (the specs' and the test API's settle point). */
    idle(): Promise<void> {
        return this.chain.then(() => undefined);
    }

    // ─── the local player ───

    /**
     * Ask a party member to trade. The answer arrives as `live()` leaving
     * `asking`. Rejects only when the reply key cannot be derived (no Web
     * Crypto), so a caller ends it in `reportRejection` like any write.
     */
    request(peerId: string): Promise<TradeRequestOutcome> {
        return this.serial(async (): Promise<TradeRequestOutcome> => {
            if (!this.started) return 'not-started';
            if (this.restriction.restricted()) return 'restricted';
            const peer = this.session.peers().find(p => p.peerId === peerId);
            if (!peer || peerId === this.session.selfId) return 'absent';
            if (this.isBusy({ cutscene: true })) return 'busy';
            if (this.holdsSlot()) return 'trading';
            if (!mayOpenTrade(this.ledger.pending())) return 'pending-full';
            const id = mintTradeId();
            this.seen.add(id);
            const step = openTrade({
                id,
                myKey: await this.keyFor(id),
                peer: { name: peer.name, species: peer.species },
                room: await this.room(),
                furniture: this.furniture.on(),
                now: Date.now(),
            });
            const trade: Trade = { state: step.state, peerId };
            this.trades.set(id, trade);
            this.makeLive(id);
            this.eventLog.trade('ask', id, { peer: peerId, outcome: 'out' });
            await this.dispatch(trade, step.commands, null);
            return 'asked';
        });
    }

    accept(): Promise<void> {
        return this.onLive('accept', { e: 'accept' });
    }

    decline(): Promise<void> {
        return this.onLive('decline', { e: 'decline' });
    }

    /** My whole side, replacing what was there. Any change clears both Readys (doc 54 §3.2). */
    offer(rows: readonly TradeRow[]): Promise<void> {
        return this.onLive('offer', { e: 'offer', rows });
    }

    /**
     * Ready, held to today's room for goods from others as it stands now: a
     * thank-you or a hand-over may have used some since the table opened.
     */
    ready(): Promise<void> {
        return this.enqueue('ready', async () => {
            const trade = this.liveTrade();
            if (!trade) return;
            await this.step(trade, { e: 'room', room: await this.room() }, null);
            await this.lookAtFurniture(trade);
            await this.step(trade, { e: 'ready' }, null);
        });
    }

    unready(): Promise<void> {
        return this.onLive('unready', { e: 'unready' });
    }

    /** Walk away. Only before escrow; afterwards the machine ignores it. */
    cancel(): Promise<void> {
        return this.onLive('cancel', { e: 'cancel' });
    }

    /**
     * "Take them back" on an open escrow (doc 54 §4.4): the machine refuses
     * it until `reclaimAfterDays` have passed.
     */
    reclaim(tradeId: string): Promise<void> {
        return this.enqueue('reclaim', async () => {
            const trade = this.trades.get(tradeId);
            if (trade) await this.step(trade, { e: 'reclaim' }, null);
        });
    }

    /**
     * The dialog closed. A trade still negotiating is cancelled (closing is
     * walking away); one already handing over keeps going in the background
     * — its resends do not need a dialog.
     */
    dismiss(): Promise<void> {
        return this.enqueue('dismiss', async () => {
            const trade = this.liveId === null ? undefined : this.trades.get(this.liveId);
            if (trade && NEGOTIATING.includes(trade.state.phase)) await this.step(trade, { e: 'cancel' }, null);
            this.liveId = null;
            this.forgetSettled();
            this.publish();
        });
    }

    /** Whether the furniture on their side can come to my home: looked at with each offer, and again before a Ready. */
    private async lookAtFurniture(trade: Trade): Promise<void> {
        const wares = (trade.state.neg?.theirs ?? []).flatMap(([row, count]) => {
            const ware = wareOfRow(row);
            return ware === null ? [] : [[ware, count] as const];
        });
        const stop = wares.length ? await this.furniture.stopFor(wares).catch(() => 'unknown' as const) : null;
        await this.step(trade, { e: 'stop', stop }, null);
    }

    private onLive(where: string, event: TradeEvent): Promise<void> {
        return this.enqueue(where, async () => {
            const trade = this.liveTrade();
            if (trade) await this.step(trade, event, null);
        });
    }

    private liveTrade(): Trade | undefined {
        return this.liveId === null ? undefined : this.trades.get(this.liveId);
    }

    /**
     * How many more items I may take from other players today (doc 100
     * §4.8), less what an unfinished trade still owes me: those come in
     * whenever its partner is back, and are counted then.
     */
    private async room(): Promise<number> {
        const owed = this.ledger.pending().reduce((sum, row) => sum + row.in.reduce((copies, [, qty]) => copies + qty, 0), 0);
        return Math.max(0, (await this.goods.refresh()) - owed);
    }

    // ─── the wire ───

    private async receive(msg: TradeMessage, from: string): Promise<void> {
        if (!this.started) return;
        const trade = this.trades.get(msg.id);
        if (trade) {
            if (!this.fromCounterparty(trade, msg, from)) return;
            await this.step(trade, { e: 'recv', msg }, from);
            if (msg.k === 'offer') await this.lookAtFurniture(trade);
            return;
        }
        if (msg.k === 'ask') await this.asked(msg, from);
        else if (msg.k === 'give') await this.orphanGive(msg, from);
    }

    private fromCounterparty(trade: Trade, msg: TradeMessage, from: string): boolean {
        if (NEGOTIATION_KINDS.includes(msg.k)) return trade.peerId === from;
        // While negotiating, the partner commits only on its counterparty's
        // own `give`; a stranger's would otherwise void the trade (rule 2).
        if (msg.k === 'give' && NEGOTIATING.includes(trade.state.phase)) return trade.peerId === from;
        return true;
    }

    private async asked({ id, room, pf }: Extract<TradeMessage, { k: 'ask' }>, from: string): Promise<void> {
        if (this.seen.has(id)) return;
        const peer = this.session.peers().find(p => p.peerId === from);
        if (!peer) return;
        const now = Date.now();
        const last = this.lastAsk.get(from);
        if (last !== undefined && now - last < BALANCE.trade.askMinGapMs) return;
        this.lastAsk.set(from, now);
        this.seen.add(id);
        if (this.chat.isMuted(peer.name)) {
            this.answer(id, from, 'decline');
            this.eventLog.trade('ask', id, { peer: from, outcome: 'muted' });
            return;
        }
        if (this.restriction.restricted()) {
            this.answer(id, from, 'decline');
            this.eventLog.trade('ask', id, { peer: from, outcome: 'restricted' });
            this.onRestrictedAsk?.(peer.name);
            return;
        }
        if (this.isBusy({ cutscene: true }) || this.holdsSlot()) {
            this.answer(id, from, 'busy');
            this.eventLog.trade('ask', id, { peer: from, outcome: 'busy' });
            return;
        }
        const state = receiveTrade({
            id,
            myKey: await this.keyFor(id),
            peer: { name: peer.name, species: peer.species },
            room: await this.room(),
            furniture: this.furniture.on(),
            now,
        }, room ?? null, pf === 1);
        this.trades.set(id, { state, peerId: from });
        this.makeLive(id);
        this.eventLog.trade('ask', id, { peer: from, outcome: 'prompt' });
        this.onIncoming?.(tradeView(state));
    }

    private answer(id: string, to: string, r: TradeAnswer): void {
        this.session.sendTrade({ k: 'ans', id, r }, to);
    }

    /**
     * A `give` for an id with no machine here. A row this session did not
     * restore still answers from the row; with none, the answer is `void`,
     * for ever (doc 54 §3.3).
     */
    private async orphanGive(msg: Extract<TradeMessage, { k: 'give' }>, from: string): Promise<void> {
        const row = await this.ledger.get(msg.id);
        const trade = row ? await this.restore(row) : null;
        if (trade) {
            await this.step(trade, { e: 'recv', msg }, from);
            return;
        }
        this.seen.add(msg.id);
        await this.dispatch(null, [orphanGiveReply(msg, await this.keyFor(msg.id))], from);
    }

    // ─── peers ───

    /** Someone joined: an escrow whose partner's id went is rebroadcast now (doc 54 §3.4). */
    private async peerJoined(): Promise<void> {
        for (const trade of [...this.trades.values()]) await this.step(trade, { e: 'peerJoined' }, null);
    }

    /** `peerId` left, or (null) we left the party and every counterparty went with it. */
    private async peerLeft(peerId: string | null): Promise<void> {
        if (peerId === null) this.lastAsk.clear();
        else this.lastAsk.delete(peerId);
        for (const trade of [...this.trades.values()]) {
            if (trade.peerId === null || (peerId !== null && trade.peerId !== peerId)) continue;
            trade.peerId = null;
            await this.step(trade, { e: 'peerLeft' }, null);
        }
    }

    // ─── the machine ───

    private async step(trade: Trade, event: TradeEvent, from: string | null): Promise<void> {
        const { state, commands } = stepTrade(trade.state, event, Date.now());
        trade.state = state;
        this.publish();
        await this.dispatch(trade, commands, from);
    }

    /**
     * Carry out the machine's commands in order. A ledger command's answer
     * (`escrowed`, `committed`, …) is stepped straight back in, so the
     * `give` or `take` it produces goes out before the next command here.
     */
    private async dispatch(trade: Trade | null, commands: readonly TradeCommand[], from: string | null): Promise<void> {
        for (let i = 0; i < commands.length; i++) {
            const command = commands[i];
            switch (command.c) {
                case 'send':
                    this.send(trade, command.to, command.msg, from);
                    break;
                case 'log':
                    this.eventLog.trade(command.note, command.id, { peer: from });
                    break;
                case 'escrow':
                case 'commit': {
                    const event = await this.ledger.apply(command);
                    const ok = event?.e === 'escrowed' || event?.e === 'committed';
                    this.eventLog.trade(command.c, command.row.id, { peer: trade?.peerId, outcome: ok ? 'ok' : 'refused' });
                    if (event && trade) await this.step(trade, event, from);
                    break;
                }
                case 'grant': {
                    // A requester's grant + mark is a settle, refund or reclaim:
                    // the ledger's own call for it re-checks the row is still an
                    // open escrow before it pays.
                    const next = commands[i + 1];
                    if (next?.c === 'mark' && trade?.state.role === 'requester' && next.phase in RESOLVE_BY_PHASE) {
                        const resolve = RESOLVE_BY_PHASE[next.phase as keyof typeof RESOLVE_BY_PHASE];
                        await this.ledger[resolve](next.id, next.settledAt ?? Date.now());
                        this.eventLog.trade(resolve, next.id, { peer: from });
                        i++;
                    } else {
                        await this.ledger.apply(command);
                    }
                    break;
                }
                case 'mark':
                    await this.ledger.apply(command);
                    break;
            }
        }
    }

    private send(trade: Trade | null, to: TradeTarget, msg: TradeMessage, from: string | null): void {
        if (to === 'party') {
            this.session.sendTrade(msg);
            return;
        }
        const target = to === 'peer' ? trade?.peerId : from;
        if (target) this.session.sendTrade(msg, target);
    }

    // ─── bookkeeping ───

    /** A machine for a ledger row, or null for one the ledger could not finish (the next boot's). */
    private async restore(row: TradeLedgerRow): Promise<Trade | null> {
        this.seen.add(row.id);
        if (row.phase === 'escrowing' || row.phase === 'committing') return null;
        const trade: Trade = { state: restoreTrade(row, await this.keyFor(row.id), Date.now()), peerId: null };
        this.trades.set(row.id, trade);
        return trade;
    }

    private keyFor(tradeId: string): Promise<string> {
        return deriveReplyKey(this.secret, tradeId);
    }

    /** Whether a negotiation (or the live trade's ledger write) is under way: one at a time. */
    private holdsSlot(): boolean {
        for (const [id, trade] of this.trades) {
            const phase = trade.state.phase;
            if (NEGOTIATING.includes(phase) || (id === this.liveId && HOLDS_SLOT.includes(phase))) return true;
        }
        return false;
    }

    private makeLive(id: string): void {
        this.liveId = id;
        this.forgetSettled();
        this.publish();
    }

    /**
     * Drop machines that are over and wrote nothing, except the live one.
     * Their ids stay in `seen`; a `give` for one is an orphan's `void`, which
     * is exactly what the dropped machine would have said.
     */
    private forgetSettled(): void {
        for (const [id, trade] of this.trades) {
            if (id === this.liveId || trade.state.ledger !== null || TICKING.includes(trade.state.phase)) continue;
            if (trade.state.phase === 'escrowing' || trade.state.phase === 'committing') continue;
            this.trades.delete(id);
        }
    }

    private publish(): void {
        const live = this.liveId === null ? undefined : this.trades.get(this.liveId);
        this._live.set(live ? tradeView(live.state) : null);
        this.syncTicker();
    }

    private syncTicker(): void {
        const needed = [...this.trades.values()].some(trade => TICKING.includes(trade.state.phase));
        if (needed && this.ticker === undefined) {
            this.ticker = setInterval(() => this.enqueue('tick', () => this.tick()), BALANCE.trade.tickMs);
        } else if (!needed) {
            this.stopTicker();
        }
    }

    private stopTicker(): void {
        if (this.ticker !== undefined) clearInterval(this.ticker);
        this.ticker = undefined;
    }

    private async tick(): Promise<void> {
        for (const trade of [...this.trades.values()]) {
            if (TICKING.includes(trade.state.phase)) await this.step(trade, { e: 'tick' }, null);
        }
    }

    private serial<T>(work: () => Promise<T>): Promise<T> {
        const run = this.chain.then(work);
        this.chain = run.catch(() => undefined);
        return run;
    }

    /** Queue `work` on the one chain; a failure is reported, never thrown at the caller. */
    private enqueue(where: string, work: () => Promise<void>): Promise<void> {
        return this.serial(work).catch(this.crashReports.reportRejection(`TradeSessionService.${where}`));
    }
}

/** `window.localStorage`, or null where storage is absent or blocked. */
function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        // Safari in private mode throws on the property itself.
        return null;
    }
}

/** This install's trade secret (doc 54 §3.1), minted and stored on first use. */
function loadTradeSecret(): string {
    const store = storage();
    try {
        const stored = store?.getItem(TRADE_SECRET_STORAGE_KEY);
        if (isBase64Url(stored, TRADE_LIMITS.idChars)) return stored;
    } catch {
        /* unreadable: mint one below */
    }
    const minted = mintTradeSecret();
    try {
        store?.setItem(TRADE_SECRET_STORAGE_KEY, minted);
    } catch {
        /* a full or blocked quota: this page's secret only (see the class doc) */
    }
    return minted;
}
