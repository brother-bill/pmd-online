import { Injectable, inject, signal } from '@angular/core';
import { DatabaseService, type PmdTrade } from '../../../core/services/database/database.service';
import { localRows } from '../../../core/services/database/local-rows';
import { SaveService } from '../../../core/services/save/save.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { PartyGoodsService } from '../../../core/services/party-goods/party-goods.service';
import {
    isExpiredTradeRow,
    isOpenEscrow,
    mayReclaim,
    type TradeCommand,
    type TradeEvent,
} from '../lib/trade/trade-machine';
import { wareOfRow } from '../../../shared/lib/items/ware-trade';
import { TRADE_FURNITURE, type TradeWares } from './trade-furniture';
import {
    tradeGrantId,
    tradeOfGrant,
    tradePutBackId,
    tradeRefundGrantId,
    type ExpectOut,
    type PartnerLedgerDraft,
    type PartnerLedgerRow,
    type PartnerTradePhase,
    type RequesterLedgerDraft,
    type RequesterLedgerRow,
    type RequesterTradePhase,
    type TradeGrant,
    type TradeLedgerPhase,
    type TradeLedgerRow,
    type TradeRow,
} from '../lib/trade-protocol';

/** The machine's commands this service carries out (`send` and `log` are the session's). */
export type TradeLedgerCommand = Extract<TradeCommand, { c: 'escrow' | 'commit' | 'grant' | 'mark' }>;

export interface TradeGrantOptions {
    /**
     * May a grant with no room open the make-room panel? Default true: every
     * live trade write is answering the trade dialog, which is a safe place
     * for a modal. Boot recovery passes false, so an incoming side that does
     * not fit stays owed for the next drain.
     */
    interactive?: boolean;
}

const REQUESTER_PHASES: readonly RequesterTradePhase[] = ['escrowing', 'escrowed', 'done', 'refunded', 'reclaimed'];
const PARTNER_PHASES: readonly PartnerTradePhase[] = ['committing', 'committed', 'done', 'void'];

/**
 * The player-trade ledger (`pmdLocal` kind `trade`, doc 54 §4; the
 * `pmdTrades` collection until doc 74's switch) and the writes that move
 * a trade's items, in the order doc 54 §4.2 gives. The trade machine
 * (`features/multiplayer/lib/trade/trade-machine.ts`) decides WHAT happens; this does the
 * writes its `escrow` / `commit` / `grant` / `mark` commands name, and
 * reports the result back as the machine's event.
 *
 * Exactly-once rests on two things here:
 * - **The row is written before any item moves**, and carries what a reload
 *   needs to READ how far the writes got: `expectOut` (my stack once a row
 *   has left: above it, the removal never landed) and `outTaken` (every
 *   removal landed, so the next step is the grants). `recover()` rolls an
 *   `escrowing` or `committing` row forward from those facts on boot.
 * - **Every credit is a grant with a deterministic id**: `trade:<id>:<item>`
 *   for the other side's rows, `trade:<id>:refund:<item>` for my own coming
 *   back. `ItemGrantService` refuses a settled id, so a replayed `give`, a
 *   repeated `take` or a crash between a grant and its `mark` re-runs into a
 *   no-op. A full bag takes the grant's own path: bag, storage, then owed.
 *
 * The packs' furniture (doc 54 §12) moves in the home's record instead: one
 * write for all of a side's, after its items left and after the other side's
 * came, with the trade's id in it. So it needs no `expectOut`; the home itself
 * answers whether a move landed (`TradeFurniture.moved`).
 *
 * What a reload can NOT tell apart: a stack that dropped to `expectOut`
 * because the removal landed, and one that dropped because something else
 * spent it. Nothing else runs between the page dying and `recover()`, so
 * call it before the grant drain and before any gameplay, exactly as
 * `ItemGrantService.resumeInterrupted` assumes of its own stacks.
 *
 * Writes are serialised through one chain, so two trades never interleave
 * their bag reads and removals. Every method may throw on a failed database
 * write; the row then stays at the phase it reached, and the next
 * `recover()` (or the machine's resend) finishes it.
 */
@Injectable({ providedIn: 'root' })
export class TradeLedgerService {
    private readonly db = inject(DatabaseService);
    private readonly save = inject(SaveService);
    private readonly grants = inject(ItemGrantService);
    private readonly goods = inject(PartyGoodsService);
    private readonly furniture = inject(TRADE_FURNITURE);
    private readonly crashReports = inject(CrashReportService);

    private readonly openEscrows = signal<readonly RequesterLedgerRow[]>([]);

