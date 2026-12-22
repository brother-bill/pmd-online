import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { of } from 'rxjs';
import { EN_PACK, enText } from '../../../../../../testing/en-pack';
import { SCENE_EDITOR_DIALOG, type SceneEditorDialogData } from '../../../../../core/dialogs/scene-editor.dialog';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { MusicService } from '../../../../../core/services/music/music.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { MemoryRowBackend } from '../../../services/player-stories-db';
import { PACK_ID_A, packRowOf, scenePack } from '../../../services/player-stories.testing';
import { PLAYER_STORY_PACK_BACKEND, PlayerStoryStore } from '../../../services/player-story.store';
import { SceneEditorSession } from '../../../services/scene-editor-session';
import { ScenePackPlayerService, type ScenePackPlayOutcome } from '../../../services/scene-pack-player.service';
import { packTemplates, templateCopy } from '../../../lib/templates';
import { SceneEditorComponent } from './scene-editor.component';

/**
 * The scene editor (doc 90 §4, PS-8): a new story's outline, a line added
 * and written through the Add row, undo and redo by key, a row moved by
 * key, Check's findings and their links, Escape going back a level, the
 * close asking first only when the draft cannot be saved, the Pokémon and
 * music pickers, and Play from here closing the editor and opening it again.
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
    getCurrentLang: () => 'en',
};

const PLAYED: ScenePackPlayOutcome = { ok: true, result: { reason: 'finished', blocksPlayed: 2, premises: new Map(), choices: new Map() } };

async function render(data: SceneEditorDialogData | null = null, backend = new MemoryRowBackend()) {
    const close = vi.fn();
    const dialogs = {
        claimInput: vi.fn(() => () => undefined),
        drivesInput: () => true,
        hasOpenDialogs: () => true,
        confirm: vi.fn(async () => true),
        closeAll: vi.fn(),
        openDialog: vi.fn(),
    };
    const music = { current: vi.fn(() => 'town/before'), play: vi.fn(async () => ({})), stop: vi.fn(async () => undefined) };
    const player = { preview: vi.fn(async () => 'read' as const), play: vi.fn(async () => PLAYED) };
    await TestBed.configureTestingModule({
        imports: [SceneEditorComponent],
        providers: [
            { provide: DialogRef, useValue: { close } },
            { provide: DIALOG_DATA, useValue: data },
            { provide: TranslationService, useValue: transStub },
            { provide: TranslateService, useValue: { translations: { en: EN_PACK }, getTranslation: () => of(EN_PACK), instant: (key: string) => key } },
            { provide: PLAYER_STORY_PACK_BACKEND, useValue: backend },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined, captureMessage: vi.fn() } },
            { provide: DialogService, useValue: dialogs },
            { provide: MusicService, useValue: music },
            { provide: ScenePackPlayerService, useValue: player },
            { provide: PortraitLoaderService, useValue: {} },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SceneEditorComponent);
    const el = fixture.nativeElement as HTMLElement;
    const session = fixture.debugElement.injector.get(SceneEditorSession);
    await settle(fixture);
    // A stored story is hashed off the main thread, which can outlast a fixed
    // number of turns on a busy machine: wait for the editor to say it opened.
    await vi.waitFor(() => expect(el.querySelector('[data-testid="scene-editor"]')?.getAttribute('data-state')).not.toBe('loading'), { timeout: 10_000 });
    await settle(fixture);
    return { fixture, el, session, close, dialogs, music, player, backend };
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise(resolve => setTimeout(resolve));
    }
    fixture.detectChanges();
}

/** Settle until `check` passes: for work that hashes off the main thread (a save, an export), which a fixed number of turns can miss. */
function until(fixture: ComponentFixture<unknown>, check: () => void): Promise<void> {
    return vi.waitFor(async () => {
        await settle(fixture);
        check();
    }, { timeout: 10_000 });
}

function rowTexts(el: HTMLElement): string[] {
    return [...el.querySelectorAll('.outline-row .row-text')].map(row => row.textContent?.trim() ?? '');
}

function row(el: HTMLElement, id: string): HTMLButtonElement {
    return el.querySelector<HTMLButtonElement>(`[data-row="${id}"]`)!;
}

function type(field: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    field.value = value;
    field.dispatchEvent(new Event('input'));
}

function key(target: Element, init: KeyboardEventInit): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
}

/** Add a line under the scene through its Add row, and write it. */
async function addLine(fixture: ComponentFixture<unknown>, el: HTMLElement, text: string, list = 'a0s0'): Promise<void> {
    row(el, `${list}+`).click();
    await settle(fixture);
    el.querySelector<HTMLButtonElement>('[data-add="line"]')!.click();
    await settle(fixture);
    type(el.querySelector<HTMLTextAreaElement>('textarea[data-field="lineSay"]')!, text);
    await settle(fixture);
}

