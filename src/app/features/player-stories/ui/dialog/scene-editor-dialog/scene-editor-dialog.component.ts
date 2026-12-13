import { ChangeDetectionStrategy, Component } from '@angular/core';
import type { Provider } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { SCENE_EDITOR_DIALOG } from '../../../../../core/dialogs/scene-editor.dialog';
import { provideDialog } from '../../../../../core/services/dialog/dialog-key';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';

/**
 * The scene editor (doc 90 §4): the player's own scene packs, written,
 * previewed and checked.
 *
 * PS-1 puts only its seam up: the key (`SCENE_EDITOR_DIALOG`), this
 * component as what the key opens, and `provideSceneEditorDialog()` in
 * `app.config.ts`. Nothing opens it yet; the outline, entry, preview and
 * Check tabs, and the ledger's "Your stories" tab that opens it, are PS-8.
 * Until then it opens as its frame and says the editor is not built, so a
 * stray open is a dialog that closes (X, B, Escape) rather than a throw.
 */
@Component({
    selector: 'app-scene-editor-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, TranslatePipe],
    template: `
        <app-pmd-dialog-frame [label]="'story.playerStories.editor.title' | translate"
            [title]="'story.playerStories.editor.title' | translate">
            <p class="body">{{ 'story.playerStories.editor.notBuilt' | translate }}</p>
        </app-pmd-dialog-frame>
    `,
    styles: [`
        app-pmd-dialog-frame { width: 420px; }
        .body { font-size: calc(13px * var(--ui-font-scale, 1)); line-height: 1.4; margin: 0; }
    `],
})
export class SceneEditorDialogComponent {
    static readonly dialogKey = SCENE_EDITOR_DIALOG;
}

/** `SCENE_EDITOR_DIALOG` is this component (the scene ledger opens it by key). Provided once, in `app.config.ts`. */
export function provideSceneEditorDialog(): Provider {
    return provideDialog(SceneEditorDialogComponent);
}