    /**
     * The requester's open escrows (`escrowing` / `escrowed`), oldest first:
     * the Play Together dialog's "unfinished trades" line (doc 54 §6.4).
     * Empty until the first read (`recover()`, `rows()` or any write).
     */
    readonly pending = this.openEscrows.asReadonly();

    private chain: Promise<unknown> = Promise.resolve();

    // ─── reads ───

    /** Every row this build can read, oldest first. */
    async rows(): Promise<TradeLedgerRow[]> {
        const rows = await this.readAll();
        this.publish(rows);
        return rows;
    }

    async get(id: string): Promise<TradeLedgerRow | null> {
        const doc = await localRows((await this.db.collections()).pmdLocal, 'trade').findOne(id);
        return doc ? toLedgerRow(doc.toJSON() as PmdTrade) : null;
    }

    // ─── the machine's commands ───

    /**
     * Carry out one ledger command and hand back the event the machine
     * expects in answer (`escrowed` / `escrowRefused` / `committed` /
     * `commitRefused`), or null when it expects none (`grant`, `mark`).
     */
    async apply(command: TradeLedgerCommand, opts: TradeGrantOptions = {}): Promise<TradeEvent | null> {
        switch (command.c) {
            case 'escrow':
                return { e: await this.escrow(command.row) };
            case 'commit':
                return { e: await this.commit(command.row, opts) };
            case 'grant':
                await this.grant(command.grants, opts);
                return null;
            case 'mark':
                await this.mark(command.id, command.phase, command.settledAt);
                return null;
        }
    }

    /**
     * Requester (§4.2): insert the row as `escrowing` with `expectOut`, take
     * each row of `out` from the bag (sticky copies excluded), then mark it
     * `escrowed`. A removal the bag refuses (the stack was eaten or sold
     * since Ready) puts back what was already taken and leaves the row
     * `refunded`.
     *
     * A partner row under the same id (two tabs of one save, see `commit`)
     * is refused and left exactly as it is.
     */
    escrow(draft: RequesterLedgerDraft): Promise<'escrowed' | 'escrowRefused'> {
        return this.serial(async () => {
            // A repeated command finds its own row and answers from it.
            const row = (await this.get(draft.id)) ?? (await this.insert({ ...draft, phase: 'escrowing' }));
            if (row.role !== 'requester') return 'escrowRefused';
            const result = row.phase === 'escrowing'
                ? await this.finishEscrow(row, Date.now())
                : row.phase === 'refunded' ? 'escrowRefused' : 'escrowed';
            await this.refresh();
            return result;
        });
    }

    /**
     * Partner (§4.2): insert the row as `committing`, take `out` from the
     * bag, credit `in` under `trade:<id>:<itemId>`, then mark it `committed`.
     * A refused removal puts back what was taken and leaves the row `void`,
     * which the machine answers every later `give` with.
     *
     * A requester row under the same id is the OTHER side of this very
     * trade, in this same save: two tabs of one browser traded with each
     * other, and they share one IndexedDB (Sentry PMD-ONLINE-AV). Trade ids
     * are 128 random bits and the ledger is local-only, so nothing else
     * puts both roles of one id here. Committing would take this side from
     * the bag the escrow just took the other side from and pay both sides'
     * grants into it, so the commit is refused WITHOUT touching that row:
     * the machine answers `void`, and the requester's own refund brings its
     * side back. The machine already refuses such a trade before anything
     * moves (`isSameInstall` in `trade-machine.ts`); this covers a tab on a
     * build from before that.
     */
    commit(draft: PartnerLedgerDraft, opts: TradeGrantOptions = {}): Promise<'committed' | 'commitRefused'> {
        return this.serial(async () => {
            const row = (await this.get(draft.id)) ?? (await this.insert({ ...draft, phase: 'committing' }));
            if (row.role !== 'partner') return 'commitRefused';
            const result = row.phase === 'committing'
                ? await this.finishCommit(row, Date.now(), opts)
                : row.phase === 'void' ? 'commitRefused' : 'committed';
            await this.refresh();
            return result;
        });
    }

    /** Credit each grant under its own id. A replayed id credits nothing. */
    grant(grants: readonly TradeGrant[], opts: TradeGrantOptions = {}): Promise<void> {
        return this.serial(() => this.credit(grants, opts));
    }

    /**
     * Patch a row's phase (and `settledAt`). Always AFTER the grant it
     * follows (the machine orders them so), which is why a crash between the
     * two costs only a replayed, refused grant.
     */
    mark(id: string, phase: TradeLedgerPhase, settledAt: number | null): Promise<void> {
        return this.serial(async () => {
            const doc = await localRows((await this.db.collections()).pmdLocal, 'trade').findOne(id);
            if (!doc) return;
            await doc.incrementalPatch({ phase, settledAt });
            await this.refresh();
        });
    }

