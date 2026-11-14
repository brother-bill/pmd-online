import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DebugToolsService } from '../../../../core/services/debug-tools/debug-tools.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { openSpriteViewer } from '../../../../core/services/sprite-viewer/open-sprite-viewer';

/**
 * What a list of developer tools needs to show the sprite viewer: its id,
 * its name and hint as i18n keys, and the one component that opens it. The
 * Dev tools hub lists this rather than knowing the viewer's insides.
 */
export const SPRITE_VIEWER_TOOL = {
    id: 'sprite-viewer',
    labelKey: 'spriteViewer.settingsLabel',
    hintKey: 'spriteViewer.settingsHint',
} as const;

/**
 * THE way into the sprite viewer: the Dev tools hub mounts this. It renders
 * nothing unless `DebugToolsService.canUseDevTools()` (the developer gate)
 * is open, and opening goes through `openSpriteViewer`, which asks the same
 * gate.
 *
 * `opened` fires once the viewer is up, so the host can step aside (the hub
 * closes). `hint` shows the one-line description under the button.
 *
 * Not imported by the dialog, and the dialog is not imported here: the
 * viewer stays a lazy chunk.
 */
@Component({
    selector: 'app-sprite-viewer-entry',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    template: `
        @if (tools.canUseDevTools()) {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="entry"
                data-testid="open-sprite-viewer"
                [attr.aria-describedby]="hint() ? 'sprite-viewer-entry-hint' : null"
                (click)="open()">
                {{ t('spriteViewer.openFromMenu') }}
            </button>
            @if (hint()) {
                <p class="hint" id="sprite-viewer-entry-hint">{{ t(tool.hintKey) }}</p>
            }
        }
    `,
    styles: [
        `
            :host { display: contents; }
            /* The host list's entry: full width, its font, wrapped, never
               clipped, so it sizes like the Dev tools hub's other buttons. */
            .entry { font: inherit; text-align: left; width: 100%; min-height: 24px; height: auto; white-space: normal; }
            .hint { margin: 4px 0 0; font-size: 0.8125rem; line-height: 1.35; opacity: 0.85; }
        `,
    ],
})
export class SpriteViewerEntryComponent {
    protected readonly tools = inject(DebugToolsService);
    private readonly dialogs = inject(DialogService);
    private readonly translations = inject(TranslationService);
    protected readonly tool = SPRITE_VIEWER_TOOL;

    /** Show the description under the button. */
    readonly hint = input(true);
    /** The viewer opened: the host may close or hide itself. */
    readonly opened = output<void>();

    protected t(key: string): string {
        return this.translations.instant(key) as string;
    }

    protected async open(): Promise<void> {
        if (await openSpriteViewer(this.dialogs, this.tools)) this.opened.emit();
    }
}
