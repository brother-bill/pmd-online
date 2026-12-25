import { Injectable, inject } from '@angular/core';
import {
    bossWasTaken,
    shinyWasTaken,
    withBossTaken,
    withShinyTaken,
    type BossMet,
    type ShinyMet,
} from '../../../shared/lib/boss-taken/boss-taken';
import { rollGender } from '../../../shared/lib/pokemon-data';
import type { PendingPrize } from '../../../shared/lib/registry/registry-types';
import {
    rowsToJoin,
    waitingRowsOf,
    withJoined,
    withRecruit,
    type KeptRecruit,
    type RecruitJoin,
    type WaitingReceipt,
    type WaitingRow,
    type WaitingRun,
} from '../../../shared/lib/registry/waiting-receipts';
import { GAME_CLOCK } from '../clock/game-clock';
import { CrashReportService } from '../crash-report/crash-report.service';
import type { PmdRosterEntry } from '../database/database.service';
import { SaveService } from '../save/save.service';

/** A yes as it is kept (`KeptRecruitsStore.keep`). */
export interface RecruitYes {
    /** The roster id it joins under. */
    readonly id: string;
    readonly join: RecruitJoin;
    /** What the Guild Register is asked for it, if anything; its gender is the kept one's. */
    readonly receipt?: { readonly waiting: WaitingReceipt; readonly run?: WaitingRun };
    /** Which shiny, or which boss, of its run it is: each says yes once. */
    readonly shiny?: ShinyMet;
    readonly boss?: BossMet;
}

/**
 * Each yes to a Pokémon, stored before the Pokémon is (doc 28 §3.1.16), so
 * that no page that closes in between loses it: the next town visit or
 * dungeon entry writes it (`settle`). Asks no server.
 */
@Injectable({ providedIn: 'root' })
export class KeptRecruitsStore {
    private readonly save = inject(SaveService);
    private readonly clock = inject(GAME_CLOCK);
    private readonly crashReports = inject(CrashReportService);

    /**
     * Keep a yes, and in the same write mark its shiny or boss as taken.
     * False, writing nothing, when that one joined this save before: another
     * tab was first.
     */
    async keep({ id, join, receipt, shiny, boss }: RecruitYes): Promise<boolean> {
        const gender = join.gender === undefined ? (rollGender(join.species) ?? null) : join.gender;
        const recruit: KeptRecruit = {
            kind: 'recruit',
            id,
            at: this.clock.now().toISOString(),
            join: { ...join, gender },
            ...(receipt ? { receipt: { ...receipt.waiting, ask: { ...receipt.waiting.ask, gender } } } : {}),
        };
        return this.save.mutateTownRecords(({ bossesTaken, pendingReceipts }) => {
            if ((shiny && shinyWasTaken(bossesTaken, shiny)) || (boss && bossWasTaken(bossesTaken, boss))) {
                return { patch: {}, result: false };
            }
            return {
                patch: {
                    pendingReceipts: withRecruit(waitingRowsOf(pendingReceipts), recruit, receipt?.run),
                    ...(shiny ? { bossesTaken: withShinyTaken(bossesTaken, shiny) } : {}),
                    ...(boss ? { bossesTaken: withBossTaken(bossesTaken, boss, true) } : {}),
                },
                result: true,
            };
        });
    }

    /**
     * Write a kept Pokémon, once: onto the roster under its id, or, for a
     * prize the roster has no room for, held at the register in the write
     * that takes it off the list. Null when there is nothing left to write
     * and it is no longer on the roster.
     */
    async join(id: string): Promise<PmdRosterEntry | 'held' | null> {
        const kept = rowsToJoin(await this.rows()).find(row => row.id === id);
        const onRoster = (await this.save.getRoster()).find(entry => entry.id === id);
        if (!kept) return onRoster ?? null;
        const { species, level, ...how } = kept.join;
        if (!onRoster && how.prizeSource && !(await this.save.canAddToRoster())) {
            await this.hold(kept.id, kept.at, kept.join);
            return 'held';
        }
        const entry = onRoster ?? (await this.save.addToRoster(species, level, { ...how, id }));
        // It is on the roster whatever becomes of this write: the next
        // `settle` finds it there and only takes the row off.
        await this.change(rows => withJoined(rows, [id])).catch(this.crashReports.reportRejection('registry/recruit-joined'));
        return entry;
    }

    /** Write every Pokémon an earlier page kept and did not get to. */
    async settle(): Promise<void> {
        for (const { id } of rowsToJoin(await this.rows())) {
            await this.join(id).catch(this.crashReports.reportRejection('registry/recruit-join'));
        }
    }

    async rows(): Promise<WaitingRow[]> {
        return waitingRowsOf((await this.save.getTownRecords()).pendingReceipts);
    }

    /** Rewrite the list as it is now. */
    async change(next: (rows: readonly WaitingRow[]) => WaitingRow[]): Promise<void> {
        await this.save.mutateTownRecords(({ pendingReceipts }) => ({
            patch: { pendingReceipts: next(waitingRowsOf(pendingReceipts)) },
            result: undefined,
        }));
    }

    private async hold(id: string, wonAt: string, { species, level, moves, gender, shiny, isBossRecruit, prizeSource, run }: RecruitJoin): Promise<void> {
        const prize: PendingPrize = {
            id,
            species,
            level,
            moves,
            shiny: shiny === true,
            isBossRecruit: isBossRecruit === true,
            origin: 'boss',
            ...(gender !== undefined ? { gender } : {}),
            ...(prizeSource ? { prizeSource } : {}),
            ...(run ? { run } : {}),
            wonAt,
        };
        await this.save.mutateTownRecords(({ pendingPrizes, pendingReceipts }) => {
            const rows = waitingRowsOf(pendingReceipts);
            // Another tab held it, or wrote it, since `join` looked
            if (!rowsToJoin(rows).some(row => row.id === id)) return { patch: {}, result: undefined };
            return {
                patch: { pendingPrizes: [...pendingPrizes, prize], pendingReceipts: withJoined(rows, [id]) },
                result: undefined,
            };
        });
    }
}
