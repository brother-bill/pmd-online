import { SyncService } from '../../../../core/services/sync/sync.service';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { AppearanceService } from '../../../../core/services/appearance/appearance.service';
import { WardrobeOwnershipService } from '../../../../core/services/wardrobe/wardrobe-ownership.service';
import {
    ACCESSORIES,
    ACCESSORY_PALETTE,
    canWearAccessory,
    selectAccessories,
} from '../../../config/accessories.config';
import { ACCESSORY_SLOTS } from '../../../lib/dungeon/dungeon-player/accessory-pose';
import type { AccessoryDefinition } from '../../../lib/dungeon/dungeon-player/accessory-pose';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';

export interface WardrobeData { rosterId: string; species: string; }

/** One run of same-coloured pixels in a preview row. */
interface PreviewRun { x: number; y: number; w: number; fill: string }
interface Preview { w: number; h: number; runs: PreviewRun[] }

interface WardrobeChoice {
    slot: string;
    /** '' = the slot's "none" row. */
    id: string;
    key: string;
    def?: AccessoryDefinition;
    preview?: Preview;
}

/** The piece's own pixels as horizontal runs, so a preview is a handful of rects rather than one per pixel. */
function previewOf(def: AccessoryDefinition): Preview {
    const palette = ACCESSORY_PALETTE as Record<string, string>;
    const runs: PreviewRun[] = [];
    def.pixels.forEach((row, y) => {
        let x = 0;
        while (x < row.length) {
            const pixel = row[x];
            let end = x + 1;
            while (end < row.length && row[end] === pixel) end++;
            if (pixel !== '.' && palette[pixel]) runs.push({ x, y, w: end - x, fill: palette[pixel] });
            x = end;
        }
    });
    return { w: def.pixels[0].length, h: def.pixels.length, runs };
}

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
                        @let locked = isLocked(choice);
                        <button type="button" class="pmd-button choice"
                            [class.locked]="locked"
                            [disabled]="busy() || !loaded()"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            [attr.aria-pressed]="locked ? null : selected(choice.slot, choice.id)"
                            [attr.aria-disabled]="locked ? true : null"
                            (focus)="list.pointTo(slot.index)"
                            (pointerenter)="list.pointTo(slot.index)"
                            (click)="choose(choice)">
                            @if (choice.preview; as preview) {
                            <svg class="swatch" aria-hidden="true" focusable="false"
                                [attr.viewBox]="'0 0 ' + preview.w + ' ' + preview.h"
                                [attr.width]="preview.w * 2" [attr.height]="preview.h * 2">
                                @for (run of preview.runs; track $index) {
                                <rect [attr.x]="run.x" [attr.y]="run.y" [attr.width]="run.w" height="1"
                                    [attr.fill]="locked ? 'currentColor' : run.fill" />
                                }
                            </svg>
                            }
                            <span class="label">{{ t(choice.slot) }}: {{ t(choice.key) }}</span>
                            @if (locked) {
                            <span class="earn">{{ lockedHint(choice) }}</span>
                            }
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
        .choice { width: 100%; min-height: 28px; text-align: left; margin-bottom: 4px;
            display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; }
        .choice[aria-pressed='true'] { border-color: var(--pmd-gold); }
        .choice[aria-pressed='true'] .label::before { content: '✓ '; }
        .swatch { flex: none; image-rendering: pixelated; shape-rendering: crispEdges; }
        .choice.locked { opacity: 0.75; }
        .choice.locked .swatch { opacity: 0.45; }
        .earn { flex-basis: 100%; font-size: calc(11px * var(--ui-font-scale, 1)); line-height: 1.2; }
        .actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
    `],
})
export class WardrobeDialogComponent {
    protected readonly data = inject<WardrobeData>(DIALOG_DATA);
    protected readonly dialogRef = inject(DialogRef);
    private readonly appearance = inject(AppearanceService);
    private readonly ownership = inject(WardrobeOwnershipService);
    private readonly sync = inject(SyncService);
    private readonly trans = inject(TranslationService);
    protected readonly ids = signal<string[]>([]);
    protected readonly busy = signal(true);
    protected readonly loaded = signal(false);
    protected readonly notice = signal('');
    /** Earned pieces this player owns (doc 45 §16.7); anything else earned lists as a locked silhouette. */
    private readonly owned = signal<ReadonlySet<string>>(new Set());
    protected readonly choices: WardrobeChoice[] = ACCESSORY_SLOTS.flatMap(slot => [
        { slot, id: '', key: `none_${slot}` },
        ...ACCESSORIES.filter(def => def.slot === slot).map(def => ({
            slot, id: def.id, key: def.id, def, preview: previewOf(def),
        })),
    ]);

    constructor() { void this.load(); }

    protected t(key: string): string { return this.trans.instant(`story.wardrobe.${key}`) as string; }

    private async load(): Promise<void> {
        try {
            const [ids, owned] = await Promise.all([
                this.appearance.get(this.data.rosterId),
                this.ownership.load(),
            ]);
            this.owned.set(owned);
            this.ids.set(ids);
            this.loaded.set(true);
        } catch { this.notice.set(this.t('error')); }
        finally { this.busy.set(false); }
    }

    protected selected(slot: string, id: string): boolean {
        return (selectAccessories(this.ids()).find(def => def.slot === slot)?.id ?? '') === id;
    }

    protected isLocked(choice: WardrobeChoice): boolean {
        return !!choice.def && !canWearAccessory(choice.def, this.owned());
    }

    protected lockedHint(choice: WardrobeChoice): string {
        const how = this.t(`earn.${choice.def?.earnedBy ?? ''}`);
        return this.trans.instant('story.wardrobe.locked', { how }) as string;
    }

    protected choose(choice: WardrobeChoice): void {
        if (this.busy() || !this.loaded()) return;
        if (this.isLocked(choice)) {
            // Focusable and announced, never equipped: say what earns it.
            this.notice.set(this.lockedHint(choice));
            return;
        }
        const { slot, id } = choice;
        this.notice.set('');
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
