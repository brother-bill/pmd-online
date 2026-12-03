import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import {
    SAVE_FILE_FORMAT,
    SAVE_FILE_FORMAT_VERSION,
    downloadTextFile,
    parseSaveFile,
    saveFileName,
    serializeSaveFile,
} from './save-file';

const STAMP = '2026-12-01T10:00:00.000Z';

function blob(team = 'Team Ember', extra: Partial<PmdSaveBlob> = {}): PmdSaveBlob {
    return {
        profile: { id: 'profile', teamName: team, money: 120, rankPoints: 0, storyFlags: {}, updatedAt: STAMP },
        roster: [],
        bag: [],
        storage: [],
        progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: STAMP },
        missions: [],
        savedAt: STAMP,
        schemaVersion: SAVE_SCHEMA_VERSION,
        ...extra,
    } as PmdSaveBlob;
}

/** A written file's envelope, edited by `edit`, as text again. */
function edited(edit: (file: Record<string, unknown>) => void, save: PmdSaveBlob = blob()): string {
    const file = JSON.parse(serializeSaveFile(save, new Date(STAMP))) as Record<string, unknown>;
    edit(file);
    return JSON.stringify(file);
}

describe('save file', () => {
    it('writes the sync bundle inside an envelope naming the format, its version and the save schema', () => {
        const file = JSON.parse(serializeSaveFile(blob(), new Date('2026-12-03T08:30:00.000Z'))) as Record<string, unknown>;
        expect(file).toEqual({
            format: SAVE_FILE_FORMAT,
            formatVersion: SAVE_FILE_FORMAT_VERSION,
            schemaVersion: SAVE_SCHEMA_VERSION,
            exportedAt: '2026-12-03T08:30:00.000Z',
            teamName: 'Team Ember',
            save: blob(),
        });
    });

    it('reads back what it wrote, with the team and the day for the confirm', () => {
        const read = parseSaveFile(serializeSaveFile(blob(), new Date('2026-12-03T08:30:00.000Z')));
        expect(read).toEqual({ ok: true, blob: blob(), teamName: 'Team Ember', exportedAt: '2026-12-03T08:30:00.000Z' });
    });

    it('takes an older save as it is (a v1 blob is a v2 blob without the newer keys)', () => {
        const read = parseSaveFile(edited(file => {
            file['schemaVersion'] = 1;
            (file['save'] as Record<string, unknown>)['schemaVersion'] = 1;
        }));
        expect(read.ok).toBe(true);
        if (read.ok) expect(read.blob.schemaVersion).toBe(1);
    });

    it('drops the parked slots, which api-time alone writes', () => {
        const read = parseSaveFile(serializeSaveFile(blob('Team Ember', { slots: { '2': { any: 'thing' } } }), new Date(STAMP)));
        expect(read.ok).toBe(true);
        if (read.ok) expect('slots' in read.blob).toBe(false);
    });

    it('refuses what is not JSON, and JSON that is not this game\'s save file', () => {
        expect(parseSaveFile('not json {')).toEqual({ ok: false, reason: 'unreadable' });
        expect(parseSaveFile('')).toEqual({ ok: false, reason: 'unreadable' });
        expect(parseSaveFile('[1, 2]')).toEqual({ ok: false, reason: 'notSave' });
        expect(parseSaveFile(JSON.stringify({ ...blob() }))).toEqual({ ok: false, reason: 'notSave' });
        expect(parseSaveFile(edited(file => (file['format'] = 'another-game')))).toEqual({ ok: false, reason: 'notSave' });
    });

    it('refuses a newer save as newer, not as broken, whichever version says so', () => {
        const newer = { ok: false, reason: 'newer' };
        expect(parseSaveFile(edited(file => (file['formatVersion'] = SAVE_FILE_FORMAT_VERSION + 1)))).toEqual(newer);
        expect(parseSaveFile(edited(file => (file['schemaVersion'] = SAVE_SCHEMA_VERSION + 1)))).toEqual(newer);
        // The blob alone says so, and its new keys would not parse here either.
        expect(parseSaveFile(edited(file => {
            const save = file['save'] as Record<string, unknown>;
            save['schemaVersion'] = SAVE_SCHEMA_VERSION + 1;
            save['profile'] = { renamed: true };
        }))).toEqual(newer);
    });

    it('refuses a broken save file', () => {
        const invalid = { ok: false, reason: 'invalid' };
        expect(parseSaveFile(edited(file => delete file['formatVersion']))).toEqual(invalid);
        expect(parseSaveFile(edited(file => delete file['save']))).toEqual(invalid);
        expect(parseSaveFile(edited(file => ((file['save'] as Record<string, unknown>)['roster'] = 'nope')))).toEqual(invalid);
        expect(parseSaveFile(edited(file => delete (file['save'] as Record<string, unknown>)['profile']))).toEqual(invalid);
    });

    it('names the file for the team and the player\'s own day, safe for any file system', () => {
        const day = new Date(2026, 11, 3, 23, 59);
        expect(saveFileName('Team Ember', day)).toBe('pmd-online-team-ember-2026-12-03.json');
        expect(saveFileName('  Team: <Ember>/"2"?  ', day)).toBe('pmd-online-team-ember-2-2026-12-03.json');
        expect(saveFileName('チーム・ほのお', day)).toBe('pmd-online-チーム-ほのお-2026-12-03.json');
        expect(saveFileName('***', day)).toBe('pmd-online-2026-12-03.json');
        expect(saveFileName('a'.repeat(80), day)).toBe(`pmd-online-${'a'.repeat(40)}-2026-12-03.json`);
    });

    it('downloads through a Blob URL on a link in the document, and revokes the URL only later', () => {
        vi.useFakeTimers();
        const created: Blob[] = [];
        const create = vi.fn((made: Blob) => {
            created.push(made);
            return 'blob:pmd/1';
        });
        const revoke = vi.fn();
        const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
        URL.createObjectURL = create;
        URL.revokeObjectURL = revoke;
        const clicked: { href: string; download: string; attached: boolean }[] = [];
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
            clicked.push({ href: this.href, download: this.download, attached: this.isConnected });
        });
        try {
            downloadTextFile(document, '{"a":1}', 'pmd-online-team-ember-2026-12-03.json', 60_000);
            expect(clicked).toEqual([{ href: 'blob:pmd/1', download: 'pmd-online-team-ember-2026-12-03.json', attached: true }]);
            expect(created[0]?.type).toBe('application/json');
            expect(document.querySelector('a[download]')).toBeNull();
            expect(revoke).not.toHaveBeenCalled();
            vi.advanceTimersByTime(60_000);
            expect(revoke).toHaveBeenCalledWith('blob:pmd/1');
        } finally {
            click.mockRestore();
            URL.createObjectURL = original.create;
            URL.revokeObjectURL = original.revoke;
            vi.useRealTimers();
        }
    });
});
