import {
    RUN_LOADOUT_LIMITS,
    SAVE_LIMITS,
    SuspendedRunStateSchema,
    hashString,
    serializedSaveBytes,
    type PmdSaveBlob,
    type RunLoadout,
    type SuspendedRunRecord,
    type SuspendedRunState,
} from '@singularity/pmd-contracts';
import { runItemRows, runItemRowsBeyond } from '../../../shared/lib/items/run-item-rows';
import { readBerryGuards } from '../../../shared/lib/berry-guards/berry-guards';
import { readParkedCharge } from '../../../shared/lib/parked-charge/parked-charge';
import { pitOrderToPark, pitRunOrderOf } from '../../../shared/lib/pit-order/pit-order';
import { recruitAsksOf } from '../../../shared/lib/recruit-ask/recruit-ask';
import { isRecord } from '../../../shared/lib/util/is-record';
import { runNumberKeyOf } from '../../../shared/lib/registry/run-number';
import { lateNumberOf, numberAskDayOf } from '../../../shared/lib/registry/late-number';
import { isLayoutSource } from '../../../shared/lib/run-seeds/run-seeds';
import {
    TUTORIAL_SKIP_ACTIVITY,
    type CollapseTaken,
    type PmdPendingGrant,
    type PmdPitPartyMember,
    type PmdRunPartyMember,
    type PmdRunState,
    type PmdRunStoryGuest,
} from '../database/database.service';
import { lootRoundOf, runLootKey } from './run-loot-round';

/**
 * Suspended runs across a cloud restore (Discord report 2026-12-09, user 696:
 * Rest and leave on Sky Tower, the page closed, the cloud-save prompt on
 * return, "Use the cloud save", and the run and its whole bag were gone).
 *
 * A parked run (`pmdRunState`, written by Rest, a floor quicksave or a
 * reload mid-run) lived on this device only: the save blob had no field for
 * it, so no cloud copy held one. The run's bag is IN that row, because
 * entering a dungeon moves the home bag into the run (`carryBagIntoRun`).
 * `SaveService.importBlob` used to clear every row before writing the cloud
 * copy, so a restore of the player's own save threw the run and its bag away
 * without a word.
 *
 * Now the blob carries them (`PmdSaveBlob.suspendedRuns`, job 9023): every
 * keepable run rides each save (`suspendedRunsForBlob`), and a restore puts
 * the cloud copy's runs back (`blobSuspendedRuns`, `mergeSuspendedRuns`).
 *
 * The rule: a restore of the SAME account's save (`SyncService` decides,
 * the condition known recipes and play time are kept under) keeps this
 * device's plain parked runs that the server has not been told about. A run
 * the cloud never had is not something the cloud copy can be "newer" than.
 * What is still replaced whole:
 *
 * - another account's save, a guest's, or a restore left pending: nothing of
 *   the old save is carried into a different one;
 * - a run frozen awaiting rescue (`awaiting-rescue`): its settlement receipts
 *   live in the profile and storage the restore replaces, so keeping the run
 *   over another copy of them could settle it twice (765201338);
 * - the tutorial's own recovery row (`tutorialSkipSettlement`).
 *
 * `accepted` is the server copy's word: the runs the save this device last
 * agreed with the server on carried (`LastSyncedStamp.suspendedRuns`). Such a
 * run is the server copy's to keep or end: the cloud copy still holding it
 * puts it back, and the cloud copy without it says it ended on another
 * device. A cloud copy from a client before the field says nothing about
 * runs, so every keepable run stays on the device whatever it holds.
 *
 * That word is about moments of a run. What a cloud save says of the run
 * itself, at whichever moment the device has it, goes by its name
 * (`RunByName`, `runs-over.ts`).
 *
 * The bottom of this file is that server copy's wire form: the state Rest
 * and leave uploads (`suspendedRunState`) and the parked row a device with no
 * copy of its own rebuilds from what the server kept (`parkedRunOf`).
 */

/** A row a same-account restore keeps: a plain parked run, nothing that settles through the profile. */
export function isKeepableSuspendedRun(row: Pick<PmdRunState, 'id' | 'dungeonId' | 'status' | 'tutorialSkipSettlement'>): boolean {
    return (
        row.status === 'active' &&
        !row.tutorialSkipSettlement &&
        row.id !== TUTORIAL_SKIP_ACTIVITY &&
        row.dungeonId !== TUTORIAL_SKIP_ACTIVITY
    );
}

/** One run's identity at one moment: the activity it is parked under and when it was written. */
export function suspendedRunKey(row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'>): string {
    return `${row.dungeonId}@${row.updatedAt}`;
}

/**
 * The story flag a parked run's credited Poké leaves in the save
 * (`SaveService.creditParkedRunMoney`), as a money gift's does
 * (`giftMoneyFlag`). By `suspendedRunKey`, never the seed: seeds are reused
 * (a party's run entered again keeps its seed), and a second run on one seed
 * is owed its own Poké. At most 70 characters, under
 * `SAVE_LIMITS.recordKeyMax`.
 */
export function parkedRunMoneyFlag(row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'>): string {
    return `parked.money.${suspendedRunKey(row)}`;
}

/**
 * The story flag a parked run's bag leaves once all of it is home
 * (`SaveService.returnParkedItems`), and until then the receipt each item's
 * row carries. By `suspendedRunKey`, for the reason above.
 */
export function parkedRunItemsFlag(row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'>): string {
    return `parked.items.${suspendedRunKey(row)}`;
}

