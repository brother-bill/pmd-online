import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibCopyDirective, LibGameButtonDirective } from '@singularity/ngx-ui';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import type { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import type { SharedSeed } from '../../../lib/share-seed';

/**
 * Share seed (the Discord thread on sharing seeds, owner 2026-12-12): the
 * run's seed as one line a player pastes into a chat or a forum post, with
 * the dungeon, the seed, the expedition code that starts a run on it (doc 16
 * "mission share") and the game and generator versions it was played on.
 *
 * What a shared seed fixes is `floor-contents.ts`'s rule, and the body says
 * it in words: the floors, the wild Pokémon and which kind of loot lies
 * where; never the items themselves or the shiny coats.
 *
 * The line sits in a read-only text box (selected whole on focus, so a
 * player whose clipboard is out of reach can still copy it by hand) and
 * Copy is ngx-ui's `libCopy`, which announces its outcome itself.
 */
@Component({
    selector: 'app-share-seed-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibCopyDirective, LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('dungeon.hud.shareSeed.title')">
            <h2 class="title" pmdDialogHeader>{{ t('dungeon.hud.shareSeed.title') }}</h2>
            <p class="body">{{ t('dungeon.hud.shareSeed.body') }}</p>
            <label class="label" for="pmd-share-seed-line">{{ t('dungeon.hud.shareSeed.label') }}</label>
            <textarea
                id="pmd-share-seed-line"
                class="line pmd-text-field"
                data-testid="share-seed-line"
                readonly
                rows="3"
                spellcheck="false"
                [value]="line"
                (focus)="selectAll($event)"
            ></textarea>
            <!-- Not a live region: libCopy has already announced it. -->
            <p class="status pmd-small-print">{{ copier.message() }}</p>
            <div class="actions" pmdDialogFooter>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    data-testid="share-seed-copy"
                    cdkFocusInitial
                    [libCopy]="line"
                    [libCopyMessage]="t('dungeon.hud.shareSeed.copied')"
                    [libCopyFailedMessage]="t('dungeon.hud.shareSeed.copy_failed')"
                    #copier="libCopy"
                >
                    {{ t('dungeon.hud.shareSeed.copy') }}
                </button>
                <button type="button" libGameBtn variant="secondary" data-testid="share-seed-close" (click)="close()">
                    {{ t('dungeon.hud.shareSeed.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
            }

            .title {
                margin: 0;
            }

            .body {
                margin: 0 0 calc(10px * var(--ui-chrome, 1));
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .label {
                display: block;
                margin: 0 0 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
                color: var(--pmd-gold-bright);
            }

            .line {
                width: 100%;
                resize: none;
                font-family: ui-monospace, "Courier New", monospace;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .status {
                margin: 6px 0 8px;
            }

            .status:empty {
                display: none;
            }

        `,
    ],
})
export class ShareSeedDialogComponent {
    protected readonly t = injectText();
    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<SharedSeed>(DIALOG_DATA);

    /**
     * The line Copy puts on the clipboard, in the player's language. An
     * offline seed says so (doc 87 §9.2.3): it plays with no server, and it
     * is never ranked.
     */
    protected readonly line = this.t(this.data.offline ? 'dungeon.hud.shareSeed.line_offline' : 'dungeon.hud.shareSeed.line', {
        dungeon: this.data.dungeon,
        seed: this.data.seed,
        code: this.data.code,
        version: this.data.version,
        generator: this.data.generator,
    });

    protected selectAll(event: Event): void {
        (event.target as HTMLTextAreaElement).select();
    }

    protected close(): void {
        this.dialogRef.close();
    }
}

/** Open Share seed for `seed` (`sharedSeedFor`). */
export function openShareSeed(dialogService: DialogService, seed: SharedSeed): void {
    dialogService.open<ShareSeedDialogComponent, SharedSeed>(ShareSeedDialogComponent, { data: seed });
}
