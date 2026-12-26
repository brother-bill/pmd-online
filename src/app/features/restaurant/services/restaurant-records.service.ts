import { Injectable, computed, inject, signal, type Provider } from '@angular/core';
import { RUN_MEAL } from '../../../core/services/town-ledger/run-provisions';
import { gameDayKey } from '@singularity/pmd-contracts';
import { SaveService } from '../../../core/services/save/save.service';
import { settledSaveOwner } from '../../../core/services/sync/save-owner';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { getTownFeature } from '../../../shared/config/town/town-features';
import type { KitchenState } from '../lib/kitchen/kitchen-machine';
import type { RestaurantCheckpoint } from '../lib/kitchen/kitchen-run';
import { answerWeeklyBest, cafeLevel, creditWage, earnInRun, eatMeal, endRun, takeMeal, keepRunCheckpoint, owePoke, owedPaid, payOldBanks, runPayFor, healRestaurantRecord, renameCafe, restaurantRecordForDay, restaurantRecordOf, settleDay, settleWeekly, setZosmaPreset, unlockEverything, weeklyBestOf, type RestaurantDaySettle, type RestaurantPayout, type RestaurantWeeklyBest, type RestaurantWeeklyResult } from '../lib/economy/restaurant-records';
import type { PmdRestaurantRecord } from '../lib/economy/restaurant-records';
import {
    claimQuest,
    questDayFacts,
    questGrantId,
    recordQuestDay,
    type QuestClaimRefusal,
    type ResolvedQuestReward,
} from '../lib/economy/restaurant-quests';
import {
    addCafeCosmetic,
    awardMilestones,
    getCafeCosmetic,
    milestoneFactsOf,
    milestoneGrantId,
    wearCafeCosmetic,
    type CafeCosmeticRefusal,
} from '../lib/economy/restaurant-rewards';
import type { MilestoneDef } from '../config/restaurant-quests.config';
import type { CafeNameRefusal } from '../lib/kitchen/cafe-sign';
import { dropUnrecordedDay, keepUnrecordedDay, unrecordedDays, type UnrecordedDay } from './unrecorded-days';
import { mintId } from '../../../shared/lib/util/mint-id';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';

/** A finished service that was the Weekly Shift (doc 45 §20). */
export interface WeeklyShiftEnd {
    /** The game week it was dealt for: a shift that ends after the week turned still belongs to it. */
    week: string;
    /** Dev tools or the crew bot had a hand in it (`RestaurantSessionService.devTouched`). */
    devTouched: boolean;
}

/** The pay-once key a closed day settles under. */
function dayKeyOf(state: KitchenState, serviceKey: string): string {
    return state.run ? `${state.run.id}:${state.run.day}` : serviceKey;
}

/**
 * The day `state` closed, settled on `was`: the record after it, what it paid
 * and the milestones it earned. It writes nothing, so it is also what a day
 * would pay on a save that cannot be written.
 */
