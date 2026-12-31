import { Injectable, inject, type Provider } from '@angular/core';
import { RUN_REST } from './run-provisions';
import { DAILY_POOLS_FROM_DAY, dailyJobsFor, gameDayKey, healGameDayStamp, parseDayKey, type Mission } from '@singularity/pmd-contracts';
import { SaveService } from '../save/save.service';
import type { PmdTownRecords } from '../database/database.service';
import { ServerClock } from '../clock/server-clock.service';
import { emptyFishingRecord, fishingRecordForDay } from '../../../shared/lib/fishing-records/fishing-records';
import type { PmdFishingRecord } from '../../../shared/types/records/fishing';
import {
    dojoRecordForDay,
    dojoTicketsFor,
    earnDojoTickets,
    emptyDojoRecord,
    recordSparGame,
    spendDojoTickets,
    refundDojoTickets,
    ticketsEarnableToday,
    type DojoOutcome,
    type PmdDojoRecord,
} from '../../../shared/lib/records/dojo-tickets';
import {
    digPlayed,
    digResult,
    emptyDailyRecord,
    recordDailyDig,
    type DailyDigOutcome,
    type PmdDailyRecord,
} from '../../../shared/lib/records/daily-records';
import {
    beginSeededAttempt,
    checkpointSeededAttempt,
    finishSeededAttempt,
    seededRecordOf,
    withoutEarlierFloors,
    settleSeededEnd,
    type PmdSeededRecord,
    type SeededAttempt,
    type SeededCheckpoint,
    type SeededMode,
    type SeededResult,
    type SeededResultRecording,
} from '../../../shared/lib/records/seeded-records';
import {
    receivedGoodsOf,
    withReceived,
    type ReceivedGoods,
    type ReceivedGoodsRecord,
} from '../../../shared/lib/records/received-goods';
import { postedJobIds } from '../../../shared/lib/records/daily-board';
import { daysBetweenKeys, emptyGardenRecord } from '../../../shared/lib/garden/garden';
import type { PmdGardenRecord } from '../../../shared/types/records/garden';
import { pickupStamps } from '../../../shared/lib/camp-pickups/camp-pickups';
import type { PickupStamps } from '../../../shared/types/records/pickups';
import { BALANCE } from '../../../shared/config/balance.config';
import { dungeonClearsOf, withDungeonClear, type ClearedRun } from '../../../shared/lib/records/dungeon-clears';
import { foodRestockOf, withFoodRestock } from '../../../shared/lib/records/food-restock';
import { DOJO_BELTS } from '../../../shared/config/dojo/dojo.config';
import type { DojoBout } from '../../../shared/config/dojo/dojo.config';

/** What one bout's tickets actually came to, after the daily cap. */
export interface DojoTicketCredit {
    ticketsEarned: number;
    /** Tickets the daily cap withheld — shown, never silently dropped. */
    ticketsCapped: number;
}

/** What one won bout actually paid, for the results screen. */
export interface DojoWinCredit extends DojoTicketCredit {
    /** Belt awarded by this win, or null (already held / repeat clear). */
    beltEarned: string | null;
    firstClear: boolean;
    firstClearItem?: { itemId: string; qty: number };
}

