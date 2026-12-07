import { RAID_FLOORS, raidForWeekKey } from '../../../../shared/config/raid-config';
import type { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import type { ResolvedRaidWeek } from '../../../dungeon/services/raid-schedule.service';

/** How resuming a parked raid resolved (the scene narrates each outcome). */
export type FrozenRaidOutcome = 'stale-week' | 'unavailable' | 'resumed';

/**
 * Week-gate for resuming a parked raid (doc 05 §4 + the weekly rotation).
 *
 * Both refusals are decided BEFORE startRaidRun touches DungeonRunService:
 * starting first and then declining would strand the hub behind a phantom
 * "active raid" (isActive/isRaid true, stale week key) with no dungeon
 * scene behind it, wrong until the next startRun/endRun.
 *
 * - 'stale-week': the park predates the current rotation — the boss the
 *   save was made against is gone, so the run is retired through
 *   `retireStale`, which banks what it carried before it clears the run
 *   state (the parked run holds the WHOLE bag: clearing it bare is how a
 *   Rest in the Kyogre raid wiped a player's inventory, dec7 2026-12-06).
 * - 'unavailable': the week's source dungeon can't be resolved.
 * - 'resumed': the run is live with the quicksave payload armed.
 */
export async function resumeFrozenRaid(
    run: Pick<DungeonRunService, 'startRaidRun' | 'setResume'>,
    week: ResolvedRaidWeek,
    state: PmdRunState,
    retireStale: (state: PmdRunState) => Promise<unknown>,
): Promise<FrozenRaidOutcome> {
    if (state.raidWeekKey && state.raidWeekKey !== week.weekKey) {
        await retireStale(state);
        return 'stale-week';
    }
    if (!run.startRaidRun(week, state.runSeed)) return 'unavailable';
    run.setResume({
        floor: Math.min(state.floorNumber, RAID_FLOORS),
        belly: state.belly,
        inventory: state.inventory,
        party: state.party,
        turnCount: state.turnCount,
        turnsOnFloor: state.turnsOnFloor,
        shopHostile: state.shopHostile,
        shopTheftValue: state.shopTheftValue,
        lootedTiles: state.lootedTiles,
        trapUses: state.trapUses,
        maxBellyRaise: state.maxBellyRaise,
    });
    return 'resumed';
}

/**
 * The boss a parked raid was climbing toward, for its row on the expedition
 * board. The live week's own answer when the park is this week's (api-time
 * can override the rotation, #4967) or carries no week key (it resumes as
 * this week's, above), else the rotation's for the parked week, else null.
 */
export function parkedRaidBoss(state: Pick<PmdRunState, 'raidWeekKey'>, week: ResolvedRaidWeek): string | null {
    if (!state.raidWeekKey || state.raidWeekKey === week.weekKey) return week.raid.boss;
    return raidForWeekKey(state.raidWeekKey)?.boss ?? null;
}