/**
 * How a parked row's bag is coming home. `round` is set for a run that was
 * played to its end (`SaveService.settleRunBag`, `run-loot-round.ts`): its row
 * holds the bag exactly as it comes home and what the run pays, and what has
 * no room is owed under the run. A played run's `'storage'` is a collapse,
 * which also costs the purse its share (`SaveService.payFinishedRun`). Null
 * for a parked run ended from town (`returnParkedItems`).
 */
export interface BagWayHome {
    readonly to: 'bag' | 'storage';
    readonly round: number | null;
}

const HOMEWARD_PREFIX = 'parked.home.';

/**
 * The story flag that says a parked row's bag has started for home, written
 * before the first copy moves. From then on the row is not a run to go back
 * to: some of its bag may be home already, and a resume would bring that home
 * a second time. All that is left is to finish it
 * (`SaveService.finishBagReturns`). At most 90 characters.
 */
export function bagHomewardFlag(row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'>, way: BagWayHome): string {
    return `${HOMEWARD_PREFIX}${way.to}.${suspendedRunKey(row)}${way.round === null ? '' : `#${way.round}`}`;
}

type Flags = Readonly<Record<string, boolean>>;

/** This row's flags of `bagHomewardFlag`. */
function homewardFlags(flags: Flags, row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'>): { flag: string; way: BagWayHome }[] {
    return (['bag', 'storage'] as const).flatMap(to => {
        const plain = bagHomewardFlag(row, { to, round: null });
        return Object.keys(flags).filter(flag => flags[flag] && (flag === plain || flag.startsWith(`${plain}#`)))
            .map(flag => ({ flag, way: { to, round: flag === plain ? null : Number(flag.slice(plain.length + 1)) } }));
    });
}

/** How this row's bag is on its way home, or null when the row is still a run. */
export function bagWayHome(flags: Flags, row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'>): BagWayHome | null {
    const [begun] = homewardFlags(flags, row);
    if (begun) return begun.way;
    // All of it is home, and only the row's delete is left
    return flags[parkedRunItemsFlag(row)] ? { to: 'bag', round: null } : null;
}

/**
 * The flags with this row's bag on its way. An activity has one row at a
 * time, so what an earlier row of it left behind goes in the same write.
 */
