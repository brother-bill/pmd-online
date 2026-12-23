import { Injectable, inject } from '@angular/core';
import { gameDayKey } from '@singularity/pmd-contracts';

import { ServerClock } from '../../../core/services/clock/server-clock.service';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    type FishingRodId,
    type RodGateContext,
    rodUnlocked,
} from '../../../shared/config/fishing/fishing.config';
import { applyCatch, applyRod, awardTickets, claimContest } from '../../../shared/lib/fishing-records/fishing-records';
import { rankForRp } from '../../dungeon/lib/progression';
import { getDefaultMoveset } from '../../dungeon/lib/turn-system/entity-stats-factory';
import { StoryStateService } from '../../story/services/story-state.service';
import { type FishingCatch, catchLevel } from '../lib/fishing-roll';

/** What came of landing a Pokémon, as facts: whoever cast says them in its own words. */
export type CatchLanding =
    /** Storage had no room: nothing was saved. */
    | { kind: 'storage-full' }
    | {
          kind: 'joined';
          entry: PmdRosterEntry;
          /** Pond tickets this catch paid: 0 once the day's cap is spent. */
          ticketsAwarded: number;
          /** The day's ticket cap is reached, by this catch or before it. */
          ticketCapReached: boolean;
          /** This catch took the day's contest bonus. */
          contestClaimed: boolean;
      };

/**
 * The save side of a fishing catch, shared by Whiscash Pond
 * (`FishingService`) and a cast into dungeon water (`DungeonFishingService`),
 * so the two cannot disagree on the storage cap, the catch level, the Log,
 * the day's tickets or the rod ladder (doc 27 §2.3).
 */
@Injectable({ providedIn: 'root' })
export class CatchLandingService {
    private readonly save = inject(SaveService);
    private readonly records = inject(TownRecordsService);
    private readonly storyState = inject(StoryStateService);
    private readonly serverClock = inject(ServerClock);

    /** The save facts the rod gates read (`bestRod`). */
    async gateContext(): Promise<RodGateContext> {
        const [profile, fishing, pondUnlocked, hasLinesBeat] = await Promise.all([
            this.save.getProfile(),
            this.records.getFishing(),
            this.storyState.hasBeat('square.pond'),
            this.storyState.hasBeat('square.pond.lines'),
        ]);
        return {
            pondUnlocked,
            rankTier: rankForRp(profile.rankPoints).tier,
            totalCatches: fishing.totalCatches,
            hasLinesBeat,
        };
    }

    /**
     * Keep the Log's rod field on the rod in hand. The ladder is
     * progress-derived, so a cast records it first, and `unlockRods` after
     * the catch then names only what the catch itself opened. `applyRod`
     * hands the record straight back when the ladder did not move, and an
     * updater that does that writes nothing — so casting a line does not
     * upsert the town doc on every cast.
     */
    async recordRod(rod: FishingRodId): Promise<void> {
        await this.records.updateFishing(rec => applyRod(rec, rod));
    }

    /** Lands a Pokémon in storage, with its Log entry and tickets. */
    async land(caught: Extract<FishingCatch, { kind: 'pokemon' }>): Promise<CatchLanding> {
        const { entry, shiny, sizeCm, isContest } = caught;

        // Refuse, never silently lose: a catch checks the roster-storage cap.
        const roster = await this.save.getRoster();
        const stored = roster.filter(r => r.partySlot === -1).length;
        if (stored >= BALANCE.rosterStorageCap) return { kind: 'storage-full' };

        // Every catch is level 5 (doc 27 §5.4), never above the leader
        // (owner, 2026-12-06), with that level's learnset.
        const level = catchLevel(roster.find(r => r.partySlot === 0)?.level);
        const moves = await getDefaultMoveset(entry.species, level);
        const joined = await this.save.addToRoster(entry.species, level, {
            moves,
            shiny,
            toStorage: true,
            origin: 'pond',
        });

        // The whole landing — catch, tickets, contest bonus — is ONE
        // serialised town-records mutation: the read it is computed from and
        // the write that stores it cannot be split by the dojo or the yard.
        // One game day for the cap and the contest bonus (#1453): the species
        // the bonus pays for is generated from it, and the cap rolls with it.
        // `now()` rather than the `gameDay()` signal, so the key is the one
        // `mutateFishing` heals the record against, even on a rollover's tick.
        const dayKey = gameDayKey(this.serverClock.now());
        const landed = await this.records.mutateFishing(before => {
            let rec = applyCatch(before, entry.species, sizeCm, shiny);

            const ticketResult = awardTickets(
                rec,
                dayKey,
                BALANCE.fishTicketsPerCatch,
                BALANCE.fishTicketCapPerDay,
            );
            rec = ticketResult.rec;

            let contestClaimed = false;
            if (isContest) {
                const contest = claimContest(rec, dayKey);
                rec = contest.rec;
                contestClaimed = contest.claimed;
                // The once-a-day bonus deliberately ignores the daily cap.
                if (contestClaimed) {
                    rec = { ...rec, tickets: rec.tickets + BALANCE.fishContestBonus };
                }
            }
            return { rec, result: { rec, awarded: ticketResult.awarded, contestClaimed } };
        });

        return {
            kind: 'joined',
            entry: joined,
            ticketsAwarded: landed.awarded,
            ticketCapReached: (landed.rec.ticketsToday ?? 0) >= BALANCE.fishTicketCapPerDay,
            contestClaimed: landed.contestClaimed,
        };
    }

    /** After a catch: record the better rods that just opened, lowest first. */
    async unlockRods(): Promise<Exclude<FishingRodId, 'old'>[]> {
        const ctx = await this.gateContext();
        // One mutation for both rungs: the ladder only moves up, so applying
        // them in order inside the lock gives the same record as two writes
        // and cannot be interleaved between them.
        return this.records.mutateFishing(before => {
            let rec = before;
            const opened: Exclude<FishingRodId, 'old'>[] = [];
            for (const rod of ['good', 'super'] as const) {
                if (!rodUnlocked(rod, ctx)) continue;
                const upgraded = applyRod(rec, rod);
                if (upgraded !== rec) {
                    rec = upgraded;
                    opened.push(rod);
                }
            }
            return { rec, result: opened };
        });
    }
}
