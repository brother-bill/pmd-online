import {
    RUN_LOADOUT_LIMITS,
    SuspendedRunRecordSchema,
    SuspendedRunStateSchema,
    hashString,
    type RunLoadout,
    type SaveSlotId,
    type SuspendedRunRecord,
    type SuspendedRunState,
} from '@singularity/pmd-contracts';
import type { PmdRunState } from '../database/database.service';
import { isKeepableSuspendedRun } from '../save/suspended-runs';
import { slotScopedKey } from '../save-slots/save-slot-pointer';
import { runLoadout, runLoot } from '../../../shared/lib/registry/run-loadout';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * Rest and leave's run, kept by api-time beside the save (#6247, owner
 * 2026-12-09; the server half is api-time #834).
 *
 * Why: the run's bag lives in the parked run (`pmdRunState`), which no save
 * blob holds, so a run Rest and leave parked was on one device only. User
 * 696's Sky Tower run and its whole bag were recoverable only from a
 * database restore. So the one save Rest and leave uploads carries the parked
 * run too (`PutSaveRequest.suspendedRun`: floor, belly, loot, bag, and the
 * rest of the row as `detail`), and the next load anywhere puts it back on a
 * device that has none (`SaveResponse.suspendedRun`), before any cloud-sync
 * prompt is raised.
 *
 * What this device remembers, per account and save slot (`SuspendedRunLedger`):
 *
 * - `owed`: a Rest whose upload has not landed. Every PUT carries the run
 *   while it is owed (the Rest's own, its retries, a later checkpoint, the
 *   next boot's reconcile), so a failed upload is never forgotten, and the
 *   parked run stays on the device whatever happens to the upload.
 * - `held`: the state api-time was last known to keep (its answer to a PUT
 *   that carried one, or a GET). A run cleared here that api-time holds is
 *   forgotten there (`DELETE /pmd/save/suspended-run`), and a run api-time
 *   no longer holds was ended on another device.
 * - `clearing`: that DELETE, until it gets an answer.
 *
 * A state is named by its activity and the row's `updatedAt`, which the
 * upload sends as `suspendedAt` and a restore writes back as `updatedAt`
 * (`suspendedRunKey`), so "this device's copy" and "the server's copy" are
 * the same state exactly when the two agree.
 */

/** What a Rest says about the run it parked (`SyncService.pushSuspendedRun`). */
export interface SuspendedRunUpload {
    /** The activity the run is parked under (`savedRunIdFor`): a dungeon id, the Pit's or the raid's. */
    readonly runId: string;
    /** The bag this entry carried in (`runLoadout`), which the loot is counted from. */
    readonly entry?: RunLoadout;
    /** The acquisition run grant's key, when the run had one. */
    readonly runKey?: string;
}

/** A state api-time keeps, by activity and stamp. */
export interface HeldSuspendedRun {
    readonly dungeonId: string;
    readonly suspendedAt: string;
}

export interface SuspendedRunLedger {
    readonly owed?: SuspendedRunUpload;
    readonly held?: HeldSuspendedRun;
    /** The activity whose server copy is being forgotten. */
    readonly clearing?: string;
}

const LEDGER_KEY = 'pmd.suspendedRun.v1';

function ledgerKey(userId: number, slot: SaveSlotId): string {
    return `${slotScopedKey(LEDGER_KEY, slot)}:${userId}`;
}

function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

/** This device's ledger for `userId` on `slot`; empty when none or unreadable. */
export function readSuspendedRunLedger(userId: number, slot: SaveSlotId): SuspendedRunLedger {
    try {
        const raw = storage()?.getItem(ledgerKey(userId, slot));
        if (!raw) return {};
        const parsed: unknown = JSON.parse(raw);
        if (!isRecord(parsed)) return {};
        const ledger: { -readonly [K in keyof SuspendedRunLedger]: SuspendedRunLedger[K] } = {};
        const owed = parsed['owed'];
        if (isRecord(owed) && typeof owed['runId'] === 'string') {
            ledger.owed = {
                runId: owed['runId'],
                ...(Array.isArray(owed['entry']) ? { entry: runLoadout(loadoutStacks(owed['entry'])) } : {}),
                ...(typeof owed['runKey'] === 'string' ? { runKey: owed['runKey'] } : {}),
            };
        }
        const held = parsed['held'];
        if (isRecord(held) && typeof held['dungeonId'] === 'string' && typeof held['suspendedAt'] === 'string') {
            ledger.held = { dungeonId: held['dungeonId'], suspendedAt: held['suspendedAt'] };
        }
        if (typeof parsed['clearing'] === 'string') ledger.clearing = parsed['clearing'];
        return ledger;
    } catch {
        return {};
    }
}

/**
 * Write the ledger (an empty one removes the key). False when the browser
 * refused: the caller then knows the record did not stick.
 */
export function writeSuspendedRunLedger(userId: number, slot: SaveSlotId, ledger: SuspendedRunLedger): boolean {
    const store = storage();
    if (!store) return false;
    try {
        const key = ledgerKey(userId, slot);
        if (!ledger.owed && !ledger.held && ledger.clearing === undefined) store.removeItem(key);
        else store.setItem(key, JSON.stringify(ledger));
        return true;
    } catch {
        return false;
    }
}

/** Loadout rows read back from storage, as stacks `runLoadout` bounds again. */
function loadoutStacks(rows: readonly unknown[]): { itemKey: string; count: number }[] {
    return rows.flatMap(row =>
        isRecord(row) && typeof row['itemId'] === 'string' && typeof row['qty'] === 'number'
            ? [{ itemKey: row['itemId'], count: row['qty'] }]
            : [],
    );
}

/** One parked state's name: its activity and its stamp. */
export function sameSuspendedState(
    a: HeldSuspendedRun | undefined,
    b: { readonly dungeonId: string; readonly suspendedAt: string } | undefined,
): boolean {
    return a !== undefined && b !== undefined && a.dungeonId === b.dungeonId && a.suspendedAt === b.suspendedAt;
}

/** A parked row's name as the server would hold it. */
export function heldStateOf(row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'>): HeldSuspendedRun {
    return { dungeonId: row.dungeonId, suspendedAt: row.updatedAt };
}

/**
 * The fields of a parked row that ride as `detail`: everything a resume
 * reads that `floor`, `belly` and `bag` do not already say. Never the
 * rescue or settlement fields: a run frozen awaiting rescue is never
 * uploaded (`isKeepableSuspendedRun`).
 */
const DETAIL_FIELDS = [
    'runSeed',
    'inventory',
    'party',
    'turnCount',
    'turnsOnFloor',
    'shopHostile',
    'shopTheftValue',
    'mode',
    'pitParty',
    'lootedTiles',
    'trapUses',
    'money',
    'raidWeekKey',
    'restedBellyBonus',
    'maxBellyRaise',
    'cafeMeal',
    'storyDescentBeat',
] as const satisfies readonly (keyof PmdRunState)[];

/**
 * Detail fields given up, in order, when the detail would not fit
 * `RUN_LOADOUT_LIMITS.detailBytes`: what a resume can do without first (a
 * looted tile respawns, a spent trap is armed again), and the stacks last,
 * since `bag` still says what they hold.
 */
const DETAIL_SHED = ['lootedTiles', 'trapUses', 'pitParty', 'party', 'inventory'] as const;

function jsonBytes(value: unknown): number {
    return new TextEncoder().encode(JSON.stringify(value)).length;
}

function detailOf(row: PmdRunState): Record<string, unknown> | undefined {
    const detail: Record<string, unknown> = {};
    for (const field of DETAIL_FIELDS) {
        if (row[field] !== undefined) detail[field] = row[field];
    }
    for (const field of DETAIL_SHED) {
        if (jsonBytes(detail) <= RUN_LOADOUT_LIMITS.detailBytes) return detail;
        delete detail[field];
    }
    return jsonBytes(detail) <= RUN_LOADOUT_LIMITS.detailBytes ? detail : undefined;
}

/**
 * The parked row as Rest and leave uploads it, or null when it is not one a
 * Rest parks (a run frozen awaiting rescue, the tutorial's row) or does not
 * fit the wire. The loot is what the bag holds beyond the entry's loadout,
 * when the Rest knew it.
 */
export function suspendedRunState(row: PmdRunState, upload: SuspendedRunUpload): SuspendedRunState | null {
    if (!isKeepableSuspendedRun(row)) return null;
    const bag = runLoadout(row.inventory);
    const detail = detailOf(row);
    const state = SuspendedRunStateSchema.safeParse({
        dungeonId: row.dungeonId,
        floor: Math.min(Math.max(1, Math.floor(row.floorNumber)), RUN_LOADOUT_LIMITS.maxFloor),
        belly: Math.min(Math.max(0, row.belly), RUN_LOADOUT_LIMITS.bellyMax),
        loot: upload.entry ? runLoot(bag, upload.entry) : [],
        bag,
        ...(upload.runKey ? { runKey: upload.runKey } : {}),
        suspendedAt: row.updatedAt,
        ...(detail ? { detail } : {}),
    });
    if (state.success) return state.data;
    // A run key that is not a uuid is the one field worth dropping to send the rest.
    if (upload.runKey) return suspendedRunState(row, { ...upload, runKey: undefined });
    return null;
}

/** `SaveResponse.suspendedRun` as this build reads it: a record, null for none, undefined when not said or unreadable. */
export function readSuspendedRunAnswer(body: unknown): SuspendedRunRecord | null | undefined {
    if (!isRecord(body) || !('suspendedRun' in body)) return undefined;
    const value = body['suspendedRun'];
    if (value === null) return null;
    const parsed = SuspendedRunRecordSchema.safeParse(value);
    return parsed.success ? parsed.data : undefined;
}

const num = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * The parked row a server record puts back: floor, belly and stamp from the
 * record, the rest from its `detail` where each field reads as its kind, and
 * the bag from `detail`'s stacks, or the record's rows without them. A record
 * with no seed gets one from its name, so the floor is rebuilt the same way on
 * every device.
 */
export function suspendedRunRow(record: SuspendedRunState): Omit<PmdRunState, 'id'> {
    const detail = isRecord(record.detail) ? record.detail : {};
    const row: Omit<PmdRunState, 'id'> = {
        dungeonId: record.dungeonId,
        runSeed: num(detail['runSeed']) ? detail['runSeed'] : hashString(`${record.dungeonId}@${record.suspendedAt}`),
        floorNumber: record.floor,
        belly: record.belly,
        inventory: stacksOf(detail['inventory']) ?? record.bag.map(row => ({ itemKey: row.itemId, count: row.qty })),
        status: 'active',
        rescueJobId: null,
        updatedAt: record.suspendedAt,
    };
    const copy = row as unknown as Record<string, unknown>;
    for (const field of ['turnCount', 'turnsOnFloor', 'shopTheftValue', 'money', 'restedBellyBonus', 'maxBellyRaise'] as const) {
        if (num(detail[field])) copy[field] = detail[field];
    }
    if (typeof detail['shopHostile'] === 'boolean') copy['shopHostile'] = detail['shopHostile'];
    if (detail['mode'] === 'story' || detail['mode'] === 'pit') copy['mode'] = detail['mode'];
    for (const field of ['party', 'pitParty'] as const) {
        if (Array.isArray(detail[field]) && detail[field].every(isRecord)) copy[field] = detail[field];
    }
    if (Array.isArray(detail['lootedTiles']) && detail['lootedTiles'].every(tile => typeof tile === 'string')) {
        copy['lootedTiles'] = detail['lootedTiles'];
    }
    const trapUses = detail['trapUses'];
    if (isRecord(trapUses) && Object.values(trapUses).every(uses => Number.isInteger(uses) && (uses as number) >= 1 && (uses as number) <= 99)) {
        copy['trapUses'] = trapUses;
    }
    if (typeof detail['raidWeekKey'] === 'string') copy['raidWeekKey'] = detail['raidWeekKey'];
    const meal = detail['cafeMeal'];
    if (isRecord(meal) && typeof meal['dish'] === 'string' && num(meal['floorsLeft'])) {
        copy['cafeMeal'] = { dish: meal['dish'], floorsLeft: meal['floorsLeft'] };
    }
    if (typeof detail['storyDescentBeat'] === 'string' || detail['storyDescentBeat'] === null) {
        copy['storyDescentBeat'] = detail['storyDescentBeat'];
    }
    return row;
}

function stacksOf(value: unknown): PmdRunState['inventory'] | null {
    if (!Array.isArray(value)) return null;
    const stacks: PmdRunState['inventory'] = [];
    for (const stack of value) {
        if (!isRecord(stack) || typeof stack['itemKey'] !== 'string' || !num(stack['count'])) return null;
        stacks.push({
            itemKey: stack['itemKey'],
            count: stack['count'],
            ...(stack['sticky'] === true ? { sticky: true } : {}),
        });
    }
    return stacks;
}

/** What to do with the server's answer about this slot's suspended run (`planServerSuspendedRun`). */
export type ServerSuspendedRunPlan =
    /** Nothing on the device changes. */
    | { readonly kind: 'keep' }
    /** No run of the activity here: put the server's back. */
    | { readonly kind: 'restore'; readonly row: Omit<PmdRunState, 'id'> }
    /** This device's copy is the state the server held before, and the server moved on: take its newer one. */
    | { readonly kind: 'replace'; readonly row: Omit<PmdRunState, 'id'>; readonly over: HeldSuspendedRun }
    /** The server no longer holds the state this device's copy is: the run ended on another device. */
    | { readonly kind: 'drop'; readonly state: HeldSuspendedRun }
    /** The server holds a run this device already ended: forget it there. */
    | { readonly kind: 'forget'; readonly dungeonId: string };

/**
 * Decide against a GET's answer. `rows` are this device's parked runs
 * (`listRunStates`), `ledger` what it remembers about the slot. The rule
 * (owner, 2026-12-09: "takes the suspended run from the server copy if the
 * device has none"):
 *
 * - The server holds a run of an activity with no row here: restored, unless
 *   it is the very state this device held and has since ended (`forget`).
 * - A row here that IS the server's state: nothing to do.
 * - A row here that is the state the server held before (`held`) and the
 *   server holds a newer one of the same activity: the newer one replaces it.
 * - Any other row here (this device's own, newer or never uploaded) is kept.
 * - The server holds none, and a row here is the state it held: ended or
 *   abandoned on another device, and dropped here, so the same bag cannot be
 *   played out twice.
 */
export function planServerSuspendedRun(
    record: SuspendedRunState | null,
    rows: readonly PmdRunState[],
    ledger: SuspendedRunLedger,
): ServerSuspendedRunPlan {
    const parked = rows.filter(isKeepableSuspendedRun);
    if (record === null) {
        const held = ledger.held;
        const stale = held && parked.find(row => sameSuspendedState(held, heldStateOf(row)));
        return stale ? { kind: 'drop', state: heldStateOf(stale) } : { kind: 'keep' };
    }
    const local = parked.find(row => row.dungeonId === record.dungeonId);
    const server: HeldSuspendedRun = { dungeonId: record.dungeonId, suspendedAt: record.suspendedAt };
    if (!local) {
        if (sameSuspendedState(ledger.held, server)) return { kind: 'forget', dungeonId: record.dungeonId };
        if (ledger.clearing === record.dungeonId) return { kind: 'forget', dungeonId: record.dungeonId };
        return { kind: 'restore', row: suspendedRunRow(record) };
    }
    const here = heldStateOf(local);
    if (sameSuspendedState(here, server)) return { kind: 'keep' };
    if (sameSuspendedState(ledger.held, here)) {
        return { kind: 'replace', row: suspendedRunRow(record), over: here };
    }
    return { kind: 'keep' };
}
