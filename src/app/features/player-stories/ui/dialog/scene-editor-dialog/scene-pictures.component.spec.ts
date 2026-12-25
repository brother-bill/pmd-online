import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { of } from 'rxjs';
import type { ScenePack } from '@singularity/pmd-contracts';
import { EN_PACK, enText } from '../../../../../../testing/en-pack';
import type { SceneEditorDialogData } from '../../../../../core/dialogs/scene-editor.dialog';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { MusicService } from '../../../../../core/services/music/music.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import type { PictureCodec } from '../../../lib/picture-import';
import { bytesOf, concat, jpegFile, pngFile } from '../../../lib/picture-import.testing';
import { PLAYER_STORY_BINDING_BACKEND, PLAYER_STORY_IMAGE_BACKEND, PlayerImageStore } from '../../../services/player-image.store';
import { MemoryRowBackend } from '../../../services/player-stories-db';
import { PACK_ID_A, packRowOf, pngBytes, scenePack } from '../../../services/player-stories.testing';
import { PLAYER_STORY_PACK_BACKEND } from '../../../services/player-story.store';
import { SceneEditorSession } from '../../../services/scene-editor-session';
import { ScenePackPlayerService } from '../../../services/scene-pack-player.service';
import { SceneEditorComponent } from './scene-editor.component';
import { PICTURE_CODEC } from './scene-pictures.component';

/**
 * The editor's Pictures tab (doc 90 §6, PS-11), in the real editor over
 * memory stores: a picture added through the file picker becomes a slot
 * whose words Check asks for, a refused file is said in words, a slot this
 * device lacks says "Picture missing" and is filled by binding a picture of
 * the player's own (the pack untouched), a scene's stage picker offers the
 * pack's pictures, and a store over its limit lists what no story uses.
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

/** Decodes anything to `size` and writes a plain PNG of the size asked for. */
const codec = (size = { width: 640, height: 480 }): PictureCodec => ({
    decode: async () => ({ ...size, toPng: async (width, height) => pngFile(width, height), close: () => undefined }),
});

const THEIRS = 'f'.repeat(64);

/** A picture store that refuses every write for its limit once `full` is set, as one at 32 MiB does. */
class FullBackend extends MemoryRowBackend {
    full = false;

    override async write(...args: Parameters<MemoryRowBackend['write']>): ReturnType<MemoryRowBackend['write']> {
        return this.full ? { kind: 'quota', usedBytes: BALANCE.playerStories.imageStoreBytes } : super.write(...args);
    }
}

async function render(opts: { pack?: ScenePack; imageBackend?: MemoryRowBackend } = {}) {
    const packs = new MemoryRowBackend();
    const images = opts.imageBackend ?? new MemoryRowBackend();
    const bindings = new MemoryRowBackend();
    let data: SceneEditorDialogData | null = null;
    if (opts.pack) {
        packs.rows.set(opts.pack.id, await packRowOf(opts.pack));
        data = { packId: opts.pack.id };
    }
    await TestBed.configureTestingModule({
        imports: [SceneEditorComponent],
        providers: [
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: DIALOG_DATA, useValue: data },
            { provide: TranslationService, useValue: transStub },
            { provide: TranslateService, useValue: { translations: { en: EN_PACK }, getTranslation: () => of(EN_PACK), instant: (key: string) => key } },
            { provide: PLAYER_STORY_PACK_BACKEND, useValue: packs },
            { provide: PLAYER_STORY_IMAGE_BACKEND, useValue: images },
            { provide: PLAYER_STORY_BINDING_BACKEND, useValue: bindings },
            { provide: PICTURE_CODEC, useValue: codec() },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined, captureMessage: vi.fn() } },
            {
                provide: DialogService,
                useValue: { claimInput: vi.fn(() => () => undefined), drivesInput: () => true, hasOpenDialogs: () => true, confirm: vi.fn(async () => true), closeAll: vi.fn(), openDialog: vi.fn() },
            },
            { provide: MusicService, useValue: { current: vi.fn(() => null), play: vi.fn(async () => ({})), stop: vi.fn(async () => undefined) } },
            { provide: ScenePackPlayerService, useValue: { preview: vi.fn(async () => 'read'), play: vi.fn() } },
            { provide: PortraitLoaderService, useValue: {} },
        ],
    }).compileComponents();
    URL.createObjectURL ??= () => 'blob:stub';
    URL.revokeObjectURL ??= () => undefined;
    const fixture = TestBed.createComponent(SceneEditorComponent);
    const el = fixture.nativeElement as HTMLElement;
    const session = fixture.debugElement.injector.get(SceneEditorSession);
    await settle(fixture);
    if (opts.pack) await until(fixture, () => session.check() !== null);
    (fixture.componentInstance as unknown as { switchTab(tab: string): void }).switchTab('pictures');
    await settle(fixture);
    return { fixture, el, session, packs, images, bindings, store: TestBed.inject(PlayerImageStore) };
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    for (let i = 0; i < 4; i++) {
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise(resolve => setTimeout(resolve));
    }
    fixture.detectChanges();
}

