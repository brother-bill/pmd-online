import type { PmdRunState } from '../../../../core/services/database/database.service';
import type { RunResume } from '../../../dungeon/services/dungeon-run.service';

/**
 * A parked run (a Rest, a reload, an SOS) re-armed on its own floor: what
 * every solo resume from town carries back into the dungeon. The expedition
 * board, the gate's story tab, the Pit and a raid each add their own extras
 * (a café meal, the Pit's level-5 copies, a rescue) on top of this.
 *
 * One builder so a field the park writes cannot be dropped by one resume
 * path and kept by another. The run-locked Poké (`money`) was exactly that:
 * the park saved it and only the party rejoin (`ownRunResume`) handed it
 * back, so a reload mid-run zeroed the Poké picked up so far, and a Kecleon
 * shop on the resumed floor saw none of it (Discord #bugs, 2026-12-08).
 */
export function parkedRunResume(state: PmdRunState, floor: number): RunResume {
    return {
        floor,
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
        money: state.money,
    };
}