function closeDayOn(
    was: PmdRestaurantRecord,
    state: KitchenState,
    serviceKey: string,
    week: string | undefined,
    now: Date,
): { record: PmdRestaurantRecord; payout: RestaurantPayout; earned: MilestoneDef[] } {
    const run = state.run;
    // One game day for the budget and the quest board (#1453).
    const dayKey = gameDayKey(now);
    const outcome = {
        key: dayKeyOf(state, serviceKey),
        blueprintId: state.blueprintId,
        takings: state.score.takings,
        stars: state.score.stars,
        chefs: state.chefs.length,
    };
    const old = run ? payOldBanks(was) : { record: was, pay: 0 };
    let record = old.record;
    let weeklyResult: RestaurantWeeklyResult | undefined;
    let day: RestaurantDaySettle;
    if (week !== undefined) {
        const settled = settleWeekly(record, { ...outcome, week, served: state.score.served, account: settledSaveOwner() }, dayKey);
        weeklyResult = { kept: true, best: settled.best, newBest: settled.newWeeklyBest };
        day = settled;
    } else {
        day = settleDay(record, outcome, dayKey);
    }
    record = day.record;
    let bonus = 0;
    let runTotal: number | null = null;
    let runPaid: RestaurantPayout['run'] = null;
    if (run) {
        if (day.fresh) record = earnInRun(record, run.id, day.share);
        if (run.status === 'lost' || run.status === 'complete') {
            const completed = run.status === 'complete';
            const takings = run.ledger.reduce((sum, row) => sum + row.takings, 0);
            const end = endRun(record, { runId: run.id, daysPlayed: run.day, completed, takings }, now);
            record = end.record;
            bonus = end.bonus;
            if (end.settled) {
                runPaid = { total: end.earned + end.bonus, earned: end.earned, completed, newBestRun: end.newBestRun };
            }
        } else {
            runTotal = runPayFor(record, run.id)?.earned ?? 0;
        }
    }
    // Quests and milestones (§16.4) ride the same mutation as the pay-once
    // key, so a reload's second settle moves neither.
    let questsDone: string[] = [];
    let earned: MilestoneDef[] = [];
    if (day.fresh) {
        const quests = recordQuestDay(record, questDayFacts(state), dayKey);
        record = quests.record;
        questsDone = quests.completed;
        const milestones = awardMilestones(record, milestoneFactsOf(state));
        record = milestones.record;
        earned = milestones.earned;
    }
    const payout: RestaurantPayout = {
        share: day.share,
        capped: day.capped,
        fresh: day.fresh,
        paid: day.share + bonus + old.pay,
        runTotal,
        run: runPaid,
        stale: old.pay,
        starItem: day.starItem,
        levelBefore: day.levelBefore,
        levelAfter: day.levelAfter,
        newBest: day.newBest,
        questsDone,
        milestones: earned.map(m => m.id),
        ...(weeklyResult ? { weekly: weeklyResult } : {}),
    };
    return { record, payout, earned };
}

/** What this session saw of a run, for its summary (§16.5) — the ledger does not keep these. */
export interface RestaurantRunNotes {
    /** Best combo over the days settled here, tenths. */
    bestCombo: number;
    /** Milestones earned on this run's days. */
    milestones: string[];
    /** Quests the run's days completed. */
    questsDone: string[];
}

/** What a retired run paid (§13.1) — the summary's pay lines. */
export interface RestaurantRetirePayout {
    /** Everything the run paid, its days as they closed included. */
    total: number;
    /** The run's shares: `total` is more only by the bonus for finishing day 10. */
    earned: number;
    newBestRun: boolean;
    milestones: string[];
}

export type QuestClaimResult =
    | { ok: true; reward: ResolvedQuestReward; paid: number }
    | { ok: false; reason: QuestClaimRefusal | 'failed' };

export type CafeRenameResult = { ok: true; name: string | null } | { ok: false; reason: CafeNameRefusal | 'failed' };

export type CafeCosmeticResult =
    | { ok: true }
    | { ok: false; reason: CafeCosmeticRefusal | 'poor' | 'failed' };

/**
 * Spinda's Café's face onto `pmdTownRecords.restaurant` (doc 45 §7.3) — the
 * `TownRecordsService` pattern: a FACADE, not an owner. `SaveService` owns the
 * document and every write here goes through its serialised
 * `mutateTownRecords`; the rules are the pure functions in
 * `features/restaurant/lib/economy/restaurant-records.ts`.
 *
 * **Exactly once.** The pay-once key (a one-day service's id, or
 * `runId:day`) is written to the ledger INSIDE the same mutation that
 * computes the share, and so is what the wallet is owed (`owed`). The wallet
 * is another document, which RxDB cannot write in the same commit, so the
 * credit follows it (`deliverOwed`) under a receipt of its own: a reload or a
 * failed write between the two is finished by the next café payment or the
 * next walk in, never lost and never paid twice. The 3★ item goes through
 * `ItemGrantService`, whose id (`restaurant:<key>:stars`) is its own
 * idempotence key, so a retried grant is one delivery.
 *
 * Every client settles ITS OWN chef from its own replicated final state
 * (§3.9): nothing a peer asserts reaches this service.
 */
@Injectable({ providedIn: 'root' })
export class RestaurantRecordsService {
    private readonly save = inject(SaveService);
    private readonly grants = inject(ItemGrantService);
    private readonly story = inject(StoryStateService);
    private readonly serverClock = inject(ServerClock);
    private readonly crashReports = inject(CrashReportService);

    private readonly _record = signal<PmdRestaurantRecord>(restaurantRecordOf(undefined));
    /** The last record read or written — for dialogs that want it synchronously. */
    readonly record = this._record.asReadonly();

