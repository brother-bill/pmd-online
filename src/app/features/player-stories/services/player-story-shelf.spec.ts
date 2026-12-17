import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { Subject, of } from 'rxjs';
import { EN_PACK } from '../../../../testing/en-pack';
import { SCENE_EDITOR_DIALOG } from '../../../core/dialogs/scene-editor.dialog';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import type { LedgerMemory } from '../../story/lib/scene-ledger';
import { NO_PLAYER_STORY_SHELF, PLAYER_STORY_SHELF, SceneLedgerService } from '../../story/services/scene-ledger.service';
import { TEMPLATE_PACK_ID, packTemplates } from '../lib/templates';
import { MemoryRowBackend, type PlayerStoriesRowBackend } from './player-stories-db';
import { PACK_ID_A as ID_A, PACK_ID_B as ID_B, packRowOf as rowOf, scenePack } from './player-stories.testing';
import { StoryImportDialogComponent, type StoryImportResult } from '../ui/dialog/story-import-dialog/story-import-dialog.component';
import { PlayerStoryShelfService } from './player-story-shelf';
import { LazyPlayerStoryShelf, PLAYER_STORY_SHELF_LOADER, providePlayerStoryShelf } from './player-story-shelf.lazy';
import { PLAYER_STORY_PACK_BACKEND } from './player-story.store';
import { ScenePackPlayerService, type ScenePackPlayOutcome } from './scene-pack-player.service';
import { PackSessionService, type PartyShowOutcome } from './pack-session.service';

/**
 * PS-1 (doc 90 §3): the ledger's `PLAYER_STORY_SHELF` seam. Unprovided it
 * is an empty shelf; `providePlayerStoryShelf()` makes it this feature's
 * store and the scene editor's key. PS-5: Play holds the stored pack to the
 * game's validator and hands it to the player. PS-6: what the app provides
 * is a stand-in that fetches the service's chunk on first use
 * (`LazyPlayerStoryShelf`), so the feature stays off the boot path.
 */

const PLAYED: ScenePackPlayOutcome = { ok: true, result: { reason: 'finished', blocksPlayed: 1, premises: new Map(), choices: new Map() } };

/** A save's memory as the ledger reads it: these beats seen, nothing else. */
function memoryOf(beats: readonly string[] = []): LedgerMemory {
    return { beats: new Set(beats), witnessed: new Set(), choices: {}, flags: new Set(), cleared: new Set() };
}

function setup(backend: PlayerStoriesRowBackend | null = new MemoryRowBackend(), memory: LedgerMemory = memoryOf()) {
    const closed = new Subject<void>();
    const ledger = { memory: vi.fn(async () => memory) };
    const openDialog = vi.fn(() => ({ closed }));
    const importClosed = new Subject<StoryImportResult | undefined>();
    const open = vi.fn(() => ({ closed: importClosed }));
    const play = vi.fn(async (): Promise<ScenePackPlayOutcome> => PLAYED);
    const show = vi.fn(async (): Promise<PartyShowOutcome> => 'shown');
    TestBed.configureTestingModule({
        providers: [
            providePlayerStoryShelf(),
            // The chunk, without a fetch: the service the stand-in would load.
            { provide: PLAYER_STORY_SHELF_LOADER, useValue: async () => TestBed.inject(PlayerStoryShelfService) },
            { provide: PLAYER_STORY_PACK_BACKEND, useValue: backend },
            { provide: CrashReportService, useValue: { captureMessage: vi.fn() } },
            { provide: DialogService, useValue: { openDialog, open } },
            { provide: ScenePackPlayerService, useValue: { play } },
            { provide: PackSessionService, useValue: { show } },
            { provide: SceneLedgerService, useValue: ledger },
            { provide: TranslateService, useValue: { translations: { en: EN_PACK }, getTranslation: () => of(EN_PACK) } },
        ],
    });
    return { shelf: TestBed.inject(PLAYER_STORY_SHELF), backend, openDialog, closed, play, show, ledger, open, importClosed };
}