    // ─── settle, refund, reclaim (requester) ───

    /**
     * On a `take` the machine accepted: credit the partner's rows, then mark
     * the row `done`. False when there is no open escrow under `id` (already
     * settled, refunded, reclaimed, or never written).
     */
    settle(id: string, now = Date.now(), opts: TradeGrantOptions = {}): Promise<boolean> {
        return this.resolveEscrow(id, 'done', now, opts);
    }

    /** On a `void` the machine accepted: my own rows come back, and the row is `refunded`. */
    refund(id: string, now = Date.now(), opts: TradeGrantOptions = {}): Promise<boolean> {
        return this.resolveEscrow(id, 'refunded', now, opts);
    }

    /**
     * "Take them back" (doc 54 §4.4, owner Q5): only once the escrow is
     * `BALANCE.trade.reclaimAfterDays` old. Presumes the partner never
     * committed; the machine logs a later `take` rather than paying it.
     */
    reclaim(id: string, now = Date.now(), opts: TradeGrantOptions = {}): Promise<boolean> {
        return this.resolveEscrow(id, 'reclaimed', now, opts);
    }

    // ─── boot ───

    /**
     * Roll every row a dead page left mid-write forward (§4.2), then drop the
     * tombstones past `tombstoneDays`. Resolves to every row left, which is
     * what the session restores its machines from (`restoreTrade`).
     *
     * An `escrowing` row finishes its removals and becomes `escrowed` (or,
     * if the bag now refuses one, puts back and becomes `refunded`). A
     * `committing` row finishes its removals, then its grants (silently: an
     * incoming side with no room stays owed for the next drain), then
     * becomes `committed`. Run it before the grant drain and before gameplay.
     */
    recover(now = Date.now()): Promise<TradeLedgerRow[]> {
        return this.serial(async () => {
            for (const row of await this.readAll()) {
                if (row.role === 'requester' && row.phase === 'escrowing') {
                    await this.finishEscrow(row, now);
                } else if (row.role === 'partner' && row.phase === 'committing') {
                    await this.finishCommit(row, now, { interactive: false });
                } else if (row.role === 'requester' && row.phase === 'escrowed') {
                    // The furniture is a hand-over's last step before the row
                    // says so: where it came home, all of it did.
                    const to = waresOf(row.in).length && await this.furniture.moved(row.id, 'in') ? 'done'
                        : waresOf(row.out).length && await this.furniture.moved(row.id, 'back') ? 'refunded' : null;
                    if (to) await this.finishEscrowed(row, to, now, { interactive: false });
                }
            }
            await this.pruneExpired(now);
            const rows = await this.readAll();
            this.publish(rows);
            return rows;
        });
    }

    /** Delete settled rows past `tombstoneDays` (`isExpiredTradeRow`). Resolves to how many went. */
    prune(now = Date.now()): Promise<number> {
        return this.serial(async () => {
            const removed = await this.pruneExpired(now);
            await this.refresh();
            return removed;
        });
    }

    // ─── internals ───

    private serial<T>(work: () => Promise<T>): Promise<T> {
        const run = this.chain.then(work);
        this.chain = run.catch(() => undefined);
        return run;
    }

    private async insert(draft: RequesterLedgerDraft | PartnerLedgerDraft): Promise<TradeLedgerRow> {
        const bag = await this.bagCounts();
        // Exact, never clamped: a stack already short of its row reads
        // negative here, which no stack can reach, so the removal is never
        // mistaken for one that landed (and never "put back" on a refusal).
        const expectOut: ExpectOut = Object.fromEntries(
            itemsOf(draft.out).map(([itemId, qty]) => [itemId, (bag.get(itemId) ?? 0) - qty]),
        );
        const doc: PmdTrade = {
            id: draft.id,
            role: draft.role,
            phase: draft.phase,
            h: draft.h,
            out: draft.out.map(([itemId, qty]) => [itemId, qty]),
            in: draft.in.map(([itemId, qty]) => [itemId, qty]),
            expectOut,
            peerName: draft.peerName,
            peerSpecies: draft.peerSpecies,
            createdAt: draft.createdAt,
            settledAt: draft.settledAt,
            ...(draft.role === 'requester' ? { peerKey: draft.peerKey } : {}),
        };
        await localRows((await this.db.collections()).pmdLocal, 'trade').insert(doc);
        return toLedgerRow(doc)!;
    }

