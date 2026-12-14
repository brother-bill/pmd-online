import { TestBed } from '@angular/core/testing';
import { SAVE_SCHEMA_VERSION } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { DatabaseService } from '../../../core/services/database/database.service';
import { SyncService, type SignedSaveExport } from '../../../core/services/sync/sync.service';
import { SAVE_FILE_MAX_BYTES, parseSaveFile } from '../lib/save-file';
import { SaveFileService } from './save-file.service';
import { SET_ASIDE_SAVE_KEY, writeSetAsideSave } from '../../../core/services/sync/save-owner';
import { SaveSlotsService, type SaveSlotSwitchBlock } from './save-slots.service';
import { saveSlotsStub } from './save-slots.testing';

const STAMP = '2026-12-01T10:00:00.000Z';

/** A Blob's text through `FileReader`: jsdom's Blob has no `text()`. */
function blobText(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsText(blob);
    });
}

/** A picked file as the browser hands it over, `text()` included. */
function picked(text: string): Blob {
    return { size: text.length, text: () => Promise.resolve(text) } as unknown as Blob;
}

const BLOB = {
    profile: { id: 'profile', teamName: 'Team Ember', money: 0, rankPoints: 0, storyFlags: {}, updatedAt: STAMP },
    roster: [],
    bag: [],
    storage: [],
    progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: STAMP },
    missions: [],
    savedAt: STAMP,
    schemaVersion: SAVE_SCHEMA_VERSION,
} as unknown as PmdSaveBlob;