/**
 * Town-facility records (doc 19) — the dojo's, the pond's and the daily
 * cycle's face onto `pmdTownRecords`.
 *
 * This is a FACADE, not an owner: `SaveService` owns the document (doc 09 §1
 * single choke point) and every write here goes through its serialised
 * `mutateTownRecords`, so a dojo win cannot land on a snapshot the registry
 * or the yard has already moved on from. This service used to read and write
 * through a second copy of that pair on `DatabaseService`, which is exactly
 * how two town features came to clobber each other.
 *
 * Local-only and offline by construction: nothing here reads the network, so
 * a player with the server down still earns belts and tickets on schedule.
 * Nothing a peer asserts reaches this service (MP-1) — the dojo writes only
 * what the LOCAL simulation resolved.
 *
 * Every day key here is the GAME day (02:00 America/New_York, owner
 * decision #1453; `game-day.ts` in pmd-contracts states the rule), read off
 * `ServerClock` — the server's clock once synced, this device's before. The
 * dojo's and the pond's caps and the bed derive it from `ServerClock.now()`;
 * the daily record's key arrives as an argument, from the daily cycle.
 *
 * **Heal write-back.** A cap stamp written before #1453 is a device-local
 * day, which east of New York runs AHEAD of the game day. The pure
 * `*ForDay` readers clamp such a stamp to today; a read here that sees the
 * clamp move a stamp persists it there and then. Unpersisted, the old stamp
 * would read as "today" again after the next rollover, and the tickets it
 * counted would count against a second day's cap.
 *
 * The RULES are pure functions elsewhere — tickets in
 * shared/lib/records/dojo-tickets.ts, the pond Log in fishing-records.ts;
 * this service only reads and upserts the single doc.
 */
@Injectable({ providedIn: 'root' })
export class TownRecordsService {
    private readonly save = inject(SaveService);
    private readonly clock = inject(ServerClock);

    /**
     * The dojo record as of now, its stamp healed. Read-only unless the heal
     * moved the stamp, which is persisted on this read (heal write-back,
     * above).
     */
    async dojo(): Promise<PmdDojoRecord> {
        const now = this.clock.now();
        const stored = storedDojo(await this.save.getTownRecords());
        const healed = dojoRecordForDay(stored, now);
        if (healed === stored) return healed;
        return this.save.mutateTownRecords(current => {
            const before = storedDojo(current);
            const dojo = dojoRecordForDay(before, now);
            return { patch: dojo === before ? {} : { dojo }, result: dojo };
        });
    }

    /**
     * Tickets still earnable today. Rolls the counter over when the day key
     * moved — read-only here (bar a heal, see `dojo()`), so a player who
     * never wins does not write a doc just by opening the dialog.
     */
    async dojoTicketsRemainingToday(): Promise<number> {
        const now = this.clock.now();
        return ticketsEarnableToday(await this.dojo(), now);
    }

    /**
     * Record a won bout: tickets (under the daily EARN cap), the belt on
     * first clear, and the clear count. Returns exactly what was paid, so
     * the results screen reports the truth rather than the intent — a
     * capped-out player must SEE that the cap ate the tickets.
     */
    async recordDojoWin(bout: DojoBout): Promise<DojoWinCredit> {
        const now = this.clock.now();
        return this.save.mutateTownRecords(current => {
            const dojo = dojoRecordForDay(storedDojo(current), now);
            const award = earnDojoTickets(dojo, dojoTicketsFor('win'), now);

            const firstClear = !dojo.firstClearedAt[bout.id];
            const beltEarned = dojo.belts.includes(bout.belt) ? null : bout.belt;
            // Belts stay in ladder order, so "highest belt" is the last entry
            // no matter which order the bouts were actually cleared in.
            const belts = beltEarned
                ? DOJO_BELTS.filter(belt => belt === beltEarned || dojo.belts.includes(belt))
                : dojo.belts;

            return {
                patch: {
                    dojo: {
                        ...award.record,
                        belts: [...belts],
                        clears: {
                            ...dojo.clears,
                            [bout.id]: (dojo.clears[bout.id] ?? 0) + 1,
                        },
                        firstClearedAt: firstClear
                            ? { ...dojo.firstClearedAt, [bout.id]: now.toISOString() }
                            : dojo.firstClearedAt,
                        // Beating him is what makes him stay (doc 20 §8): the
                        // visitor becomes a resident the moment somebody takes
                        // him seriously.
                        marowakResident: dojo.marowakResident || bout.id === 'marowak-first',
                    },
                },
                result: {
                    ticketsEarned: award.granted,
                    ticketsCapped: award.capped,
                    beltEarned,
                    firstClear,
                    ...(firstClear && bout.firstClearItem
                        ? { firstClearItem: bout.firstClearItem }
                        : {}),
                } satisfies DojoWinCredit,
            };
        });
    }

