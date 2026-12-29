import { DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { SHOP_DIALOG } from '../../../../../core/dialogs/shop.dialog';
import { WARES_MENU_DIALOG, type WaresMenuChoice } from '../../../../../core/dialogs/wares-menu.dialog';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { View2dOnlyService } from '../../../../home/services/view-2d-only.service';
import { WaresQuickDialogComponent } from './wares-quick-dialog.component';

const CHOICES = ['quick', 'workshop', 'browse'] as const;
type Choice = (typeof CHOICES)[number];
/** What each choice says it has, under its name. */
const HINTS = { quick: 'quickHint', workshop: 'workshopHint', browse: 'browseHint' } as const satisfies Record<Choice, string>;

/**
 * Sudowoodo's menu (owner 2026-12-28: players do not want to load the whole
 * shop for one purchase, and many cannot find the Workshop). Only Browse, the
 * last choice, loads the shop, and it is not offered where 3D cannot be drawn. The other two open over the menu and come back to
 * it, so a player can buy a chair and then a hammer.
 */
@Component({
    selector: 'app-wares-menu-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, PmdDialogScrollDirective],
    template: `
        <app-pmd-dialog-frame [title]="title" [size]="phone() ? 'screen' : 'auto'" [scroll]="phone() ? 'child' : 'body'" [class.covered]="covered()">
            <div class="choices" [appPmdDialogScroll]="phone()">
                @for (choice of choices; track choice) {
                    <button type="button" libGameBtn variant="card" [attr.data-choice]="choice" (click)="choose(choice)">
                        <span class="name">{{ t(choice) }}</span>
                        <span class="hint">{{ t(hints[choice]) }}</span>
                    </button>
                }
                <button type="button" libGameBtn variant="secondary" data-choice="leave" (click)="ref.close()">{{ t('leave') }}</button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host { display: block; }
            app-pmd-dialog-frame:not(.size-full) { width: 340px; }
            .size-full .choices { height: 100%; box-sizing: border-box; overflow-y: auto; }
            /* Not read through the window over it, which lets a little through; still there to have the focus back. */
            .covered { opacity: 0; }
            .choices { display: flex; flex-direction: column; gap: var(--ui-space-3); }
            button { font-size: max(var(--ui-text-floor, 0px), 13px); line-height: 1.3; --lib-game-btn-min-height: var(--ui-target-min); }
            [data-choice]:not([data-choice='leave']) { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; text-align: start; white-space: normal; --lib-game-btn-padding: 6px 12px; }
            .name { color: var(--pmd-gold); }
            .hint { font-size: max(var(--ui-text-floor, 0px), 11px); line-height: 1.35; }
        `,
    ],
})
export class WaresMenuDialogComponent {
    static readonly dialogKey = WARES_MENU_DIALOG;

    protected readonly ref = inject<DialogRef<WaresMenuChoice>>(DialogRef);
    private readonly dialogs = inject(DialogService);
    private readonly translations = inject(TranslationService);
    protected readonly phone = inject(PmdPointerMediaService).phone;
    protected readonly choices = inject(View2dOnlyService).camp() ? CHOICES.filter(choice => choice !== 'browse') : CHOICES;
    protected readonly hints = HINTS;
    protected readonly title = this.translations.instant('packRooms.wares.title') as string;

    /** The list or the Workshop is open over it. */
    protected readonly covered = signal(false);

    protected choose(choice: Choice): void {
        if (choice === 'browse') {
            this.ref.close('walk-in');
            return;
        }
        const over = choice === 'quick'
            ? this.dialogs.open(WaresQuickDialogComponent)
            : this.dialogs.openDialog(SHOP_DIALOG, { data: { kind: 'wares', only: ['workshop'] } });
        this.covered.set(true);
        over.closed.subscribe(() => this.covered.set(false));
    }

    protected t(key: Choice | (typeof HINTS)[Choice] | 'leave'): string {
        return this.translations.instant(`packRooms.wares.menu.${key}`) as string;
    }
}
