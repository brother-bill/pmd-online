import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { of, throwError } from 'rxjs';
import { scenePackHash, type ScenePack } from '@singularity/pmd-contracts';
import { EN_PACK, enText } from '../../../../../../testing/en-pack';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { writeStoryFile } from '../../../lib/pack-file';
import { MemoryRowBackend, type PlayerStoriesRowBackend } from '../../../services/player-stories-db';
import { PACK_ID_A, packRowOf, scenePack } from '../../../services/player-stories.testing';
import { PLAYER_STORY_PACK_BACKEND, PlayerStoryStore, type StoredPackRow } from '../../../services/player-story.store';
import { StoryImportService } from '../../../services/story-import';
import { StoryImportDialogComponent } from './story-import-dialog.component';

/**
 * The importer (doc 90 §7, PS-10) over the real `StoryImportService` and a
 * memory store: a story file kept and named, each way a file is refused said
 * with its problems' places, an export imported back left alone, and a story
 * that differs from the one of its id settled by Keep both or Replace mine.
 */

const transStub = {
    instant: (key: string, params?: Record<string, string>) => {
        let text: string;
        try {
            text = enText(key);
        } catch {
            return key;
        }
        return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => params?.[name] ?? '');
    },
};

const TITLE = 'Nib and the well';
const OTHER_ID = '6a1d0c9e-2b3f-4a5c-9d8e-7f6a5b4c3d21';

function story(say = 'Hello.', id = PACK_ID_A): ScenePack {
    return scenePack(id, say, { title: { text: TITLE } });
}

async function fileText(pack: ScenePack): Promise<string> {
    const written = await writeStoryFile(pack, TITLE, new Date('2026-12-15T09:00:00.000Z'));
    if (!written.ok) throw new Error(written.issues.join('\n'));
    return written.text;
}

async function render(backend: PlayerStoriesRowBackend | null = new MemoryRowBackend(), english: unknown = EN_PACK) {
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [StoryImportDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: transStub },
            {
                provide: TranslateService,
                useValue: { translations: english ? { en: english } : {}, getTranslation: () => (english ? of(english) : throwError(() => new Error('offline'))) },
            },
            { provide: PLAYER_STORY_PACK_BACKEND, useValue: backend },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined, captureMessage: vi.fn() } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(StoryImportDialogComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, close, backend };
}

/**
 * Render until stable. The dialog holds a read or a keep as an Angular
 * pending task, so `whenStable()` waits for its outcome however long the
 * hashing and the store take; the rounds only cover renders it starts.
 */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    for (let i = 0; i < 4; i++) {
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise(resolve => setTimeout(resolve));
    }
    fixture.detectChanges();
}

async function paste(fixture: ComponentFixture<unknown>, el: HTMLElement, text: string): Promise<void> {
    const area = el.querySelector<HTMLTextAreaElement>('[data-testid="story-import-paste"]')!;
    area.value = text;
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-testid="story-import-read"]')!.click();
    await settle(fixture);
}

const status = (el: HTMLElement) => el.querySelector('[data-testid="story-import-status"]')?.textContent?.trim() ?? '';
const problems = (el: HTMLElement) => [...el.querySelectorAll('[data-testid="story-import-refused"] li')].map(li => li.textContent?.trim());