describe('SceneEditorComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('opens a new story as an outline that reads like the story, kept nowhere until it is changed', async () => {
        const { el, backend } = await render();
        expect(el.querySelector('[data-testid="scene-editor"]')?.getAttribute('data-state')).toBe('opened');
        expect(rowTexts(el)).toEqual(['Story: My story', 'Act 1: Act', 'Scene 1: Scene (starts the story)', 'Add…']);
        expect(el.querySelector('[data-testid="scene-editor-status"]')?.textContent).toContain(enText('story.playerStories.editor.save.new'));
        expect(row(el, 'a0').getAttribute('aria-expanded')).toBe('true');
        expect(backend.rows.size).toBe(0);
    });

    it('adds a line through the Add row, writes the player\'s words with their language, and saves it', async () => {
        const { fixture, el, session } = await render();
        await addLine(fixture, el, 'Hello from my story.');
        expect(rowTexts(el)).toContain('Narrator: Hello from my story.');
        const field = el.querySelector<HTMLTextAreaElement>('textarea[data-field="lineSay"]')!;
        expect(field.getAttribute('lang')).toBe('en');
        expect(row(el, 'a0s0b0').getAttribute('aria-label')).toBe('1 of 1. Narrator: Hello from my story.');
        expect(await session.saveNow()).toBe('saved');
        const stored = await TestBed.inject(PlayerStoryStore).get(session.pack()!.id);
        expect(stored.ok && stored.stored.pack.acts[0]!.scenes[0]!.blocks).toEqual([{ kind: 'line', who: 'narrator', say: { text: 'Hello from my story.', lang: 'en' } }]);
    });

    it('undoes a typed word in one step and the add in the next, by Ctrl+Z, and redoes by Ctrl+Y', async () => {
        const { fixture, el, session } = await render();
        await addLine(fixture, el, 'Hel');
        type(el.querySelector<HTMLTextAreaElement>('textarea[data-field="lineSay"]')!, 'Hello');
        await settle(fixture);
        expect(key(el.querySelector('.editor')!, { key: 'z', ctrlKey: true }).defaultPrevented).toBe(true);
        await settle(fixture);
        expect(session.pack()!.acts[0]!.scenes[0]!.blocks).toEqual([{ kind: 'line', who: 'narrator', say: { text: '', lang: 'en' } }]);
        key(el.querySelector('.editor')!, { key: 'z', ctrlKey: true });
        await settle(fixture);
        expect(session.pack()!.acts[0]!.scenes[0]!.blocks).toEqual([]);
        key(el.querySelector('.editor')!, { key: 'y', ctrlKey: true });
        await settle(fixture);
        expect(session.pack()!.acts[0]!.scenes[0]!.blocks).toHaveLength(1);
    });

    it('moves a row with Alt+Up, and the Move buttons say when it cannot go further', async () => {
        const { fixture, el } = await render();
        await addLine(fixture, el, 'First.');
        await addLine(fixture, el, 'Second.');
        const second = row(el, 'a0s0b1');
        second.focus();
        expect(key(second, { key: 'ArrowUp', altKey: true }).defaultPrevented).toBe(true);
        await settle(fixture);
        expect(rowTexts(el).slice(3, 5)).toEqual(['Narrator: Second.', 'Narrator: First.']);
        el.querySelector<HTMLButtonElement>('[data-field="blockUp"]')!.click();
        await settle(fixture);
        expect(el.querySelector('[data-testid="scene-editor-status"]')?.textContent).toContain(enText('story.playerStories.editor.move.edge'));
    });

    it('lists an empty line in Check, in words, and takes the player to its row', async () => {
        const { fixture, el, session } = await render();
        await addLine(fixture, el, '');
        expect(session.saveState()).toBe('pending');
        (fixture.componentInstance as unknown as { switchTab(tab: string): void }).switchTab('check');
        await settle(fixture);
        const finding = el.querySelector<HTMLButtonElement>('[data-finding="contract.empty"]')!;
        expect(finding.textContent).toContain('1 of 1. Narrator: (not written yet)');
        expect(finding.textContent).toContain(enText('story.playerStories.editor.check.code.contract.empty'));
        finding.click();
        await settle(fixture);
        expect(el.querySelector('.outline')).not.toBeNull();
        expect(row(el, 'a0s0b0').getAttribute('aria-current')).toBe('true');
    });

    it('goes back from the entry to the outline on Escape, and lets Escape close the editor from the outline', async () => {
        const { fixture, el } = await render();
        row(el, 'a0').click();
        await settle(fixture);
        const field = el.querySelector<HTMLInputElement>('input[data-field="actTitle"]')!;
        field.focus();
        expect(key(field, { key: 'Escape' }).defaultPrevented).toBe(true);
        await settle(fixture);
        const outline = row(el, 'a0');
        outline.focus();
        expect(key(outline, { key: 'Escape' }).defaultPrevented).toBe(false);
    });

    it('closes at once with nothing unsaved, and asks first when the draft cannot be saved', async () => {
        const { fixture, el, dialogs, close } = await render();
        const editor = fixture.componentInstance;
        expect(editor.mayClose()).toBe(true);
        await addLine(fixture, el, '');
        // Asked at once, before the autosave has even tried.
        expect(fixture.debugElement.injector.get(SceneEditorSession).saveState()).toBe('pending');
        expect(editor.mayClose()).toBe(false);
        expect(dialogs.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: enText('story.playerStories.editor.leave.title') }));
        await settle(fixture);
        expect(close).toHaveBeenCalled();
        expect(editor.mayClose()).toBe(true);
    });

    it('casts a Pokémon from the text list, searched by name', async () => {
        const { fixture, el, session } = await render();
        (fixture.componentInstance as unknown as { switchTab(tab: string): void }).switchTab('cast');
        await settle(fixture);
        el.querySelector<HTMLButtonElement>('[data-field="castAdd"]')!.click();
        await settle(fixture);
        const search = el.querySelector<HTMLInputElement>('lib-game-search input')!;
        type(search, 'pikach');
        await settle(fixture);
        expect(el.querySelectorAll('[data-pick]').length).toBeLessThan(10);
        el.querySelector<HTMLButtonElement>('[data-pick="Pikachu"]')!.click();
        await settle(fixture);
        expect(session.pack()!.cast).toEqual([{ id: 'pikachu', species: 'Pikachu', present: true }]);
        expect(el.querySelector('[data-cast="pikachu"]')).not.toBeNull();
    });

    it('previews a track only on Preview, and puts back what was playing when the picker closes', async () => {
        const { fixture, el, music } = await render();
        row(el, 'a0s0').click();
        await settle(fixture);
        el.querySelector<HTMLButtonElement>('[data-field="sceneMusic"]')!.click();
        await settle(fixture);
        const track = [...el.querySelectorAll<HTMLButtonElement>('[data-pick]')].find(button => !button.dataset['pick']!.startsWith('\u0000'))!;
        expect(track).toBeTruthy();
        track.focus();
        track.dispatchEvent(new FocusEvent('focus'));
        expect(music.play).not.toHaveBeenCalled();
        el.querySelector<HTMLButtonElement>('[data-field="musicPreview"]')!.click();
        expect(music.play).toHaveBeenCalledWith(track.dataset['pick']);
        el.querySelector<HTMLButtonElement>('[data-field="pickerBack"]')!.click();
        await settle(fixture);
        expect(music.play).toHaveBeenLastCalledWith('town/before');
    });

    it('plays from a scene: saves, closes the dialogs, plays from there and opens the editor again on the draft', async () => {
        const { fixture, el, dialogs, player } = await render();
        await addLine(fixture, el, 'Hello.');
        row(el, 'a0s0').click();
        await settle(fixture);
        const play = el.querySelector<HTMLButtonElement>('[data-play]')!;
        expect(play.disabled).toBe(false);
        play.click();
        await until(fixture, () => expect(dialogs.openDialog).toHaveBeenCalled());
        expect(dialogs.closeAll).toHaveBeenCalled();
        expect(player.play).toHaveBeenCalledWith(expect.objectContaining({ start: { act: 'act-1', scene: 'scene-1' } }));
        const opened = dialogs.openDialog.mock.calls.at(-1) as unknown as [unknown, { data: SceneEditorDialogData }];
        expect(opened[0]).toBe(SCENE_EDITOR_DIALOG);
        expect(opened[1].data).toEqual({ packId: expect.any(String), played: 'played' });
    });

    it('opens a stored story, and says when it is gone', async () => {
        const backend = new MemoryRowBackend();
        backend.rows.set(PACK_ID_A, await packRowOf(scenePack(PACK_ID_A, 'Stored line.')));
        const stored = await render({ packId: PACK_ID_A }, backend);
        expect(rowTexts(stored.el)).toContain('Narrator: Stored line.');
        TestBed.resetTestingModule();
        const gone = await render({ packId: '6a1d0c9e-2b3f-4a5c-9d8e-7f6a5b4c3d21' });
        expect(gone.el.querySelector('[role="alert"]')?.textContent).toContain(enText('story.playerStories.editor.open.missing'));
    });

    it('opens a template\'s copy as a new story, Check clear, kept once it is changed (doc 90 section 5)', async () => {
        const copy = templateCopy(packTemplates().find(entry => entry.id === 'two-friends')!, '6a1d0c9e-2b3f-4a5c-9d8e-7f6a5b4c3d22');
        const { fixture, el, session, backend } = await render({ startFrom: copy });
        expect(session.pack()).toEqual(copy);
        expect(rowTexts(el)[0]).toBe(`Story: ${enText('story.playerStories.templates.twoFriends.title')}`);
        expect(rowTexts(el)).toContain(`Bulbasaur (Happy): ${enText('story.playerStories.templates.twoFriends.1')}`);
        expect(el.querySelector('[data-testid="scene-editor-status"]')?.textContent).toContain(enText('story.playerStories.editor.save.new'));
        expect(session.check()?.findings ?? []).toEqual([]);
        expect(backend.rows.size).toBe(0);
        expect(session.apply(pack => ({ ...pack, title: { text: 'Our day off', lang: 'en' } }))).toBe(true);
        await settle(fixture);
        expect(await session.saveNow()).toBe('saved');
        expect([...backend.rows.keys()]).toEqual([copy.id]);
    });

    describe('Export (doc 90 section 7, PS-10)', () => {
        afterEach(() => vi.restoreAllMocks());

        async function stored() {
            const backend = new MemoryRowBackend();
            backend.rows.set(PACK_ID_A, await packRowOf(scenePack(PACK_ID_A, 'Stored line.', { title: { text: 'Nib and the well' } })));
            return render({ packId: PACK_ID_A }, backend);
        }

        it('downloads the story as <title>.pmdstory.json from the Story row, and says so', async () => {
            const { fixture, el } = await stored();
            const links: { download: string; href: string }[] = [];
            vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
                links.push({ download: this.download, href: this.href });
            });
            const texts: Blob[] = [];
            const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
            URL.createObjectURL = vi.fn((blob: Blob) => (texts.push(blob), 'blob:story/1'));
            URL.revokeObjectURL = vi.fn();
            try {
                const button = el.querySelector<HTMLButtonElement>('[data-field="exportFile"]')!;
                expect(button.disabled).toBe(false);
                expect(el.querySelector('#scene-editor-export-note')?.textContent).toContain(enText('story.playerStories.editor.export.hint'));
                button.click();
                await until(fixture, () => expect(el.querySelector('[data-testid="scene-editor-status"]')?.textContent).toContain('Downloaded nib-and-the-well.pmdstory.json.'));
                expect(links).toEqual([{ download: 'nib-and-the-well.pmdstory.json', href: 'blob:story/1' }]);
                expect(texts[0]?.type).toBe('application/json');
                expect(el.querySelector('[data-testid="scene-editor-status"]')?.textContent).toContain('Downloaded nib-and-the-well.pmdstory.json.');
            } finally {
                URL.createObjectURL = original.create;
                URL.revokeObjectURL = original.revoke;
            }
        });

        it('copies the same file as text, and says when the browser refuses', async () => {
            const { fixture, el } = await stored();
            const writeText = vi.fn(async (_text: string) => undefined);
            Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
            try {
                el.querySelector<HTMLButtonElement>('[data-field="exportCopy"]')!.click();
                await until(fixture, () => expect(el.querySelector('[data-testid="scene-editor-status"]')?.textContent).toContain(enText('story.playerStories.editor.export.copied')));
                expect(writeText).toHaveBeenCalledTimes(1);
                const file = JSON.parse(writeText.mock.calls[0]![0]) as { format: string; pack: { id: string } };
                expect(file.format).toBe('pmd-online-scene-pack-file');
                expect(file.pack.id).toBe(PACK_ID_A);
                expect(el.querySelector('[data-testid="scene-editor-status"]')?.textContent).toContain(enText('story.playerStories.editor.export.copied'));

                writeText.mockRejectedValueOnce(new Error('denied'));
                el.querySelector<HTMLButtonElement>('[data-field="exportCopy"]')!.click();
                await until(fixture, () => expect(el.querySelector('[data-testid="scene-editor-status"]')?.textContent).toContain(enText('story.playerStories.editor.export.copyRefused')));
                expect(el.querySelector('[data-testid="scene-editor-status"]')?.textContent).toContain(enText('story.playerStories.editor.export.copyRefused'));
            } finally {
                Reflect.deleteProperty(navigator, 'clipboard');
            }
        });

        it('offers no export while Check has something to fix, and says how many', async () => {
            const { fixture, el, session } = await stored();
            session.apply(pack => ({ ...pack, cast: [{ id: 'mon', species: 'Missingmon', present: true }] }));
            await settle(fixture);
            expect(el.querySelector<HTMLButtonElement>('[data-field="exportFile"]')!.disabled).toBe(true);
            expect(el.querySelector<HTMLButtonElement>('[data-field="exportCopy"]')!.disabled).toBe(true);
            expect(el.querySelector('#scene-editor-export-note')?.textContent).toContain('Fix the 1 things Check found first');
        });
    });
});