export function withBagHomeward(flags: Flags, row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'>, way: BagWayHome): Record<string, boolean> {
    const stale = new Set<string>();
    for (const flag of Object.keys(flags)) {
        const key = /^parked\.home\.(?:bag|storage)\.(.+?)(#\d+)?$/.exec(flag);
        if (!key?.[1].startsWith(`${row.dungeonId}@`)) continue;
        stale.add(flag);
        if (key[2]) stale.add(`parked.items.${key[1]}`).add(`parked.money.${key[1]}`);
    }
    return { ...Object.fromEntries(Object.entries(flags).filter(([flag]) => !stale.has(flag))), [bagHomewardFlag(row, way)]: true };
}

/** The flags once all of this row's bag is home. A played run's row stays marked until it is deleted (`withoutBagReturn`). */
export function withBagHome(flags: Flags, row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'>): Record<string, boolean> {
    const done = new Set(homewardFlags(flags, row).filter(({ way }) => way.round === null).map(({ flag }) => flag));
    return { ...Object.fromEntries(Object.entries(flags).filter(([flag]) => !done.has(flag))), [parkedRunItemsFlag(row)]: true };
}

/**
 * The flags of an uploaded copy whose row still holds what had no room
 * (`runsWithoutWhatIsHome`): its bag is on its way again, not all home.
 */
export function withBagOwed(flags: Flags, row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'>): Record<string, boolean> {
    const { [parkedRunItemsFlag(row)]: _home, ...open } = flags;
    return bagWayHome(open, row) ? open : { ...open, [bagHomewardFlag(row, { to: 'bag', round: null })]: true };
}

/** What the grant ledger owes one item of a returning bag under, when it has no room. */
export function bagOwedId(row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'> & Partial<Pick<PmdRunState, 'runSeed'>>, round: number | null, item: string): string {
    return `loot:${round === null ? suspendedRunKey(row) : runLootKey(row.dungeonId, row.runSeed ?? 0, round)}:${item}`;
}

/**
 * Is a ledger row from the return of this run's bag, now that a restore has
 * brought the run back? `flags` are the restored save's.
 *
 * - Its bag is on its way there too: what that return owes. Nothing when the
 *   save says all of it is home, since the run then brings nothing, and what
 *   is owed here stays owed.
 * - It is a run there still: whatever its end here owed since it was parked.
 */
export function returnOf(row: PmdRunState, flags: Flags): (grant: Pick<PmdPendingGrant, 'id' | 'createdAt'>) => boolean {
    if (flags[parkedRunItemsFlag(row)]) return () => false;
    const way = bagWayHome(flags, row);
    const owed = bagOwedId(row, way?.round ?? null, '');
    if (way) return ({ id }) => id.startsWith(owed);
    return ({ id, createdAt }) => id.startsWith(owed)
        || (id.startsWith(`loot:${row.dungeonId}:`) && lootRoundOf(id, row.runSeed) !== null && createdAt >= row.updatedAt);
}

/** The flags once a played run's row is deleted: every run ends, so nothing of its return may pile up. */
export function withoutBagReturn(flags: Flags, row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'>): Record<string, boolean> {
    const mine = new Set([parkedRunItemsFlag(row), parkedRunMoneyFlag(row), ...homewardFlags(flags, row).map(({ flag }) => flag)]);
    return Object.fromEntries(Object.entries(flags).filter(([flag]) => !mine.has(flag)));
}

/**
 * The parked runs a same-account restore leaves on the device, out of the
 * rows it holds now: every keepable run (`isKeepableSuspendedRun`) except one
 * the server has already been told about (`accepted`, by `suspendedRunKey`),
 * which is the server copy's to keep or end.
 */
export function suspendedRunsToKeep<T extends PmdRunState>(local: readonly T[], accepted: ReadonlySet<string> = new Set()): T[] {
    return local.filter(row => isKeepableSuspendedRun(row) && !accepted.has(suspendedRunKey(row)));
}

/** What the sync prompt says about one parked run (`SaveConflict.suspendedRuns`). */
export interface SuspendedRunNote {
    /** The activity it is parked under: a dungeon id, the Pit's or the raid's. */
    readonly dungeonId: string;
    /** The floor it resumes on. */
    readonly floor: number;
    /** Items in its bag, every stack counted. */
    readonly items: number;
    /**
     * Whether it is still there after "Use the cloud save": true for this
     * account's own save, false when the save on the device is a guest's or
     * another account's and the whole of it is replaced.
     */
    readonly keptOnCloudChoice: boolean;
    /**
     * Not kept, because the cloud copy says it ended on another device (the
     * server was told about it, and the cloud save no longer carries it:
     * `suspendedRunFate`'s `ended`), so its bag is not this device's to lose.
     */
    readonly endedElsewhere?: true;
    /**
     * The team fell here and sent an SOS (`sosRuns`), still waiting or already
     * rescued on the board: "Use the cloud save" ends it, bag and all, whoever
     * the save belongs to.
     */
    readonly sos?: true;
}

/**
 * The runs an SOS holds (`awaiting-rescue`), rescued on the board or not: the
 * board's rescue is only written into the run when the player accepts it. No
 * save blob carries one and no restore keeps one, so every import that
 * replaces the save on the device ends them.
 */
export function sosRuns<T extends PmdRunState>(local: readonly T[]): T[] {
    return local.filter(row => row.status === 'awaiting-rescue');
}

/** What the sync prompt says about a run of `sosRuns`. */
export function sosRunNote(row: PmdRunState): SuspendedRunNote {
    return { ...suspendedRunNote(row, false), sos: true };
}

export function suspendedRunNote(row: PmdRunState, keptOnCloudChoice: boolean, endedElsewhere = false): SuspendedRunNote {
    return {
        dungeonId: row.dungeonId,
        floor: row.floorNumber,
        items: row.inventory.reduce((sum, stack) => sum + Math.max(0, stack.count), 0),
        keptOnCloudChoice,
        ...(endedElsewhere && !keptOnCloudChoice ? { endedElsewhere: true as const } : {}),
    };
}

/** The RxDB row id is the activity id, and the run-state schema bounds it. */
const PARKED_ID_MAX = 32;

/**
 * The deepest floor a carried run reads at, the run-state schema's own bound
 * on a floor (`bossTakenFloor`). The Pit has no last floor. This is not the
 * wire's `RUN_LOADOUT_LIMITS.maxFloor`: the server never reads the blob's
 * `suspendedRuns`, and a row left out here is a run and its bag lost.
 */
export const PARKED_FLOOR_MAX = 100_000;

// ── In the save blob (`PmdSaveBlob.suspendedRuns`, job 9023) ────────────────

/**
 * The parked runs a save carries: every keepable run (`isKeepableSuspendedRun`),
 * newest first, each as plain JSON (an `undefined` field is no field, which
 * `canonicalJson` would otherwise refuse). Over the contract's bound
 * (`SAVE_LIMITS.suspendedRunsBytes`) the oldest are left out rather than the
 * save refused: they stay on this device, as every run did before the field.
 */
export function suspendedRunsForBlob(rows: readonly PmdRunState[]): PmdRunState[] {
    const newestFirst = suspendedRunsToKeep(rows).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const carried: PmdRunState[] = [];
    // `[` and `]`, then each row and the comma before every row but the first.
    let bytes = 2;
    for (const { walletAtCollapse: _held, collapseSettlementId: _id, ...row } of newestFirst) {
        // The wallet a rescued run still holds is counted in the save's purse
        // instead (`sosWalletAway`), so no build that restores it can lose it.
        const plain = JSON.parse(JSON.stringify(row)) as PmdRunState;
        const cost = serializedSaveBytes(plain) + (carried.length > 0 ? 1 : 0);
        if (bytes + cost > SAVE_LIMITS.suspendedRunsBytes) continue;
        carried.push(plain);
        bytes += cost;
    }
    return carried;
}

/**
 * The parked runs a save blob carries, one per activity, each read field by
 * field (`carriedRunOf`), so a row this build cannot hold is left out rather
 * than failing the restore. Null when the blob says nothing about runs: a
 * client from before the field, or a value that is not a list. An empty
 * list is a save with none.
 */
export function blobSuspendedRuns(blob: Pick<PmdSaveBlob, 'suspendedRuns'>): PmdRunState[] | null {
    const raw = blob.suspendedRuns;
    if (!Array.isArray(raw)) return null;
    const byActivity = new Map<string, PmdRunState>();
    for (const value of raw as unknown[]) {
        const row = carriedRunOf(value);
        if (!row) continue;
        const other = byActivity.get(row.dungeonId);
        if (!other || other.updatedAt < row.updatedAt) byActivity.set(row.dungeonId, row);
    }
    return [...byActivity.values()];
}

/** The `suspendedRunKey` of every run a blob carries; empty when it says nothing. */
export function blobSuspendedRunKeys(blob: Pick<PmdSaveBlob, 'suspendedRuns'>): string[] {
    return (blobSuspendedRuns(blob) ?? []).map(suspendedRunKey);
}

/** What a cloud save says of one of the device's runs, at whichever moment the device has it (`runs-over.ts`). */
export interface RunByName {
    /** It is over there, its bag is home in that save, and this device's copy is a second one. */
    readonly over: (row: PmdRunState) => boolean;
    /** That save has it at a later moment, which takes the place of this one. */
    readonly later: (row: PmdRunState) => boolean;
}

/**
 * A same-account restore's runs: the device's rows it leaves in place
 * (`keep`), and the cloud copy's rows it writes (`adopt`).
 *
 * - A cloud copy that says nothing about runs (`server` null) leaves every
 *   keepable run where it is and writes none.
 * - Otherwise a device row the server was never told about (not in
 *   `accepted`) stays: it is newer than the cloud copy, or another run, and
 *   it wins over the cloud copy's run of the same activity.
 * - A device row the server WAS told about is the cloud copy's word: its
 *   run of that activity replaces it, and none ends it (it ended on another
 *   device, whose save the restore brings).
 * - So is one the cloud copy holds itself, by `suspendedRunKey`, though the
 *   device never heard that upload was stored. What is home of a bag on its
 *   way is left out of the cloud's row (`homeward-upload.ts`), and the
 *   device's would bring it home a second time.
 * - So is the same run by name (`byName`): over there, its bag is home in the
 *   cloud copy, and at a later moment there, it is in the cloud's row.
 * - Every cloud run of an activity the device keeps no run of is written.
 */
export function mergeSuspendedRuns(
    local: readonly PmdRunState[],
    server: readonly PmdRunState[] | null,
    accepted: ReadonlySet<string>,
    byName?: RunByName,
): { readonly keep: PmdRunState[]; readonly adopt: PmdRunState[] } {
    if (server === null) return { keep: suspendedRunsToKeep(local), adopt: [] };
    const keep = suspendedRunsToKeep(local, new Set([...accepted, ...server.map(suspendedRunKey)]))
        .filter(row => !byName?.over(row) && !byName?.later(row));
    const kept = new Set(keep.map(row => row.dungeonId));
    return { keep, adopt: server.filter(row => !kept.has(row.dungeonId)) };
}

/**
 * The cloud copy's runs to write into the device BEFORE the restore-or-keep
 * question is raised (owner direction 2026-12-09), so that neither answer
 * can lose them and the expedition board offers the rejoin meanwhile:
 *
 * - a run of an activity the device holds no row of;
 * - a run replacing the device's own of the same activity, when the server
 *   was told about the device's (it is the cloud copy's word on that run,
 *   played on since on another device).
 *
 * Never one this device has had itself (`seen`, `runs-seen.ts`), as it was
 * parked: it has ended or been played on here since, and writing it back would
 * hand its bag out twice under "Keep this device's save". Whether the device
 * heard that the upload was stored makes no difference. Nor one this save has
 * ended, at whichever moment the cloud has it (`endedHere`,
 * `endedInThisSave`). And never over a row that is not a plain parked run (a
 * rescue, the tutorial's).
 */
export function cloudRunsToAdopt(
    local: readonly PmdRunState[],
    server: readonly PmdRunState[] | null,
    accepted: ReadonlySet<string>,
    seen: ReadonlySet<string> = accepted,
    endedHere: (run: PmdRunState) => boolean = () => false,
): PmdRunState[] {
    if (server === null) return [];
    const byActivity = new Map(local.map(row => [row.dungeonId, row]));
    return server.filter(run => {
        if (accepted.has(suspendedRunKey(run)) || seen.has(suspendedRunKey(run)) || endedHere(run)) return false;
        const own = byActivity.get(run.dungeonId);
        if (!own) return true;
        return isKeepableSuspendedRun(own) && accepted.has(suspendedRunKey(own)) && suspendedRunKey(own) !== suspendedRunKey(run);
    });
}

/**
 * What "Use the cloud save" does to one of the device's parked runs, by the
 * rules of `mergeSuspendedRuns`: `kept` (its own, or the cloud copy's version
 * of the same run), `ended` (the cloud copy says so by the run's name, or the
 * server was told about it and the cloud copy no longer holds it: it ended on
 * another device), or `lost` (the save on the device is not this account's,
 * and is replaced whole).
 */
export function suspendedRunFate(
    row: PmdRunState,
    context: {
        readonly sameAccount: boolean;
        readonly server: readonly PmdRunState[] | null;
        readonly accepted: ReadonlySet<string>;
        readonly byName?: RunByName;
    },
): 'kept' | 'ended' | 'lost' {
    if (!context.sameAccount) return 'lost';
    if (context.byName?.over(row)) return 'ended';
    if (context.server === null || !context.accepted.has(suspendedRunKey(row))) return 'kept';
    return context.server.some(run => run.dungeonId === row.dungeonId) ? 'kept' : 'ended';
}

/**
 * One parked row of a blob's `suspendedRuns`, as this build holds it, or
 * null. Opaque on the wire (the contract's `z.unknown()`), so every field is
 * read the way `pmdRunStateSchema` would accept it, and a field that does not
 * read is left out (each has its absent meaning on `PmdRunState`). Only a
 * plain parked run reads: never a rescue's, never the tutorial's. The row id
 * is its activity, and `updatedAt` is kept as written, so the row names the
 * same run on every device (`suspendedRunKey`).
 */
export function carriedRunOf(value: unknown): PmdRunState | null {
    if (!isRecord(value)) return null;
    const dungeonId = value['dungeonId'];
    if (typeof dungeonId !== 'string' || dungeonId.length === 0 || dungeonId.length > PARKED_ID_MAX) return null;
    if (dungeonId === TUTORIAL_SKIP_ACTIVITY || value['status'] !== 'active' || value['tutorialSkipSettlement'] !== undefined) {
        return null;
    }
    const runSeed = finite(value['runSeed']);
    const floorNumber = wholeIn(value['floorNumber'], 1, PARKED_FLOOR_MAX);
    const belly = finite(value['belly']);
    const inventory = inventoryOf(value['inventory']);
    const updatedAt = value['updatedAt'];
    if (runSeed === undefined || floorNumber === undefined || belly === undefined || !inventory) return null;
    if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) return null;
    return {
        id: dungeonId,
        dungeonId,
        runSeed,
        floorNumber,
        belly,
        inventory,
        status: 'active',
        rescueJobId: null,
        ...optional('publicSeed', int32(value['publicSeed'])),
        ...optional('layoutSource', isLayoutSource(value['layoutSource']) ? value['layoutSource'] : undefined),
        ...optional('party', partyOf(value['party'])),
        ...optional('turnCount', finite(value['turnCount'])),
        ...optional('turnsOnFloor', finite(value['turnsOnFloor'])),
        ...optional('shopHostile', typeof value['shopHostile'] === 'boolean' ? value['shopHostile'] : undefined),
        ...optional('shopTheftValue', finite(value['shopTheftValue'])),
        ...optional('money', finite(value['money'])),
        ...optional('mode', modeOf(value['mode'])),
        ...optional('pitParty', pitPartyOf(value['pitParty'])),
        ...optional('lootedTiles', stringsOf(value['lootedTiles'])),
        ...optional('trapUses', trapUsesOf(value['trapUses'])),
        ...optional('raidWeekKey', typeof value['raidWeekKey'] === 'string' ? value['raidWeekKey'] : undefined),
        ...optional('restedBellyBonus', finite(value['restedBellyBonus'])),
        ...optional('maxBellyRaise', wholeIn(value['maxBellyRaise'], 0, 1000)),
        ...optional('moveRankPoints', moveRankPointsOf(value['moveRankPoints'])),
        ...optional('cafeMeal', cafeMealOf(value['cafeMeal'])),
        ...optional('storyDescentBeat', storyDescentBeatOf(value['storyDescentBeat'])),
        ...optional('storyGuest', storyGuestOf(value['storyGuest'])),
        ...optional('coatSalt', wholeIn(value['coatSalt'], 1, 0x7fffffff)),
        ...optional('numberKey', runNumberKeyOf(value['numberKey'])),
        ...optional('lateNumber', lateNumberOf(value['lateNumber'])),
        ...optional('numberAskDay', numberAskDayOf(value['numberAskDay'])),
        ...optional('coatsTaken', coatsTakenOf(value['coatsTaken'])),
        ...optional('bossTakenFloor', wholeIn(value['bossTakenFloor'], 1, PARKED_FLOOR_MAX)),
        ...optional('shortcuts', shortcutsOf(value['shortcuts'])),
        ...optional('pitOrder', parkedPitOrderOf(value['pitOrder'])),
        ...optional('sentHome', sentHomeOf(value['sentHome'])),
        ...optional('recruitAsks', recruitAsksOf(value['recruitAsks'])),
        updatedAt,
    };
}