    private async finishEscrow(row: RequesterLedgerRow, now: number): Promise<'escrowed' | 'escrowRefused'> {
        if (!(await this.takeOut(row))) {
            await this.patch(row.id, { phase: 'refunded', settledAt: now });
            return 'escrowRefused';
        }
        await this.patch(row.id, { phase: 'escrowed' });
        return 'escrowed';
    }

    private async finishCommit(
        row: PartnerLedgerRow,
        now: number,
        opts: TradeGrantOptions,
    ): Promise<'committed' | 'commitRefused'> {
        if (!(await this.takeOut(row))) {
            await this.patch(row.id, { phase: 'void', settledAt: now });
            return 'commitRefused';
        }
        await this.credit(row.in.map(([itemId, qty]) => ({ id: tradeGrantId(row.id, itemId), itemId, qty })), opts);
        await this.patch(row.id, { phase: 'committed' });
        await this.noteReceived(row);
        return 'committed';
    }

    /**
     * Take every row of `out` from the bag, or none of them. Re-entrant: a
     * row whose stack is already at or below `expectOut` landed before (a
     * reload, or a put-back that died half way) and counts as taken, so a
     * refusal puts it back too. `outTaken` is written once all have landed,
     * because the grants that follow may lift one of these stacks again.
     *
     * With bag limits on (doc 104 §7) a put-back the bag has no slot for goes to
     * storage, where the bag's stack no longer tells that it happened. So each
     * is delivered under an id of its own, and a row with one has been refused.
     */
    private async takeOut(row: TradeLedgerRow): Promise<boolean> {
        if (row.out.length === 0 || (await this.outTaken(row.id))) return true;
        const taken: TradeRow[] = [];
        const back = await this.putBack(row);
        let refused = back.size > 0;
        for (const [itemId, qty] of itemsOf(row.out)) {
            if (back.has(itemId)) continue;
            const stack = (await this.bagCounts()).get(itemId) ?? 0;
            const landed = itemId in row.expectOut && stack <= row.expectOut[itemId];
            if (landed || (!refused && (await this.save.removeFromBag(itemId, qty)))) {
                taken.push([itemId, qty]);
                continue;
            }
            refused = true;
            break;
        }
        // Last, so that a refusal has only items to put back.
        const wares = waresOf(row.out);
        if (!refused && wares.length) refused = !(await this.furniture.take(row.id, wares));
        if (refused) {
            // Straight back to the bag, not through a grant: these copies
            // left it a moment ago, so there is room, and they were never
            // anyone else's.
            for (const [itemId, qty] of taken) {
                if (BALANCE.bagLimits.enabled) await this.save.deliverToBag(itemId, qty, tradePutBackId(row.id, itemId));
                else await this.save.addToBag(itemId, qty);
            }
            return false;
        }
        await this.patch(row.id, { outTaken: true });
        return true;
    }

    /** The items an earlier, interrupted refusal of this trade already put back (limits on only). */
    private async putBack(row: TradeLedgerRow): Promise<ReadonlySet<string>> {
        const back = new Set<string>();
        if (!BALANCE.bagLimits.enabled) return back;
        const owed = new Set((await this.grants.owed()).map(grant => grant.id));
        for (const [itemId] of itemsOf(row.out)) {
            const id = tradePutBackId(row.id, itemId);
            if (owed.has(id) || (await this.grants.outcomeOf(id)) !== null) back.add(itemId);
        }
        return back;
    }

    private async resolveEscrow(
        id: string,
        to: 'done' | 'refunded' | 'reclaimed',
        now: number,
        opts: TradeGrantOptions,
    ): Promise<boolean> {
        return this.serial(async () => {
            const row = await this.get(id);
            if (row?.role !== 'requester' || row.phase !== 'escrowed') return false;
            if (to === 'reclaimed' && !mayReclaim(row, now)) return false;
            await this.finishEscrowed(row, to, now, opts);
            await this.refresh();
            return true;
        });
    }

    private async finishEscrowed(row: RequesterLedgerRow, to: 'done' | 'refunded' | 'reclaimed', now: number, opts: TradeGrantOptions): Promise<void> {
        const { id } = row;
        const grants = to === 'done'
            ? row.in.map(([itemId, qty]) => ({ id: tradeGrantId(id, itemId), itemId, qty }))
            : row.out.map(([itemId, qty]) => ({ id: tradeRefundGrantId(id, itemId), itemId, qty }));
        await this.credit(grants, opts);
        await this.patch(id, { phase: to, settledAt: now });
        if (to === 'done') await this.noteReceived(row);
    }