    /**
     * The sign of the run on screen (R18): `undefined` while no run is (the
     * café is this save's own), `null` for a run hung with Spinda's name.
     */
    private readonly _runSign = signal<string | null | undefined>(undefined);

    /**
     * The café's name — THE one signal every surface reads (R18): the title
     * and day cards, the HUD, the results, the run summary, the records board
     * and the facade on the Guild Grounds. While a run is on screen it is
     * that run's sign — in a party the HOST's café (doc 45 §13.4: the host
     * owns the run), hung through the session — and otherwise this save's own.
     * Null is Spinda's own name, which the surface translates
     * (`CAFE_NAME_DEFAULT_KEY`): a name is never an i18n key, and the default
     * is never a stored string.
     */
    readonly cafeName = computed<string | null>(() => {
        const run = this._runSign();
        return run !== undefined ? run : (this._record().cafeName ?? null);
    });

    /** The café scene: the run on screen now carries this sign — `undefined` once none is. */
    showRunSign(sign: string | null | undefined): void {
        this._runSign.set(sign);
    }

    /**
     * Per run id, what the days settled in THIS session saw. In memory on
     * purpose: a resumed run's summary covers the days played since, and
     * nothing here is a number anybody is paid by.
     */
    private readonly runNotes = new Map<string, RestaurantRunNotes>();

    runNotesFor(runId: string): RestaurantRunNotes {
        return this.runNotes.get(runId) ?? { bestCombo: 0, milestones: [], questsDone: [] };
    }

    /**
     * The record as of the game day, its budget rolled over. Read-only unless
     * the game-day heal moved the budget's stamp (a device-local key from
     * before #1453, ahead of New York), which is persisted on this read:
     * unpersisted, it reads as "today" again after the next rollover and
     * that day's Poké counts against two budgets.
     */
    async load(): Promise<PmdRestaurantRecord> {
        const now = this.serverClock.now();
        const stored = restaurantRecordOf((await this.save.getTownRecords()).restaurant);
        let healed = healRestaurantRecord(stored, now);
        if (healed !== stored) {
            healed = await this.save.mutateTownRecords(current => {
                const raw = restaurantRecordOf(current.restaurant);
                const restaurant = healRestaurantRecord(raw, now);
                return { patch: restaurant === raw ? {} : { restaurant }, result: restaurant };
            });
        }
        const record = restaurantRecordForDay(healed, gameDayKey(now));
        this._record.set(record);
        return record;
    }

    /**
     * Settle the day `state` just closed (`phase === 'ended'`) for the local
     * chef: its whole share goes into the wallet, in a run too, and surviving
     * day 10 adds the bonus. `serviceKey` is the one-day service's id — a run
     * keys itself (`runId:day`), and the Weekly Shift, named by `weekly`,
     * passes `weeklyServiceKey`. Returns exactly what happened, for the
     * results.
     *
     * A save that cannot be written does not reject: the closed day is kept
     * beside the save (`unrecorded-days.ts`), settled on the next walk in or
     * the next closed day, and the payout says it is `late`.
     */
    async settle(state: KitchenState, serviceKey: string, weekly?: WeeklyShiftEnd): Promise<RestaurantPayout> {
        if (weekly?.devTouched) return this.unkeptWeekly(weekly.week);
        const week = weekly?.week;
        let payout: RestaurantPayout;
        try {
            await this.settleUnrecorded();
            payout = await this.recordDay(state, serviceKey, week);
        } catch (error) {
            this.crashReports.reportRejection('restaurant/settle-day')(error);
            const day: UnrecordedDay = { key: dayKeyOf(state, serviceKey), state, serviceKey, ...(week ? { week } : {}) };
            if (!keepUnrecordedDay(day)) this.unstoredDays = [...this.unstoredDays.filter(row => row.key !== day.key), day];
            // Worked out on the record last read, for the amount alone: what
            // else the day earns is said, and given, once it is recorded.
            const due = closeDayOn(this._record(), state, serviceKey, week, this.serverClock.now()).payout;
            const { share, capped, fresh, paid, runTotal, run, stale } = due;
            const level = cafeLevel(this._record().xp);
            const nothingElse = { starItem: null, levelBefore: level, levelAfter: level, newBest: false };
            return { share, capped, fresh, paid, runTotal, run, stale, ...nothingElse, ...(paid > 0 ? { late: true as const } : {}) };
        }
        // The day is on the ledger whatever happens here, so a credit that
        // fails is late, not lost: the results say so, and the next café
        // payment or walk in delivers it.
        const landed = await this.deliverOwed().then(() => true, (error: unknown) => {
            this.crashReports.reportRejection('restaurant/deliver-owed')(error);
            return false;
        });
        return landed || payout.paid === 0 ? payout : { ...payout, late: true };
    }