/** A parked bag, stack by stack; a stack that does not read is left out, as `runItemRows` leaves it out. */
function inventoryOf(value: unknown): PmdRunState['inventory'] | undefined {
    if (!Array.isArray(value)) return undefined;
    const stacks: PmdRunState['inventory'] = [];
    for (const stack of value as unknown[]) {
        if (!isRecord(stack)) continue;
        const itemKey = stack['itemKey'];
        const count = wholeIn(stack['count'], 1, RUN_LOADOUT_LIMITS.rowQtyMax);
        if (typeof itemKey !== 'string' || itemKey.length === 0 || itemKey.length > RUN_LOADOUT_LIMITS.itemIdChars) continue;
        if (count === undefined) continue;
        stacks.push({ itemKey, count, ...(typeof stack['sticky'] === 'boolean' ? { sticky: stack['sticky'] } : {}) });
    }
    return stacks;
}

function moveRankPointsOf(value: unknown): Record<string, number> | undefined {
    if (!isRecord(value)) return undefined;
    const points: Record<string, number> = {};
    for (const [move, earned] of Object.entries(value)) {
        const whole = wholeIn(earned, 1, 250);
        if (whole === undefined) return undefined;
        points[move] = whole;
    }
    return points;
}

// ── The server copy (#6247) ──────────────────────────────────────────────────

