import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { warePicture } from '../../../../../shared/config/pack-assets';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { CRAFTED_BEFORE, LOST_RECIPES, OLD_FURNITURE, type Due, type Paid } from '../../../lib/furniture-conversion';
import { pieceLabel } from '../../../view-3d/rooms/pack-room-decor';

interface Row {
    readonly id: string;
    readonly old: string;
    /** What it became; null for a piece that was paid back. */
    readonly now: string | null;
    readonly picture: string | null;
}

/** What became of the player's old furniture, and what came back for it. Told once. */
@Component({
    selector: 'app-furniture-conversion-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('title')">
            <h2 class="title" pmdDialogHeader>{{ t('title') }}</h2>
            @if (rows.length) { <p class="body">{{ t('body') }}</p> }
            @if (recipes) { <p class="body" data-testid="conversion-recipes">{{ t('recipes', { count: recipes.toLocaleString(locale) }) }}</p> }
            @if (table) { <p class="body" data-testid="conversion-table">{{ t('table') }}</p> }
            @for (line of paid; track line) {
                <p class="body paid" data-testid="conversion-paid">{{ line }}</p>
            }
            <ul class="rows">
                @for (row of rows; track row.id) {
                    <li data-testid="conversion-row">
                        @if (row.picture) { <img [src]="row.picture" alt="" loading="lazy" width="32" height="32" /> } @else { <span class="none"></span> }
                        <span>{{ row.now ? t('became', { old: row.old, now: row.now }) : t('refunded', { old: row.old }) }}</span>
                    </li>
                }
            </ul>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn cdkFocusInitial data-testid="conversion-ok" (click)="ref.close()">{{ t('ok') }}</button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host { display: block; width: min(520px, calc(var(--pmd-dialog-room-w, 96dvw) * var(--ui-dialog-zoom-inv, 0.3333))); }
            /* On a phone this is read once, in full, and the game's letters fill half their size: 20 real px. */
            .body { margin: 0 0 4px; font-size: max(calc(var(--ui-text-floor, 0px) * 1.67), calc(13px * var(--ui-font-scale, 1))); line-height: 1.4; }
            .paid { color: var(--pmd-gold); }
            .rows { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 210px), 1fr)); gap: 2px 12px; font-size: max(calc(var(--ui-text-floor, 0px) * 1.67), calc(13px * var(--ui-font-scale, 1))); line-height: 1.3; }
            .rows li { display: flex; align-items: center; gap: 8px; }
            .rows img, .none { flex: none; width: 32px; height: 32px; object-fit: contain; }
            .actions { display: flex; justify-content: flex-end; }
        `,
    ],
})
export class FurnitureConversionDialogComponent {
    protected readonly ref = inject<DialogRef<void>>(DialogRef);
    private readonly due = inject<readonly Due[]>(DIALOG_DATA);
    private readonly translations = inject(TranslationService);

    protected readonly locale = documentLocale();
    /** The recipes that were paid back. */
    protected readonly recipes = this.due.reduce((all, { from }) => all + (from[LOST_RECIPES] ?? 0), 0);
    /** A Crafting Table came for having crafted before. */
    protected readonly table = this.due.some(({ from }) => from[CRAFTED_BEFORE]);
    protected readonly rows: readonly Row[] = this.due.flatMap(({ id: receipt, from }) =>
        Object.entries(from).filter(([id]) => id !== LOST_RECIPES && id !== CRAFTED_BEFORE).map(([id, n]) => {
            const ware = OLD_FURNITURE.get(id)?.ware ?? null;
            const name = ware?.split('/')[1];
            const times = n > 1 ? ` ×${n}` : '';
            return {
                id: `${receipt}/${id}`,
                old: itemNameText(id, (key, params) => this.translations.instant(key, params) as string) + times,
                now: name ? pieceLabel(name.replace(/^[a-z]+-/, '').replace(/-[a-z]$/, '').replace(/-/g, ' ')) + times : null,
                picture: ware && warePicture(ware),
            };
        }));
    protected readonly paid = (['money', 'yard', 'fishing'] as const)
        .map((kind: keyof Paid) => ({ kind, amount: this.due.reduce((all, each) => all + each[kind], 0) }))
        .filter(({ amount }) => amount > 0)
        .map(({ kind, amount }) => this.t(`paid.${kind}`, { amount: amount.toLocaleString(this.locale) }));

    protected t(key: 'title' | 'body' | 'became' | 'refunded' | 'recipes' | 'table' | 'ok' | `paid.${keyof Paid}`, params?: Record<string, string>): string {
        return this.translations.instant(`packRooms.converted.${key}`, params) as string;
    }
}
