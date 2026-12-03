import { PmdSaveBlobSchema, SAVE_LIMITS, SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * A save as a file the player keeps (Settings → Save slots, ticket 5418):
 * the bundle cloud sync uploads (`SyncService.buildSaveBlob`), wrapped in an
 * envelope that says what the file is. It is how a guest's save leaves an
 * origin (www.pmd-online.com redirecting to pmd-online.com), a phone, cleared
 * storage or Safari's seven-day wipe.
 *
 * The envelope:
 *
 * - `format`: always `SAVE_FILE_FORMAT`, so a file that is some other JSON is
 *   refused as "not a save" rather than as a broken one.
 * - `formatVersion`: the envelope's own shape. A file from a later build whose
 *   envelope this one does not know is refused as newer.
 * - `schemaVersion`: the save's (`SAVE_SCHEMA_VERSION`), repeated outside so
 *   a newer save is told apart from a broken one before the save is read.
 * - `exportedAt`, `teamName`: what the confirm names, read without parsing
 *   the save.
 * - `save`: the blob, validated on the way in with the schema
 *   `SaveService.importBlob` and api-time hold it to.
 *
 * An older save needs no step of its own: every version in
 * `SUPPORTED_SAVE_SCHEMA_VERSIONS` parses as today's (a v1 blob is a v2 blob
 * without v2's optional keys), which is the upgrade a cloud restore takes too.
 */
export const SAVE_FILE_FORMAT = 'pmd-online-save';

/** The envelope's shape. Bumped only when the envelope itself changes. */
export const SAVE_FILE_FORMAT_VERSION = 1;

/**
 * The largest file read at all. The save inside is bounded by the body
 * ceiling api-time takes (`SAVE_LIMITS.maxBodyBytes`), and the envelope adds
 * a few hundred bytes; twice the ceiling leaves room for a file someone
 * pretty-printed, and refuses a picked video before it is read into memory.
 */
export const SAVE_FILE_MAX_BYTES = SAVE_LIMITS.maxBodyBytes * 2;

/** The envelope as written. */
export interface SaveFile {
    readonly format: typeof SAVE_FILE_FORMAT;
    readonly formatVersion: number;
    readonly schemaVersion: number;
    readonly exportedAt: string;
    readonly teamName: string;
    readonly save: PmdSaveBlob;
}

/**
 * Why a picked file is refused. Nothing is changed for any of them.
 *
 * - `tooLarge`: over `SAVE_FILE_MAX_BYTES`, never read.
 * - `unreadable`: not JSON (or not text at all).
 * - `notSave`: JSON, but not this game's save file.
 * - `newer`: a save file from a later version of the game.
 * - `invalid`: a save file whose save does not pass the save schema.
 */
export type SaveFileRefusal = 'tooLarge' | 'unreadable' | 'notSave' | 'newer' | 'invalid';

/** A picked file, read: the save to load and what the confirm names, or why not. */
export type SaveFileRead =
    | { readonly ok: true; readonly blob: PmdSaveBlob; readonly teamName: string; readonly exportedAt: string }
    | { readonly ok: false; readonly reason: SaveFileRefusal };

/** The file for `blob`, stamped `exportedAt`, as the text written to disk. */
export function serializeSaveFile(blob: PmdSaveBlob, exportedAt: Date): string {
    const file: SaveFile = {
        format: SAVE_FILE_FORMAT,
        formatVersion: SAVE_FILE_FORMAT_VERSION,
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
    const team = teamName
        .normalize('NFC')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40)
        .replace(/-+$/, '');
    return team ? `pmd-online-${team}-${localDay(date)}.json` : `pmd-online-${localDay(date)}.json`;
}

/**
 * Read a picked file's text as a save file. Never throws: every way it can be
 * wrong is a `SaveFileRefusal`. The blob that comes back has passed
 * `PmdSaveBlobSchema` (the check `SaveService.importBlob` makes again), with
 * the parked slots api-time alone writes taken off.
 */
export function parseSaveFile(text: string): SaveFileRead {
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        return { ok: false, reason: 'unreadable' };
    }
    if (!isRecord(data) || data['format'] !== SAVE_FILE_FORMAT) return { ok: false, reason: 'notSave' };
    const formatVersion = data['formatVersion'];
    if (!isWholeNumber(formatVersion)) return { ok: false, reason: 'invalid' };
    if (formatVersion > SAVE_FILE_FORMAT_VERSION) return { ok: false, reason: 'newer' };
    const save = data['save'];
    // A newer save first: its blob may not parse here, and "broken" would be
    // the wrong thing to tell its player.
    const versions = [data['schemaVersion'], isRecord(save) ? save['schemaVersion'] : undefined];
    if (versions.some(version => isWholeNumber(version) && version > SAVE_SCHEMA_VERSION)) {
        return { ok: false, reason: 'newer' };
    }
    const parsed = PmdSaveBlobSchema.safeParse(save);
    if (!parsed.success) return { ok: false, reason: 'invalid' };
    const { slots: _parked, ...blob } = parsed.data;
    const exportedAt = typeof data['exportedAt'] === 'string' ? data['exportedAt'] : blob.savedAt;
    return { ok: true, blob, teamName: blob.profile.teamName, exportedAt };
}

function isWholeNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value);
}

/**
 * Hand `text` to the browser as a download named `name`: a Blob behind an
 * object URL and a link with `download`, the one way that works on a phone
 * as well as a desktop (Safari on iOS shows its download sheet for it, and
 * Chrome on Android saves to Downloads). The URL is revoked only after
 * `revokeAfterMs`, not at once: Safari reads the blob after the click
 * returns, and a URL revoked under it saves nothing.
 */
export function downloadTextFile(
    doc: Document,
    text: string,
    name: string,
    revokeAfterMs: number,
): void {
    const view = doc.defaultView;
    const urls = view?.URL ?? URL;
    const url = urls.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = doc.createElement('a');
    link.href = url;
    link.download = name;
    link.rel = 'noopener';
    link.hidden = true;
    // In the document for the click: Firefox ignores a click on a detached link.
    doc.body.appendChild(link);
    try {
        link.click();
    } finally {
        link.remove();
        (view ?? globalThis).setTimeout(() => urls.revokeObjectURL(url), revokeAfterMs);
    }
}