    /**
     * Pay an outcome that is not a spar game: a lost maze, or the test
     * API's ticket shortcut (owner's call, 2026-09-28: a loss and a draw pay
     * `dojoTicketsPerLoss`, a win `dojoTicketsPerWin`). Tickets only, under
     * the same daily EARN cap as a maze win; no belt, no clear count, no
     * prize — those are a won maze's, and `recordDojoWin` is their one door.
     * A spar game is `recordSparOutcome`'s, which pays the same way and
     * also counts the game.
     *
     * A forfeit never reaches here: walking off the mat is not a loss, and
     * the callers are what keep it that way.
     */
    async recordDojoOutcome(outcome: DojoOutcome): Promise<DojoTicketCredit> {
        return this.creditDojoOutcome(outcome, false);
    }

    /**
     * Pay one spar game from one fighter's side, and count it on the spar
     * record (doc 25 §4.6) in the same write. The tally counts every game
     * played, whatever the daily ticket cap withheld. Same forfeit rule as
     * `recordDojoOutcome`: walking out is neither a loss nor a game.
     */
    async recordSparOutcome(outcome: DojoOutcome): Promise<DojoTicketCredit> {
        return this.creditDojoOutcome(outcome, true);
    }

    private creditDojoOutcome(outcome: DojoOutcome, spar: boolean): Promise<DojoTicketCredit> {
        const now = this.clock.now();
        return this.save.mutateTownRecords(current => {
            const dojo = dojoRecordForDay(storedDojo(current), now);
            const award = earnDojoTickets(dojo, dojoTicketsFor(outcome), now);
            return {
                patch: { dojo: spar ? recordSparGame(award.record, outcome) : award.record },
                result: {
                    ticketsEarned: award.granted,
                    ticketsCapped: award.capped,
                } satisfies DojoTicketCredit,
            };
        });
    }

    /**
     * Spend from the one dojo ticket balance — sparring's cost, and whatever
     * else comes to cost a ticket. Returns the record AFTER the attempt plus
     * whether it went through; the refusal is the record coming back
     * unchanged, so a caller that ignores `spent` still cannot overdraw.
     */
    async spendDojoTickets(count = 1): Promise<{ record: PmdDojoRecord; spent: boolean }> {
        const now = this.clock.now();
        return this.save.mutateTownRecords<{ record: PmdDojoRecord; spent: boolean }>(current => {
            const stored = storedDojo(current);
            const dojo = dojoRecordForDay(stored, now);
            const { record, spent } = spendDojoTickets(dojo, count);
            // Declining writes nothing at all — the refusal IS the record
            // coming back unchanged — bar a heal of the stamp it read.
            return { patch: record === stored ? {} : { dojo: record }, result: { record, spent } };
        });
    }

    /**
     * Credit back a spend whose match never happened (doc 39 §2.11 — the
     * opener's `dojoStart` was never acknowledged, so the spar aborted).
     * Same ledger as `spendDojoTickets`: the compensating half of the one
     * invariant that a ticket is spent BEFORE any match can exist.
     */
    async refundDojoTickets(count = 1): Promise<PmdDojoRecord> {
        const now = this.clock.now();
        return this.save.mutateTownRecords<PmdDojoRecord>(current => {
            const stored = storedDojo(current);
            const record = refundDojoTickets(dojoRecordForDay(stored, now), count);
            return { patch: record === stored ? {} : { dojo: record }, result: record };
        });
    }

    // ─── the Kecleon Mart's food delivery (owner 2026-12-04) ───

