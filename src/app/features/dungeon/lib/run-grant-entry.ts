import type { PitRunOrder, RunEntryKind, RunLoadout } from '@singularity/pmd-contracts';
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
 * Every entry asks, whatever its kind (job 9023), and its ask carries the
 * loadout:
 *
 * - a fresh entry, from the dungeon gate or the expedition board;
 * - a resume of a parked run (Rest and leave, a floor quicksave, a reload
 *   mid-floor): the parked bag plus whatever the home bag adds;
 * - a party run, its late joiners and its rejoiners, each on its own entry;
 * - a rescue, which is an expedition into the dungeon of the run it saves;
 * - a story descent, the Pit, a raid and a dojo bout. These take no wild
 *   recruits (doc 28 §3.1.9 step 1), so their ask names its `entryKind` and
 *   opens a LOADOUT-ONLY run (pmd-contracts `OpenAcquisitionRunRequest`):
 *   no recruit slots, its own day cap (`loadoutRunsPerDay`) rather than the
 *   expedition's, and its id is the activity's (`savedRunIdFor`: the Pit's,
 *   the raid's, or the dungeon's), never refused for being outside the
 *   catalog. A dojo bout's bag is its kit or a copy of the bag, and it is
 *   reported as what the bout carried in all the same.
 *
 * Its retries are the same ask (`askRunGrant`: offline, a timeout, a 5xx, a
 * 429), so each carries the loadout too; once they run out, the entry has
 * no server row, and the bag reaches the server with the run's own exit
 * push or Rest and leave's upload instead.
 *
 * The entries that ask none, and why:
 *
 * - `tutorial` (`capRunKind`): its bag is not the save's
 *   (`carryCustodyFor`: untracked), and the contract has no kind for it.
 * - `seeded` (doc 87 §4.1, §5.1): its bag is a fixed kit that never came
 *   from the save and never goes back to it, it recruits nothing, and
 *   phase 1 makes no server call. The contract has no kind for it either.
 * - an expedition into a dungeon outside the acquisition catalog:
 *   `RegistryService.requestRunGrant` answers `ineligible` without a
 *   request, because api-time refuses it (`dungeonUnknown`) before writing
 *   any row, loadout included.
 * - a run with no dungeon to name.
 * - signed out, or offline past the retries: no account, or no answer, to
 *   keep it with. A signed-out run uploads nothing at all.
 */
export interface RunGrantAsk extends PitRunOrder {
    readonly dungeonId: string;
    readonly partyRunId?: string;
    readonly loadout: RunLoadout;
    /** Absent for an expedition, the one kind that opens recruit slots. */
    readonly entryKind?: Exclude<RunEntryKind, 'expedition'>;
    /** The run number this run was started with, or resumed or joined under (doc 28 §3.1.4); absent when it has none. */
    readonly numberKey?: string;
    readonly requestKey: string;
}

export type RunGrantSkip = 'tutorial' | 'seeded' | 'no-dungeon';

export interface RunGrantEntry {
    /**
     * The activity the run is parked under, if it has a dungeon
     * (`savedRunIdFor` over `DungeonRunService.dungeon()`): the dungeon's id
     * for an expedition, a story descent or a dojo bout, the Pit's or the
     * raid's for those.
     */
    readonly dungeonId: string | undefined;
    readonly kind: CapRunKind;
    /** This run instance's id: a party's shared uuid, or a solo run's own. */
    readonly runInstanceId: string;
    /** A party run (no local allies): its shared run id goes as `partyRunId`. */
    readonly partyRun: boolean;
    /** The run bag, after the home bag was carried in. */
    readonly bag: readonly { itemKey: string; count: number }[];
    /** The key of the run's number (`DungeonRunService.numberKey`), or null. */
    readonly numberKey?: string | null;
    /** The order the Pit's dungeons come in (`DungeonRunService.pitOrder`); nothing on the main quest's, or anywhere else. */
    readonly pitOrder?: PitRunOrder;
    /** Minted once for this run instance: the Idempotency-Key of every try. */
    readonly requestKey: string;
}

export function runGrantAsk(entry: RunGrantEntry): { ask: RunGrantAsk } | { skip: RunGrantSkip } {
    if (entry.kind === 'tutorial') return { skip: 'tutorial' };
    // A seeded run recruits nothing and carries nothing home (doc 87 §4.1),
    // and phase 1 makes no server call (§5.1): no grant to ask for.
    if (entry.kind === 'seeded') return { skip: 'seeded' };
    if (!entry.dungeonId) return { skip: 'no-dungeon' };
    return {
        ask: {
            dungeonId: entry.dungeonId,
            ...(entry.partyRun && PARTY_RUN_ID.test(entry.runInstanceId) ? { partyRunId: entry.runInstanceId } : {}),
            loadout: runItemRows(entry.bag),
            ...(entry.kind === 'expedition' ? {} : { entryKind: entry.kind }),
            ...(entry.numberKey ? { numberKey: entry.numberKey } : {}),
            ...entry.pitOrder,
            requestKey: entry.requestKey,
        },
    };
}
