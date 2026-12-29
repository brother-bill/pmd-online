import { Injectable, type Provider, inject } from '@angular/core';

import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import {
    DUNGEON_FISHING,
    type DungeonCastOutcome,
    type DungeonFishing,
    type DungeonFishingSpot,
} from '../../../core/services/fishing/dungeon-fishing';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { SaveService } from '../../../core/services/save/save.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { type FishingRodId, bestRod } from '../../../shared/config/fishing/fishing.config';
import { rollDungeonCast } from '../lib/dungeon-cast-roll';
import { fishingProgressLevel } from '../lib/fishing-roll';
import { CatchLandingService } from './catch-landing.service';

/**
 * Fishing in a dungeon's water (doc 27 §2.3), behind `DUNGEON_FISHING`.
 *
 * A cast is one roll and one landing, answered as data for the combat log to
 * word. It is not a pond session: no lake machine, no catch card and so no
 * Keep or Let it go, and nothing on presence.
 */
@Injectable({ providedIn: 'root' })
export class DungeonFishingService implements DungeonFishing {
    private readonly landing = inject(CatchLandingService);
    private readonly progress = inject(ProgressService);
    private readonly save = inject(SaveService);
    private readonly crashReports = inject(CrashReportService);

    async hasRod(): Promise<boolean> {
        return bestRod(await this.landing.gateContext()) !== null;
    }

    async cast(spot: DungeonFishingSpot): Promise<DungeonCastOutcome> {
        await this.progress.whenLoaded();
        const rod = bestRod(await this.landing.gateContext());
        if (!rod) return { kind: 'no-rod' };

        const caught = rollDungeonCast(spot.seed, {
            def: getDungeonById(spot.dungeonId),
            rod,
            progressLevel: fishingProgressLevel(this.progress.clearedIds()),
        });
        if (!caught) return { kind: 'nothing' };

        const { species } = caught.entry;
        await this.landing.recordRod(rod);
        const landed = await this.landing.land(caught);
        if (landed.kind === 'storage-full') {
            // Storage fills first (`rosterStorageCap`), so a roster at its cap is
            // always refused here too, and the log names the wall that was hit.
            return { kind: (await this.save.canAddToRoster()) ? 'storage-full' : 'roster-full', species };
        }
        return {
            kind: 'caught',
            rosterId: landed.entry.id,
            species,
            shiny: caught.shiny,
            sizeCm: caught.sizeCm,
            level: landed.entry.level,
            ticketsAwarded: landed.ticketsAwarded,
            ticketCapReached: landed.ticketCapReached,
            rodUnlocked: await this.rodUnlocked(),
        };
    }

    /**
     * The best rod the catch opened. The Pokémon is saved by now, so a failed
     * read here is reported and the catch still answers as caught; the next
     * catch finds the ladder where this one left it.
     */
    private async rodUnlocked(): Promise<Exclude<FishingRodId, 'old'> | null> {
        try {
            return (await this.landing.unlockRods()).at(-1) ?? null;
        } catch (error) {
            this.crashReports.reportRejection('fishing/dungeon-rod-unlock')(error);
            return null;
        }
    }
}

/** A dungeon run casts with the player's real rod and save. Provided once, in `app.config.ts`. */
export function provideDungeonFishing(): Provider {
    return { provide: DUNGEON_FISHING, useExisting: DungeonFishingService };
}