    /**
     * A dungeon clear brings the green counter a new delivery
     * (`food-restock.ts`), replacing the last one. `runSeed` is the cleared
     * run's: a second call for the same run writes nothing. The game day
     * (`ServerClock.now()`, like the dojo's and the pond's) counts the
     * day's deliveries, which is what prices a further one higher. Kept on
     * `shopRefreshes.food`, beside the paid refreshes' day counts, which it
     * leaves as they are.
     */
    async recordFoodRestock(runSeed: number): Promise<void> {
        const today = gameDayKey(this.clock.now());
        await this.save.mutateTownRecords(current => {
            const before = foodRestockOf(current.shopRefreshes);
            const food = withFoodRestock(before, runSeed, today);
            if (food === before) return { patch: {}, result: undefined };
            const refreshes = current.shopRefreshes ?? { dateUtc: '', counts: {} };
            return { patch: { shopRefreshes: { ...refreshes, food } }, result: undefined };
        });
    }

    // ─── dungeon clears (doc 105 §4) ───

    /**
     * `run` cleared its dungeon: one more, once for each run
     * (`dungeon-clears.ts`). `clearedBefore` is the save's own word from
     * before this run, so call it before the clear is recorded there.
     */
    async recordDungeonClear(run: ClearedRun, clearedBefore: boolean): Promise<void> {
        await this.save.mutateTownRecords(current => {
            const dungeonClears = withDungeonClear(current.dungeonClears, run, clearedBefore);
            return { patch: dungeonClears ? { dungeonClears } : {}, result: undefined };
        });
    }

    /** The clears counted for a dungeon: 0 for one not cleared since the count began. */
    async dungeonClears(dungeonId: string): Promise<number> {
        return dungeonClearsOf((await this.save.getTownRecords()).dungeonClears, dungeonId);
    }

    // ─── daily one-shots (doc 21 §4) ───

    /**
     * The daily record as stored. Read-only, so opening the casino's Daily
     * Dig tab never writes a document by itself.
     *
     * Deliberately NOT rolled over by day here, unlike `dojo()`: its key
     * arrives as an argument, from the daily cycle that keys the rest of
     * the day's content, rather than being derived here
     * (`daily-records.ts` states the rule).
     */
    async daily(): Promise<PmdDailyRecord> {
        const records = await this.save.getTownRecords();
        return { ...emptyDailyRecord(), ...(records.daily ?? {}) };
    }

    /** Has today's Dig already been played, per the record we hold? */
    async dailyDigPlayed(dayKey: string): Promise<boolean> {
        return digPlayed(await this.daily(), dayKey);
    }

    /** What the recorded Dig for a day scored and paid, or null for no row. */
    async dailyDigResult(dayKey: string) {
        return digResult(await this.daily(), dayKey);
    }

    /**
     * Record a finished Daily Dig round, and report whether this caller owes
     * the player the prize.
     *
     * `pay` comes back true exactly once per day, and only for a band that
     * pays something: a day that already has a row is left alone, so a
     * second dialog (another tab, a reopen mid-credit) neither replaces a
     * score nor buys a second payout. The credit itself is the caller's to
     * apply, because it lands in the bag and the wallet, which are
     * SaveService's documents, not this one's.
     *
     * Recording happens BEFORE the credit, on purpose: the failure mode of
     * that order is a prize lost to a crash mid-claim, and the failure mode
     * of the other order is a prize paid twice. In a client-authoritative
     * economy the second is the one that matters.
     */
    async recordDailyDig(
        outcome: DailyDigOutcome,
    ): Promise<{ record: PmdDailyRecord; pay: boolean }> {
        return this.save.mutateTownRecords(current => {
            const before = { ...emptyDailyRecord(), ...(current.daily ?? {}) };
            const { record, pay } = recordDailyDig(before, outcome);
            // A refused re-record writes nothing at all — `recordDailyDig`
            // hands the SAME object back when the day already has a row, so
            // identity is the refusal. A round that scored nothing still
            // writes: it is the row that says today has been played.
            const changed = record !== before;
            return { patch: changed ? { daily: record } : {}, result: { record, pay } };
        });
    }