    /** Unrecorded days the device would not store: kept while the tab is open. */
    private unstoredDays: readonly UnrecordedDay[] = [];

    /** Settle every day that closed while the save could not be written. Rejects while it still cannot. */
    private async settleUnrecorded(): Promise<void> {
        for (const day of [...unrecordedDays(), ...this.unstoredDays]) {
            await this.recordDay(day.state, day.serviceKey, day.week);
            dropUnrecordedDay(day.key);
            this.unstoredDays = this.unstoredDays.filter(row => row.key !== day.key);
        }
    }

    /** Write a closed day to the ledger, with what the wallet is owed for it, and grant its items. */
    private async recordDay(state: KitchenState, serviceKey: string, week: string | undefined): Promise<RestaurantPayout> {
        const run = state.run;
        const now = this.serverClock.now();
        const owedId = mintId('cafe-');
        const { payout, record, earned } = await this.save.mutateTownRecords(current => {
            const closed = closeDayOn(restaurantRecordOf(current.restaurant), state, serviceKey, week, now);
            const next = owePoke(closed.record, owedId, closed.payout.paid);
            return { patch: { restaurant: next }, result: { ...closed, record: next } };
        });
        this._record.set(record);
        if (run) {
            const notes = this.runNotesFor(run.id);
            this.runNotes.set(run.id, {
                bestCombo: Math.max(notes.bestCombo, state.score.bestCombo),
                milestones: [...notes.milestones, ...(payout.milestones ?? [])],
                questsDone: [...notes.questsDone, ...(payout.questsDone ?? [])],
            });
        }
        this.grantMilestoneFurniture(earned);
        if (payout.starItem) {
            // Not interactive: the results dialog is about to open, and an
            // item with nowhere to go is owed and re-offered at the next drain.
            void this.grants.grant({
                id: `restaurant:${dayKeyOf(state, serviceKey)}:stars`,
                itemId: payout.starItem,
                qty: 1,
                source: 'restaurant',
            });
        }
        return payout;
    }

    /** A Weekly Shift Dev tools touched: no pay, no best, and the week's paid try still unspent. */
    private async unkeptWeekly(week: string): Promise<RestaurantPayout> {
        const record = await this.load().catch(() => this._record());
        const level = cafeLevel(record.xp);
        return {
            share: 0,
            capped: 0,
            fresh: false,
            paid: 0,
            runTotal: null,
            run: null,
            stale: 0,
            starItem: null,
            levelBefore: level,
            levelAfter: level,
            newBest: false,
            weekly: { kept: false, best: weeklyBestOf(record, week), newBest: false },
        };
    }

    /** api-time answered for a Weekly Shift best (`answerWeeklyBest`): it is not sent again. */
    async answerWeeklyBest(week: string, best: RestaurantWeeklyBest, account: number, board: 'sent' | 'closed'): Promise<void> {
        const record = await this.save.mutateTownRecords(current => {
            const was = restaurantRecordOf(current.restaurant);
            const next = answerWeeklyBest(was, week, best, account, board);
            return { patch: next === was ? {} : { restaurant: next }, result: next };
        });
        this._record.set(record);
    }

    /**
     * Walking into the café (§16.4): pay everything the save is still owed.
     * That is a day that closed while the save could not be written, every
     * bank from before each day paid as it closed, whatever its age, and a
     * payment whose credit never landed. Returns the Poké paid, 0 when
     * nothing was owed.
     */
    async payOwed(): Promise<number> {
        await this.settleUnrecorded();
        const owedId = mintId('cafe-');
        const record = await this.save.mutateTownRecords(current => {
            const was = restaurantRecordOf(current.restaurant);
            const old = payOldBanks(was);
            const next = owePoke(old.record, owedId, old.pay);
            return { patch: next === was ? {} : { restaurant: next }, result: next };
        });
        this._record.set(record);
        return this.deliverOwed();
    }

