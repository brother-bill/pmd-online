import { Injectable, computed, signal } from '@angular/core';
import { MUSIC_PASS } from '../../lib/music-page/music-pass';
import {
    editAfter,
    exportMusicNotes,
    noteOf,
    parseLegacyMoods,
    parseMusicNoteEdits,
    parseMusicNotesImport,
    vibeWithMood,
} from '../../lib/music-page/music-notes';
import type { MusicNote, MusicNoteEdit, MusicNoteExportRow, MusicNotePatch, MusicPassRow } from '../../lib/music-page/music-notes';

/** Where the Music page keeps the owner's edits (this browser only). */
export const MUSIC_NOTES_KEY = 'pmd.devTools.musicNotes.v1';

/** The asset map's old per-track moods, folded into the vibes once and then removed. */
export const LEGACY_MUSIC_MOODS_KEY = 'pmd-debug-music-moods';

/** What an import did. */
export interface MusicNotesImportResult {
    /** Rows that named a track of the pass. */
    readonly matched: number;
    /** Tracks whose notes it changed. */
    readonly changed: number;
    readonly unknown: readonly string[];
    readonly invalid: number;
}

/** What opening the store did with the asset map's old moods. */
export interface MusicMoodMigration {
    /** Moods folded into a track's vibe. */
    readonly moved: number;
    /** Moods for tracks outside the pass, left under the old key. */
    readonly left: number;
}

/**
 * The owner's notes on every track: the listening pass, with this browser's
 * edits on top, kept in localStorage under `MUSIC_NOTES_KEY`. Every read and
 * write is wrapped: a private window or blocked storage keeps the edits for
 * this page only, and the page still works. They are the owner's notebook,
 * not game state, so they are not in the save; Export is how they reach the
 * operator, who folds them into `music-vibes.data.json`.
 *
 * Opening it folds the asset map's old moods (`LEGACY_MUSIC_MOODS_KEY`)
 * into the vibes once (`vibeWithMood`), and removes the old key when every
 * mood found a track; moods for tracks outside the pass stay there.
 */
@Injectable({ providedIn: 'root' })
export class MusicNotesService {
    private readonly pass: readonly MusicPassRow[] = MUSIC_PASS;
    private readonly byId = new Map(this.pass.map(row => [row.id, row]));
    private readonly edits = signal<Readonly<Record<string, MusicNoteEdit>>>(this.load());

    /** What the old moods became when the store opened. */
    readonly migration: MusicMoodMigration = this.migrateMoods();

    /** Every track of the pass, in the owner's order, with the edits on top. */
    readonly notes = computed<readonly MusicNote[]>(() => {
        const edits = this.edits();
        return this.pass.map(row => noteOf(row, edits[row.id]));
    });

    /** How many tracks carry an edit. */
    readonly editedCount = computed(() => this.notes().filter(note => note.edited).length);

    /** Every tag in use, the pass's first (in the order they first appear), then any new ones. */
    readonly vocabulary = computed<readonly string[]>(() => {
        const tags: string[] = [];
        for (const row of [...this.pass, ...this.notes()]) for (const tag of row.tags) if (!tags.includes(tag)) tags.push(tag);
        return tags;
    });

    note(id: string): MusicNote | undefined {
        const row = this.byId.get(id);
        return row ? noteOf(row, this.edits()[id]) : undefined;
    }

    update(id: string, patch: MusicNotePatch, now = new Date()): void {
        const row = this.byId.get(id);
        if (!row) return;
        this.write({ [id]: editAfter(row, this.edits()[id], patch, now) });
    }

    /** Back to the listening pass. */
    revert(id: string): void {
        this.write({ [id]: undefined });
    }

    /** Every track in the owner's export shape. */
    exportRows(): MusicNoteExportRow[] {
        return exportMusicNotes(this.notes());
    }

    /** Apply an import's JSON text. Throws, changing nothing, on text that is not a track list. */
    importJson(text: string, now = new Date()): MusicNotesImportResult {
        const parsed = parseMusicNotesImport(JSON.parse(text) as unknown, this.pass);
        const current = this.edits();
        const next: Record<string, MusicNoteEdit | undefined> = {};
        let changed = 0;
        for (const [id, patch] of parsed.patches) {
            const row = this.byId.get(id)!;
            const before = noteOf(row, current[id]);
            const edit = editAfter(row, current[id], patch, now);
            const after = noteOf(row, edit);
            if (before.vibe !== after.vibe || before.favorite !== after.favorite || before.tags.join('\n') !== after.tags.join('\n')) {
                changed++;
                next[id] = edit;
            }
        }
        if (changed > 0) this.write(next);
        return { matched: parsed.patches.size, changed, unknown: parsed.unknown, invalid: parsed.invalid };
    }

    private write(changes: Readonly<Record<string, MusicNoteEdit | undefined>>): void {
        const next: Record<string, MusicNoteEdit> = { ...this.edits() };
        for (const [id, edit] of Object.entries(changes)) {
            if (edit) next[id] = edit;
            else delete next[id];
        }
        this.edits.set(next);
        this.persist(next);
    }

    private persist(edits: Readonly<Record<string, MusicNoteEdit>>): boolean {
        try {
            localStorage.setItem(MUSIC_NOTES_KEY, JSON.stringify(edits));
            return true;
        } catch {
            return false; // kept for this page; storage refused it
        }
    }

    private load(): Record<string, MusicNoteEdit> {
        try {
            const raw = localStorage.getItem(MUSIC_NOTES_KEY);
            return raw ? parseMusicNoteEdits(JSON.parse(raw)) : {};
        } catch {
            return {};
        }
    }

    private migrateMoods(): MusicMoodMigration {
        let moods: Record<string, string>;
        try {
            const raw = localStorage.getItem(LEGACY_MUSIC_MOODS_KEY);
            if (raw === null) return { moved: 0, left: 0 };
            moods = parseLegacyMoods(JSON.parse(raw));
        } catch {
            return { moved: 0, left: 0 };
        }
        const now = new Date();
        const next: Record<string, MusicNoteEdit> = { ...this.edits() };
        const left: Record<string, string> = {};
        let moved = 0;
        for (const [id, mood] of Object.entries(moods)) {
            const row = this.byId.get(id);
            if (!row) {
                left[id] = mood;
                continue;
            }
            const vibe = vibeWithMood(noteOf(row, next[id]).vibe, mood);
            const edit = editAfter(row, next[id], { vibe }, now);
            if (edit) next[id] = edit;
            moved++;
        }
        this.edits.set(next);
        if (!this.persist(next)) return { moved, left: Object.keys(left).length };
        try {
            if (Object.keys(left).length === 0) localStorage.removeItem(LEGACY_MUSIC_MOODS_KEY);
            else localStorage.setItem(LEGACY_MUSIC_MOODS_KEY, JSON.stringify(left));
        } catch {
            /* the old key stays; folding a mood twice changes nothing (vibeWithMood) */
        }
        return { moved, left: Object.keys(left).length };
    }
}
