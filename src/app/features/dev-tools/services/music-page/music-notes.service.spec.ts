import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { MUSIC_PASS } from '../../lib/music-page/music-pass';
import { LEGACY_MUSIC_MOODS_KEY, MUSIC_NOTES_KEY, MusicNotesService } from './music-notes.service';

/**
 * The owner's notebook: the listening pass with this browser's edits on
 * top, kept out of the save. (`localStorage` is wiped per test by
 * `worker-state.setup.ts`.)
 */

const FIRST = MUSIC_PASS[0];
const DESCRIBED_WITH_VIBE = MUSIC_PASS.find(row => row.vibe)!;

function store(): MusicNotesService {
    return TestBed.inject(MusicNotesService);
}

afterEach(() => vi.restoreAllMocks());

describe('MusicNotesService', () => {
    it('starts from the listening pass: every track, nothing edited', () => {
        const notes = store().notes();
        expect(notes).toHaveLength(MUSIC_PASS.length);
        expect(notes.map(note => note.n)).toEqual(MUSIC_PASS.map(row => row.n));
        expect(store().editedCount()).toBe(0);
        expect(store().vocabulary()).toContain('adventurous');
    });

    it('an edit persists under its key and survives a new page; Revert drops it', () => {
        store().update(FIRST.id, { vibe: 'the front door', favorite: true });
        expect(store().note(FIRST.id)).toMatchObject({ vibe: 'the front door', favorite: true, edited: true });
        const saved = JSON.parse(localStorage.getItem(MUSIC_NOTES_KEY)!);
        expect(saved[FIRST.id]).toMatchObject({ vibe: 'the front door', favorite: true });

        TestBed.resetTestingModule();
        expect(store().note(FIRST.id)?.vibe).toBe('the front door');
        store().revert(FIRST.id);
        expect(store().note(FIRST.id)?.edited).toBe(false);
        expect(JSON.parse(localStorage.getItem(MUSIC_NOTES_KEY)!)).toEqual({});
    });

    it('a new tag joins the vocabulary', () => {
        store().update(FIRST.id, { tags: [...FIRST.tags, 'Front Door'] });
        expect(store().note(FIRST.id)?.tags).toContain('front door');
        expect(store().vocabulary().at(-1)).toBe('front door');
    });

    it('keeps working when storage refuses: the edit holds for this page', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('QuotaExceededError');
        });
        store().update(FIRST.id, { vibe: 'kept here' });
        expect(store().note(FIRST.id)?.vibe).toBe('kept here');
    });

    it('imports the owner\'s export shape and says what it changed; bad text changes nothing', () => {
        const rows = store().exportRows();
        rows[0] = { ...rows[0], vibe: 'imported vibe' };
        const result = store().importJson(JSON.stringify([...rows, { id: 'nobody/here', vibe: 'x' }]));
        expect(result).toEqual({ matched: MUSIC_PASS.length, changed: 1, unknown: ['nobody/here'], invalid: 0 });
        expect(store().note(FIRST.id)?.vibe).toBe('imported vibe');
        expect(() => store().importJson('{ nope')).toThrow();
        expect(store().note(FIRST.id)?.vibe).toBe('imported vibe');
    });

    it('folds the asset map\'s old moods into the vibes once, and removes the old key', () => {
        localStorage.setItem(
            LEGACY_MUSIC_MOODS_KEY,
            JSON.stringify({ [FIRST.id]: 'grand', [DESCRIBED_WITH_VIBE.id]: 'moody' }),
        );
        const s = store();
        expect(s.migration).toEqual({ moved: 2, left: 0 });
        expect(s.note(FIRST.id)?.vibe).toBe(FIRST.vibe ? `${FIRST.vibe}; grand` : 'grand');
        expect(s.note(DESCRIBED_WITH_VIBE.id)?.vibe).toBe(`${DESCRIBED_WITH_VIBE.vibe}; moody`);
        expect(localStorage.getItem(LEGACY_MUSIC_MOODS_KEY)).toBeNull();

        TestBed.resetTestingModule();
        expect(store().migration).toEqual({ moved: 0, left: 0 });
        expect(store().note(FIRST.id)?.vibe).toBe(FIRST.vibe ? `${FIRST.vibe}; grand` : 'grand');
    });

    it('leaves a mood for a track outside the pass under the old key', () => {
        localStorage.setItem(LEGACY_MUSIC_MOODS_KEY, JSON.stringify({ 'feature/personality-quiz/quiz-music.ogg': 'quizzy', [FIRST.id]: 'grand' }));
        expect(store().migration).toEqual({ moved: 1, left: 1 });
        expect(JSON.parse(localStorage.getItem(LEGACY_MUSIC_MOODS_KEY)!)).toEqual({ 'feature/personality-quiz/quiz-music.ogg': 'quizzy' });
    });
});