    /**
     * A run that ended outside a day's settle — *Close the café* in planning
     * (`status: 'retired'`). Its days are paid already, so this adds nothing
     * but an old bank not yet paid, records the run and takes its checkpoint
     * off the Continue row. Idempotent.
     */
    async settleRetired(state: KitchenState, now = this.serverClock.now()): Promise<RestaurantRetirePayout> {
        const run = state.run;
        const none: RestaurantRetirePayout = { total: 0, earned: 0, newBestRun: false, milestones: [] };
        if (!run || run.status !== 'retired') return none;
        await this.settleUnrecorded();
        const owedId = mintId('cafe-');
        const { record, result, earned } = await this.save.mutateTownRecords(current => {
            const old = payOldBanks(restaurantRecordOf(current.restaurant));
            const end = endRun(
                old.record,
                {
                    runId: run.id,
                    daysPlayed: run.ledger.length,
                    completed: false,
                    takings: run.ledger.reduce((sum, row) => sum + row.takings, 0),
                },
                now,
            );
            // Only a run whose pay was still open is settled here: a second
            // call finds none, and must not award again.
            const milestones = end.settled
                ? awardMilestones(end.record, milestoneFactsOf(state))
                : { record: end.record, earned: [] as MilestoneDef[] };
            const retired: RestaurantRetirePayout = {
                total: end.earned,
                earned: end.earned,
                newBestRun: end.newBestRun,
                milestones: milestones.earned.map(m => m.id),
            };
            const next = owePoke(milestones.record, owedId, old.pay);
            return { patch: { restaurant: next }, result: { record: next, result: retired, earned: milestones.earned } };
        });
        this._record.set(record);
        await this.deliverOwed().catch(this.crashReports.reportRejection('restaurant/deliver-owed'));
        this.grantMilestoneFurniture(earned);
        return result;
    }

    /** Café payments on their way to the wallet, one at a time (`deliverOwed`). */
    private deliveries: Promise<unknown> = Promise.resolve();

    /**
     * Put every payment the ledger owes in the wallet, and take it off the
     * ledger. Three writes, and a tab closed after any of them is safe: the
     * credit carries a receipt, the ledger row goes only after it, and the
     * receipt goes only after the row. One at a time, so no delivery reads
     * the ledger while another is between the last two. Resolves to the Poké
     * that reached the wallet now.
     */
    private deliverOwed(): Promise<number> {
        const run = async (): Promise<number> => {
            const owed = restaurantRecordOf((await this.save.getTownRecords()).restaurant).owed ?? [];
            if (owed.length === 0) return 0;
            const credited = await this.save.creditOwedPoke(owed);
            const ids = owed.map(row => row.id);
            // The Poké is in the wallet: a failure from here on is only a row
            // the next delivery clears.
            await this.clearDelivered(ids).catch(this.crashReports.reportRejection('restaurant/clear-owed'));
            return credited;
        };
        const queued = this.deliveries.then(run, run);
        this.deliveries = queued.catch(() => undefined);
        return queued;
    }

    private async clearDelivered(ids: readonly string[]): Promise<void> {
        const record = await this.save.mutateTownRecords(current => {
            const next = owedPaid(restaurantRecordOf(current.restaurant), ids);
            return { patch: { restaurant: next }, result: next };
        });
        this._record.set(record);
        await this.save.dropOwedPokeReceipts(ids);
    }

    /** A milestone's furniture, each piece under its own pay-once grant id. */
    private grantMilestoneFurniture(earned: readonly MilestoneDef[]): void {
        for (const milestone of earned) {
            for (const piece of milestone.furniture) {
                // Not interactive, for the day's reason: a dialog is opening,
                // and an item with nowhere to go is re-offered at the next drain.
                void this.grants.grant({
                    id: milestoneGrantId(milestone.id, piece.itemId),
                    itemId: piece.itemId,
                    qty: piece.qty,
                    source: 'restaurant',
                });
            }
        }
    }

    // ─── Spinda's board (§16.4) ───