/**
 * Rest and leave's run, as `PutSaveRequest.suspendedRun` carries it: the
 * parked row (`DungeonScene.quicksaveRun` has just written it), and what the
 * scene knows beside it. `suspendedAt` is the row's own `updatedAt`, so the
 * server's record names the very row it came from (`suspendedRunKey`).
 *
 * - `bag` is the parked bag, one row per stack (`runItemRows`).
 * - `loot` is what that bag holds beyond `carriedIn`, the loadout the run's
 *   entry sent with its run grant; empty when the scene has none to give
 *   (a run kind that asks no grant).
 * - `detail` is the rest of the row a resume needs on another device, the
 *   seed first. Over the contract's bound, its bulkiest parts are left out
 *   in turn (the floor's looted tiles and trap uses, then the Pit's copies
 *   and the party's vitals): each comes back as a fresh one on that device.
 *
 * Null when even the bare state fails the contract (an activity id too long
 * for it, a floor past its bound): the save goes up without it rather than be
 * refused whole for it.
 */
export function suspendedRunState(
    row: PmdRunState,
    beside: { readonly runKey?: string | null; readonly carriedIn?: RunLoadout | null } = {},
): SuspendedRunState | null {
    const bag = runItemRows(row.inventory);
    const bare: SuspendedRunState = {
        dungeonId: row.dungeonId,
        floor: row.floorNumber,
        belly: row.belly,
        loot: beside.carriedIn ? runItemRowsBeyond(bag, beside.carriedIn) : [],
        bag,
        ...(beside.runKey ? { runKey: beside.runKey } : {}),
        suspendedAt: row.updatedAt,
    };
    for (const detail of detailsSmallestLast(row)) {
        const parsed = SuspendedRunStateSchema.safeParse({ ...bare, detail });
        if (parsed.success) return parsed.data;
    }
    const parsed = SuspendedRunStateSchema.safeParse(bare);
    return parsed.success ? parsed.data : null;
}