    /**
     * The seeded runs' record (doc 87 §4.4, SR-3), read tolerantly
     * (`seededRecordOf`). Read-only.
     */
    async seeded(): Promise<PmdSeededRecord> {
        return seededRecordOf((await this.daily()).seeded);
    }

    /**
     * `seeded()` once a day or week that started again has let go of what was
     * played on its earlier floors (`withoutEarlierFloors`, doc 87 §12),
     * written so that a fresh attempt may begin.
     */
    async seededNow(now: Parameters<typeof withoutEarlierFloors>[1], build: number): Promise<PmdSeededRecord> {
        return this.mutateSeeded(record => {
            const settled = withoutEarlierFloors(record, now, build);
            return { record: settled, result: settled };
        });
    }

    /**
     * Begin a seeded attempt (`beginSeededAttempt`): true when it began,
     * false when the record refused it (the daily already played or in play
     * today, the weekly's attempt of this week in play). A refusal writes
     * nothing. The caller starts the run only on true.
     */
    async beginSeededAttempt(mode: SeededMode, attempt: SeededAttempt): Promise<boolean> {
        return this.mutateSeeded(record => {
            const next = beginSeededAttempt(record, mode, attempt);
            return { record: next.record, result: next.began };
        });
    }

    /** Fold a floor's checkpoint into the attempt in play (`checkpointSeededAttempt`). */
    async checkpointSeededAttempt(
        mode: SeededMode,
        key: string,
        checkpoint: SeededCheckpoint,
        elapsedMs: number,
    ): Promise<void> {
        await this.mutateSeeded(record => ({
            record: checkpointSeededAttempt(record, mode, key, checkpoint, elapsedMs),
            result: undefined,
        }));
    }

    /**
     * Record a finished seeded attempt and close the one in play
     * (`finishSeededAttempt`). Returns the record as it stands after.
     */
    async finishSeededAttempt(mode: SeededMode, result: SeededResult): Promise<PmdSeededRecord> {
        return this.mutateSeeded(record => {
            const next = finishSeededAttempt(record, mode, result);
            return { record: next.record, result: next.record };
        });
    }

    /**
     * Settle a recorded attempt's end with the server's answer
     * (`settleSeededEnd`, SR-5). Returns the record as it stands after.
     */
    async settleSeededEnd(mode: SeededMode, recording: SeededResultRecording): Promise<PmdSeededRecord> {
        return this.mutateSeeded(record => {
            const next = settleSeededEnd(record, mode, recording);
            return { record: next, result: next };
        });
    }

    /**
     * One serialized read-modify-write of `daily.seeded`. An unchanged
     * record (the pure rules hand the same object back for a refusal)
     * writes nothing.
     */
    private mutateSeeded<T>(apply: (record: PmdSeededRecord) => { record: PmdSeededRecord; result: T }): Promise<T> {
        return this.save.mutateTownRecords(current => {
            const daily = { ...emptyDailyRecord(), ...(current.daily ?? {}) };
            const before = seededRecordOf(daily.seeded);
            const { record, result } = apply(before);
            return { patch: record === before ? {} : { daily: { ...daily, seeded: record } }, result };
        });
    }

    // ─── goods from other players (doc 100 §4.8) ───

    /** What came from other players, as stored. Read `PartyGoodsService` for the room left today. */
    async receivedGoods(): Promise<ReceivedGoodsRecord> {
        return receivedGoodsOf((await this.daily()).received);
    }

    /** Count and list `goods` that arrived, and hand the new record back. */
    async recordReceivedGoods(goods: readonly ReceivedGoods[]): Promise<ReceivedGoodsRecord> {
        const now = this.clock.now();
        return this.save.mutateTownRecords(current => {
            const daily = { ...emptyDailyRecord(), ...(current.daily ?? {}) };
            const before = receivedGoodsOf(daily.received);
            const received = withReceived(before, goods, now);
            return { patch: received === before ? {} : { daily: { ...daily, received } }, result: received };
        });
    }