    /**
     * Claim one of today's quests (the game day of `ServerClock.now()`).
     * The claim and a record or the budget's share are written first; then
     * the Poké is credited and an item granted under
     * `restaurant:quest:<dayKey>:<questId>` — its own pay-once key, so a
     * claim is one delivery however often it is pressed.
     */
    async claimQuest(questId: string): Promise<QuestClaimResult> {
        const dayKey = gameDayKey(this.serverClock.now());
        let outcome: QuestClaimResult;
        try {
            outcome = await this.save.mutateTownRecords(current => {
                const claim = claimQuest(restaurantRecordOf(current.restaurant), questId, dayKey);
                if (typeof claim === 'string') {
                    return { patch: {}, result: { ok: false, reason: claim } as QuestClaimResult };
                }
                this._record.set(claim.record);
                return {
                    patch: { restaurant: claim.record },
                    result: { ok: true, reward: claim.reward, paid: claim.paid } as QuestClaimResult,
                };
            });
        } catch (error) {
            this.crashReports.reportRejection('restaurant/claim-quest')(error);
            return { ok: false, reason: 'failed' };
        }
        if (!outcome.ok) return outcome;
        if (outcome.paid > 0) await this.save.earnMoney(outcome.paid);
        if (outcome.reward.kind === 'item') {
            await this.grants.grant({
                id: questGrantId(dayKey, questId),
                itemId: outcome.reward.itemId,
                qty: outcome.reward.qty,
                source: 'restaurant',
                interactive: true,
            });
        }
        return outcome;
    }

    /**
     * Buy a café cosmetic with Poké and wear it. The Poké goes first
     * (`spendMoney` is the affordability check); if the owned set then
     * refuses (bought in another tab meanwhile) the Poké is handed back.
     */
    async buyCosmetic(id: string): Promise<CafeCosmeticResult> {
        const def = getCafeCosmetic(id);
        if (!def) return { ok: false, reason: 'unknown' };
        const before = addCafeCosmetic(this._record(), id);
        if (typeof before === 'string') return { ok: false, reason: before };
        if (!(await this.save.spendMoney(def.price))) return { ok: false, reason: 'poor' };
        try {
            const result = await this.save.mutateTownRecords(current => {
                const next = addCafeCosmetic(restaurantRecordOf(current.restaurant), id);
                if (typeof next === 'string') return { patch: {}, result: next };
                this._record.set(next);
                return { patch: { restaurant: next }, result: 'ok' as const };
            });
            if (result === 'ok') return { ok: true };
            await this.save.earnMoney(def.price);
            return { ok: false, reason: result };
        } catch (error) {
            this.crashReports.reportRejection('restaurant/buy-cosmetic')(error);
            await this.save.earnMoney(def.price);
            return { ok: false, reason: 'failed' };
        }
    }

    /** Wear an owned café cosmetic in its slot. */
    async wearCosmetic(id: string): Promise<CafeCosmeticResult> {
        try {
            return await this.save.mutateTownRecords(current => {
                const next = wearCafeCosmetic(restaurantRecordOf(current.restaurant), id);
                if (typeof next === 'string') {
                    return { patch: {}, result: { ok: false, reason: next } as CafeCosmeticResult };
                }
                this._record.set(next);
                return { patch: { restaurant: next }, result: { ok: true } as CafeCosmeticResult };
            });
        } catch (error) {
            this.crashReports.reportRejection('restaurant/wear-cosmetic')(error);
            return { ok: false, reason: 'failed' };
        }
    }

    /**
     * Dev tools → Café → *Unlock everything* (#4264 item 13): the top café
     * level, every dish, layout, record and cosmetic (`unlockEverything`),
     * written in one mutation. A developer's button only: the hub that calls
     * it is behind `DebugToolsService.canUseDevTools()`, and nothing a player
     * does reaches it.
     */
    async devUnlockEverything(): Promise<PmdRestaurantRecord> {
        const record = await this.save.mutateTownRecords(current => {
            const next = unlockEverything(restaurantRecordOf(current.restaurant));
            return { patch: { restaurant: next }, result: next };
        });
        this._record.set(record);
        return record;
    }

    /**
     * Rename this player's café (R18) — the lobby's Sign field, and the
     * host's own save when they hang a new sign in planning. `''` is
     * Spinda's own name back. The rule is `checkCafeName`, the machine's.
     */
    async renameCafe(raw: string): Promise<CafeRenameResult> {
        try {
            return await this.save.mutateTownRecords(current => {
                const next = renameCafe(restaurantRecordOf(current.restaurant), raw);
                if (typeof next === 'string') {
                    return { patch: {}, result: { ok: false, reason: next } as CafeRenameResult };
                }
                this._record.set(next);
                return {
                    patch: { restaurant: next },
                    result: { ok: true, name: next.cafeName ?? null } as CafeRenameResult,
                };
            });
        } catch (error) {
            this.crashReports.reportRejection('restaurant/rename-cafe')(error);
            return { ok: false, reason: 'failed' };
        }
    }

