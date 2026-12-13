import type { RunLoadout } from '@singularity/pmd-contracts';
import { runItemRows } from '../../../shared/lib/items/run-item-rows';
import type { CapRunKind } from './progression/first-clear-cap';

/**
 * A party run id the acquisition run may carry: the starter's
 * `crypto.randomUUID()`. Its `legacy-<runSeed>` fallback is not one, and
 * stays home.
 */
const PARTY_RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The run grant a dungeon entry asks for, with the bag it carried in
 * (#6247), or why it asks none. One decision for every way into a dungeon:
 * `DungeonScene.openAcquisitionRun` runs on each run instance's first floor,
 * after the home bag is carried in, so the loadout is the whole run bag.
 *
 * Every entry of an expedition asks, and its ask carries the loadout:
 *
 * - a fresh entry, from the dungeon gate or the expedition board;
 * - a resume of a parked run (Rest and leave, a floor quicksave, a reload
 *   mid-floor): the parked bag plus whatever the home bag adds;
 * - a party run, its late joiners and its rejoiners, each on its own entry;
 * - a rescue, which is an expedition into the dungeon of the run it saves.
 *
 * Its retries are the same ask (`askRunGrant`: offline, a timeout, a 5xx, a
 * 429), so each carries the loadout too; once they run out, the entry has
 * no server row, and the bag reaches the server with the run's own exit
 * push or Rest and leave's upload instead.
 *
 * The entries that ask none, and why they cannot carry a loadout:
 *
 * - `tutorial`, `story`, `pit`, `raid`, `dojo` (`capRunKind`): the grant
 *   opens an acquisition run, which counts against the player's runs of the
 *   day and opens recruit slots. These kinds take no wild recruits (doc 28
 *   §3.1.9 step 1), so asking would spend the player's day on a run with no
 *   recruits, and api-time has no other request that keeps a loadout. A
 *   story or tutorial run is not a registry dungeon either (refused below).
 *   A dojo bout carries a copy of the bag, never the bag; the tutorial's
 *   bag is not the save's (`carryCustodyFor`: untracked). The Pit, a raid and
 *   a story run park like an expedition, so Rest and leave uploads their bag
 *   with the save all the same.
 * - a dungeon outside the acquisition catalog: `RegistryService
 *   .requestRunGrant` answers `ineligible` without a request, because
 *   api-time refuses it (`dungeonUnknown`) before writing any row, loadout
 *   included.
 * - signed out, or offline past the retries: no account, or no answer, to
 *   keep it with. A signed-out run uploads nothing at all.
 */
export interface RunGrantAsk {
    readonly dungeonId: string;
    readonly partyRunId?: string;
    readonly loadout: RunLoadout;
    readonly requestKey: string;
}

export type RunGrantSkip = Exclude<CapRunKind, 'expedition'> | 'no-dungeon';

export interface RunGrantEntry {
    /** The run's dungeon, if it has one (`DungeonRunService.dungeon()`). */
    readonly dungeonId: string | undefined;
    readonly kind: CapRunKind;
    /** This run instance's id: a party's shared uuid, or a solo run's own. */
    readonly runInstanceId: string;
    /** A party run (no local allies): its shared run id goes as `partyRunId`. */
    readonly partyRun: boolean;
    /** The run bag, after the home bag was carried in. */
    readonly bag: readonly { itemKey: string; count: number }[];
    /** Minted once for this run instance: the Idempotency-Key of every try. */
    readonly requestKey: string;
}

export function runGrantAsk(entry: RunGrantEntry): { ask: RunGrantAsk } | { skip: RunGrantSkip } {
    if (!entry.dungeonId) return { skip: 'no-dungeon' };
    if (entry.kind !== 'expedition') return { skip: entry.kind };
    return {
        ask: {
            dungeonId: entry.dungeonId,
            ...(entry.partyRun && PARTY_RUN_ID.test(entry.runInstanceId) ? { partyRunId: entry.runInstanceId } : {}),
            loadout: runItemRows(entry.bag),
            requestKey: entry.requestKey,
        },
    };
}
