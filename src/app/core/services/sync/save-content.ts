/**
 * "Is this the same save?", answered on CONTENT rather than on a clock.
 *
 * Every snapshot carries a `savedAt` stamped at the moment it was built, so
 * two blobs holding an identical save never compare equal as objects. Blank
 * that one field and the rest is the save itself — the thing a restore/keep
 * prompt is actually asking the player to choose between. Two blobs that
 * canonicalise the same leave the player nothing to decide, so there is
 * nothing to ask (doc 09 §2; the repeating-prompt fix, owner 2026-09-22).
 *
 * `canonicalJson` comes from `@singularity/pmd-contracts` — the one
 * implementation the client and api-time share. Never re-inline it: a
 * serialiser that exists twice is one that will eventually disagree with
 * itself, and this comparison's whole job is to agree.
 */
import { canonicalJson } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { townRecordsForSave } from '../../../shared/lib/records/device-only-records';
import { playtimeRecordOf, type PmdPlaytimeRecord } from '../../../shared/lib/records/playtime-records';
import { isRecord } from '../../../shared/lib/util/is-record';
import { withRosterLocal } from '../save/roster-entry-doc';

/**
 * The blob's canonical form with `savedAt` removed, or null when it cannot be
 * serialised.
 *
 * `canonicalJson` THROWS on an `undefined` property rather than dropping it
 * (dropping is how two sides come to hash the same object differently), and
 * every caller here is a guard whose failure mode must be "do not claim a
 * match" — so an unserialisable blob reads as "not comparable", never as
 * "equal". An empty `suspendedRuns` is left out, as an absent one is.
 *
 * The lineage stamp (`verifiedBase`, `verified-base.ts`) is left out too, as
 * `saveBlobHash` leaves it out: it says which verified state the save grew
 * from, not what the save holds. Every PUT answers a new stamp, so with it
 * in, each landed push would make the next build read as unsent.
 *
 * The town records' device-only fields are left out (`townRecordsForSave`):
 * a save stored by a client from before doc 93 §6 A0 still carries the cached
 * attestation, and holds the same save as this device's build without it.
 */
export function saveContentJson(blob: PmdSaveBlob): string | null {
    const { savedAt: _savedAt, verifiedBase: _verifiedBase, ...content } = blob;
    if (content.townRecords !== undefined) content.townRecords = townRecordsForSave(content.townRecords);
    // No parked runs says the same about the save whether a client sent `[]`
    // (job 9023's) or left the field out (one from before it), so the two
    // compare equal and an identical save is never put to the player.
    if (Array.isArray(content.suspendedRuns) && content.suspendedRuns.length === 0) delete content.suspendedRuns;
    try {
        return canonicalJson(content);
    } catch {
        return null;
    }
}

/** True when two snapshots hold the same save, ignoring when each was built. */
export function sameSaveContent(a: PmdSaveBlob, b: PmdSaveBlob): boolean {
    const left = saveContentJson(a);
    return left !== null && left === saveContentJson(b);
}

/** The town-records doc that carries the save's records (`SaveService`'s one document id). */
const TOWN_RECORDS_DOC_ID = 'main';

/**
 * The blob's opaque `townRecords` as a list of docs: `buildSaveBlob` sends an
 * array, and `importSyncExtra` also takes a single doc.
 */
function townRecordDocs(raw: unknown): unknown[] {
    if (raw === undefined || raw === null) return [];
    return Array.isArray(raw) ? raw : [raw];
}

/**
 * The blob's play-time record (#5150), read defensively (`playtimeRecordOf`):
 * `townRecords` is `z.unknown()` in the contract. Empty when the blob carries
 * no town records, or none with play time.
 */
export function blobPlaytime(blob: PmdSaveBlob): PmdPlaytimeRecord {
    const main = townRecordDocs(blob.townRecords).find(doc => isRecord(doc) && doc['id'] === TOWN_RECORDS_DOC_ID);
    return playtimeRecordOf(isRecord(main) ? main['playtime'] : undefined);
}

/**
 * The blob with every town-records doc's `playtime` taken out, and that doc's
 * `updatedAt` with it: a play-time write stamps the doc, so two copies apart
 * only in play time are apart in that stamp too, and the stamp says nothing
 * about the save on its own.
 */
function withoutPlaytime(blob: PmdSaveBlob): PmdSaveBlob {
    if (blob.townRecords === undefined || blob.townRecords === null) return blob;
    const strip = (doc: unknown): unknown => {
        if (!isRecord(doc)) return doc;
        const { playtime: _playtime, updatedAt: _updatedAt, ...rest } = doc;
        return rest;
    };
    const docs = blob.townRecords;
    return { ...blob, townRecords: Array.isArray(docs) ? docs.map(strip) : strip(docs) };
}

/**
 * True when two snapshots hold the same save apart from play time (#5150).
 * Play time is merged, never chosen between (`mergePlaytime`), so two copies
 * apart only there leave the player nothing to decide: the reconcile merges
 * and pushes instead of asking. Only for that one decision —
 * `saveContentHash` keeps play time in, so a change to it alone is still
 * sent by the next boot's in-sync check.
 */
export function sameSaveIgnoringPlaytime(a: PmdSaveBlob, b: PmdSaveBlob): boolean {
    return sameSaveContent(withoutPlaytime(a), withoutPlaytime(b));
}

/**
 * `cloud` with what its roster leaves out and `device` knows of the same
 * Pokémon (`withRosterLocal`): move links and switched-off IQ skills, on
 * entries saved by a build from before the contract carried them. A device
 * apart from the cloud only there has something to send, and the player has
 * nothing to choose.
 */
export function withRosterOf(cloud: PmdSaveBlob, device: PmdSaveBlob): PmdSaveBlob {
    const mine = new Map(device.roster.map(entry => [entry.id, entry]));
    return { ...cloud, roster: cloud.roster.map(entry => withRosterLocal(entry, mine.get(entry.id))) };
}

/**
 * `saveContentHash` with play time taken out (`withoutPlaytime`): the save's
 * progress, which is what an early checkpoint is spent on
 * (`SyncService.progressUnsent`). Play time is written every minute of play
 * (`BALANCE.playtime.flushIntervalMs`), so with it in, every save would read
 * as changed.
 */
export function progressHash(blob: PmdSaveBlob): string | null {
    return saveContentHash(withoutPlaytime(blob));
}

/**
 * A short digest of `saveContentJson`, for the local "what did we last sync"
 * stamp (`last-synced.ts`).
 *
 * A digest rather than the string itself because the string is the whole save
 * — a thousand roster rows — and localStorage is a 5 MB shared budget. FNV-1a
 * twice over, with different offset bases, for 64 bits: this decides whether a
 * boot with nothing new can skip its PUT, so a collision costs one deferred
 * backup (the next checkpoint pushes anyway), not a lost save. Non-crypto and
 * synchronous on purpose — `canonicalHash` is WebCrypto and therefore async,
 * and nothing here is defending against a forged digest.
 */
export function saveContentHash(blob: PmdSaveBlob): string | null {
    const json = saveContentJson(blob);
    return json === null ? null : `${fnv1a(json, 0x811c9dc5)}${fnv1a(json, 0x01000193)}`;
}

function fnv1a(text: string, basis: number): string {
    let hash = basis;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        // The 32-bit FNV prime, as shifts: `hash * 16777619` overflows a
        // double's exact-integer range, and Math.imul does not.
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(36).padStart(7, '0');
}