    /**
     * Keep the menu and theme this player last set as a Zosma café's head
     * chef (#4189, doc 75 §2.4): what the next café they take starts with.
     * The name is `renameCafe`'s, the one café name a player has.
     */
    async saveZosmaPreset(preset: { menu: readonly string[]; theme: string }): Promise<void> {
        const record = await this.save.mutateTownRecords(current => {
            const next = setZosmaPreset(restaurantRecordOf(current.restaurant), preset);
            return { patch: { restaurant: next }, result: next };
        });
        this._record.set(record);
    }

    // ─── the Zosma café's meal and wage (#4189, doc 75 §2.6, §4.3) ───

    /**
     * This player ate `dish` at a Zosma café: the meal stamp, replacing any
     * meal before it (one food-buff slot). The Poké is the caller's to have
     * spent first (`ZosmaCafeMealService`).
     */
    async eatMeal(dish: string): Promise<void> {
        const dayKey = gameDayKey(this.serverClock.now());
        const record = await this.save.mutateTownRecords(current => {
            const was = restaurantRecordOf(current.restaurant);
            const next = eatMeal(was, dish, dayKey);
            return { patch: next === was ? {} : { restaurant: next }, result: next };
        });
        this._record.set(record);
    }

    /**
     * Spend the meal stamp for an expedition's first floor (Well rested's
     * shape, `TownRecordsService.takeRested`): the dish once, when it was
     * eaten within `BALANCE.cafeMeal.validGameDays` game days, and the stamp
     * cleared in the same mutation either way. `null` with no meal to take.
     */
    async takeMeal(): Promise<string | null> {
        const today = gameDayKey(this.serverClock.now());
        const { record, dish } = await this.save.mutateTownRecords(current => {
            const was = restaurantRecordOf(current.restaurant);
            const taken = takeMeal(was, today);
            return { patch: taken.record === was ? {} : { restaurant: taken.record }, result: taken };
        });
        this._record.set(record);
        return dish;
    }

    /**
     * One dish this player cooked as crew was served to someone else (§2.6):
     * the wage, under today's cap, tallied and then paid. Returns the Poké
     * paid (0 at the cap). Tally first, so a reload between the two loses a
     * wage rather than paying it twice.
     */
    async creditWage(): Promise<number> {
        const dayKey = gameDayKey(this.serverClock.now());
        const { record, credited } = await this.save.mutateTownRecords(current => {
            const was = restaurantRecordOf(current.restaurant);
            const paid = creditWage(was, dayKey);
            return { patch: paid.record === was ? {} : { restaurant: paid.record }, result: paid };
        });
        this._record.set(record);
        if (credited > 0) await this.save.earnMoney(credited);
        return credited;
    }

    /** Keep a run's checkpoint on this player's save (§13.4) — planning's start, and the doors opening. */
    async saveCheckpoint(checkpoint: RestaurantCheckpoint): Promise<void> {
        const record = await this.save.mutateTownRecords(current => {
            const next = keepRunCheckpoint(restaurantRecordOf(current.restaurant), checkpoint);
            return { patch: { restaurant: next }, result: next };
        });
        this._record.set(record);
    }

    /**
     * Spinda's tutorial shift is done (§5.3): the café's own flag, and the
     * feature's beat — the shift is that beat's single writer, so the café is
     * remembered for good whatever the gate reads later.
     */
    async completeTutorial(): Promise<void> {
        const record = await this.save.mutateTownRecords(current => {
            const next: PmdRestaurantRecord = { ...restaurantRecordOf(current.restaurant), tutorialDone: true };
            return { patch: { restaurant: next }, result: next };
        });
        this._record.set(record);
        await this.story.markBeat(getTownFeature('restaurant').beat);
    }
}

/** A run's café meal is the one this record holds. Provided once, in `app.config.ts`. */
export function provideRunMeal(): Provider {
    return { provide: RUN_MEAL, useExisting: RestaurantRecordsService };
}
