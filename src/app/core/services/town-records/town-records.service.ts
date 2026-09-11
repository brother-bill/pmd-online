import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../database/database.service';
import type { PmdTownRecords } from '../database/database.service';
import {
    emptyFishingRecord,
    type PmdFishingRecord,
} from '../../../shared/lib/fishing/fishing-records';
import type { PmdDojoRecord } from '../database/database.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { DOJO_BELTS } from '../../../shared/config/dojo.config';
import type { DojoBout } from '../../../shared/config/dojo.config';

const RECORDS_ID = 'main';

/** A fresh (never-visited) dojo record. */
export function emptyDojoRecord(): PmdDojoRecord {
    return {
        belts: [],
        clears: {},
        firstClearedAt: {},
        tickets: 0,
        ticketDay: '',
        ticketsToday: 0,
        marowakResident: false,
    };
}

/** What one won bout actually paid, for the results screen. */
export interface DojoWinCredit {
    ticketsEarned: number;
    /** Tickets the daily cap withheld — shown, never silently dropped. */
    ticketsCapped: number;
    /** Belt awarded by this win, or null (already held / repeat clear). */
    beltEarned: string | null;
    firstClear: boolean;
    firstClearItem?: { itemId: string; qty: number };
}

/**
 * Town-facility records (doc 19) — the read/write face of `pmdTownRecords`.
 *
 * Local-only and offline by construction: the day key comes from the device
 * clock and nothing here reads the network, so a player with the server down
 * still earns belts and tickets on schedule. Nothing a peer asserts reaches
 * this service (MP-1) — the dojo writes only what the LOCAL simulation
 * resolved.
import { DatabaseService, type PmdTownRecords } from '../database/database.service';
import {
    emptyFishingRecord,
    type PmdFishingRecord,
} from '../../../shared/lib/fishing/fishing-records';

const RECORDS_ID = 'main';

/**
 * Thin persistence wrapper around the pmdTownRecords collection (doc 19 §8).
 * All the fishing-record RULES are pure functions in fishing-records.ts;
 * this service only reads and upserts the single doc. Local-only — the
 * record is not part of the pmd-contracts sync blob (see database.schema).
 */
@Injectable({ providedIn: 'root' })
export class TownRecordsService {
    private readonly db = inject(DatabaseService);

    /** Local calendar day — the ticket cap's period. */
    static dayKey(now = new Date()): string {
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    }

    async dojo(): Promise<PmdDojoRecord> {
        const records = await this.db.getTownRecords();
        return { ...emptyDojoRecord(), ...(records.dojo ?? {}) };
    }

    private async writeDojo(dojo: PmdDojoRecord): Promise<PmdDojoRecord> {
        await this.db.updateTownRecords({ dojo });
        return dojo;
    }

    /**
     * Tickets still earnable today. Rolls the counter over when the day key
     * moved — read-only here, so a player who never wins does not write a
     * doc just by opening the dialog.
     */
    async dojoTicketsRemainingToday(now = new Date()): Promise<number> {
        const dojo = await this.dojo();
        const today = TownRecordsService.dayKey(now);
        const earned = dojo.ticketDay === today ? dojo.ticketsToday : 0;
        return Math.max(0, BALANCE.dojoTicketCapPerDay - earned);
    }

    /**
     * Record a won bout: tickets (under the shared daily cap), the belt on
     * first clear, and the clear count. Returns exactly what was paid, so
     * the results screen reports the truth rather than the intent — a
     * capped-out player must SEE that the cap ate the tickets.
     */
    async recordDojoWin(bout: DojoBout, now = new Date()): Promise<DojoWinCredit> {
        const dojo = await this.dojo();
        const today = TownRecordsService.dayKey(now);
        const earnedToday = dojo.ticketDay === today ? dojo.ticketsToday : 0;
        const room = Math.max(0, BALANCE.dojoTicketCapPerDay - earnedToday);
        const ticketsEarned = Math.min(BALANCE.dojoTicketsPerWin, room);
        const ticketsCapped = BALANCE.dojoTicketsPerWin - ticketsEarned;

        const firstClear = !dojo.firstClearedAt[bout.id];
        const beltEarned = dojo.belts.includes(bout.belt) ? null : bout.belt;
        // Belts stay in ladder order, so "highest belt" is the last entry no
        // matter which order the bouts were actually cleared in.
        const belts = beltEarned
            ? DOJO_BELTS.filter(belt => belt === beltEarned || dojo.belts.includes(belt))
            : dojo.belts;

        await this.writeDojo({
            ...dojo,
            belts: [...belts],
            clears: { ...dojo.clears, [bout.id]: (dojo.clears[bout.id] ?? 0) + 1 },
            firstClearedAt: firstClear
                ? { ...dojo.firstClearedAt, [bout.id]: now.toISOString() }
                : dojo.firstClearedAt,
            tickets: dojo.tickets + ticketsEarned,
            ticketDay: today,
            ticketsToday: earnedToday + ticketsEarned,
            // Beating him is what makes him stay (doc 20 §8): the visitor
            // becomes a resident the moment somebody takes him seriously.
            marowakResident: dojo.marowakResident || bout.id === 'marowak-first',
        });

        return {
            ticketsEarned,
            ticketsCapped,
            beltEarned,
            firstClear,
            ...(firstClear && bout.firstClearItem ? { firstClearItem: bout.firstClearItem } : {}),
        };
    }

    async getFishing(): Promise<PmdFishingRecord> {
        const collections = await this.db.collections();
        const doc = await collections.pmdTownRecords.findOne(RECORDS_ID).exec();
        return (doc ? (doc.toJSON() as PmdTownRecords).fishing : undefined) ?? emptyFishingRecord();
    }

    async saveFishing(fishing: PmdFishingRecord): Promise<void> {
        // The doc is shared with the dojo, the yard and chat prefs, so the
        // current record has to be carried across — an upsert of {id,
        // fishing} alone would delete every sibling facility's state.
        await this.db.updateTownRecords({ fishing });
    }

    /** Read-modify-write with a pure updater from fishing-records.ts. */
    async updateFishing(
        update: (rec: PmdFishingRecord) => PmdFishingRecord,
    ): Promise<PmdFishingRecord> {
        const next = update(await this.getFishing());
        await this.saveFishing(next);
        return next;
    }
}
