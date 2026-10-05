import { Injectable, inject } from '@angular/core';
import { localDayKey } from '@singularity/pmd-contracts';
import { SaveService } from '../save/save.service';
import {
    emptyFishingRecord,
    fishingRecordForDay,
    type PmdFishingRecord,
} from '../../../shared/lib/fishing/fishing-records';
import {
    dojoRecordForDay,
    dojoTicketsFor,
    earnDojoTickets,
    emptyDojoRecord,
    spendDojoTickets,
    refundDojoTickets,
    ticketsEarnableToday,
    type DojoOutcome,
    type PmdDojoRecord,
} from '../../../shared/lib/economy/dojo-tickets';
import {
    digPlayed,
    digResult,
    emptyDailyRecord,
    recordDailyDig,
    type DailyDigOutcome,
    type PmdDailyRecord,
} from '../../../shared/lib/economy/daily-records';
import { emptyGardenRecord } from '../../../shared/lib/home/garden';
import type { PmdGardenRecord } from '../../../shared/lib/home/garden';
import { DOJO_BELTS } from '../../../shared/config/dojo.config';
import type { DojoBout } from '../../../shared/config/dojo.config';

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
 * The day keys differ by purpose, and the difference is load-bearing (the
 * rule is stated in `day-key.ts`): the dojo's and the pond's caps stamp the
 * DEVICE's calendar day, because a cap paces one player. The daily record is
 * the exception — it is stamped with the game day the rest of the game's
 * daily content rolls on, so that key arrives as an argument and is never
 * derived here.
 *
 * The RULES are pure functions elsewhere — tickets in
 * shared/lib/economy/dojo-tickets.ts, the pond Log in fishing-records.ts;
 * this service only reads and upserts the single doc.
 */
@Injectable({ providedIn: 'root' })
export class TownRecordsService {
    private readonly save = inject(SaveService);

    async dojo(now = new Date()): Promise<PmdDojoRecord> {
        const records = await this.save.getTownRecords();
        return dojoRecordForDay({ ...emptyDojoRecord(), ...(records.dojo ?? {}) }, now);
    }

    /**
     * Tickets still earnable today. Rolls the counter over when the day key
     * moved — read-only here, so a player who never wins does not write a
     * doc just by opening the dialog.
     */
    async dojoTicketsRemainingToday(now = new Date()): Promise<number> {
        return ticketsEarnableToday(await this.dojo(now), now);
    }

