import { isRecord } from '../../../../shared/lib/util/is-record';
import { MUSIC_USES } from '../../../../shared/config/music-catalog';
import type { MusicUse } from '../../../../shared/config/music-catalog';

/**
 * The Music page's notes (owner R19): the owner's listening pass
 * (`music-vibes.data.json`, 2026-11-28) as the page shows it, and the edits
 * the owner makes on top of it.
 *
 * The pass is the base and is never written to. An edit records only the
 * fields that differ from it (tags, vibe, favorite), so reverting a track is
 * dropping its edit, and a field put back to the pass's value stops being an
 * edit by itself. The scene `uses` stay the operator's: they are shown, not
 * edited here, and `pnpm run generate:music-catalog` turns them into the
 * game's picks.
 *
 * Export and import use the shape the owner's own listening page exported,
 * an array of `{ n, id, title, tags, vibe }`, with `favorite` beside them
 * (a reader of the old shape ignores it). Pure: no Angular, no storage.
 */

/** One catalog track as the owner's pass describes it. */
export interface MusicPassRow {
    /** The owner's number from the listening pass. */
    readonly n: number;
    /** `<game>/<slug>`, the id `music-registry.ts` and `MusicService` use. */
    readonly id: string;
    readonly title: string;
    /** The owner described it (tags or a note); 34 of the 300 are not. */
    readonly described: boolean;
    readonly favorite: boolean;
    readonly tags: readonly string[];
    readonly vibe: string;
    /** The scene uses derived from the tags (the operator's, shown read-only). */
    readonly uses: readonly MusicUse[];
    /** Why the uses were changed by hand, when they were. */
    readonly usesNote: string | null;
    readonly retired: boolean;
    readonly ambience: string | null;
}

/** What the owner changed on one track, against the pass. */
export interface MusicNoteEdit {
    readonly tags?: readonly string[];
    readonly vibe?: string;
    readonly favorite?: boolean;
    /** When it was last changed (ISO). */
    readonly at: string;
}

/** Track id → its edit. Only edited tracks are present. */
export type MusicNoteEdits = Readonly<Record<string, MusicNoteEdit>>;

/** One track as the page shows it: the pass with the owner's edit on top. */
export interface MusicNote extends MusicPassRow {
    /** True when an edit changes anything. */
    readonly edited: boolean;
}

/** A change to a track's notes; the fields left out keep their value. */
export interface MusicNotePatch {
    readonly tags?: readonly string[];
    readonly vibe?: string;
    readonly favorite?: boolean;
}

/** One row of an export: the owner's listening page's shape, and `favorite`. */
export interface MusicNoteExportRow {
    readonly n: number;
    readonly id: string;
    readonly title: string;
    readonly tags: readonly string[];
    readonly vibe: string;
    readonly favorite: boolean;
}

const USE_SET: ReadonlySet<string> = new Set(MUSIC_USES);

