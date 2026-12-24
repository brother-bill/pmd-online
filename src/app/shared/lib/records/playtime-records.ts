import { BALANCE } from '../../config/balance.config';
import { isRecord } from '../util/is-record';

/**
 * Active play time's save record (#5150), on `PmdTownRecords.playtime`:
 * device id → the whole seconds of active play THAT device has counted.
 *
 * Per device, never one running total, because the record travels in the
 * sync blob's opaque `townRecords` and two devices both push it. A single
 * total merged by max loses one device's play; merged by sum it counts the
 * shared part twice on every sync. Each device only ever raises its own
 * entry, so the merge is a per-device MAX: idempotent, commutative and
 * associative, whatever order the copies meet in.
 *
 * Device ids this build did not write are KEPT, the way `crafting-records.ts`
 * keeps recipe ids it does not know: they are other devices' play.
 *
 * Past `BALANCE.playtime.maxDevices` entries the record folds by DROPPING
 * the smallest entries (ties: the later id goes), never by adding them into
 * a bucket. A bucket would be summed again by every merge that met a copy
 * still holding the dropped entries, which counts that play twice; a drop
 * can only under-count. The fold is applied after every merge, and it
 * commutes with the max (`cap(max(cap(x), y)) = cap(max(x, y))`), so the
 * merge laws hold for full records too.
 */
export interface PmdPlaytimeRecord {
    /** Device id → whole active seconds counted on that device. */
    devices: Record<string, number>;
}

/** Longest device id a record keeps; a longer one is not one we minted. Not a tuning number. */
const MAX_DEVICE_ID_LENGTH = 64;

export function emptyPlaytimeRecord(): PmdPlaytimeRecord {
    return { devices: {} };
}

/** An id a record keeps: non-empty and no longer than 64 characters. */
export function isPlaytimeDeviceId(id: string): boolean {
    return id.length > 0 && id.length <= MAX_DEVICE_ID_LENGTH;
}

/** A stored entry as whole seconds, or null when nothing worth keeping is there. */
function wholeSeconds(value: unknown): number | null {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
    const seconds = Math.min(Math.floor(value), Number.MAX_SAFE_INTEGER);
    return seconds > 0 ? seconds : null;
}

/** Larger entry first; on a tie the smaller id first. A total order, so the fold is deterministic. */
function ranksBefore([idA, a]: [string, number], [idB, b]: [string, number]): number {
    if (a !== b) return b - a;
    return idA < idB ? -1 : idA > idB ? 1 : 0;
}

/**
 * `entries` as stored: the top `maxDevices` by `ranksBefore`, sorted by id
 * so two equal records serialize the same. `keep`, when given, is never
 * the one dropped (the device that is counting right now).
 */
function canonical(entries: [string, number][], keep?: string): PmdPlaytimeRecord {
    const max = BALANCE.playtime.maxDevices;
    let kept = entries;
    if (entries.length > max) {
        const ranked = [...entries].sort(ranksBefore);
        if (keep === undefined) {
            kept = ranked.slice(0, max);
        } else {
            const own = ranked.filter(([id]) => id === keep);
            kept = [...own, ...ranked.filter(([id]) => id !== keep).slice(0, max - own.length)];
        }
    }
    const sorted = [...kept].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return { devices: Object.fromEntries(sorted) };
}

/**
 * The record as stored, read defensively: `townRecords` is `z.unknown()` in
 * the save contract, so nothing upstream has checked this shape. Entries
 * that are not finite, non-negative numbers are dropped, as are ids longer
 * than 64 characters; the rest floor to whole seconds. Absent is empty.
 */
export function playtimeRecordOf(raw: unknown): PmdPlaytimeRecord {
    if (!isRecord(raw) || !isRecord(raw['devices'])) return emptyPlaytimeRecord();
    const entries: [string, number][] = [];
    for (const [id, value] of Object.entries(raw['devices'])) {
        const seconds = wholeSeconds(value);
        if (seconds !== null && isPlaytimeDeviceId(id)) entries.push([id, seconds]);
    }
    return canonical(entries);
}

/**
 * The record with `seconds` more counted on `deviceId` — every other
 * device's entry as it was. The same object when there is nothing to add (a
 * no-op write). On a full record this device's entry is kept and the
 * smallest other one drops, so a new device is not folded away before its
 * first minute counts.
 */
export function addPlaytime(record: PmdPlaytimeRecord, deviceId: string, seconds: number): PmdPlaytimeRecord {
    const added = wholeSeconds(seconds);
    if (added === null || !isPlaytimeDeviceId(deviceId)) return record;
    const after = Math.min(devicePlaytimeSeconds(record, deviceId) + added, Number.MAX_SAFE_INTEGER);
    const others = Object.entries(record.devices).filter(([id]) => id !== deviceId);
    return canonical([...others, [deviceId, after]], deviceId);
}

/**
 * The record with `deviceId`'s entry raised from `base` to `base + seconds`,
 * for seconds that may be in it already (`unsaved-playtime.ts`). The same
 * object when the entry is there or past it, so raising twice adds once. Also
 * the same when the entry is below `base`: an entry only ever rises, so this
 * is not the save the seconds were counted into (it was replaced since).
 */
export function raisePlaytime(record: PmdPlaytimeRecord, deviceId: string, base: number, seconds: number): PmdPlaytimeRecord {
    const entry = devicePlaytimeSeconds(record, deviceId);
    if (entry < base) return record;
    return addPlaytime(record, deviceId, Math.max(0, base + seconds - entry));
}

/** What `deviceId` has counted, in whole seconds. */
export function devicePlaytimeSeconds(record: PmdPlaytimeRecord, deviceId: string): number {
    return Object.hasOwn(record.devices, deviceId) ? record.devices[deviceId] : 0;
}

/**
 * Two copies of the record as one: each device at the larger of its two
 * entries, then folded to `maxDevices`. Never lowers a kept entry, keeps
 * the devices only one side has, and gives the same record in any order and
 * however often it is repeated.
 */
export function mergePlaytime(a: PmdPlaytimeRecord, b: PmdPlaytimeRecord): PmdPlaytimeRecord {
    const merged = new Map<string, number>();
    for (const record of [a, b]) {
        for (const [id, seconds] of Object.entries(record.devices)) {
            merged.set(id, Math.max(merged.get(id) ?? 0, seconds));
        }
    }
    return canonical([...merged]);
}

/** True when two records hold the same devices at the same seconds, whatever order their keys are in. */
export function samePlaytime(a: PmdPlaytimeRecord, b: PmdPlaytimeRecord): boolean {
    const ids = Object.keys(a.devices);
    if (ids.length !== Object.keys(b.devices).length) return false;
    return ids.every(id => Object.hasOwn(b.devices, id) && b.devices[id] === a.devices[id]);
}

/** All the play the record knows of, in whole seconds. */
export function totalPlaytimeSeconds(record: PmdPlaytimeRecord): number {
    let total = 0;
    for (const seconds of Object.values(record.devices)) total += seconds;
    return total;
}