    /**
     * Record a won bout: tickets (under the daily EARN cap), the belt on
     * first clear, and the clear count. Returns exactly what was paid, so
     * the results screen reports the truth rather than the intent — a
     * capped-out player must SEE that the cap ate the tickets.
     */
    async recordDojoWin(bout: DojoBout, now = new Date()): Promise<DojoWinCredit> {
        return this.save.mutateTownRecords(current => {
            const dojo = dojoRecordForDay(
                { ...emptyDojoRecord(), ...(current.dojo ?? {}) },
                now,
            );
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
     * Pay a bout that was NOT a won maze: a lost maze, or any spar game —
     * won, lost or drawn — from one fighter's side (owner's call,
     * 2026-09-28: a loss and a draw pay `dojoTicketsPerLoss`, a win
     * `dojoTicketsPerWin`). Tickets only, under the same daily EARN cap as
     * a maze win; no belt, no clear count, no prize — those are a won
     * maze's, and `recordDojoWin` is their one door.
     *
     * A forfeit never reaches here: walking off the mat is not a loss, and
     * the callers are what keep it that way.
     */
    async recordDojoOutcome(outcome: DojoOutcome, now = new Date()): Promise<DojoTicketCredit> {
        return this.save.mutateTownRecords(current => {
            const dojo = dojoRecordForDay(
                { ...emptyDojoRecord(), ...(current.dojo ?? {}) },
                now,
            );
            const award = earnDojoTickets(dojo, dojoTicketsFor(outcome), now);
            return {
                patch: { dojo: award.record },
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
    async spendDojoTickets(
        count = 1,
        now = new Date(),
    ): Promise<{ record: PmdDojoRecord; spent: boolean }> {
        return this.save.mutateTownRecords<{ record: PmdDojoRecord; spent: boolean }>(current => {
            const dojo = dojoRecordForDay(
                { ...emptyDojoRecord(), ...(current.dojo ?? {}) },
                now,
            );
            const { record, spent } = spendDojoTickets(dojo, count);
            // Declining writes nothing at all: the refusal IS the record
            // coming back unchanged.
            return { patch: spent ? { dojo: record } : {}, result: { record, spent } };
        });
    }

    /**
     * Credit back a spend whose match never happened (doc 39 §2.11 — the
     * opener's `dojoStart` was never acknowledged, so the spar aborted).
     * Same ledger as `spendDojoTickets`: the compensating half of the one
     * invariant that a ticket is spent BEFORE any match can exist.
     */
    async refundDojoTickets(count = 1, now = new Date()): Promise<PmdDojoRecord> {
        return this.save.mutateTownRecords<PmdDojoRecord>(current => {
            const dojo = dojoRecordForDay(
                { ...emptyDojoRecord(), ...(current.dojo ?? {}) },
                now,
            );
            const record = refundDojoTickets(dojo, count);
            return { patch: record === dojo ? {} : { dojo: record }, result: record };
        });
    }

    // ─── daily one-shots (doc 21 §4) ───

    /**
     * The daily record as stored. Read-only, so opening the casino's Daily
     * Dig tab never writes a document by itself.
     *
     * Deliberately NOT rolled over by day here, unlike `dojo()`: the dojo's
     * record is a per-player pacing cap and rolls on the LOCAL day, while
     * this one is stamped with the game day every other daily surface uses,
     * and that key arrives as an argument rather than being derived from a
     * clock this side controls (`daily-records.ts` states the rule).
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
     * The day the player last slept in their own bed (doc 31 §2.3, D2), or
     * undefined if they never have. Read-only — walking past a bed writes
     * nothing.
     */
    async homeSleptDay(): Promise<string | undefined> {
        return (await this.save.getTownRecords()).home?.sleptDay;
    }

    /**
     * Sleep: stamp today as slept, and report whether that ADVANCED anything.
     *
     * The day key is the device's (`localDayKey`), like the dojo's and the
     * pond's caps and unlike the coin flip's — this paces one player's own
     * garden, and nothing about it is mirrored from a server row.
     *
     * Idempotent within a day on purpose. A bed is a piece of furniture you
     * can press E at as often as you like; the SECOND nap of an afternoon is
     * not a second night, and `advanced: false` is what lets the scene say so
     * instead of quietly pretending time passed twice. D4's growth tick reads
     * the stamp, so a lie here would be a garden that grows by pressing a key.
     */
    async recordHomeSleep(now = new Date()): Promise<{ sleptDay: string; advanced: boolean }> {
        const sleptDay = localDayKey(now);
        return this.save.mutateTownRecords<{ sleptDay: string; advanced: boolean }>(current => {
            if (current.home?.sleptDay === sleptDay) {
                // An unchanged mutation writes nothing at all, not even a
                // fresh `updatedAt` (see `commitTownRecords`).
                return { patch: {}, result: { sleptDay, advanced: false } };
            }
            return {
                patch: { home: { ...(current.home ?? {}), sleptDay } },
                result: { sleptDay, advanced: true },
            };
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
     * pure updater from `shared/lib/home/garden.ts` — the shape `mutateFishing`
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

    async getFishing(now = new Date()): Promise<PmdFishingRecord> {
        const records = await this.save.getTownRecords();
        return fishingRecordForDay(records.fishing ?? emptyFishingRecord(), now);
    }

    /**
     * Read-modify-write with a pure updater from fishing-records.ts, inside
     * one serialised mutation — the pond's read and its write cannot be
     * split by the dojo, the yard or a registry flush.
     *
     * An updater that hands back the record it was given declines the write,
     * which is exactly what the pond's pure helpers already do when there is
     * nothing to record (a rod that did not move up, a line already found).
     */
    async updateFishing(
        update: (rec: PmdFishingRecord) => PmdFishingRecord,
        now = new Date(),
    ): Promise<PmdFishingRecord> {
        return this.mutateFishing(rec => {
            const next = update(rec);
            return { rec: next, result: next };
        }, now);
    }

    /** `updateFishing` for helpers that also report what they did. */
    async mutateFishing<T>(
        update: (rec: PmdFishingRecord) => { rec: PmdFishingRecord; result: T },
        now = new Date(),
    ): Promise<T> {
        return this.save.mutateTownRecords(current => {
            const before = fishingRecordForDay(current.fishing ?? emptyFishingRecord(), now);
            const { rec, result } = update(before);
            return { patch: rec === before ? {} : { fishing: rec }, result };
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
