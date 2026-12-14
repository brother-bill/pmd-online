import { ChangeDetectionStrategy, Component, inject, viewChild } from '@angular/core';
import type { Provider } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { SCENE_EDITOR_DIALOG } from '../../../../../core/dialogs/scene-editor.dialog';
import { provideDialog } from '../../../../../core/services/dialog/dialog-key';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { SceneEditorComponent } from './scene-editor.component';

/**
 * The dialog `SCENE_EDITOR_DIALOG` opens (doc 90 §3, §4): a shell that
 * loads the scene editor (`SceneEditorComponent`) on demand.
 *
 * `provideSceneEditorDialog()` is called in `app.config.ts`, whose static
 * imports are the boot closure (`scripts/boot-js.mjs`, audit PMD-04). The
 * editor, its model and the catalogs its pickers read are not wanted on the
 * title screen, so the editor is an `@defer` block here and its own chunk:
 * this file names it only in that block (and as a type), which is what lets
 * the compiler split it out. Until the chunk arrives the frame says it is
 * opening, and a chunk that fails to load says so, closable as ever.
 */
@Component({
    selector: 'app-scene-editor-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, SceneEditorComponent],
    template: `
        @defer (on immediate) {
            <app-scene-editor #editor />
        } @placeholder {
            <app-pmd-dialog-frame [label]="t('story.playerStories.editor.title')" [title]="t('story.playerStories.editor.title')" scroll="none">
                <p class="note" role="status">{{ t('story.playerStories.editor.loading') }}</p>
            </app-pmd-dialog-frame>
        } @error {
            <app-pmd-dialog-frame [label]="t('story.playerStories.editor.title')" [title]="t('story.playerStories.editor.title')" scroll="none">
                <p class="note" role="alert">{{ t('story.playerStories.editor.loadFailed') }}</p>
            </app-pmd-dialog-frame>
        }
    `,
    styles: [
        `
            :host {
                display: contents;
            }

            .note {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.5;
            }
        `,
    ],
})
export class SceneEditorDialogComponent {
    static readonly dialogKey = SCENE_EDITOR_DIALOG;

    private readonly trans = inject(TranslationService);
    private readonly editor = viewChild<SceneEditorComponent>('editor');

    /** The dialog's close check: the editor's, once it is loaded; nothing to lose before. */
    mayClose(): boolean {
        return this.editor()?.mayClose() ?? true;
    }

    protected t(key: string): string {
        const value: unknown = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}

/**
 * `SCENE_EDITOR_DIALOG` is this component (the scene ledger opens it by
 * key). Its close asks first when the draft cannot be saved (`mayClose`).
 * Provided once, in `app.config.ts`.
 */
export function provideSceneEditorDialog(): Provider {
    return provideDialog(SceneEditorDialogComponent, {
        closePredicate: (_result, _config, instance) => !(instance instanceof SceneEditorDialogComponent) || instance.mayClose(),
    });
}
