import { computed, inject, Injectable, signal } from '@angular/core';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { ServerClock } from '../clock/server-clock.service';
import type { PmdProfile } from '../database/database.service';
import {
    bankFileName,
    bankMatchesSim,
    drawBankRow,
    parseColosseumBank,
    type ColosseumBank,
    type ColosseumBankRow,
} from '../../../shared/lib/colosseum/colosseum-bank';
import { BALANCE } from '../../../shared/config/balance.config';
import { estimateFormationOdds, formationMultiple, payoutMultiple } from '../../../shared/lib/colosseum/colosseum-book';
import { kitPriceLift } from '../../../shared/lib/colosseum/colosseum-kit-price';
import { colosseumSimVersion } from '../../../shared/lib/colosseum/colosseum-fingerprint';
import { FINALE_BOUT } from '../../../shared/lib/colosseum/colosseum-run';
import {
    COLOSSEUM_DAY_KEY,
    COLOSSEUM_RUN_KEY,
    acceptFinale,
    buyIn,
    buyStallPiece,
    cashOutRun,
    closeStall,
    placeBet,
    readColosseumDay,
    readColosseumReceipt,
    receiptPhase,
    resolveSpoils,
    settleBet,
    settleStranded,
    type ColosseumDay,
    type ColosseumPhase,
    type ColosseumReceipt,
    type ColosseumRefusal,
    type ColosseumStepResult,
} from '../../../shared/lib/colosseum/colosseum-receipt';
import { ColosseumSim } from '../../../shared/lib/colosseum/colosseum-sim';
import { annotateTurn, type ShownEvent } from './colosseum-shown';
import {
    hopInOffer,
    hopInsLeft,
    markHopSeen,
    openHopIn,
    orderAction,
    orderFighter,
    recordHopOrder,
    type ColosseumHop,
    type HopOrder,
} from '../../../shared/lib/colosseum/colosseum-hop-in';
import type { GridPosition } from '../../../shared/lib/dungeon/turn-system/entity-types';
import type {
    ColosseumKits,
    ColosseumMatchup,
    ColosseumResult,
    ColosseumSide,
} from '../../../shared/lib/colosseum/colosseum-types';
import type { DungeonEntity } from '../../../shared/lib/dungeon/turn-system/entity-types';

/** A formation quote holds for one receipt revision, matchup, side and placement. */
function quoteKey(r: ColosseumReceipt, matchupId: string, side: ColosseumSide, tiles: readonly GridPosition[]): string {
    return `${r.id}|${r.rev}|${matchupId}|${side}|${tiles.map(t => `${t.x},${t.y}`).join(';')}`;
}

/**
 * Marowak's book, solo (doc 64 phase 1). The one door to the Colosseum's
 * Poké: every step is ONE `SaveService.mutateProfile` over the pure receipt
 * reducer (`colosseum-receipt.ts`), so money and receipt commit together,
 * followed by `SyncService.markDirty()`.
 *
 * The bank is fetched once a session, by this build's sim fingerprint: a
 * bank file for another fingerprint is not this build's, and the book stays
 * closed rather than price bouts measured on other combat code (§9.3).
 *
 * The bout itself is simulated HERE, from the sealed seed, both for the
 * presenter's event log and for the settle: the scene plays the log, and
 * whatever it does, the payout is this service's own re-run of the seed.
 */

/** The bout as the presenter needs it: who stands where, then what happens. */
export interface ColosseumBoutPlan {
    matchup: ColosseumMatchup;
    seed: number;
    kits: ColosseumKits;
    /** Fighters at the gates before turn 1 (positions, HP, species). */
    opening: readonly DungeonEntity[];
    sides: ReadonlyMap<string, ColosseumSide>;
    /** One entry per turn: that turn's events. */
    turns: readonly ShownEvent[][];
    result: ColosseumResult;
    /** The side the player backed, when this is a bet (not a preview). */
    backed?: ColosseumSide;
}

export type ColosseumBookState = 'loading' | 'open' | 'closed';

export interface ColosseumLine {
    row: ColosseumBankRow;
    red: number;
    blue: number;
}

/** Sealed seeds: a whole 32-bit draw from the platform CSPRNG. */
function sealedSeed(): number {
    return globalThis.crypto.getRandomValues(new Int32Array(1))[0]!;
}