function strings(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/**
 * Tags as the page keeps them: trimmed, lower case, no empty one, no
 * repeat, in the order given.
 */
export function normalizeTags(tags: readonly string[]): string[] {
    const out: string[] = [];
    for (const raw of tags) {
        const tag = raw.trim().toLowerCase().replace(/\s+/g, ' ');
        if (tag && !out.includes(tag)) out.push(tag);
    }
    return out;
}

/**
 * The listening pass's rows, in its order. Throws on a file the page could
 * not trust (no `tracks` array, a row without an id or number, a repeat),
 * so a broken pass is a red spec rather than a page with holes.
 */
export function parseMusicPass(data: unknown): MusicPassRow[] {
    const tracks = isRecord(data) ? data['tracks'] : undefined;
    if (!Array.isArray(tracks)) throw new Error('music pass: no `tracks` array');
    const seen = new Set<string>();
    return tracks.map((raw: unknown, i: number): MusicPassRow => {
        if (!isRecord(raw)) throw new Error(`music pass: row ${i} is not an object`);
        const { id, n, title } = raw;
        if (typeof id !== 'string' || !id) throw new Error(`music pass: row ${i} has no id`);
        if (typeof n !== 'number' || !Number.isInteger(n)) throw new Error(`music pass: ${id} has no number`);
        if (seen.has(id)) throw new Error(`music pass: ${id} is listed twice`);
        seen.add(id);
        return {
            n,
            id,
            title: typeof title === 'string' ? title : id,
            described: raw['described'] === true,
            favorite: raw['favorite'] === true,
            tags: strings(raw['tags']),
            vibe: typeof raw['vibe'] === 'string' ? raw['vibe'] : '',
            uses: strings(raw['uses']).filter((use): use is MusicUse => USE_SET.has(use)),
            usesNote: typeof raw['usesNote'] === 'string' ? raw['usesNote'] : null,
            retired: raw['retired'] === true,
            ambience: typeof raw['ambience'] === 'string' ? raw['ambience'] : null,
        };
    });
}

function sameTags(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((tag, i) => tag === b[i]);
}

/** The pass with `edit` on top. */
export function noteOf(row: MusicPassRow, edit: MusicNoteEdit | undefined): MusicNote {
    if (!edit) return { ...row, edited: false };
    const tags = edit.tags ?? row.tags;
    const vibe = edit.vibe ?? row.vibe;
    const favorite = edit.favorite ?? row.favorite;
    const edited = !sameTags(tags, row.tags) || vibe !== row.vibe || favorite !== row.favorite;
    return { ...row, tags, vibe, favorite, edited };
}

/**
 * The edit after `patch`, against the pass: a field equal to the pass is
 * dropped, and an edit with nothing left is `undefined` (the track is back
 * to the pass).
 */
export function editAfter(
    row: MusicPassRow,
    edit: MusicNoteEdit | undefined,
    patch: MusicNotePatch,
    now: Date,
): MusicNoteEdit | undefined {
    const current = noteOf(row, edit);
    const tags = patch.tags === undefined ? current.tags : normalizeTags(patch.tags);
    const vibe = patch.vibe ?? current.vibe;
    const favorite = patch.favorite ?? current.favorite;
    const next: { tags?: readonly string[]; vibe?: string; favorite?: boolean; at: string } = { at: now.toISOString() };
    if (!sameTags(tags, row.tags)) next.tags = tags;
    if (vibe !== row.vibe) next.vibe = vibe;
    if (favorite !== row.favorite) next.favorite = favorite;
    return next.tags === undefined && next.vibe === undefined && next.favorite === undefined ? undefined : next;
}

/**
 * Stored edits, read back. Anything that is not an edit of a known shape is
 * dropped, field by field, so one bad entry never costs the others.
 */
export function parseMusicNoteEdits(data: unknown): Record<string, MusicNoteEdit> {
    if (!isRecord(data)) return {};
    const out: Record<string, MusicNoteEdit> = {};
    for (const [id, raw] of Object.entries(data)) {
        if (!isRecord(raw)) continue;
        const edit: { tags?: readonly string[]; vibe?: string; favorite?: boolean; at: string } = {
            at: typeof raw['at'] === 'string' ? raw['at'] : '',
        };
        if (Array.isArray(raw['tags'])) edit.tags = normalizeTags(strings(raw['tags']));
        if (typeof raw['vibe'] === 'string') edit.vibe = raw['vibe'];
        if (typeof raw['favorite'] === 'boolean') edit.favorite = raw['favorite'];
        if (edit.tags !== undefined || edit.vibe !== undefined || edit.favorite !== undefined) out[id] = edit;
    }
    return out;
}

/** Every track, in the pass's order, as an export row. */
export function exportMusicNotes(notes: readonly MusicNote[]): MusicNoteExportRow[] {
    return notes.map(note => ({
        n: note.n,
        id: note.id,
        title: note.title,
        tags: [...note.tags],
        vibe: note.vibe,
        favorite: note.favorite,
    }));
}

/** What an import file asks for, matched against the pass. */
export interface MusicNotesImport {
    /** Track id → the fields the file gives it. */
    readonly patches: ReadonlyMap<string, MusicNotePatch>;
    /** Rows naming no track of the pass (their id, or `#n`). */
    readonly unknown: readonly string[];
    /** Rows that were not an object with an id or a number. */
    readonly invalid: number;
}

/**
 * Read an import: the owner's listening page's export (an array of
 * `{ n, id, title, tags, vibe }`), this page's export (the same, with
 * `favorite`), or the pass file itself (`{ tracks: [...] }`). A row is
 * matched by id, else by the owner's number. Only the fields a row carries
 * are taken: a row with no `vibe` leaves the vibe as it is.
 */
export function parseMusicNotesImport(data: unknown, pass: readonly MusicPassRow[]): MusicNotesImport {
    const rows: unknown = isRecord(data) ? data['tracks'] : data;
    if (!Array.isArray(rows)) throw new Error('Not a list of tracks: expected [{ n, id, title, tags, vibe }, …].');
    const byId = new Map(pass.map(row => [row.id, row]));
    const byN = new Map(pass.map(row => [row.n, row]));
    const patches = new Map<string, MusicNotePatch>();
    const unknown: string[] = [];
    let invalid = 0;
    for (const raw of rows) {
        if (!isRecord(raw)) {
            invalid++;
            continue;
        }
        const id = typeof raw['id'] === 'string' ? raw['id'] : null;
        const n = typeof raw['n'] === 'number' ? raw['n'] : null;
        if (id === null && n === null) {
            invalid++;
            continue;
        }
        const row = (id !== null ? byId.get(id) : undefined) ?? (n !== null ? byN.get(n) : undefined);
        if (!row) {
            unknown.push(id ?? `#${n}`);
            continue;
        }
        const patch: { tags?: readonly string[]; vibe?: string; favorite?: boolean } = {};
        if (Array.isArray(raw['tags'])) patch.tags = strings(raw['tags']);
        if (typeof raw['vibe'] === 'string') patch.vibe = raw['vibe'];
        if (typeof raw['favorite'] === 'boolean') patch.favorite = raw['favorite'];
        patches.set(row.id, { ...patches.get(row.id), ...patch });
    }
    return { patches, unknown, invalid };
}

/**
 * The asset map's old per-track "mood" (localStorage
 * `pmd-debug-music-moods`, `{ [id]: mood }`) folded into a vibe: the mood
 * becomes the vibe when there is none, joins it after "; " when the vibe
 * does not already say it, and changes nothing when it does. The owner's
 * words are kept either way.
 */
export function vibeWithMood(vibe: string, mood: string): string {
    const m = mood.trim();
    if (!m) return vibe;
    if (!vibe.trim()) return m;
    return vibe.toLowerCase().includes(m.toLowerCase()) ? vibe : `${vibe}; ${m}`;
}

/** The old moods record, read back: string values only. */
export function parseLegacyMoods(data: unknown): Record<string, string> {
    if (!isRecord(data)) return {};
    const out: Record<string, string> = {};
    for (const [id, mood] of Object.entries(data)) {
        if (typeof mood === 'string' && mood.trim()) out[id] = mood.trim();
    }
    return out;
}
