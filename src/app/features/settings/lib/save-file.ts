import {
    PMD_SAVE_FILE_FORMAT,
    PMD_SAVE_FILE_FORMAT_VERSION,
    SAVE_LIMITS,
    SAVE_SCHEMA_VERSION,
    readSaveImport,
} from '@singularity/pmd-contracts';
import type { PmdSaveBlob, PmdSaveFile } from '@singularity/pmd-contracts';
import { saveMisfit } from '../../../core/services/save/save-fit';
import { fileNameSlug } from '../../../shared/lib/page/download-text-file';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * A save as a file the player keeps (Settings → Save slots, ticket 5418):
 * the bundle cloud sync uploads (`SyncService.buildSaveBlob`), wrapped in an
 * envelope that says what the file is. It is how a guest's save leaves an
 * origin (www.pmd-online.com redirecting to pmd-online.com), a phone, cleared
 * storage or Safari's seven-day wipe.
 *
 * The envelope is pmd-contracts' `pmd-online-save` file (ticket #5526):
 * `PMD_SAVE_FILE_FORMAT`, `PMD_SAVE_FILE_FORMAT_VERSION` and
 * `PmdSaveFileSchema` say what it is, and `readSaveImport` reads it, the same
 * reader client-time's admin "Import save" uses, so the game and the admin
 * import cannot disagree on what a save file is. This file only writes it,
 * names it, and turns the reader's verdict into the reason the player is told.
 *
 * An older save needs no step of its own: every version in
 * `SUPPORTED_SAVE_SCHEMA_VERSIONS` parses as today's (a v1 blob is a v2 blob
 * without v2's optional keys), which is the upgrade a cloud restore takes too.
 * `src/testing/fixtures/save-file-release-2026-12-05.json` is a file the
 * release before this change exported; the spec holds it importable and its
 * bytes the ones written today.
 */

/**
 * The largest file read at all. The save inside is bounded by the body
 * ceiling api-time takes (`SAVE_LIMITS.maxBodyBytes`), and the envelope adds
 * a few hundred bytes; twice the ceiling leaves room for a file someone
 * pretty-printed, and refuses a picked video before it is read into memory.
 */
export const SAVE_FILE_MAX_BYTES = SAVE_LIMITS.maxBodyBytes * 2;

/**
 * Why a picked file is refused. Nothing is changed for any of them.
 *
 * - `tooLarge`: over `SAVE_FILE_MAX_BYTES`, never read.
 * - `unreadable`: not JSON (or not text at all).
 * - `notSave`: JSON, but not this game's save file (a bare save blob
 *   included: the admin import takes one, the game reads only its files).
 * - `newer`: a save file from a later version of the game, or one holding a
 *   field this build's collections do not know (`save-fit.ts`).
 * - `invalid`: a save file refused for any other reason.
 */
export type SaveFileRefusal = 'tooLarge' | 'unreadable' | 'notSave' | 'newer' | 'invalid';

/** A picked file, read: the save to load and what the confirm names, or why not. */
export type SaveFileRead =
    | { readonly ok: true; readonly blob: PmdSaveBlob; readonly teamName: string; readonly exportedAt: string }
    | { readonly ok: false; readonly reason: SaveFileRefusal };

/**
 * The file for `blob`, stamped `exportedAt`, as the text written to disk.
 * The keys are written in this order and the save as it was handed over
 * (never re-parsed), so a file is byte for byte what earlier releases wrote.
 */
export function serializeSaveFile(blob: PmdSaveBlob, exportedAt: Date): string {
    const file: PmdSaveFile = {
        format: PMD_SAVE_FILE_FORMAT,
        formatVersion: PMD_SAVE_FILE_FORMAT_VERSION,
        schemaVersion: blob.schemaVersion,
        exportedAt: exportedAt.toISOString(),
        teamName: blob.profile.teamName,
        save: blob,
    };
    return JSON.stringify(file);
}

/** `date` as the player's own calendar day, `YYYY-MM-DD`. */
export function localDay(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The file's name: the game, the team and the day, e.g.
 * `pmd-online-team-ember-2026-12-03.json`. Letters and digits of any script
 * are kept (a Japanese team name stays readable); everything else, the
 * characters a file system refuses among them, becomes one hyphen. A name
 * with nothing left is just the game and the day.
 */
export function saveFileName(teamName: string, date: Date): string {
    const team = fileNameSlug(teamName, 40);
    return team ? `pmd-online-${team}-${localDay(date)}.json` : `pmd-online-${localDay(date)}.json`;
}

/**
 * Read a picked file's text as a save file. Never throws: every way it can be
 * wrong is a `SaveFileRefusal`. The save is read by pmd-contracts'
 * `readSaveImport`, so the blob that comes back has passed
 * `PmdSaveBlobSchema` (the check `SaveService.importBlob` makes again) and
 * the body ceiling api-time takes, with the parked slots api-time alone
 * writes taken off.
 */
export function parseSaveFile(text: string): SaveFileRead {
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        return { ok: false, reason: 'unreadable' };
    }
    // The reader also takes a bare blob; a file the game reads says what it is.
    if (!isRecord(data) || data['format'] !== PMD_SAVE_FILE_FORMAT) return { ok: false, reason: 'notSave' };
    const read = readSaveImport(data);
    if (!read.ok) return { ok: false, reason: isNewer(data) ? 'newer' : 'invalid' };
    // The contract carries some of the save unread; the collections here may not hold it.
    const misfit = saveMisfit(read.blob);
    if (misfit) return { ok: false, reason: misfit.newer ? 'newer' : 'invalid' };
    // `PmdSaveFileSchema` held `exportedAt` to a string.
    return { ok: true, blob: read.blob, teamName: read.blob.profile.teamName, exportedAt: String(data['exportedAt']) };
}

/**
 * Whether a save file the reader refused is from a later version of the game
 * (its envelope, or its save, newer than this build knows), so the player is
 * told to update rather than that the file is broken. The reader refuses
 * those first, before the save is parsed; this only names which refusal it was.
 */
function isNewer(file: Record<string, unknown>): boolean {
    const formatVersion = file['formatVersion'];
    if (isWholeNumber(formatVersion) && formatVersion > PMD_SAVE_FILE_FORMAT_VERSION) return true;
    const save = file['save'];
    const saveVersions = [file['schemaVersion'], isRecord(save) ? save['schemaVersion'] : undefined];
    return saveVersions.some(version => isWholeNumber(version) && version > SAVE_SCHEMA_VERSION);
}

function isWholeNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value);
}