/** The run detail, whole first, then with its bulkiest parts left out in turn. */
function detailsSmallestLast(row: PmdRunState): ParkedRunDetail[] {
    const whole: ParkedRunDetail = {
        runSeed: row.runSeed,
        publicSeed: row.publicSeed,
        layoutSource: row.layoutSource,
        party: row.party,
        turnCount: row.turnCount,
        turnsOnFloor: row.turnsOnFloor,
        shopHostile: row.shopHostile,
        shopTheftValue: row.shopTheftValue,
        money: row.money,
        mode: row.mode,
        pitParty: row.pitParty,
        lootedTiles: row.lootedTiles,
        trapUses: row.trapUses,
        raidWeekKey: row.raidWeekKey,
        restedBellyBonus: row.restedBellyBonus,
        maxBellyRaise: row.maxBellyRaise,
        cafeMeal: row.cafeMeal,
        storyDescentBeat: row.storyDescentBeat,
        storyGuest: row.storyGuest,
        coatSalt: row.coatSalt,
        numberKey: row.numberKey,
        lateNumber: row.lateNumber,
        numberAskDay: row.numberAskDay,
        coatsTaken: row.coatsTaken,
        bossTakenFloor: row.bossTakenFloor,
        shortcuts: row.shortcuts,
        pitOrder: row.pitOrder,
        sentHome: row.sentHome,
        recruitAsks: row.recruitAsks,
    };
    // The shinies knocked out on the floor are the floor's, as its loot is.
    const { lootedTiles: _tiles, trapUses: _traps, coatsTaken: _taken, ...floorless } = whole;
    // The story guest is floor vitals too, so it goes with the party's.
    const { pitParty: _copies, party: _vitals, storyGuest: _guest, ...bare } = floorless;
    // JSON's own view of each: an `undefined` field is no field.
    return [whole, floorless, bare].map(detail => JSON.parse(JSON.stringify(detail)) as ParkedRunDetail);
}

/** What `detail` carries: the parked row's fields that `SuspendedRunState` has no top-level field for. */
type ParkedRunDetail = Partial<
    Pick<
        PmdRunState,
        | 'runSeed'
        | 'publicSeed'
        | 'layoutSource'
        | 'party'
        | 'turnCount'
        | 'turnsOnFloor'
        | 'shopHostile'
        | 'shopTheftValue'
        | 'money'
        | 'mode'
        | 'pitParty'
        | 'lootedTiles'
        | 'trapUses'
        | 'raidWeekKey'
        | 'restedBellyBonus'
        | 'maxBellyRaise'
        | 'cafeMeal'
        | 'storyDescentBeat'
        | 'storyGuest'
        | 'coatSalt'
        | 'numberKey'
        | 'lateNumber'
        | 'numberAskDay'
        | 'coatsTaken'
        | 'bossTakenFloor'
        | 'shortcuts'
        | 'pitOrder'
        | 'sentHome'
        | 'recruitAsks'
    >
>;

/** The parked row a record names, by `suspendedRunKey`. */
export function suspendedRecordKey(record: Pick<SuspendedRunState, 'dungeonId' | 'suspendedAt'>): string {
    return suspendedRunKey({ dungeonId: record.dungeonId, updatedAt: record.suspendedAt });
}

/**
 * The parked row a device rebuilds from the server's record of a Rest and
 * leave, when it holds no run of that activity itself (#6247: the run was
 * suspended on another device, or a restore replaced the save that held it).
 * Floor, belly and bag are the record's own; the rest is read field by field
 * out of its opaque `detail`, and a field that does not read is left out, as
 * an older row leaves it out (each has its absent meaning on `PmdRunState`).
 * A record with no seed rebuilds its floors from one derived from the
 * record: a different layout, the same run. Null for an activity id the
 * run-state store cannot hold.
 */