/**
 * Settle until `done` holds. A store hashes what it reads and writes off this
 * thread, so no count of ticks covers it on a busy machine.
 */
async function until(fixture: ComponentFixture<unknown>, done: () => boolean): Promise<void> {
    await vi.waitFor(async () => {
        await settle(fixture);
        expect(done()).toBe(true);
    });
}

/** Pick `bytes` as a file through the tab's hidden file input, as the browser's picker would. */
async function pick(fixture: ComponentFixture<unknown>, el: HTMLElement, field: string, bytes: Uint8Array, type = 'image/png'): Promise<void> {
    const input = el.querySelector<HTMLInputElement>('[data-testid="scene-pictures-file"]')!;
    const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    el.querySelector<HTMLButtonElement>(`[data-field="${field}"]`)!.click();
    expect(click).toHaveBeenCalled();
    const file = new File([bytes as Uint8Array<ArrayBuffer>], 'picked.png', { type });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await until(fixture, () => notice(el) !== '' && notice(el) !== enText('story.playerStories.editor.pictures.working'));
}

function notice(el: HTMLElement): string {
    return el.querySelector('[data-testid="scene-pictures-notice"]')?.textContent?.trim() ?? '';
}

describe('SceneEditorComponent: the Pictures tab (PS-11)', () => {
    it('is a tab of its own, saying the pictures stay on this device', async () => {
        const { el } = await render();
        const tabs = [...el.querySelectorAll('[role="tab"]')].map(tab => tab.textContent?.trim());
        expect(tabs.some(tab => tab?.startsWith('Pictures'))).toBe(true);
        expect(el.textContent).toContain(enText('story.playerStories.editor.pictures.hint'));
        expect(el.querySelector('[data-testid="scene-pictures-file"]')!.getAttribute('accept')).toBe('image/png,image/jpeg,image/webp,image/gif');
    });

    it('adds a picked photo as a slot, re-encoded and stored, and asks for its words through Check', async () => {
        const { fixture, el, session, images } = await render();
        await pick(fixture, el, 'pictureAdd', jpegFile(640, 480), 'image/jpeg');

        const pack = session.pack()!;
        expect(pack.images).toHaveLength(1);
        const slot = pack.images[0]!;
        expect(slot).toMatchObject({ id: 'picture-1', width: 480, height: 360, alt: { text: '' } });
        expect([...images.rows.keys()]).toEqual([slot.hash]);
        expect(notice(el)).toBe(enText('story.playerStories.editor.pictures.added'));
        // Focus goes to the new slot's words, which the contract requires.
        expect(document.activeElement?.getAttribute('data-field')).toBe('pictureAlt0');
        expect(session.check()?.findings.map(finding => [finding.path, finding.place])).toContainEqual(['images[0].alt.text', { tab: 'pictures', slot: 0 }]);
        await until(fixture, () => el.querySelector('[data-picture="picture-1"]')!.getAttribute('data-source') === 'own');

        const alt = el.querySelector<HTMLTextAreaElement>('[data-field="pictureAlt0"]')!;
        alt.value = 'The well at dusk';
        alt.dispatchEvent(new Event('input'));
        await settle(fixture);
        expect(session.pack()!.images[0]!.alt).toEqual({ text: 'The well at dusk', lang: 'en' });
        expect(session.check()?.findings ?? []).toEqual([]);

        // One undo takes the words back; another the picture.
        expect(session.undo()).toBe(true);
        expect(session.pack()!.images[0]!.alt).toEqual({ text: '', lang: 'en' });
        expect(session.undo()).toBe(true);
        expect(session.pack()!.images).toEqual([]);
    });

    it.each([
        ['an SVG', bytesOf('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'svg'],
        ['a file that is not a picture', bytesOf('hello'), 'notAPicture'],
        ['a polyglot', concat(pngFile(4, 4), bytesOf('<script>alert(1)</script>')), 'polyglot'],
        ['an oversized file', new Uint8Array(BALANCE.playerStories.pictureFileBytes + 1), 'tooLarge'],
    ] as const)('refuses %s in words, and adds nothing', async (_name, bytes, reason) => {
        const { fixture, el, session, images } = await render();
        await pick(fixture, el, 'pictureAdd', bytes);
        expect(notice(el)).toBe(enText(`story.playerStories.editor.pictures.refused.${reason}`));
        expect(session.pack()!.images).toEqual([]);
        expect(images.rows.size).toBe(0);
        expect(document.activeElement?.getAttribute('data-field')).toBe('pictureAdd');
    });

    it('says "Picture missing" for a slot this device lacks, and fills it by binding, the pack untouched', async () => {
        const pack = scenePack(PACK_ID_A, 'Hello.', { images: [{ id: 'well', hash: THEIRS, alt: { text: 'A well', lang: 'en' }, width: 320, height: 180 }] });
        const { fixture, el, session, bindings, store } = await render({ pack });
        const slot = () => el.querySelector('[data-picture="well"]')!;
        await until(fixture, () => slot().getAttribute('data-source') === 'missing');
        expect(slot().getAttribute('data-source')).toBe('missing');
        expect(slot().textContent).toContain('Picture missing: pick one for this slot.');

        await pick(fixture, el, 'pictureBind0', pngFile(320, 180));
        expect(session.pack()).toEqual(pack);
        expect(session.unsaved()).toBe(false);
        expect(bindings.rows.size).toBe(1);
        await until(fixture, () => slot().getAttribute('data-source') === 'bound');
        expect(slot().getAttribute('data-source')).toBe('bound');
        expect(notice(el)).toBe(enText('story.playerStories.editor.pictures.bound'));
        const read = await store.forSlot(PACK_ID_A, { id: 'well', hash: THEIRS });
        expect(read.ok && read.source).toBe('bound');

        el.querySelector<HTMLButtonElement>('[data-field="pictureUnbind0"]')!.click();
        await until(fixture, () => slot().getAttribute('data-source') === 'missing');
        expect(bindings.rows.size).toBe(0);
        expect(slot().getAttribute('data-source')).toBe('missing');
    });

    it('offers the pack\'s pictures in a scene\'s stage picker, by their words', async () => {
        const { fixture, el, session } = await render();
        await pick(fixture, el, 'pictureAdd', pngFile(320, 180));
        const alt = el.querySelector<HTMLTextAreaElement>('[data-field="pictureAlt0"]')!;
        alt.value = 'Our camp';
        alt.dispatchEvent(new Event('input'));
        (fixture.componentInstance as unknown as { switchTab(tab: string): void }).switchTab('script');
        await settle(fixture);
        el.querySelector<HTMLButtonElement>('[data-row="a0s0"]')!.click();
        await settle(fixture);
        el.querySelector<HTMLButtonElement>('[data-field="stage"]')!.click();
        await settle(fixture);
        const picture = [...el.querySelectorAll<HTMLButtonElement>('[data-pick]')].find(row => row.textContent?.includes('Our camp'))!;
        expect(picture.textContent?.trim()).toBe('your picture, Our camp');
        picture.click();
        await settle(fixture);
        expect(session.pack()!.acts[0]!.scenes[0]!.stage).toEqual({ image: 'picture-1' });
        expect(el.querySelector('[data-field="stage"]')!.textContent).toContain('your picture, Our camp');
    });

    it('lists the pictures no story uses when the store is full, and deletes one', async () => {
        const imageBackend = new FullBackend();
        const { fixture, el, store, packs } = await render({ imageBackend });
        // A story this build cannot read: the list cannot count its pictures, and says so.
        packs.rows.set('6a1d0c9e-2b3f-4a5c-9d8e-7f6a5b4c3d21', { json: '{', hash: 'x', bytes: 1, savedAt: 1 });
        // One picture no story uses, then the store is full: every write after is over the limit.
        const filler = await store.put(pngBytes(8, 8, 9));
        if (!filler.ok) throw new Error(filler.reason);
        imageBackend.full = true;

        await pick(fixture, el, 'pictureAdd', pngFile(320, 180));
        expect(notice(el)).toBe(enText('story.playerStories.editor.pictures.store.quota'));
        const unused = el.querySelector('[data-testid="scene-pictures-unused"]')!;
        expect(unused.querySelectorAll('[data-unused]')).toHaveLength(1);
        expect(unused.querySelector('[data-unused]')!.getAttribute('data-unused')).toBe(filler.hash);
        expect(unused.querySelector('[data-testid="scene-pictures-unreadable"]')?.textContent).toContain('cannot be read by this version');

        el.querySelector<HTMLButtonElement>('[data-field="pictureDelete0"]')!.click();
        await until(fixture, () => notice(el) === enText('story.playerStories.editor.pictures.deleted'));
        expect(imageBackend.rows.size).toBe(0);
        expect(el.textContent).toContain(enText('story.playerStories.editor.pictures.unusedNone'));
    });

    it('takes Check\'s finding on a picture\'s words to that slot', async () => {
        const pack = scenePack(PACK_ID_A, 'Hello.', { images: [{ id: 'well', hash: THEIRS, alt: { text: 'A well', lang: 'en' }, width: 320, height: 180 }] });
        const { fixture, el, session } = await render({ pack });
        session.apply(p => ({ ...p, images: p.images.map(slot => ({ ...slot, alt: { text: '', lang: 'en' } })) }));
        (fixture.componentInstance as unknown as { switchTab(tab: string): void }).switchTab('check');
        await settle(fixture);
        const finding = el.querySelector<HTMLButtonElement>('[data-finding="contract.empty"]')!;
        expect(finding.textContent).toContain('Pictures, picture 1');
        finding.click();
        await settle(fixture);
        expect(document.activeElement?.getAttribute('data-field')).toBe('pictureAlt0');
    });
});