describe('StoryImportDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('keeps a pasted story file under its own hash and closes with its title', async () => {
        const { fixture, el, close, backend } = await render();
        const pack = story();
        expect(el.querySelector<HTMLButtonElement>('[data-testid="story-import-read"]')!.disabled).toBe(true);
        await paste(fixture, el, await fileText(pack));
        expect(close).toHaveBeenCalledWith({ title: { text: TITLE } });
        expect(((backend as MemoryRowBackend).rows.get(PACK_ID_A) as StoredPackRow).hash).toBe(await scenePackHash(pack));
    });

    it('reads a picked file through the browser\'s own picker, opened by the button', async () => {
        const { fixture, el, close } = await render();
        const input = el.querySelector<HTMLInputElement>('input[type="file"]')!;
        const opened = vi.spyOn(input, 'click').mockImplementation(() => undefined);
        el.querySelector<HTMLButtonElement>('[data-testid="story-import-pick"]')!.click();
        expect(opened).toHaveBeenCalledTimes(1);
        expect(input.getAttribute('tabindex')).toBe('-1');
        const text = await fileText(story());
        Object.defineProperty(input, 'files', { value: [{ size: text.length, text: async () => text }], configurable: true });
        input.dispatchEvent(new Event('change'));
        await settle(fixture);
        expect(close).toHaveBeenCalledWith({ title: { text: TITLE } });
    });

    it('refuses what is not a story in words, keeping nothing and staying open', async () => {
        const { fixture, el, close, backend } = await render();
        await paste(fixture, el, 'my save, probably');
        const refused = el.querySelector('[data-testid="story-import-refused"]')!;
        expect(refused.getAttribute('data-reason')).toBe('notJson');
        expect(refused.querySelector('[role="alert"]')?.textContent).toContain(enText('story.playerStories.import.refused.notJson'));
        expect(problems(el)).toEqual([]);
        expect(close).not.toHaveBeenCalled();
        expect((backend as MemoryRowBackend).rows.size).toBe(0);
    });

    it('names each problem behind a refusal with its place, in the editor\'s words', async () => {
        const { fixture, el } = await render();
        const pack = story();
        pack.cast = [{ id: 'mon', species: 'Missingmon', present: true }];
        pack.acts[0]!.scenes[0]!.blocks.push({ kind: 'goto', act: 'a', scene: 'nowhere' });
        await paste(fixture, el, JSON.stringify(pack));
        expect(el.querySelector('[data-testid="story-import-refused"]')?.getAttribute('data-reason')).toBe('unknownName');
        expect(problems(el)).toEqual([
            'Cast member 1: There is no Pokémon called Missingmon. Pick another.',
            `Act 1, scene 1, row 2: ${enText('story.playerStories.editor.check.code.unknownScene')}`,
        ]);
    });

    it('lists at most the first problems, and says how many more there are', async () => {
        const { fixture, el } = await render();
        const pack = story();
        pack.acts[0]!.scenes[0]!.blocks = Array.from({ length: 25 }, () => ({ kind: 'goto' as const, act: 'a', scene: 'nowhere' }));
        await paste(fixture, el, JSON.stringify(pack));
        expect(problems(el)).toHaveLength(20);
        expect(el.querySelector('[data-testid="story-import-refused"]')?.textContent).toContain('…and 5 more.');
    });

    it('leaves a story that is already here exactly as in the file, and says so', async () => {
        const backend = new MemoryRowBackend();
        const pack = story();
        backend.rows.set(PACK_ID_A, await packRowOf(pack, 7));
        const { fixture, el, close } = await render(backend);
        await paste(fixture, el, await fileText(pack));
        expect(status(el)).toBe(`“${TITLE}” is already on this device, exactly as in the file. Nothing was changed.`);
        expect(close).not.toHaveBeenCalled();
        expect((backend.rows.get(PACK_ID_A) as StoredPackRow).savedAt).toBe(7);
    });

    it('asks about a story of the same id that differs, focus on Keep both, which keeps the file\'s as a copy', async () => {
        const backend = new MemoryRowBackend();
        backend.rows.set(PACK_ID_A, await packRowOf(story('Mine, edited since.')));
        const { fixture, el, close } = await render(backend);
        await paste(fixture, el, await fileText(story('From the file.')));
        const keepBoth = el.querySelector<HTMLButtonElement>('[data-testid="story-import-copy"]')!;
        expect(el.querySelector('[data-testid="story-import-differs"]')?.textContent).toContain(`different version of “${TITLE}”`);
        expect(document.activeElement).toBe(keepBoth);
        expect(keepBoth.getAttribute('aria-describedby')).toBe('story-import-differs-question');
        keepBoth.click();
        await settle(fixture);
        expect(close).toHaveBeenCalledWith({ title: { text: TITLE } });
        const listed = (await TestBed.inject(PlayerStoryStore).list()).packs;
        expect(listed.map(stored => (stored.pack.acts[0]!.scenes[0]!.blocks[0] as { say: { text: string } }).say.text).sort()).toEqual(['From the file.', 'Mine, edited since.']);
        expect(listed.find(stored => stored.pack.id === PACK_ID_A)?.pack).toEqual(story('Mine, edited since.'));
    });

    it('waits for a slow read before the prompt is looked for, not for a number of ticks', async () => {
        const backend = new MemoryRowBackend();
        backend.rows.set(PACK_ID_A, await packRowOf(story('Mine, edited since.')));
        const { fixture, el } = await render(backend);
        // A loaded box: the store answers after several macrotasks, more than settle()'s rounds.
        const imports = TestBed.inject(StoryImportService);
        const plan = imports.plan.bind(imports);
        vi.spyOn(imports, 'plan').mockImplementation(async (pack, hash) => {
            await new Promise(resolve => setTimeout(resolve, 50));
            return plan(pack, hash);
        });
        await paste(fixture, el, await fileText(story('From the file.')));
        expect(el.querySelector('[data-testid="story-import-differs"]')).not.toBeNull();
        expect(document.activeElement).toBe(el.querySelector('[data-testid="story-import-copy"]'));
    });

    it('replaces the story of the same id when asked to', async () => {
        const backend = new MemoryRowBackend();
        backend.rows.set(PACK_ID_A, await packRowOf(story('Mine, edited since.')));
        const { fixture, el, close } = await render(backend);
        const incoming = story('From the file.');
        await paste(fixture, el, await fileText(incoming));
        el.querySelector<HTMLButtonElement>('[data-testid="story-import-replace"]')!.click();
        await settle(fixture);
        expect(close).toHaveBeenCalledTimes(1);
        expect(backend.rows.size).toBe(1);
        expect((backend.rows.get(PACK_ID_A) as StoredPackRow).hash).toBe(await scenePackHash(incoming));
    });

    it('says why nothing was kept when the device keeps no stories, or the game\'s words never loaded', async () => {
        const none = await render(null);
        await paste(none.fixture, none.el, await fileText(story()));
        expect(status(none.el)).toBe(enText('story.playerStories.import.saved.unavailable'));
        expect(none.close).not.toHaveBeenCalled();
        TestBed.resetTestingModule();

        const offline = await render(new MemoryRowBackend(), null);
        await paste(offline.fixture, offline.el, await fileText(story()));
        expect(offline.el.querySelector('[data-testid="story-import-refused"]')?.getAttribute('data-reason')).toBe('noWords');
    });
});