/**
 * Simulate a bout and keep its log: synchronous, ~0.1 s at 30v30. With a
 * hop-in, each saved order moves its fighter on its turn (a turn
 * with no saved order is the AI's), so the presenter's replay, a reload and
 * the settle all play the same bout. `formation` stands the backed side
 * where the player placed it (doc 64 §1.6).
 */
export function planBout(
    matchup: ColosseumMatchup,
    seed: number,
    kits: ColosseumKits,
    backed?: ColosseumSide,
    hop?: ColosseumHop,
    formation?: readonly GridPosition[],
): ColosseumBoutPlan {
    const live = openBout(matchup, seed, kits, () => hop, backed && formation ? { [backed]: formation } : undefined);
    const turns: ShownEvent[][] = [];
    while (!live.sim.result) turns.push(live.step());
    // The kitted matchup: an evolution, a tutor or a reinforcement changes
    // who fights, and the presenter draws who fights.
    return { matchup: live.sim.matchup, seed, kits, opening: live.opening, sides: live.sides, turns, result: live.sim.result!, backed };
}

/**
 * A bout stepped one turn at a time (hop-in): the presenter asks for each
 * turn as it plays, and a pilot turn with no saved order waits for one.
 */
export interface LiveBout {
    sim: ColosseumSim;
    opening: readonly DungeonEntity[];
    sides: ReadonlyMap<string, ColosseumSide>;
    /** The turn the next `step()` plays. */
    nextTurn(): number;
    /** Step one turn, giving the pilot its saved order for it (if any). */
    step(): ShownEvent[];
}

/**
 * `hop` is read at every step, so an order saved while the bout plays
 * reaches the turn it was saved for.
 */
export function openBout(
    matchup: ColosseumMatchup,
    seed: number,
    kits: ColosseumKits,
    hop: () => ColosseumHop | undefined,
    formation?: Partial<Record<ColosseumSide, readonly GridPosition[]>>,
): LiveBout {
    const sim = new ColosseumSim(matchup, { seed, kits, record: true, ...(formation ? { formation } : {}) });
    const opening = sim.entities.map(e => ({ ...e, position: { ...e.position }, stats: { ...e.stats } }));
    const sides = new Map(opening.map(e => [e.id, sim.sideOf(e.id)!] as const));
    return {
        sim,
        opening,
        sides,
        nextTurn: () => sim.turns + 1,
        step: () => {
            const turn = sim.turns + 1;
            const h = hop();
            if (h && turn >= h.at) {
                const order = h.orders.find(o => o.turn === turn);
                const id = orderFighter(h, order);
                const action = orderAction(order);
                if (id && action) sim.order(id, action);
            }
            const before = new Map(sim.entities.map(e => [e.id, Math.max(0, e.stats.hp)] as const));
            return annotateTurn(sim.step(), before, sim.entities);
        },
    };
}

