import { Injectable, inject } from '@angular/core';
import { gameDayKey } from '@singularity/pmd-contracts';

import { ServerClock } from '../../../core/services/clock/server-clock.service';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { RegistryService } from '../../../core/services/registry/registry.service';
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

type PokemonCatch = Extract<FishingCatch, { kind: 'pokemon' }>;

/** What the pond's records made of a catch. */
interface CatchRecorded {
    /** Pond tickets this catch paid: 0 once the day's cap is spent. */
    ticketsAwarded: number;
    /** The day's ticket cap is reached, by this catch or before it. */
    ticketCapReached: boolean;
    /** This catch took the day's contest bonus. */
    contestClaimed: boolean;
}

/** What came of landing a Pokémon, as facts: whoever cast says them in its own words. */
export type CatchLanding =
    /** Storage had no room: nothing was saved. */
    | { kind: 'storage-full' }
    | ({ kind: 'joined'; entry: PmdRosterEntry } & CatchRecorded);

/** A shiny storage had no room for: caught and recorded, and waiting at the Guild Register. */
export type HeldLanding = { kind: 'held' } & CatchRecorded;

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
    private readonly registry = inject(RegistryService);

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
    async land(caught: PokemonCatch): Promise<CatchLanding> {
        // Refuse, never silently lose: a catch checks the roster-storage cap.
        const roster = await this.save.getRoster();
        const stored = roster.filter(r => r.partySlot === -1).length;
        if (stored >= BALANCE.rosterStorageCap) return { kind: 'storage-full' };

        const { level, moves } = await this.recruitFor(caught, roster);
        const entry = await this.save.addToRoster(caught.entry.species, level, {
            moves,
            shiny: caught.shiny,
            toStorage: true,
            origin: 'pond',
        });
        return { kind: 'joined', entry, ...(await this.record(caught)) };
    }

    /**
     * `land`, except that a shiny full storage would refuse is held at the
     * Guild Register instead (doc 93 §5.3). It was caught, so the Log, the
     * tickets and the contest count it like any other. The pond's landing
     * only: a dungeon cast refuses a shiny too (owner, 2026-12-22).
     */
    async landOrHoldShiny(caught: PokemonCatch): Promise<CatchLanding | HeldLanding> {
        const landed = await this.land(caught);
        if (landed.kind !== 'storage-full' || !caught.shiny) return landed;

        const { level, moves } = await this.recruitFor(caught, await this.save.getRoster());
        await this.registry.holdPrize({
            species: caught.entry.species,
            level,
            moves,
            shiny: true,
            isBossRecruit: false,
            origin: 'pond',
            prizeSource: null,
        });
        return { kind: 'held', ...(await this.record(caught)) };
    }

    /**
     * Every catch is level 5 (doc 27 §5.4), never above the leader (owner,
     * 2026-12-06), with that level's learnset.
     */
    private async recruitFor(
        caught: PokemonCatch,
        roster: readonly PmdRosterEntry[],
    ): Promise<{ level: number; moves: string[] }> {
        const level = catchLevel(roster.find(r => r.partySlot === 0)?.level);
        return { level, moves: await getDefaultMoveset(caught.entry.species, level) };
    }

    /** The catch in the Log, with its tickets and the day's contest bonus. */
    private async record(caught: PokemonCatch): Promise<CatchRecorded> {
        const { entry, shiny, sizeCm, isContest } = caught;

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