    // ─── the daily jobs on this team's board (doc 05 §2) ───

    /**
     * Today's daily jobs for a team that has reached `reached`
     * (`dungeonsInReach`), and the one place both the bulletin board and the
     * Set Out gate get them. The jobs posted stay all day: what is new in
     * reach is added after them while there is room, and the list is kept.
     *
     * `taken` is the ids of the save's mission docs: a job already taken is
     * on the board whatever the record says.
     *
     * Before `DAILY_POOLS_FROM_DAY` it is the old board, less what is out of
     * reach, and nothing is written.
     */
    async postDailyJobs(reached: ReadonlySet<string>, taken: readonly string[]): Promise<Mission[]> {
        const day = this.clock.gameDay();
        if (day < DAILY_POOLS_FROM_DAY) return dailyJobsFor({ dateUtc: day, reached, posted: taken });
        return this.save.mutateTownRecords(current => {
            const posted = postedJobIds(current.daily?.board, day);
            const missions = dailyJobsFor({ dateUtc: day, reached, posted: [...posted, ...taken] });
            const jobs = missions.map(mission => mission.id);
            const same = jobs.length === posted.length && jobs.every((id, i) => id === posted[i]);
            return { patch: same ? {} : { daily: { ...current.daily, board: { day, jobs } } }, result: missions };
        });
    }

    /**
     * The game day the player last slept in their own bed (doc 31 §2.3, D2),
     * or undefined if they never have. Read-only — walking past a bed writes
     * nothing — bar a heal of a stamp ahead of today (`homeSleepWrite`).
     */
    async homeSleptDay(): Promise<string | undefined> {
        const today = gameDayKey(this.clock.now());
        const stored = (await this.save.getTownRecords()).home?.sleptDay;
        if (healGameDayStamp(stored, today) === stored) return stored;
        return this.save.mutateTownRecords(current => {
            const sleptDay = healGameDayStamp(current.home?.sleptDay, today);
            return { patch: homeSleepWrite(current, sleptDay), result: sleptDay };
        });
    }

    /**
     * Sleep: stamp today as slept, and report whether that ADVANCED anything.
     *
     * The day key is the game day (`ServerClock.now()`), like the dojo's and
     * the pond's caps: one boundary for everything (#1453). A stamp from
     * before that is a device-local day; one ahead of today's game day is a
     * night already slept, so it is healed to today and reports no advance.
     *
     * Idempotent within a day on purpose. A bed is a piece of furniture you
     * can press E at as often as you like; the SECOND nap of an afternoon is
     * not a second night, and `advanced: false` is what lets the scene say so
     * instead of quietly pretending time passed twice. D4's growth tick reads
     * the stamp, so a lie here would be a garden that grows by pressing a key.
     *
     * A night that advanced also marks the player Well rested (doc 58 §4.2,
     * item 5), in the same mutation: `home.rested = { day }`, spent by
     * `takeRested`. The nap guard above is the whole guard on that, too.
     */
    async recordHomeSleep(): Promise<{ sleptDay: string; advanced: boolean }> {
        const sleptDay = gameDayKey(this.clock.now());
        return this.save.mutateTownRecords<{ sleptDay: string; advanced: boolean }>(current => {
            const advanced = healGameDayStamp(current.home?.sleptDay, sleptDay) !== sleptDay;
            // An unchanged mutation writes nothing at all, not even a fresh
            // `updatedAt` (see `commitTownRecords`).
            const patch = advanced
                ? { home: { ...(current.home ?? {}), sleptDay, rested: { day: sleptDay } } }
                : homeSleepWrite(current, sleptDay);
            return { patch, result: { sleptDay, advanced } };
        });
    }