    /**
     * The other side's rows are mine: count them against today's limit and
     * list them (doc 100 §4.8). After the phase patch, which a row passes
     * once, so a replayed `give` or `take` counts nothing twice. A failed
     * write is reported and never undoes a trade that already happened.
     */
    private async noteReceived(row: TradeLedgerRow): Promise<void> {
        const goods = row.in.map(([item, count]) => ({ how: 'trade' as const, item, count, from: row.peerName }));
        await this.goods.record(goods).catch(this.crashReports.reportRejection('TradeLedgerService.noteReceived'));
    }

    private async credit(grants: readonly TradeGrant[], opts: TradeGrantOptions): Promise<void> {
        const wares = grants.filter(({ itemId }) => wareOfRow(itemId) !== null);
        for (const grant of grants) {
            if (wares.includes(grant)) continue;
            await this.grants.grant({
                id: grant.id,
                itemId: grant.itemId,
                qty: grant.qty,
                // The grant service's existing line (doc 54 §9): a trade
                // adds no make-room row of its own.
                source: 'generic',
                interactive: opts.interactive ?? true,
            });
        }
        if (!wares.length) return;
        const { trade, back } = tradeOfGrant(wares[0].id);
        await this.furniture.give(trade, back ? 'back' : 'in', waresOf(wares.map(({ itemId, qty }) => [itemId, qty])));
    }

    private async patch(id: string, patch: Partial<PmdTrade>): Promise<void> {
        const doc = await localRows((await this.db.collections()).pmdLocal, 'trade').findOne(id);
        await doc?.incrementalPatch(patch);
    }

    private async outTaken(id: string): Promise<boolean> {
        const doc = await localRows((await this.db.collections()).pmdLocal, 'trade').findOne(id);
        return (doc?.toJSON() as PmdTrade | undefined)?.outTaken === true;
    }

    private async pruneExpired(now: number): Promise<number> {
        let removed = 0;
        for (const doc of await localRows((await this.db.collections()).pmdLocal, 'trade').find()) {
            const row = toLedgerRow(doc.toJSON() as PmdTrade);
            if (row && isExpiredTradeRow(row, now)) {
                await doc.remove();
                removed++;
            }
        }
        return removed;
    }

    private async bagCounts(): Promise<Map<string, number>> {
        return new Map((await this.save.getBag({ converted: true })).map(row => [row.itemId, row.qty]));
    }

    private async readAll(): Promise<TradeLedgerRow[]> {
        const docs = await localRows((await this.db.collections()).pmdLocal, 'trade').find();
        return docs
            .map(doc => toLedgerRow(doc.toJSON() as PmdTrade))
            .filter((row): row is TradeLedgerRow => row !== null)
            .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    }

    private async refresh(): Promise<void> {
        this.publish(await this.readAll());
    }

    private publish(rows: readonly TradeLedgerRow[]): void {
        this.openEscrows.set(rows.filter((row): row is RequesterLedgerRow => isOpenEscrow(row)));
    }
}

const itemsOf = (rows: readonly TradeRow[]): TradeRow[] => rows.filter(([row]) => wareOfRow(row) === null);
const waresOf = (rows: readonly TradeRow[]): TradeWares => rows.flatMap(([row, count]) => {
    const ware = wareOfRow(row);
    return ware === null ? [] : [[ware, count] as const];
});

/**
 * A stored row as the trade machine's type, or null for one this build
 * cannot read (a phase a later build added, a requester row with no key).
 * Such a row is left exactly as it is: not recovered, not pruned, not shown.
 */
function toLedgerRow(doc: PmdTrade): TradeLedgerRow | null {
    const base = {
        id: doc.id,
        h: doc.h,
        out: doc.out.map(([itemId, qty]): TradeRow => [itemId, qty]),
        in: doc.in.map(([itemId, qty]): TradeRow => [itemId, qty]),
        expectOut: { ...doc.expectOut },
        peerName: doc.peerName,
        peerSpecies: doc.peerSpecies,
        createdAt: doc.createdAt,
        settledAt: doc.settledAt ?? null,
    };
    if (doc.role === 'requester' && typeof doc.peerKey === 'string') {
        const phase = REQUESTER_PHASES.find(p => p === doc.phase);
        return phase ? { ...base, role: 'requester', phase, peerKey: doc.peerKey } : null;
    }
    if (doc.role === 'partner') {
        const phase = PARTNER_PHASES.find(p => p === doc.phase);
        return phase ? { ...base, role: 'partner', phase } : null;
    }
    return null;
}