export function parkedRunOf(record: SuspendedRunRecord): Omit<PmdRunState, 'id' | 'updatedAt'> | null {
    if (record.dungeonId.length > PARKED_ID_MAX || record.dungeonId === TUTORIAL_SKIP_ACTIVITY) return null;
    const detail = isRecord(record.detail) ? record.detail : {};
    const runSeed = finite(detail['runSeed']) ?? hashString(suspendedRecordKey(record));
    return {
        dungeonId: record.dungeonId,
        runSeed,
        floorNumber: record.floor,
        belly: record.belly,
        inventory: record.bag.map(row => ({ itemKey: row.itemId, count: row.qty, sticky: false })),
        status: 'active',
        rescueJobId: null,
        // A record with no seed of its own has no public seed either: the
        // derived one plays offline (`runSeedsOf` reads the absence so).
        ...optional('publicSeed', finite(detail['runSeed']) === undefined ? undefined : int32(detail['publicSeed'])),
        ...optional('layoutSource', finite(detail['runSeed']) !== undefined && isLayoutSource(detail['layoutSource']) ? detail['layoutSource'] : undefined),
        ...optional('party', partyOf(detail['party'])),
        ...optional('turnCount', finite(detail['turnCount'])),
        ...optional('turnsOnFloor', finite(detail['turnsOnFloor'])),
        ...optional('shopHostile', typeof detail['shopHostile'] === 'boolean' ? detail['shopHostile'] : undefined),
        ...optional('shopTheftValue', finite(detail['shopTheftValue'])),
        ...optional('money', finite(detail['money'])),
        ...optional('mode', modeOf(detail['mode'])),
        ...optional('pitParty', pitPartyOf(detail['pitParty'])),
        ...optional('lootedTiles', stringsOf(detail['lootedTiles'])),
        ...optional('trapUses', trapUsesOf(detail['trapUses'])),
        ...optional('raidWeekKey', typeof detail['raidWeekKey'] === 'string' ? detail['raidWeekKey'] : undefined),
        ...optional('restedBellyBonus', finite(detail['restedBellyBonus'])),
        ...optional('maxBellyRaise', wholeIn(detail['maxBellyRaise'], 0, 1000)),
        ...optional('cafeMeal', cafeMealOf(detail['cafeMeal'])),
        ...optional('storyDescentBeat', storyDescentBeatOf(detail['storyDescentBeat'])),
        ...optional('storyGuest', storyGuestOf(detail['storyGuest'])),
        // A record with no seed of its own rebuilds other floors: their coats are new too.
        ...optional('coatSalt', finite(detail['runSeed']) === undefined ? undefined : wholeIn(detail['coatSalt'], 1, 0x7fffffff)),
        ...optional('numberKey', finite(detail['runSeed']) === undefined ? undefined : runNumberKeyOf(detail['numberKey'])),
        ...optional('lateNumber', finite(detail['runSeed']) === undefined ? undefined : lateNumberOf(detail['lateNumber'])),
        ...optional('numberAskDay', finite(detail['runSeed']) === undefined ? undefined : numberAskDayOf(detail['numberAskDay'])),
        ...optional('coatsTaken', finite(detail['runSeed']) === undefined ? undefined : coatsTakenOf(detail['coatsTaken'])),
        ...optional('bossTakenFloor', finite(detail['runSeed']) === undefined ? undefined : wholeIn(detail['bossTakenFloor'], 1, PARKED_FLOOR_MAX)),
        // Floors not walked stay not walked, also where a record with no seed rebuilds others
        ...optional('shortcuts', shortcutsOf(detail['shortcuts'])),
        ...optional('pitOrder', parkedPitOrderOf(detail['pitOrder'])),
        ...optional('sentHome', sentHomeOf(detail['sentHome'])),
        ...optional('recruitAsks', finite(detail['runSeed']) === undefined ? undefined : recruitAsksOf(detail['recruitAsks'])),
    };
}

function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
    return (value === undefined ? {} : { [key]: value }) as Partial<Record<K, V>>;
}

function finite(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** A public seed as a run holds it: a whole number in the int32 range. */
function int32(value: unknown): number | undefined {
    return wholeIn(value, -0x80000000, 0x7fffffff);
}

function wholeIn(value: unknown, min: number, max: number): number | undefined {
    return Number.isInteger(value) && (value as number) >= min && (value as number) <= max ? (value as number) : undefined;
}

function stringsOf(value: unknown): string[] | undefined {
    return Array.isArray(value) && value.every(item => typeof item === 'string') ? (value as string[]) : undefined;
}

function numbersOf(value: unknown): number[] | undefined {
    return Array.isArray(value) && value.every(item => finite(item) !== undefined) ? (value as number[]) : undefined;
}

function partyOf(value: unknown): PmdRunPartyMember[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const party: PmdRunPartyMember[] = [];
    for (const member of value) {
        if (!isRecord(member) || typeof member['rosterId'] !== 'string') return undefined;
        const hp = finite(member['hp']);
        const maxHp = finite(member['maxHp']);
        const pp = numbersOf(member['pp']);
        if (hp === undefined || maxHp === undefined || !pp) return undefined;
        const held = member['heldItem'];
        party.push({
            rosterId: member['rosterId'], hp, maxHp, pp,
            ...optional('guards', readBerryGuards(member['guards'])),
            ...optional('charge', readParkedCharge(member['charge'])),
            // The mark without its item would empty a hand that holds one
            ...(member['handLive'] === true && (typeof held === 'string' || held === null) ? { heldItem: held, handLive: true } : {}),
            ...optional('fallen', stringsOf(member['fallen'])),
            ...optional('taken', takenOf(member['taken'])),
        });
    }
    return party;
}

function takenOf(value: unknown): CollapseTaken | undefined {
    if (!isRecord(value)) return undefined;
    const { heldItem, fusedWith } = value;
    return {
        ...(typeof heldItem === 'string' ? { heldItem } : {}),
        ...(typeof fusedWith === 'string' ? { fusedWith } : {}),
    };
}

function pitPartyOf(value: unknown): PmdPitPartyMember[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const copies: PmdPitPartyMember[] = [];
    for (const copy of value) {
        if (!isRecord(copy) || typeof copy['rosterId'] !== 'string' || typeof copy['species'] !== 'string') return undefined;
        const dexNo = finite(copy['dexNo']);
        const level = finite(copy['level']);
        const xp = finite(copy['xp']);
        const moves = stringsOf(copy['moves']);
        if (dexNo === undefined || level === undefined || xp === undefined || !moves) return undefined;
        const links = copy['moveLinks'];
        const moveLinks = Array.isArray(links) && links.every(link => typeof link === 'boolean') ? (links as boolean[]) : undefined;
        const held = copy['heldItem'];
        const tutorMoves = wholeIn(copy['tutorMoves'], 1, 999);
        const fallen = stringsOf(copy['fallenHands'])?.filter(item => item.length > 0 && item.length <= RUN_LOADOUT_LIMITS.itemIdChars);
        // Left out, a restored run would refill from storage a second time
        const restockFloor = wholeIn(copy['restockFloor'], 1, PARKED_FLOOR_MAX);
        copies.push({
            rosterId: copy['rosterId'],
            species: copy['species'],
            dexNo,
            level,
            xp,
            moves,
            ...(moveLinks ? { moveLinks } : {}),
            ...(typeof held === 'string' || held === null ? { heldItem: held } : {}),
            ...(copy['handLive'] === true ? { handLive: true } : {}),
            // Left out, what a copy with no roster member was given is lost
            ...(copy['handOwn'] === true ? { handOwn: true } : {}),
            ...(fallen?.length ? { fallenHands: fallen } : {}),
            ...(tutorMoves ? { tutorMoves } : {}),
            ...(restockFloor ? { restockFloor } : {}),
            // Left out, the rest of the run would be laid in the main quest's order
            ...pitRunOrderOf(copy),
        });
    }
    return copies;
}

function trapUsesOf(value: unknown): Record<string, number> | undefined {
    if (!isRecord(value)) return undefined;
    const uses: Record<string, number> = {};
    for (const [tile, times] of Object.entries(value)) {
        const sprung = wholeIn(times, 1, 99);
        if (sprung === undefined) return undefined;
        uses[tile] = sprung;
    }
    return uses;
}

/** The first floor is always walked, so a landing lies at least two past what was skipped. */
function shortcutsOf(value: unknown): PmdRunState['shortcuts'] | undefined {
    if (!isRecord(value)) return undefined;
    const skipped = wholeIn(value['skipped'], 1, PARKED_FLOOR_MAX);
    if (skipped === undefined) return undefined;
    const landing = wholeIn(value['landing'], skipped + 2, PARKED_FLOOR_MAX);
    return landing === undefined ? undefined : { skipped, landing };
}

/** The members sent home, as the schema bounds them; one that does not read is left out. */
function sentHomeOf(value: unknown): string[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const ids = (value as unknown[]).filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 64);
    return ids.length > 0 ? ids.slice(0, 256) : undefined;
}

