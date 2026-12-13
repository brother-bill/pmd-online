import {
    SuspendedRunStateSchema,
    hashString,
    type RunLoadout,
    type SuspendedRunRecord,
    type SuspendedRunState,
} from '@singularity/pmd-contracts';
import { runItemRows, runItemRowsBeyond } from '../../../shared/lib/items/run-item-rows';
import { isRecord } from '../../../shared/lib/util/is-record';
import {
    TUTORIAL_SKIP_ACTIVITY,
    type PmdPitPartyMember,
    type PmdRunPartyMember,
    type PmdRunState,
} from '../database/database.service';

/**
 * Suspended runs across a cloud restore (Discord report 2026-12-09, user 696:
 * Rest and leave on Sky Tower, the page closed, the cloud-save prompt on
 * return, "Use the cloud save", and the run and its whole bag were gone).
 *
 * A parked run (`pmdRunState`, written by Rest, a floor quicksave or a
 * reload mid-run) lives on this device only: the save blob has no field for
 * it, so no cloud copy ever holds one. The run's bag is IN that row, because
 * entering a dungeon moves the home bag into the run (`carryBagIntoRun`).
 * `SaveService.importBlob` used to clear every row before writing the cloud
 * copy, so a restore of the player's own save threw the run and its bag away
 * without a word.
 *
 * The rule now: a restore of the SAME account's save (`SyncService` decides,
 * the condition known recipes and play time are kept under) keeps this
 * device's plain parked runs. A run the cloud never had is not something the
 * cloud copy can be "newer" than. What is still replaced whole:
 *
 * - another account's save, a guest's, or a restore left pending: nothing of
 *   the old save is carried into a different one;
 * - a run frozen awaiting rescue (`awaiting-rescue`): its settlement receipts
 *   live in the profile and storage the restore replaces, so keeping the run
 *   over another copy of them could settle it twice (765201338);
 * - the tutorial's own recovery row (`tutorialSkipSettlement`).
 *
 * `accepted` is the hook for the server copy: a run the server already
 * holds (`SuspendedRunState`, sent by Rest and leave's upload, #6247) is the
 * server copy's to keep or end. `SyncService` passes none yet, so every
 * keepable run stays on the device whatever the server holds.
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
}

export function suspendedRunNote(row: PmdRunState, keptOnCloudChoice: boolean): SuspendedRunNote {
    return {
        dungeonId: row.dungeonId,
        floor: row.floorNumber,
        items: row.inventory.reduce((sum, stack) => sum + Math.max(0, stack.count), 0),
        keptOnCloudChoice,
    };
}

// ── The server copy (#6247) ──────────────────────────────────────────────────

/** The RxDB row id is the activity id, and the run-state schema bounds it. */
const PARKED_ID_MAX = 32;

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
    };
    const { lootedTiles: _tiles, trapUses: _traps, ...floorless } = whole;
    const { pitParty: _copies, party: _vitals, ...bare } = floorless;
    // JSON's own view of each: an `undefined` field is no field.
    return [whole, floorless, bare].map(detail => JSON.parse(JSON.stringify(detail)) as ParkedRunDetail);
}

/** What `detail` carries: the parked row's fields that `SuspendedRunState` has no top-level field for. */
type ParkedRunDetail = Partial<
    Pick<
        PmdRunState,
        | 'runSeed'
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
    };
}

function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
    return (value === undefined ? {} : { [key]: value }) as Partial<Record<K, V>>;
}

function finite(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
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
        party.push({ rosterId: member['rosterId'], hp, maxHp, pp });
    }
    return party;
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
        copies.push({
            rosterId: copy['rosterId'],
            species: copy['species'],
            dexNo,
            level,
            xp,
            moves,
            ...(moveLinks ? { moveLinks } : {}),
            ...(typeof held === 'string' || held === null ? { heldItem: held } : {}),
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
