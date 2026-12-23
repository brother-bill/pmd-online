import { isRecord } from '../util/is-record';

/**
 * Town-records fields that stay on this device and never go into the cloud
 * save (doc 93 §3.1, §6 A0).
 *
 * - `attestation`: the cached signed guild attestation (`RegistryService`).
 *   It lists every sealed Pokémon, about 315 bytes each once stored, so from
 *   about 830 sealed it alone outgrew `SAVE_LIMITS.townRecordsBytes` and the
 *   contract refused the whole save. It names this device's key as holder, so
 *   no other device could use the copy anyway: a new device, or this one after
 *   a restore, asks api-time for its own in about a second.
 */
export const DEVICE_ONLY_TOWN_RECORD_FIELDS = ['attestation'] as const;

/**
 * The save's opaque `townRecords` without the device-only fields: what
 * `buildSaveBlob` sends, what a restore writes back, and what two saves are
 * compared on (a save stored by a client from before this still carries an
 * attestation, and is the same save as this device's without one).
 *
 * Takes the list `buildSaveBlob` sends or the single doc `importSyncExtra`
 * also accepts, keeps its shape, and passes anything else through as it is
 * (`townRecords` is `z.unknown()` in the contract). Returns the input itself
 * when nothing is stripped, so an unchanged save costs no copy.
 */
export function townRecordsForSave<T>(raw: T): T {
    if (Array.isArray(raw)) {
        return (raw.some(hasDeviceOnlyField) ? raw.map(withoutDeviceOnlyFields) : raw) as T;
    }
    return withoutDeviceOnlyFields(raw) as T;
}

function hasDeviceOnlyField(doc: unknown): boolean {
    return isRecord(doc) && DEVICE_ONLY_TOWN_RECORD_FIELDS.some(field => field in doc);
}

function withoutDeviceOnlyFields(doc: unknown): unknown {
    if (!hasDeviceOnlyField(doc)) return doc;
    const rest: Record<string, unknown> = { ...(doc as Record<string, unknown>) };
    for (const field of DEVICE_ONLY_TOWN_RECORD_FIELDS) delete rest[field];
    return rest;
}