describe('PLAYER_STORY_SHELF', () => {
    it('is an empty shelf on a device that keeps none until the feature provides it', async () => {
        const shelf = TestBed.inject(PLAYER_STORY_SHELF);

        expect(shelf).toBe(NO_PLAYER_STORY_SHELF);
        expect(shelf.available()).toBe(false);
        expect(await shelf.list()).toEqual({ entries: [], unreadable: 0 });
        expect(await shelf.play(ID_A)).toBe('unavailable');
        expect(await shelf.templates()).toEqual([]);
        expect(await shelf.fromTemplate('two-friends')).toBe('missing');
        expect(await shelf.importStory()).toBeNull();
    });

    it('is the feature\'s lazy stand-in once provided, which answers as the shelf service once loaded', async () => {
        const { shelf } = setup();
        expect(shelf).toBe(TestBed.inject(LazyPlayerStoryShelf));
        // Before the chunk: the store's own rule (jsdom has no IndexedDB).
        expect(shelf.available()).toBe(typeof indexedDB !== 'undefined');
        expect(await shelf.list()).toEqual({ entries: [], unreadable: 0 });
        expect(shelf.available()).toBe(true);
    });

    it('fetches the chunk once, and again after a failed fetch', async () => {
        const service = { available: () => true, list: vi.fn(async () => ({ entries: [], unreadable: 0 })), play: vi.fn(), edit: vi.fn() };
        const loader = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(service);
        TestBed.configureTestingModule({ providers: [providePlayerStoryShelf(), { provide: PLAYER_STORY_SHELF_LOADER, useValue: loader }] });
        const shelf = TestBed.inject(PLAYER_STORY_SHELF);
        await expect(shelf.list()).rejects.toThrow('offline');
        await shelf.list();
        await shelf.list();
        expect(loader).toHaveBeenCalledTimes(2);
        expect(service.list).toHaveBeenCalledTimes(2);
    });

    it('says a device with no IndexedDB keeps nothing', async () => {
        const { shelf } = setup(null);
        await shelf.list();
        expect(shelf.available()).toBe(false);
        expect(await shelf.list()).toEqual({ entries: [], unreadable: 0 });
        expect(await shelf.play(ID_A)).toBe('unavailable');
    });

    it('lists the stored packs newest first, with their scene counts, and counts the unreadable ones', async () => {
        const { shelf, backend } = setup();
        const twoScenes = scenePack(ID_B, 'Hi.', {
            title: { key: 'story.playerStories.editor.title' },
            acts: [
                { id: 'a', title: { text: 'One' }, scenes: [{ id: 's', title: { text: 'S' }, stage: { blank: true }, blocks: [] }] },
                { id: 'b', title: { text: 'Two' }, scenes: [{ id: 't', title: { text: 'T' }, stage: { blank: true }, blocks: [] }] },
            ],
        });
        await backend!.write(ID_A, await rowOf(scenePack(ID_A), 100), { maxBytes: Infinity });
        await backend!.write(ID_B, await rowOf(twoScenes, 200), { maxBytes: Infinity });
        (backend as MemoryRowBackend).rows.set('damaged', { json: '{', hash: 'x', bytes: 1, savedAt: 1 });

        expect(await shelf.list()).toEqual({
            entries: [
                { id: ID_B, title: { key: 'story.playerStories.editor.title' }, scenes: 2, savedAt: 200, solo: false },
                { id: ID_A, title: { text: 'A pack' }, scenes: 1, savedAt: 100, solo: false },
            ],
            unreadable: 1,
        });
    });

    it('answers why a pack does not play: missing, or unreadable', async () => {
        const { shelf, backend, play } = setup();
        (backend as MemoryRowBackend).rows.set(ID_B, { json: '{', hash: 'x', bytes: 1, savedAt: 1 });

        expect(await shelf.play('0d6f3c2a-1b4e-4f5a-8c9d-0e1f2a3b4c5d')).toBe('missing');
        expect(await shelf.play(ID_B)).toBe('unreadable');
        expect(play).not.toHaveBeenCalled();
    });

    it('plays a stored pack that passes the game\'s checks, from its start', async () => {
        const { shelf, backend, play } = setup();
        const pack = scenePack(ID_A);
        await backend!.write(ID_A, await rowOf(pack), { maxBytes: Infinity });

        expect(await shelf.play(ID_A)).toBe('played');
        expect(play).toHaveBeenCalledExactlyOnceWith(pack);
    });

    it('refuses, as unreadable, a stored pack naming what this build lacks, and never starts it', async () => {
        const { shelf, backend, play } = setup();
        const unknownKey = scenePack(ID_A, 'Hi.', {
            acts: [{ id: 'a', title: { text: 'Act' }, scenes: [{ id: 's', title: { text: 'S' }, stage: { blank: true }, blocks: [{ kind: 'line', who: 'narrator', say: { key: 'story.not.a.real.key' } }] }] }],
        });
        await backend!.write(ID_A, await rowOf(unknownKey), { maxBytes: Infinity });

        expect(await shelf.play(ID_A)).toBe('unreadable');
        expect(play).not.toHaveBeenCalled();
    });

    it('answers unavailable when there is no scene or cast to play on', async () => {
        const { shelf, backend, play } = setup();
        play.mockResolvedValueOnce({ ok: false, reason: 'noScene' });
        await backend!.write(ID_A, await rowOf(scenePack(ID_A)), { maxBytes: Infinity });

        expect(await shelf.play(ID_A)).toBe('unavailable');
    });

    it('answers solo for a story on a map in company, and unavailable when the map stages are busy', async () => {
        const { shelf, backend, play } = setup();
        await backend!.write(ID_A, await rowOf(scenePack(ID_A)), { maxBytes: Infinity });
        play.mockResolvedValueOnce({ ok: false, reason: 'solo' });
        expect(await shelf.play(ID_A)).toBe('solo');
        play.mockResolvedValueOnce({ ok: false, reason: 'busy' });
        expect(await shelf.play(ID_A)).toBe('unavailable');
    });

    it('shows a stored pack that passes the game\'s checks to the party (doc 90 section 9), and words how it went', async () => {
        const { shelf, backend, play, show } = setup();
        const pack = scenePack(ID_A);
        await backend!.write(ID_A, await rowOf(pack), { maxBytes: Infinity });

        expect(await shelf.show(ID_A)).toBe('played');
        expect(show).toHaveBeenCalledExactlyOnceWith(pack);
        expect(play).not.toHaveBeenCalled();
        for (const outcome of ['nobody', 'alone', 'solo', 'unavailable'] as const) {
            show.mockResolvedValueOnce(outcome);
            expect(await shelf.show(ID_A)).toBe(outcome);
        }
        expect(await shelf.show(ID_B)).toBe('missing');
    });

    it('lists whether each stored pack stands a scene on a map, which a party is never shown', async () => {
        const { shelf, backend } = setup();
        const onMap = scenePack(ID_A, 'Hi.', {
            acts: [{ id: 'a', title: { text: 'Act' }, scenes: [{ id: 's', title: { text: 'S' }, stage: { map: 'square' }, blocks: [] }] }],
        });
        await backend!.write(ID_A, await rowOf(onMap), { maxBytes: Infinity });

        expect((await shelf.list()).entries.map(entry => entry.solo)).toEqual([true]);
    });

    it('opens the scene editor by key on a stored pack, or on a new one, and resolves when it closes', async () => {
        const { shelf, openDialog, closed } = setup();

        let done = false;
        const editing = shelf.edit(ID_A).then(() => (done = true));
        // Once the shelf's chunk is in.
        await vi.waitFor(() => expect(openDialog).toHaveBeenLastCalledWith(SCENE_EDITOR_DIALOG, { data: { packId: ID_A } }));
        await Promise.resolve();
        expect(done).toBe(false);
        closed.next();
        await editing;
        expect(done).toBe(true);

        const fresh = shelf.edit(null);
        await vi.waitFor(() => expect(openDialog).toHaveBeenLastCalledWith(SCENE_EDITOR_DIALOG, {}));
        closed.complete();
        await fresh;
    });

    describe('templates (doc 90 section 5, PS-9)', () => {
        it('offers a save that has seen nothing the hand-written templates only', async () => {
            const { shelf, ledger } = setup();
            const offered = await shelf.templates();
            expect(offered.map(entry => entry.id)).toEqual(['two-friends', 'memory', 'road-forks']);
            expect(offered[0]).toEqual({
                id: 'two-friends',
                title: { key: 'story.playerStories.templates.twoFriends.title' },
                about: 'story.playerStories.templates.twoFriends.about',
                lines: false,
            });
            expect(ledger.memory).toHaveBeenCalled();
        });

        it('offers a story template, and its scene\'s lines, once the save has seen its beat', async () => {
            const { shelf } = setup(undefined, memoryOf(['act3.chime']));
            const offered = await shelf.templates();
            expect(offered.map(entry => [entry.id, entry.lines])).toEqual([
                ['two-friends', false],
                ['memory', false],
                ['bell', false],
                ['road-forks', false],
                ['lines:act3.chime', true],
            ]);
        });

        it('opens the editor on a copy under a fresh id, and resolves when it closes', async () => {
            const { shelf, openDialog, closed, backend } = setup(undefined, memoryOf(['act3.chime']));
            let done = false;
            const opening = shelf.fromTemplate('bell').then(outcome => ((done = true), outcome));
            await vi.waitFor(() => expect(openDialog).toHaveBeenCalledTimes(1));
            const [key, config] = openDialog.mock.calls[0] as unknown as [unknown, { data: { startFrom: { id: string } } }];
            expect(key).toBe(SCENE_EDITOR_DIALOG);
            const copy = config.data.startFrom;
            expect(copy.id).not.toBe(TEMPLATE_PACK_ID);
            expect(copy.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
            expect({ ...copy, id: TEMPLATE_PACK_ID }).toEqual(packTemplates().find(entry => entry.id === 'bell')!.build());
            // Nothing is kept until the player changes the copy, as with New story.
            expect(await backend!.readAll()).toEqual([]);
            expect(done).toBe(false);
            closed.next();
            await expect(opening).resolves.toBe('opened');
        });

        it('never opens a template from a scene the save has not seen, even when asked for it by id', async () => {
            const { shelf, openDialog } = setup();
            expect(await shelf.fromTemplate('bell')).toBe('missing');
            expect(await shelf.fromTemplate('lines:act3.chime')).toBe('missing');
            expect(await shelf.fromTemplate('no-such-template')).toBe('missing');
            expect(openDialog).not.toHaveBeenCalled();
        });
    });

    describe('import (doc 90 §7, PS-10)', () => {
        it('opens the importer and resolves with the title of the story it kept', async () => {
            const { shelf, open, importClosed } = setup();
            const importing = shelf.importStory();
            await vi.waitFor(() => expect(open).toHaveBeenCalledWith(StoryImportDialogComponent));
            importClosed.next({ title: { text: 'The lantern' } });
            importClosed.complete();
            expect(await importing).toEqual({ imported: { text: 'The lantern' } });
        });

        it('resolves with nothing when the importer closed without keeping a story', async () => {
            const { shelf, open, importClosed } = setup();
            const importing = shelf.importStory();
            await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
            importClosed.next(undefined);
            importClosed.complete();
            expect(await importing).toBeNull();
        });
    });
});