    /**
     * Spend Well rested (doc 58 §4.2, item 5): true once, when the last real
     * night in the player's own bed was on today's game day or within
     * `BALANCE.home.restedValidGameDays` of it, and the stamp is cleared in
     * the same mutation — one run per night, nothing carries over. A stamp
     * past its window is cleared too, and reports false.
     *
     * The day is `ServerClock.now()`'s, trusted or not, exactly as
     * `recordHomeSleep` stamps it: the stamp and its expiry read one clock. A
     * stamp ahead of today (a clock wound back since) is healed onto today,
     * as `sleptDay` is.
     */
    async takeRested(): Promise<boolean> {
        const today = gameDayKey(this.clock.now());
        return this.save.mutateTownRecords(current => {
            const rested = current.home?.rested;
            if (!rested) return { patch: {}, result: false };
            const home = { ...current.home };
            delete home.rested;
            return { patch: { home }, result: restedHolds(rested.day, today) };
        });
    }

    // ─── the garden (doc 31 §2.1, D4) ───

    /**
     * The Garden Ledger and the garden's day pointer, defaulted for a save
     * that has never planted anything. Read-only: opening the Team Log or the
     * Wares counter writes no document.
     */
    async garden(): Promise<PmdGardenRecord> {
        const records = await this.save.getTownRecords();
        return { ...emptyGardenRecord(), ...(records.home?.garden ?? {}) };
    }

    /**
     * Read-modify-write the garden inside ONE serialised mutation, with a
     * pure updater from `shared/lib/garden/garden.ts` — the shape `mutateFishing`
     * set, and for the same reason: the read that decides what bloomed and the
     * write that records it must not be split by a dojo win or a sleep stamp.
     *
     * An updater that hands back the record it was given declines the write,
     * which is what `recordBlooms` already does when nothing is new. That is
     * the whole idempotence guard on the hybrid ticket payout — a re-run roll
     * finds every entry already there and pays nothing.
     *
     * The patch merges into `home` rather than replacing it, so a garden write
     * cannot drop `sleptDay` (they are siblings in one free-form object, which
     * is precisely the clobber `mutateTownRecords` exists to prevent between
     * FACILITIES and has to be prevented by hand within one).
     */
    async mutateGarden<T>(
        update: (rec: PmdGardenRecord) => { rec: PmdGardenRecord; result: T },
    ): Promise<T> {
        return this.save.mutateTownRecords(current => {
            const before = { ...emptyGardenRecord(), ...(current.home?.garden ?? {}) };
            const { rec, result } = update(before);
            return {
                patch: rec === before ? {} : { home: { ...(current.home ?? {}), garden: rec } },
                result,
            };
        });
    }

    // ─── ground pickups (ticket #3303, step 6) ───

    /**
     * One terrain's pickup take stamps (`home.pickups[terrain]`), with
     * anything that is not a day key dropped. Read-only.
     */
    async pickups(terrain: string): Promise<PickupStamps> {
        return pickupStamps((await this.save.getTownRecords()).home?.pickups, terrain);
    }

    /**
     * Read-modify-write one terrain's pickup stamps inside ONE serialised
     * mutation, `mutateGarden`'s shape: the availability read and the stamp
     * that spends it cannot be split by a second press, so of two takes of
     * one node only one ever sees it lying there. An updater that hands back
     * the stamps it was given writes nothing.
     *
     * Merged into `home` and into `home.pickups`, so a stamp cannot drop the
     * garden, `sleptDay`, or another terrain's stamps.
     */
    async mutatePickups<T>(
        terrain: string,
        update: (stamps: PickupStamps) => { stamps: PickupStamps; result: T },
    ): Promise<T> {
        return this.save.mutateTownRecords(current => {
            const before = pickupStamps(current.home?.pickups, terrain);
            const { stamps, result } = update(before);
            if (stamps === before) return { patch: {}, result };
            const home = current.home ?? {};
            return {
                patch: { home: { ...home, pickups: { ...(home.pickups ?? {}), [terrain]: stamps } } },
                result,
            };
        });
    }

