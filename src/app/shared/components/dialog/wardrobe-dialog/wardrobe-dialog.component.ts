import { SyncService } from '../../../../core/services/sync/sync.service';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { AppearanceService } from '../../../../core/services/appearance/appearance.service';
import { ACCESSORIES, selectAccessories } from '../../../config/accessories.config';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';

export interface WardrobeData { rosterId: string; species: string; }

@Component({
    selector: 'app-wardrobe-dialog',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, PmdCursorListDirective, PmdCursorRowDirective, PmdCursorRailComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('title')" scroll="none">
            <h2 class="title" pmdDialogHeader>{{ t('title') }} — {{ data.species }}</h2>
            <div class="pane">
                <p class="hint">{{ t('hint') }}</p>
                <ul class="choices" [appPmdCursorList]="choices" pageSize="auto"
                    #list="appPmdCursorList" [ariaLabel]="t('title')">
                    @for (slot of list.window(); track slot.item.key) { @let choice = slot.item;
                    <li [appPmdCursorRow]="slot">
                        <button type="button" class="pmd-button choice"
                            [disabled]="busy() || !loaded()"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            [attr.aria-pressed]="selected(choice.slot, choice.id)"
                            (focus)="list.pointTo(slot.index)"
                            (pointerenter)="list.pointTo(slot.index)"
                            (click)="choose(choice.slot, choice.id)">
                            {{ t(choice.slot) }}: {{ t(choice.key) }}
                        </button>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="list" />
            </div>
            <div class="actions" pmdDialogFooter>
                <p role="status" aria-live="polite">{{ notice() }}</p>
                <button type="button" class="pmd-button" [disabled]="busy() || !loaded()" (click)="save()">{{ t('save') }}</button>
                <button type="button" class="pmd-button" (click)="dialogRef.close()">{{ t('cancel') }}</button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [`
        app-pmd-dialog-frame { width: 320px; }
        app-pmd-dialog-frame h2.title { line-height: 1.2; }
        .pane { display: flex; flex-direction: column; height: 180px; max-height: calc(48dvh * var(--ui-dialog-zoom-inv, 0.3333)); }
        .choices { list-style: none; margin: 0; padding: 0; flex: 1; min-height: 0; }
        .hint { margin: 0 0 6px; }
        .actions p { margin: 0; }
        .actions p:empty { display: none; }
        .title { margin: 0; font-size: calc(16px * var(--ui-font-scale, 1)); }
        p, button { font-size: calc(13px * var(--ui-font-scale, 1)); line-height: 1.2; }
        .choice { width: 100%; min-height: 28px; text-align: left; margin-bottom: 4px; }
        .choice[aria-pressed='true'] { border-color: var(--pmd-gold); }
        .choice[aria-pressed='true']::before { content: '✓ '; }
        .actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
    `],
})
export class WardrobeDialogComponent {
    protected readonly data = inject<WardrobeData>(DIALOG_DATA);
    protected readonly dialogRef = inject(DialogRef);
    private readonly appearance = inject(AppearanceService);
    private readonly sync = inject(SyncService);
    private readonly trans = inject(TranslationService);
    protected readonly ids = signal<string[]>([]);
    protected readonly busy = signal(true);
    protected readonly loaded = signal(false);
    protected readonly notice = signal('');
    protected readonly choices = ['hat', 'neck'].flatMap(slot => [
        { slot, id: '', key: `none_${slot}` },
        ...ACCESSORIES.filter(def => def.slot === slot).map(def => ({ slot, id: def.id, key: def.id })),
    ]);

    constructor() { void this.load(); }

    protected t(key: string): string { return this.trans.instant(`story.wardrobe.${key}`) as string; }

    private async load(): Promise<void> {
        try {
            this.ids.set(await this.appearance.get(this.data.rosterId));
            this.loaded.set(true);
        } catch { this.notice.set(this.t('error')); }
        finally { this.busy.set(false); }
    }

    protected selected(slot: string, id: string): boolean {
        return (selectAccessories(this.ids()).find(def => def.slot === slot)?.id ?? '') === id;
    }

    protected choose(slot: string, id: string): void {
        if (this.busy() || !this.loaded()) return;
        const other = selectAccessories(this.ids()).filter(def => def.slot !== slot).map(def => def.id);
        this.ids.set(id ? [...other, id] : other);
    }

    protected async save(): Promise<void> {
        if (this.busy() || !this.loaded()) return;
        this.busy.set(true);
        this.notice.set('');
        try {
            await this.appearance.set(this.data.rosterId, this.ids());
            this.sync.markDirty();
            this.dialogRef.close(true);
        } catch { this.notice.set(this.t('error')); }
        finally { this.busy.set(false); }
    }
}