@Injectable({ providedIn: 'root' })
export class ColosseumRunService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly clock = inject(ServerClock);

    private readonly _receipt = signal<ColosseumReceipt | null>(null);
    private readonly _money = signal(0);
    private readonly _day = signal<ColosseumDay>({ dayKey: '', net: 0 });
    private readonly _book = signal<ColosseumBookState>('loading');
    private readonly _refusal = signal<ColosseumRefusal | 'corrupt' | null>(null);
    private bank: ColosseumBank | null = null;
    private bankLoad: Promise<void> | null = null;
    private simVersion = '';
    /** The plan of the open bet, by its seed and saved orders (a reload recomputes it). */
    private planCache: { key: string; plan: ColosseumBoutPlan } | null = null;
    /** The last placed formation priced, by receipt rev, side and tiles. */
    private formationQuote: { key: string; multiple: number | null } | null = null;

    readonly receipt = this._receipt.asReadonly();
    readonly money = this._money.asReadonly();
    readonly day = this._day.asReadonly();
    readonly book = this._book.asReadonly();
    readonly refusal = this._refusal.asReadonly();
    readonly phase = computed<ColosseumPhase | null>(() => {
        const r = this._receipt();
        return r && !r.paid ? receiptPhase(r) : r ? 'over' : null;
    });

    /** Load the bank (once) and read the receipt. Safe to call on every entry. */
    async enter(): Promise<void> {
        this.bankLoad ??= this.loadBank();
        await this.bankLoad;
        await this.refresh();
    }

    private async loadBank(): Promise<void> {
        this.simVersion = colosseumSimVersion();
        try {
            const response = await fetch(`colosseum/${bankFileName(this.simVersion)}`);
            const parsed = response.ok ? parseColosseumBank(await response.json()) : null;
            this.bank = parsed && bankMatchesSim(parsed, this.simVersion) && parsed.rows.length > 0 ? parsed : null;
        } catch {
            this.bank = null;
        }
        this._book.set(this.bank ? 'open' : 'closed');
        // A failed fetch may be a blip: the next entry tries again.
        if (!this.bank) this.bankLoad = null;
    }

    /** Re-read the profile; a run stranded short of its ante is paid out. */
    async refresh(): Promise<void> {
        const dayKey = this.clock.gameDay();
        try {
            const result = await this.save.mutateProfile(profile => {
                const receipt = readColosseumReceipt(profile.settings);
                const day = readColosseumDay(profile.settings, dayKey);
                const stranded = receipt ? settleStranded(receipt, day) : null;
                if (stranded?.ok) return this.commit(profile, stranded.step.receipt, stranded.step.moneyDelta, stranded.step.day);
                return { patch: {}, result: { receipt, money: profile.money, day, wrote: false } };
            });
            this.publish(result);
            if (result.wrote) this.sync.markDirty();
            this._refusal.set(null);
        } catch {
            this._refusal.set('corrupt');
        }
    }

    // ─── The card ──────────────────────────────────────────────────────────

    /** The row for the bout about to be played (deterministic in the run seed). */
    currentRow(r: ColosseumReceipt | null = this._receipt()): ColosseumBankRow | null {
        if (!r || !this.bank) return null;
        return drawBankRow(this.bank, Math.min(r.run.bout, FINALE_BOUT), r.runSeed);
    }

    /** The opening line for the current bout. */
    currentLine(r: ColosseumReceipt | null = this._receipt()): ColosseumLine | null {
        const row = this.currentRow(r);
        if (!row) return null;
        const bout = row.matchup.bout;
        // The kit goes on the side you back, so each side's line prices the
        // run's kit on THAT side (doc 64 §4.4).
        const kit = r?.run.kit;
        const line = (side: ColosseumSide) =>
            payoutMultiple(row.odds, side, bout, BALANCE.colosseum.edgeOpen, kitPriceLift(kit, row.matchup, side, row.odds[side]));
        return { row, red: line('red'), blue: line('blue') };
    }

    /** Any bout's row by seed (previews and the Finale showcase; no Poké). */
    previewRow(bout: number, seed: number): ColosseumBankRow | null {
        return this.bank ? drawBankRow(this.bank, bout, seed) : null;
    }

    /** The open bet's bout, simulated from its sealed seed. */
    openBoutPlan(): ColosseumBoutPlan | null {
        const r = this._receipt();
        const bet = r?.bet;
        if (!r || !bet) return null;
        const key = `${bet.seed}:${JSON.stringify(bet.hop ?? null)}`;
        if (this.planCache?.key === key) return this.planCache.plan;
        const row = this.rowById(bet.matchupId);
        if (!row) return null;
        const plan = planBout(row.matchup, bet.seed, { [bet.side]: r.run.kit }, bet.side, bet.hop, bet.formation);
        this.planCache = { key, plan };
        return plan;
    }

    /**
     * The open bet's bout, to be stepped turn by turn (hop-in): replays the
     * saved claim and orders, and leaves the next unsaved order to the
     * player. Null when the row has left the bank.
     */
    openLiveBout(): LiveBout | null {
        const r = this._receipt();
        const bet = r?.bet;
        if (!r || !bet) return null;
        const row = this.rowById(bet.matchupId);
        if (!row) return null;
        // The orders are read from the receipt at each step, so an order
        // saved mid-bout reaches the turn it was saved for.
        return openBout(
            row.matchup,
            bet.seed,
            { [bet.side]: r.run.kit },
            () => this._receipt()?.bet?.hop,
            bet.formation ? { [bet.side]: bet.formation } : undefined,
        );
    }

    /**
     * The turn the hop-in bell rings before on the open bet, or null. Once
     * answered, the saved turn (a reload replays the bout live from it).
     */
    hopInBellTurn(): number | null {
        const r = this._receipt();
        if (!r?.bet) return null;
        if (r.bet.hop) return r.bet.hop.at;
        if (this.testBell !== null && hopInsLeft(r) > 0) return this.testBell;
        return hopInOffer(r);
    }

    /**
     * Tests only (`__pmdTestApi.colosseumHopBell`): ring the hop-in bell on
     * this turn of every bout from now on, whatever the seed says, so a
     * journey can reach the hop-in without hunting for a seed. Null puts the
     * seed back in charge. The claim and the orders are saved exactly as in
     * play, so a reload and the settle still replay them.
     */
    useTestHopBell(turn: number | null): void {
        this.testBell = turn;
    }

    private testBell: number | null = null;

    /** The bell rang: open control on the open bet (spends nothing yet). */
    async openHopIn(seed: number): Promise<boolean> {
        const bell = this.testBell ?? undefined;
        return this.step((profile, day) => openHopIn(this.mustRead(profile), seed, day, bell));
    }

    /** The AI plays `turn` after the bell: saved before it is shown. */
    async markHopSeen(seed: number, turn: number): Promise<boolean> {
        return this.step((profile, day) => markHopSeen(this.mustRead(profile), seed, turn, day));
    }

    /** Save an order (a fighter's action, or a release) for one turn, before that turn plays. */
    async saveHopOrder(seed: number, order: HopOrder): Promise<boolean> {
        return this.step((profile, day) => recordHopOrder(this.mustRead(profile), seed, order, day));
    }

    private rowById(id: string): ColosseumBankRow | null {
        return this.bank?.rows.find(row => row.matchup.id === id) ?? null;
    }

    // ─── Steps ─────────────────────────────────────────────────────────────

    async buyIn(amount: number): Promise<boolean> {
        if (!this.bank) return this.refuse('phase');
        const seed = sealedSeed();
        const dayKey = this.clock.gameDay();
        return this.step(profile => {
            const day = readColosseumDay(profile.settings, dayKey);
            return buyIn(readColosseumReceipt(profile.settings), profile.money, amount, day, seed, this.simVersion);
        });
    }

    /**
     * The price of backing `side` on a placed formation (doc 64 §1.6): the
     * bout simulated with that formation and the run's kit, a few hundred
     * times, a slice per frame. `null` multiple: the book refuses that
     * placement (it makes the side too sure a thing to pay on). `cancelled`
     * when `opts.cancelled` stopped it. The quote is kept for `placeBet`,
     * which takes no other price for a placed formation.
     */
    async priceFormation(
        side: ColosseumSide,
        tiles: readonly GridPosition[],
        opts: { onProgress?: (done: number) => void; cancelled?: () => boolean } = {},
    ): Promise<{ multiple: number | null } | 'cancelled'> {
        const r = this._receipt();
        const row = this.currentRow(r);
        if (!r || !row) return { multiple: null };
        const key = quoteKey(r, row.matchup.id, side, tiles);
        if (this.formationQuote?.key === key) return { multiple: this.formationQuote.multiple };
        const bout = row.matchup.bout;
        const table = BALANCE.colosseum.formationPriceSims;
        const sims = table[Math.min(bout, table.length - 1)]!;
        const odds = await estimateFormationOdds(row.matchup, side, tiles, { [side]: r.run.kit }, { sims, ...opts });
        if (!odds) return 'cancelled';
        const multiple = formationMultiple(odds, side, bout);
        this.formationQuote = { key, multiple };
        return { multiple };
    }

    /**
     * `formation` is the backed side's placement; omitted keeps the default
     * layout and the bank's line. A placed formation pays only the price
     * `priceFormation` quoted for exactly that placement on this receipt.
     */
    async placeBet(side: ColosseumSide, stake: number, formation?: readonly GridPosition[]): Promise<boolean> {
        const r = this._receipt();
        const line = this.currentLine(r);
        if (!r || !line) return this.refuse('phase');
        const seed = sealedSeed();
        let multiple = side === 'red' ? line.red : line.blue;
        if (formation) {
            const quote = this.formationQuote;
            if (quote?.key !== quoteKey(r, line.row.matchup.id, side, formation) || quote.multiple === null) return this.refuse('price');
            multiple = quote.multiple;
        }
        const expect = { id: r.id, rev: r.rev };
        return this.step((profile, day) =>
            placeBet(
                this.mustRead(profile),
                expect,
                { side, stake, multiple, seed, matchupId: line.row.matchup.id, ...(formation ? { formation: formation.map(t => ({ x: t.x, y: t.y })) } : {}) },
                day,
            ),
        );
    }

    /**
     * Settle the open bet. The winner is this service's own run of the
     * sealed seed; `seed` only names WHICH bet the caller watched, so a stale
     * scene (or a second tab) cannot settle a newer one.
     */
    async settle(seed: number): Promise<boolean> {
        const r = this._receipt();
        const bet = r?.bet;
        if (!r || !bet || bet.seed !== seed) return this.refuse('mismatch');
        // A bout whose row has left the bank (a new build mid-run) cannot be
        // replayed: it settles as a push, the stake returned.
        const winner = this.rowById(bet.matchupId) ? (this.openBoutPlan()?.result.winner ?? null) : null;
        const ok = await this.step((profile, day) => settleBet(this.mustRead(profile), seed, winner, day));
        if (ok) this.planCache = null;
        return ok;
    }

    async spoils(pick: number, replace?: number): Promise<boolean> {
        return this.expectStep((r, expect, day) => resolveSpoils(r, expect, pick, replace, day));
    }

    async buyStall(pick: number, replace?: number): Promise<boolean> {
        return this.expectStep((r, expect, day) => buyStallPiece(r, expect, pick, replace, day));
    }

    async leaveStall(): Promise<boolean> {
        return this.expectStep((r, expect, day) => closeStall(r, expect, day));
    }

    async acceptFinale(): Promise<boolean> {
        return this.expectStep((r, expect, day) => acceptFinale(r, expect, day));
    }

    async cashOut(): Promise<boolean> {
        return this.expectStep((r, expect, day) => cashOutRun(r, expect, day));
    }

    // ─── Plumbing ──────────────────────────────────────────────────────────

    private expectStep(
        fn: (r: ColosseumReceipt, expect: { id: number; rev: number }, day: ColosseumDay) => ColosseumStepResult,
    ): Promise<boolean> {
        const r = this._receipt();
        if (!r) return Promise.resolve(this.refuse('phase'));
        const expect = { id: r.id, rev: r.rev };
        return this.step((profile, day) => fn(this.mustRead(profile), expect, day));
    }

    private mustRead(profile: PmdProfile): ColosseumReceipt {
        const r = readColosseumReceipt(profile.settings);
        if (!r) throw new Error('No Colosseum run');
        return r;
    }

    private refuse(reason: ColosseumRefusal): boolean {
        this._refusal.set(reason);
        return false;
    }

    private commit(profile: PmdProfile, receipt: ColosseumReceipt, moneyDelta: number, day: ColosseumDay) {
        const money = profile.money + moneyDelta;
        if (!Number.isSafeInteger(money) || money < 0) throw new Error('Colosseum money out of range');
        return {
            patch: {
                money,
                settings: {
                    ...profile.settings,
                    [COLOSSEUM_RUN_KEY]: JSON.stringify(receipt),
                    [COLOSSEUM_DAY_KEY]: JSON.stringify(day),
                },
            },
            result: { receipt, money, day, wrote: true },
        };
    }

    private publish(result: { receipt: ColosseumReceipt | null; money: number; day: ColosseumDay }): void {
        this._receipt.set(result.receipt);
        this._money.set(result.money);
        this._day.set(result.day);
    }

    private async step(fn: (profile: PmdProfile, day: ColosseumDay) => ColosseumStepResult): Promise<boolean> {
        const dayKey = this.clock.gameDay();
        let refusal: ColosseumRefusal | 'corrupt' | null = null;
        try {
            const result = await this.save.mutateProfile(profile => {
                const day = readColosseumDay(profile.settings, dayKey);
                const outcome = fn(profile, day);
                if (!outcome.ok) {
                    refusal = outcome.reason;
                    return {
                        patch: {},
                        result: { receipt: readColosseumReceipt(profile.settings), money: profile.money, day, wrote: false },
                    };
                }
                return this.commit(profile, outcome.step.receipt, outcome.step.moneyDelta, outcome.step.day);
            });
            this.publish(result);
            this._refusal.set(refusal);
            if (result.wrote) this.sync.markDirty();
            return result.wrote;
        } catch {
            this._refusal.set('corrupt');
            return false;
        }
    }
}