    /**
     * The pond Log as of now, its stamps healed. Read-only unless the heal
     * moved a stamp, which is persisted on this read (heal write-back).
     */
    async getFishing(): Promise<PmdFishingRecord> {
        const now = this.clock.now();
        const stored = (await this.save.getTownRecords()).fishing ?? emptyFishingRecord();
        const healed = fishingRecordForDay(stored, now);
        if (healed === stored) return healed;
        return this.mutateFishing(rec => ({ rec, result: rec }));
    }

    /**
     * Read-modify-write with a pure updater from fishing-records.ts, inside
     * one serialised mutation — the pond's read and its write cannot be
     * split by the dojo, the yard or a registry flush.
     *
     * An updater that hands back the record it was given declines the write,
     * which is exactly what the pond's pure helpers already do when there is
     * nothing to record (a rod that did not move up, a line already found) —
     * bar a heal of the stamps it was read with, which is written anyway.
     */
    async updateFishing(
        update: (rec: PmdFishingRecord) => PmdFishingRecord,
    ): Promise<PmdFishingRecord> {
        return this.mutateFishing(rec => {
            const next = update(rec);
            return { rec: next, result: next };
        });
    }

    /** `updateFishing` for helpers that also report what they did. */
    async mutateFishing<T>(
        update: (rec: PmdFishingRecord) => { rec: PmdFishingRecord; result: T },
    ): Promise<T> {
        const now = this.clock.now();
        return this.save.mutateTownRecords(current => {
            const stored = current.fishing ?? emptyFishingRecord();
            const { rec, result } = update(fishingRecordForDay(stored, now));
            return { patch: rec === stored ? {} : { fishing: rec }, result };
        });
    }

    // ─── Quick Chat (doc 23 §5) ───

    /** The Quick Chat phrase ids this save has unlocked. Read-only. */
    async quickChatUnlocked(): Promise<string[]> {
        return [...((await this.save.getTownRecords()).quickChatUnlocked ?? [])];
    }

    /**
     * Union phrase ids into the stored unlock list, inside one serialised
     * mutation. Unlocks are one-way, so nothing is ever removed, and a set
     * that adds nothing new writes nothing at all. Returns the stored list.
     */
    async addQuickChatUnlocks(ids: Iterable<string>): Promise<string[]> {
        return this.save.mutateTownRecords(current => {
            const before = current.quickChatUnlocked ?? [];
            const merged = new Set(before);
            const added = [...ids].filter(id => !merged.has(id));
            if (added.length === 0) return { patch: {}, result: [...before] };
            for (const id of added) merged.add(id);
            const next = [...merged].sort();
            return { patch: { quickChatUnlocked: next }, result: next };
        });
    }
}

/** The stored dojo record with every field defaulted, as the rules read it. */
export function storedDojo(records: PmdTownRecords): PmdDojoRecord {
    return { ...emptyDojoRecord(), ...(records.dojo ?? {}) };
}

/**
 * Whether a rested stamp still counts on `today`: no older than
 * `BALANCE.home.restedValidGameDays - 1` game days once healed. An
 * unparseable stamp never counts.
 */
function restedHolds(day: string | undefined, today: string): boolean {
    // Parsed BEFORE the heal: the heal compares strings, so garbage that
    // sorts after a digit would be clamped onto today and honoured.
    if (!day || !parseDayKey(day)) return false;
    const healed = healGameDayStamp(day, today) ?? day;
    return daysBetweenKeys(healed, today) < BALANCE.home.restedValidGameDays;
}

/** The patch that stamps `sleptDay`, or none when the stamp already says it. */
function homeSleepWrite(
    current: PmdTownRecords,
    sleptDay: string | undefined,
): Partial<PmdTownRecords> {
    if (!sleptDay || current.home?.sleptDay === sleptDay) return {};
    return { home: { ...(current.home ?? {}), sleptDay } };
}

/** A run's night of sleep is the one this record holds. Provided once, in `app.config.ts`. */
export function provideRunRest(): Provider {
    return { provide: RUN_REST, useExisting: TownRecordsService };
}