describe('StoryImportService', () => {
    afterEach(() => TestBed.resetTestingModule());

    function service(backend: PlayerStoriesRowBackend | null = new MemoryRowBackend()) {
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslateService, useValue: { translations: { en: EN_PACK }, getTranslation: () => of(EN_PACK) } },
                { provide: PLAYER_STORY_PACK_BACKEND, useValue: backend },
                { provide: CrashReportService, useValue: { captureMessage: vi.fn() } },
            ],
        });
        return TestBed.inject(StoryImportService);
    }

    it('plans each case: new, the same, different, and a row this build cannot read', async () => {
        const backend = new MemoryRowBackend();
        const imports = service(backend);
        const pack = story();
        const hash = await scenePackHash(pack);
        expect(await imports.plan(pack, hash)).toBe('new');
        backend.rows.set(PACK_ID_A, await packRowOf(pack));
        expect(await imports.plan(pack, hash)).toBe('same');
        expect(await imports.plan(story('Changed.'), await scenePackHash(story('Changed.')))).toBe('differs');
        backend.rows.set(PACK_ID_A, { json: '{', hash: 'x', bytes: 1, savedAt: 1 });
        expect(await imports.plan(pack, hash)).toBe('differs');
    });

    it('keeps a new story only while it is still new, so a second tab\'s import is not overwritten', async () => {
        const backend = new MemoryRowBackend();
        const imports = service(backend);
        expect((await imports.keep(story(), 'new')).ok).toBe(true);
        expect(await imports.keep(story('Raced.'), 'new')).toEqual({ ok: false, reason: 'conflict' });
        const copy = await imports.keep(story('Raced.'), 'copy');
        expect(copy.ok && copy.id).not.toBe(PACK_ID_A);
        expect(backend.rows.size).toBe(2);
    });

    it('plans nothing on a device that keeps no stories', async () => {
        const imports = service(null);
        expect(imports.available).toBe(false);
        expect(await imports.plan(story('Hi.', OTHER_ID), 'x')).toBe('unavailable');
        expect(await imports.keep(story(), 'new')).toEqual({ ok: false, reason: 'unavailable' });
    });
});
