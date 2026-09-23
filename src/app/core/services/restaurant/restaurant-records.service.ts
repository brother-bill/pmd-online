import { Injectable, inject, signal } from '@angular/core';
import { localDayKey } from '@singularity/pmd-contracts';
import { SaveService } from '../save/save.service';
import { ItemGrantService } from '../grant/item-grant.service';
import { StoryStateService } from '../story/story-state.service';
import { getTownFeature } from '../../../shared/config/town-features';
import type { KitchenState } from '../../../shared/lib/kitchen/kitchen-machine';
import type { RestaurantCheckpoint } from '../../../shared/lib/kitchen/kitchen-run';
import {
    bankDay,
    bankTotal,
    keepRunCheckpoint,
    payRun,
    payStaleBanks,
    restaurantRecordForDay,
    restaurantRecordOf,
    settleDay,
    type PmdRestaurantRecord,
    type RestaurantPayout,
} from '../../../shared/lib/economy/restaurant-records';

/**
 * Spinda's Café's face onto `pmdTownRecords.restaurant` (doc 45 §7.3) — the
 * `TownRecordsService` pattern: a FACADE, not an owner. `SaveService` owns the
 * document and every write here goes through its serialised
 * `mutateTownRecords`; the rules are the pure functions in
 * `shared/lib/economy/restaurant-records.ts`.
 *
 * **Exactly once.** The pay-once key (a one-day service's id, or
 * `runId:day`) is written to the ledger INSIDE the same mutation that
 * computes the share, and only then is the Poké credited. A reload between
 * the two loses that day's pay rather than doubling it — the direction every
 * other ledger in this save errs in. The 3★ item goes through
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

    private readonly _record = signal<PmdRestaurantRecord>(restaurantRecordOf(undefined));
    /** The last record read or written — for dialogs that want it synchronously. */
    readonly record = this._record.asReadonly();

    async load(now = new Date()): Promise<PmdRestaurantRecord> {
        const records = await this.save.getTownRecords();
        const record = restaurantRecordForDay(restaurantRecordOf(records.restaurant), localDayKey(now));
        this._record.set(record);
        return record;
    }

    /**
     * Settle the day `state` just closed (`phase === 'ended'`) for the local
     * chef: a one-day service pays its share now; a run day banks it, and
     * pays the whole bank if the day ended the run (lost, or day 10
     * survived). `serviceKey` is the one-day service's id — a run keys
     * itself (`runId:day`). Returns exactly what happened, for the results.
     */
    async settle(state: KitchenState, serviceKey: string, now = new Date()): Promise<RestaurantPayout> {
        const run = state.run;
        const dayKey = localDayKey(now);
        const key = run ? `${run.id}:${run.day}` : serviceKey;
        const outcome = {
            key,
            blueprintId: state.blueprintId,
            takings: state.score.takings,
            stars: state.score.stars,
            chefs: state.chefs.length,
        };
        const payout = await this.save.mutateTownRecords(current => {
            let record = restaurantRecordOf(current.restaurant);
            let stale = 0;
            if (run) {
                const staleBanks = payStaleBanks(record, run.id, dayKey);
                record = staleBanks.record;
                stale = staleBanks.pay;
            }
            const day = settleDay(record, outcome, dayKey);
            record = day.record;
            let bank: number | null = null;
            let runPaid: RestaurantPayout['run'] = null;
            if (run) {
                if (day.fresh) record = bankDay(record, run.id, run.day, day.share, dayKey);
                bank = bankTotal(record, run.id);
                if (run.status === 'lost' || run.status === 'complete') {
                    const end = payRun(
                        record,
                        {
                            runId: run.id,
                            daysPlayed: run.day,
                            completed: run.status === 'complete',
                            takings: run.ledger.reduce((sum, row) => sum + row.takings, 0),
                        },
                        now,
                    );
                    record = end.record;
                    if (end.pay > 0 || end.banked > 0) {
                        runPaid = {
                            pay: end.pay,
                            banked: end.banked,
                            mult: end.mult,
                            completed: run.status === 'complete',
                            newBestRun: end.newBestRun,
                        };
                    }
                    bank = null;
                }
            }
            const paid = (run ? (runPaid?.pay ?? 0) : day.share) + stale;
            const result: RestaurantPayout = {
                share: day.share,
                capped: day.capped,
                fresh: day.fresh,
                paid,
                bank,
                run: runPaid,
                stale,
                starItem: day.starItem,
                levelBefore: day.levelBefore,
                levelAfter: day.levelAfter,
                newBest: day.newBest,
            };
            return { patch: { restaurant: record }, result: { payout: result, record } };
        });
        this._record.set(payout.record);
        if (payout.payout.paid > 0) await this.save.earnMoney(payout.payout.paid);
        if (payout.payout.starItem) {
            // Not interactive: the results dialog is about to open, and an
            // item with nowhere to go is owed and re-offered at the next drain.
            void this.grants.grant({
                id: `restaurant:${key}:stars`,
                itemId: payout.payout.starItem,
                qty: 1,
                source: 'restaurant',
            });
        }
        return payout.payout;
    }

    /**
     * A run that ended outside a day's settle — *Close the café* in planning
     * (`status: 'retired'`): its bank pays at the multiplier for the days
     * served (§13.1). Idempotent: a paid run has no bank left to pay.
     */
    async settleRetired(state: KitchenState, now = new Date()): Promise<number> {
        const run = state.run;
        if (!run || run.status !== 'retired') return 0;
        const { pay, record } = await this.save.mutateTownRecords(current => {
            const end = payRun(
                restaurantRecordOf(current.restaurant),
                {
                    runId: run.id,
                    daysPlayed: run.ledger.length,
                    completed: false,
                    takings: run.ledger.reduce((sum, row) => sum + row.takings, 0),
                },
                now,
            );
            return { patch: { restaurant: end.record }, result: { pay: end.pay, record: end.record } };
        });
        this._record.set(record);
        if (pay > 0) await this.save.earnMoney(pay);
        return pay;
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
