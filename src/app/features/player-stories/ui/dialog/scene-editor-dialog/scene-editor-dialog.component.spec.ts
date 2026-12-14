import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DeferBlockBehavior, DeferBlockState } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { of } from 'rxjs';
import { EN_PACK, enText } from '../../../../../../testing/en-pack';
import { SCENE_EDITOR_DIALOG } from '../../../../../core/dialogs/scene-editor.dialog';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { MusicService } from '../../../../../core/services/music/music.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { MemoryRowBackend } from '../../../services/player-stories-db';
import { PLAYER_STORY_PACK_BACKEND } from '../../../services/player-story.store';
import { ScenePackPlayerService } from '../../../services/scene-pack-player.service';
import { SceneEditorDialogComponent, provideSceneEditorDialog } from './scene-editor-dialog.component';

/**
 * The scene editor's dialog shell (doc 90 §3, PS-8): the key's component,
 * which loads the editor in an `@defer` block so the editor is not in the
 * boot closure, says it is opening until then, and hands the dialog's close
 * check to the editor once it is there.
 */

const transStub = {
    instant: (key: string) => {
        try {
            return enText(key);
        } catch {
            return key;
        }
    },
    getCurrentLang: () => 'en',
};

async function render() {
    await TestBed.configureTestingModule({
        imports: [SceneEditorDialogComponent],
        // The blocks are stepped by hand, so the placeholder can be seen.
        deferBlockBehavior: DeferBlockBehavior.Manual,
        providers: [
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: DIALOG_DATA, useValue: null },
            { provide: TranslationService, useValue: transStub },
            { provide: TranslateService, useValue: { translations: { en: EN_PACK }, getTranslation: () => of(EN_PACK), instant: (key: string) => key } },
            { provide: PLAYER_STORY_PACK_BACKEND, useValue: new MemoryRowBackend() },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined, captureMessage: vi.fn() } },
            {
                provide: DialogService,
                useValue: { claimInput: vi.fn(() => () => undefined), drivesInput: () => true, hasOpenDialogs: () => true, confirm: vi.fn(async () => false) },
            },
            { provide: MusicService, useValue: { current: () => null, play: vi.fn(), stop: vi.fn() } },
            { provide: ScenePackPlayerService, useValue: { preview: vi.fn(), play: vi.fn() } },
            { provide: PortraitLoaderService, useValue: {} },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SceneEditorDialogComponent);
    fixture.detectChanges();
    return fixture;
}

describe('SceneEditorDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('is the key\'s component, registered with its close check', () => {
        expect(SceneEditorDialogComponent.dialogKey).toBe(SCENE_EDITOR_DIALOG);
        const provider = provideSceneEditorDialog() as { useValue: { key: unknown; defaults?: { closePredicate?: unknown } } };
        expect(provider.useValue.key).toBe(SCENE_EDITOR_DIALOG);
        expect(typeof provider.useValue.defaults?.closePredicate).toBe('function');
    });

    it('says it is opening until the editor loads, and closes freely before then', async () => {
        const fixture = await render();
        const [block] = await fixture.getDeferBlocks();
        await block!.render(DeferBlockState.Placeholder);
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('[role="status"]')?.textContent).toContain(enText('story.playerStories.editor.loading'));
        expect(fixture.componentInstance.mayClose()).toBe(true);
    });

    it('says so when the editor cannot be loaded', async () => {
        const fixture = await render();
        const [block] = await fixture.getDeferBlocks();
        await block!.render(DeferBlockState.Error);
        expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent).toContain(
            enText('story.playerStories.editor.loadFailed'),
        );
    });

    it('hands the close check to the loaded editor', async () => {
        const fixture = await render();
        const [block] = await fixture.getDeferBlocks();
        await block!.render(DeferBlockState.Complete);
        await fixture.whenStable();
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('app-scene-editor')).not.toBeNull();
        expect(fixture.componentInstance.mayClose()).toBe(true);
    });
});