/** Left out, a run saved on its way in would take the order of the day it is resumed on. */
function parkedPitOrderOf(value: unknown): PmdRunState['pitOrder'] | undefined {
    if (!isRecord(value) || value['pitRule'] === undefined) return undefined;
    const order = pitRunOrderOf(value);
    return order ? pitOrderToPark(order) : undefined;
}

function cafeMealOf(value: unknown): PmdRunState['cafeMeal'] | undefined {
    if (!isRecord(value) || typeof value['dish'] !== 'string' || value['dish'].length > 32) return undefined;
    const floorsLeft = wholeIn(value['floorsLeft'], 0, 100);
    return floorsLeft === undefined ? undefined : { dish: value['dish'], floorsLeft };
}

function modeOf(value: unknown): PmdRunState['mode'] {
    return value === 'pit' || value === 'story' ? value : undefined;
}

function storyDescentBeatOf(value: unknown): string | null | undefined {
    return typeof value === 'string' || value === null ? value : undefined;
}

/**
 * The story guest standing at the park (bug #7010), read the way
 * `pmdRunStateSchema` bounds it: `null` (no guest) stays `null`, and a record
 * that does not read whole is undefined, so the row reads as parked before
 * the field and the scene infers the guest.
 */
function storyGuestOf(value: unknown): PmdRunStoryGuest | null | undefined {
    if (value === null) return null;
    if (!isRecord(value)) return undefined;
    const id = value['id'];
    if (typeof id !== 'string' || id.length === 0 || id.length > 64) return undefined;
    const level = wholeIn(value['level'], 1, 100);
    const hp = finite(value['hp']);
    const maxHp = finite(value['maxHp']);
    if (level === undefined || hp === undefined || hp < 0 || maxHp === undefined || maxHp < 1) return undefined;
    const moves = stringsOf(value['moves']);
    if (!moves || moves.length > 4 || moves.some(move => move.length === 0 || move.length > 64)) return undefined;
    const pp = value['pp'];
    if (!Array.isArray(pp) || pp.length > 4 || !pp.every(left => wholeIn(left, 0, Number.MAX_SAFE_INTEGER) !== undefined)) return undefined;
    const links = value['moveLinks'];
    let moveLinks: boolean[] | undefined;
    if (links !== undefined) {
        if (!Array.isArray(links) || links.length > 3 || !links.every(link => typeof link === 'boolean')) return undefined;
        moveLinks = links as boolean[];
    }
    return { id, level, hp, maxHp, moves, pp: pp as number[], ...(moveLinks ? { moveLinks } : {}), ...optional('guards', readBerryGuards(value['guards'])) };
}

/**
 * The coat draws knocked out on the parked floor (owner 2026-12-19), read
 * the way `pmdRunStateSchema` bounds them; a list that does not read whole
 * is undefined, so the row reads as one with none taken.
 */
function coatsTakenOf(value: unknown): number[] | undefined {
    if (!Array.isArray(value) || value.length > 256) return undefined;
    const draws = value.map(draw => wholeIn(draw, 0, 100000));
    return draws.every((draw): draw is number => draw !== undefined) ? draws : undefined;
}
