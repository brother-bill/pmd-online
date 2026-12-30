import { describe, expect, it } from 'vitest';
import VIBES from '../../../../shared/config/music-vibes.data.json';
import {
    editAfter,
    exportMusicNotes,
    noteOf,
    normalizeTags,
    parseLegacyMoods,
    parseMusicNoteEdits,
    parseMusicNotesImport,
    parseMusicPass,
    vibeWithMood,
} from './music-notes';
import type { MusicPassRow } from './music-notes';
import { MUSIC_PASS } from './music-pass';

const NOW = new Date('2026-11-29T12:00:00.000Z');

function row(over: Partial<MusicPassRow> = {}): MusicPassRow {
    return {
        n: 7,
        id: 'rescue_team_dx/1-7-tiny-woods',
        title: 'Tiny Woods',
        described: true,
        favorite: false,
        tags: ['adventurous', 'calm'],
        vibe: 'exploring a dungeon/area',
        uses: ['explore'],
        usesNote: null,
        retired: false,
        ambience: null,
        ...over,
    };
}

describe('the owner\'s listening pass, as the Music page reads it', () => {
    it('keeps every row, number, tag, vibe and favorite the owner wrote (nothing to retype)', () => {
        const raw = (VIBES as { tracks: { n: number; id: string; title: string; tags?: string[]; vibe?: string; favorite?: boolean }[] }).tracks;
        expect(MUSIC_PASS).toHaveLength(raw.length);
        // The library's 298 tracks and the owner's two originals (2026-11-29), the night's song and the camp's (2026-12-26), the beach's (2026-12-30).
        expect(raw.length).toBe(303);
        raw.forEach((source, i) => {
            const parsed = MUSIC_PASS[i];
            expect(parsed.n, source.id).toBe(source.n);
            expect(parsed.id).toBe(source.id);
            expect(parsed.title).toBe(source.title);
            expect(parsed.tags, source.id).toEqual(source.tags ?? []);
            expect(parsed.vibe, source.id).toBe(source.vibe ?? '');
            expect(parsed.favorite, source.id).toBe(source.favorite === true);
        });
        expect(MUSIC_PASS.filter(r => r.tags.length > 0 || r.vibe).length).toBe(269);
        expect(MUSIC_PASS.filter(r => r.favorite).length).toBe(21);
    });

    it('refuses a pass it could not trust', () => {
        expect(() => parseMusicPass({})).toThrow(/tracks/);
        expect(() => parseMusicPass({ tracks: [{ n: 1 }] })).toThrow(/no id/);
        expect(() => parseMusicPass({ tracks: [{ id: 'a/b' }] })).toThrow(/number/);
        expect(() => parseMusicPass({ tracks: [{ id: 'a/b', n: 1 }, { id: 'a/b', n: 2 }] })).toThrow(/twice/);
    });
});

describe('an edit records only what differs from the pass', () => {
    it('a changed field is kept; one put back to the pass drops out, and so does an empty edit', () => {
        const base = row();
        const edit = editAfter(base, undefined, { vibe: 'a walk in the woods', favorite: true }, NOW);
        expect(edit).toEqual({ vibe: 'a walk in the woods', favorite: true, at: NOW.toISOString() });
        expect(noteOf(base, edit)).toMatchObject({ vibe: 'a walk in the woods', favorite: true, tags: base.tags, edited: true });

        const back = editAfter(base, edit, { favorite: false }, NOW);
        expect(back).toEqual({ vibe: 'a walk in the woods', at: NOW.toISOString() });
        expect(editAfter(base, back, { vibe: base.vibe }, NOW)).toBeUndefined();
        expect(noteOf(base, undefined).edited).toBe(false);
    });

    it('tags are trimmed, lower case and unique, in the order given', () => {
        expect(normalizeTags([' Calm ', 'calm', '', 'Night  Sky'])).toEqual(['calm', 'night sky']);
        const edit = editAfter(row(), undefined, { tags: ['Calm', 'adventurous'] }, NOW);
        expect(edit?.tags).toEqual(['calm', 'adventurous']);
        expect(editAfter(row(), undefined, { tags: ['Adventurous', 'CALM'] }, NOW)).toBeUndefined();
    });

    it('stored edits read back field by field; junk is dropped', () => {
        expect(
            parseMusicNoteEdits({
                a: { vibe: 'v', at: 't' },
                b: { tags: ['X', 3], favorite: 'yes' },
                c: 'nope',
                d: { at: 't' },
            }),
        ).toEqual({ a: { vibe: 'v', at: 't' }, b: { tags: ['x'], at: '' } });
        expect(parseMusicNoteEdits(null)).toEqual({});
    });
});

describe('export and import, in the owner\'s listening-page shape', () => {
    it('exports every track as { n, id, title, tags, vibe, favorite }', () => {
        const rows = exportMusicNotes(MUSIC_PASS.map(r => noteOf(r, undefined)));
        expect(rows).toHaveLength(303);
        expect(Object.keys(rows[0])).toEqual(['n', 'id', 'title', 'tags', 'vibe', 'favorite']);
        expect(rows[0]).toEqual({ n: 1, id: MUSIC_PASS[0].id, title: MUSIC_PASS[0].title, tags: MUSIC_PASS[0].tags, vibe: '', favorite: false });
    });

    it('reads the listening page\'s array, by id and else by number, taking only the fields a row gives', () => {
        const pass = [row(), row({ n: 8, id: 'x/8', title: 'Eight' })];
        const parsed = parseMusicNotesImport(
            [
                { n: 7, id: 'rescue_team_dx/1-7-tiny-woods', title: 'Tiny Woods', tags: ['calm'], vibe: 'new' },
                { n: 8, title: 'Eight', vibe: 'by number' },
                { id: 'nobody/here', vibe: 'x' },
                { n: 999 },
                'junk',
                { title: 'no key' },
            ],
            pass,
        );
        expect(parsed.patches.get('rescue_team_dx/1-7-tiny-woods')).toEqual({ tags: ['calm'], vibe: 'new' });
        expect(parsed.patches.get('x/8')).toEqual({ vibe: 'by number' });
        expect(parsed.unknown).toEqual(['nobody/here', '#999']);
        expect(parsed.invalid).toBe(2);
    });

    it('reads the pass file itself and this page\'s own export, and refuses anything else', () => {
        const exported = exportMusicNotes(MUSIC_PASS.map(r => noteOf(r, undefined)));
        expect(parseMusicNotesImport(exported, MUSIC_PASS).patches.size).toBe(303);
        expect(parseMusicNotesImport(VIBES, MUSIC_PASS).patches.size).toBe(303);
        expect(() => parseMusicNotesImport({ nope: true }, MUSIC_PASS)).toThrow(/list of tracks/);
    });
});

describe('the asset map\'s old moods', () => {
    it('become the vibe when there is none, join it otherwise, and never repeat it', () => {
        expect(vibeWithMood('', 'tense')).toBe('tense');
        expect(vibeWithMood('storytelling vibe', 'tense')).toBe('storytelling vibe; tense');
        expect(vibeWithMood('a tense chase', 'Tense')).toBe('a tense chase');
        expect(vibeWithMood('kept', '  ')).toBe('kept');
    });

    it('read back as strings only', () => {
        expect(parseLegacyMoods({ a: ' calm ', b: 3, c: '' })).toEqual({ a: 'calm' });
        expect(parseLegacyMoods('x')).toEqual({});
    });
});