describe('SaveFileService', () => {
    let order: string[];
    let block: SaveSlotSwitchBlock | null;
    let exportSigned: () => Promise<SignedSaveExport | null>;

    function make(): SaveFileService {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: DatabaseService,
                    useValue: {
                        saveSettled: () => {
                            order.push('settled');
                            return Promise.resolve();
                        },
                    },
                },
                {
                    provide: SyncService,
                    useValue: {
                        buildSaveBlob: () => {
                            order.push('build');
                            return Promise.resolve(BLOB);
                        },
                        exportSignedSave: () => {
                            order.push('export');
                            return exportSigned();
                        },
                    },
                },
                { provide: SaveSlotsService, useFactory: () => saveSlotsStub({ block }) },
            ],
        });
        return TestBed.inject(SaveFileService);
    }

    beforeEach(() => {
        order = [];
        block = null;
        exportSigned = () => Promise.resolve(null);
    });

    /** Run `body` with the browser's download faked; resolves what each download held, as text. */
    async function capturingDownloads(body: () => Promise<void>): Promise<string[]> {
        const texts: Promise<string>[] = [];
        const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
        URL.createObjectURL = vi.fn((made: Blob) => {
            texts.push(blobText(made));
            return 'blob:pmd/3';
        });
        URL.revokeObjectURL = vi.fn();
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => order.push('click'));
        try {
            await body();
            return await Promise.all(texts);
        } finally {
            click.mockRestore();
            URL.createObjectURL = original.create;
            URL.revokeObjectURL = original.revoke;
        }
    }

    afterEach(() => TestBed.resetTestingModule());

    it('downloads the sync bundle once queued writes land, named for the team and the day', async () => {
        const texts: Promise<string>[] = [];
        const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
        URL.createObjectURL = vi.fn((made: Blob) => {
            texts.push(blobText(made));
            return 'blob:pmd/1';
        });
        URL.revokeObjectURL = vi.fn();
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => order.push('click'));
        const timeout = vi.spyOn(window, 'setTimeout');
        try {
            const written = await make().download(new Date(2026, 11, 3, 9));
            expect(written).toEqual({ name: 'pmd-online-team-ember-2026-12-03.json', signed: false });
            expect(order).toEqual(['settled', 'export', 'build', 'click']);
            const read = parseSaveFile(await texts[0]!);
            expect(read).toMatchObject({ ok: true, teamName: 'Team Ember', blob: BLOB });
            expect(timeout).toHaveBeenCalledWith(expect.any(Function), BALANCE.saveFileUrlRevokeMs);
        } finally {
            click.mockRestore();
            timeout.mockRestore();
            URL.createObjectURL = original.create;
            URL.revokeObjectURL = original.revoke;
        }
    });

    it('writes the file the server signed, as it came, when there is one', async () => {
        const text = '{"format":"pmd-online-save","signature":"c2ln"}';
        exportSigned = () => Promise.resolve({ text, teamName: 'Team Signed' });
        let written: unknown;
        const texts = await capturingDownloads(async () => {
            written = await make().download(new Date(2026, 11, 3, 9));
        });
        expect(written).toEqual({ name: 'pmd-online-team-signed-2026-12-03.json', signed: true });
        expect(texts).toEqual([text]);
        // Nothing built from the device: the server's file is the file.
        expect(order).toEqual(['settled', 'export', 'click']);
    });

    it('falls back to the unsigned file from this device when the signed export fails or throws', async () => {
        for (const fails of [() => Promise.resolve(null), () => Promise.reject(new Error('boom'))]) {
            exportSigned = fails;
            order = [];
            let written: unknown;
            const texts = await capturingDownloads(async () => {
                written = await make().download(new Date(2026, 11, 3, 9));
            });
            expect(written).toEqual({ name: 'pmd-online-team-ember-2026-12-03.json', signed: false });
            expect(parseSaveFile(texts[0]!)).toMatchObject({ ok: true, blob: BLOB });
            expect(order).toEqual(['settled', 'export', 'build', 'click']);
            TestBed.resetTestingModule();
        }
    });

    it('allows a download during a dungeon run, not while a stand-in save or a slot change holds the save', () => {
        block = 'inRun';
        expect(make().downloadBlock()).toBeNull();
        TestBed.resetTestingModule();
        for (const held of ['storyDev', 'mapPreview', 'switching', 'resetting', 'loading'] as const) {
            block = held;
            expect(make().downloadBlock()).toBe(held);
            TestBed.resetTestingModule();
        }
    });

    it('refuses a file too large to be a save without reading it', async () => {
        const huge = { size: SAVE_FILE_MAX_BYTES + 1, text: vi.fn() } as unknown as Blob;
        expect(await make().read(huge)).toEqual({ ok: false, reason: 'tooLarge' });
        expect(huge.text).not.toHaveBeenCalled();
    });

    it('refuses a file the browser cannot read, and reads a real one', async () => {
        const service = make();
        const broken = { size: 10, text: () => Promise.reject(new Error('gone')) } as unknown as Blob;
        expect(await service.read(broken)).toEqual({ ok: false, reason: 'unreadable' });
        expect(await service.read(picked('hello'))).toEqual({ ok: false, reason: 'unreadable' });
        expect(await service.read(picked('{"format":"other"}'))).toEqual({ ok: false, reason: 'notSave' });
    });

    describe('the set-aside save (the copy "Use the cloud save" promises)', () => {
        afterEach(() => localStorage.removeItem(SET_ASIDE_SAVE_KEY));

        it('has none until this device put a save aside', () => {
            expect(make().setAside()).toBeNull();
        });

        it('downloads the put-aside copy as a save file that Load save file reads back', async () => {
            const asideBlob = { ...BLOB, profile: { ...BLOB.profile, teamName: 'Team Aside' } } as PmdSaveBlob;
            expect(writeSetAsideSave({ setAsideAt: STAMP, reason: 'chose-cloud', blob: asideBlob })).toBe(true);
            const texts: Promise<string>[] = [];
            const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
            URL.createObjectURL = vi.fn((made: Blob) => {
                texts.push(blobText(made));
                return 'blob:pmd/2';
            });
            URL.revokeObjectURL = vi.fn();
            const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => order.push('click'));
            try {
                const service = make();
                expect(service.setAside()).toMatchObject({ teamName: 'Team Aside', setAsideAt: STAMP });
                const name = await service.downloadSetAside(new Date(2026, 11, 4, 9));
                expect(name).toBe('pmd-online-team-aside-2026-12-04.json');
                // The copy, not the save in play: nothing was built from the database.
                expect(order).toEqual(['click']);
                expect(parseSaveFile(await texts[0]!)).toMatchObject({ ok: true, teamName: 'Team Aside', blob: asideBlob });
            } finally {
                click.mockRestore();
                URL.createObjectURL = original.create;
                URL.revokeObjectURL = original.revoke;
            }
        });

        it('offers nothing for a copy that no longer reads as a save', async () => {
            localStorage.setItem(SET_ASIDE_SAVE_KEY, JSON.stringify({ setAsideAt: STAMP, reason: 'adopted', blob: { profile: 'nope' } }));
            const service = make();
            expect(service.setAside()).toBeNull();
            await expect(service.downloadSetAside()).rejects.toThrow();
        });
    });
});
