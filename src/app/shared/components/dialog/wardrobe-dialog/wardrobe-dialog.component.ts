import { SyncService } from '../../../../core/services/sync/sync.service';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import type { AccessoryFit } from '@singularity/pmd-contracts';
import { AppearanceService } from '../../../../core/services/appearance/appearance.service';
import type { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { WardrobeOwnershipService } from '../../../../core/services/wardrobe/wardrobe-ownership.service';
import {
    ACCESSORIES,
    canWearAccessory,
    selectAccessories,
    type AccessoryLook,
} from '../../../config/accessories.config';
import { craftRecipeForEarnedBy } from '../../../config/craft-recipes.config';
import { accessoryPreview } from '../../../lib/wardrobe/accessory-preview';
import type { AccessoryPreview } from '../../../lib/wardrobe/accessory-preview';
import { ACCESSORY_SLOTS } from '../../../lib/sprites/accessory-pose';
import type { AccessoryDefinition } from '../../../lib/sprites/accessory-pose';
import { fitAfterChoice, fitWithin, wornFitSlots } from '../../../lib/wardrobe/accessory-nudge';
import { portraitOf } from '../../../lib/portraits/species-portrait';
import { spriteVariantFor } from '../../../lib/sprites/sprite-variant';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent, type PmdTab } from '../pmd-tab-strip/pmd-tab-strip.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { WardrobeAdjustComponent } from './wardrobe-adjust.component';
import { WardrobePictures, type WardrobeFigure } from './wardrobe-pictures';
import { WardrobePreviewComponent } from './wardrobe-preview.component';

/**
 * `species` is the opener's `nameOf(member)`, so it may be a nickname: the
 * title shows it, and the preview reads the species and coat off the roster
 * entry by `rosterId` instead.
 */
export interface WardrobeData {
    rosterId: string;
    species: string;
    /** The tab it opens on; Pieces when absent. */
    tab?: WardrobeTab;
}

export type WardrobeTab = 'pieces' | 'adjust';

/**
 * Open the wardrobe for an opener that goes on editing the same look: the
 * own player card's Edit look (its Adjust button). It closes with the look
 * as it was saved, or nothing when it was canceled, so the opener needs no
 * second read. It does not close while a save is being written: an opener
 * told "canceled" would go on from the old look, and save it over the one
 * still landing. (The Register at Chansey's edits no look, and opens the
 * dialog plainly.)
 */
export function openWardrobe(dialogs: DialogService, data: WardrobeData): DialogRef<AccessoryLook, WardrobeDialogComponent> {
    return dialogs.open<WardrobeDialogComponent, WardrobeData, AccessoryLook>(WardrobeDialogComponent, {
        data,
        closePredicate: (_result, _config, instance) => !(instance instanceof WardrobeDialogComponent) || instance.mayClose(),
    });
}

interface WardrobeChoice {
    slot: string;
    /** '' = the slot's "none" row. */
    id: string;
    key: string;
    def?: AccessoryDefinition;
    preview?: AccessoryPreview;
}

@Component({
    selector: 'app-wardrobe-dialog',
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [WardrobePictures],
    imports: [
        LibGameButtonDirective, PmdDialogFrameComponent, PmdCursorListDirective, PmdCursorRowDirective, PmdCursorRailComponent,
        PmdTabStripComponent, WardrobeAdjustComponent, WardrobePreviewComponent,
    ],
    template: `
        <!-- The pieces list windows its rows and nothing scrolls; the Adjust
             tab fits a desktop and scrolls in the body on a short pane. -->
        <app-pmd-dialog-frame [label]="t('title')" [scroll]="tab() === 'pieces' ? 'none' : 'body'">
            <h2 class="title fallback-face" pmdDialogHeader>{{ t('title') }} — {{ data.species }}</h2>
            <app-pmd-tab-strip #strip="pmdTabStrip" pmdDialogHeader
                [tabs]="tabs" [selected]="tab()" (selectedChange)="tab.set($event)" [ariaLabel]="t('title')" />
            <div class="tab-panel" role="tabpanel" [id]="strip.panelId(tab())" [attr.aria-labelledby]="strip.tabId(tab())">
            @if (tab() === 'pieces') {
            <div class="pane">
                <app-wardrobe-preview />
                <p class="hint">{{ t('hint') }}</p>
                <ul class="choices" [appPmdCursorList]="choices" pageSize="auto"
                    #list="appPmdCursorList" [ariaLabel]="t('title')">
                    @for (slot of list.window(); track slot.item.key) { @let choice = slot.item;
                    <li [appPmdCursorRow]="slot">
                        @let locked = isLocked(choice);
                        <button type="button" libGameBtn variant="secondary" class="choice"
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
            } @else {
            <app-wardrobe-adjust [slots]="wornSlots()" [fit]="fit()" [disabled]="busy() || !loaded()"
                (fitChange)="fit.set($event)" />
            }
            </div>
            <div class="actions" pmdDialogFooter>
                <p role="status" aria-live="polite" data-pmd-foot-line>{{ notice() }}</p>
                <button type="button" libGameBtn variant="secondary" [disabled]="busy() || !loaded()" (click)="save()">{{ t('save') }}</button>
                <button type="button" libGameBtn variant="secondary" (click)="dialogRef.close()">{{ t('cancel') }}</button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [`
        /* One width for both tabs, so a switch never moves the frame's sides. */
        app-pmd-dialog-frame { width: 480px; }
        .pane { display: flex; flex-direction: column; gap: 6px; height: 224px; max-height: calc(56dvh * var(--ui-dialog-zoom-inv, 0.3333)); }
        .choices { list-style: none; margin: 0; padding: 0; flex: 1; min-height: 0; }
        .hint { margin: 0; }
        .actions p { margin: 0; }
        .actions p:empty { display: none; }
        .title { margin: 0; font-size: calc(16px * var(--ui-font-scale, 1)); }
        p, button { font-size: calc(13px * var(--ui-font-scale, 1)); line-height: 1.2; }
        .choice { width: 100%; min-height: max(28px, var(--ui-target-min, 24px)); text-align: left; margin-bottom: 4px;
            display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; }
        .choice[aria-pressed='true'] { border-color: var(--pmd-gold); }
        .choice[aria-pressed='true'] .label::before { content: '✓ '; }
        .swatch { flex: none; image-rendering: pixelated; shape-rendering: crispEdges; }
        .choice.locked { opacity: 0.75; }
        .choice.locked .swatch { opacity: 0.45; }
        .earn { flex-basis: 100%; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.2; }
        .actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
        /* The strip is two rows here, over a list that keeps its rows. */
        @media (max-width: 500px) {
            .pane { height: 400px; max-height: calc(70dvh * var(--ui-dialog-zoom-inv, 0.3333)); }
        }
        /* A phone on its side: most of the screen, or the strip leaves the list one row. */
        @media (max-height: 500px) {
            .pane { max-height: calc(80dvh * var(--ui-dialog-zoom-inv, 0.3333)); }
        }
    `],
})
export class WardrobeDialogComponent {
    protected readonly data = inject<WardrobeData>(DIALOG_DATA);
    protected readonly dialogRef = inject<DialogRef<AccessoryLook>>(DialogRef);
    private readonly appearance = inject(AppearanceService);
    private readonly ownership = inject(WardrobeOwnershipService);
    private readonly sync = inject(SyncService);
    private readonly saves = inject(SaveService);
    private readonly trans = inject(TranslationService);
    private readonly pictures = inject(WardrobePictures);
    protected readonly ids = signal<string[]>([]);
    /** The DRAFT nudges (parent #7316): saved with the ids on Save, dropped on Cancel. */
    protected readonly fit = signal<AccessoryFit>({});
    /** Whom the preview draws, off the roster entry; null until read, or when it is not found. */
    protected readonly figure = signal<WardrobeFigure | null>(null);
    protected readonly tab = signal<WardrobeTab>(this.data.tab ?? 'pieces');
    protected readonly tabs: readonly PmdTab<WardrobeTab>[] = [
        { key: 'pieces', label: this.t('tab.pieces') },
        { key: 'adjust', label: this.t('tab.adjust') },
    ];
    /** The slots the Adjust tab lists: worn ones only. */
    protected readonly wornSlots = computed(() => wornFitSlots(this.ids()));
    protected readonly busy = signal(true);
    /** A save is being written (`mayClose`). */
    private saving = false;
    protected readonly loaded = signal(false);
    protected readonly notice = signal('');
    /** Earned pieces this player owns (doc 45 §16.7); anything else earned lists as a locked silhouette. */
    private readonly owned = signal<ReadonlySet<string>>(new Set());
    protected readonly choices: WardrobeChoice[] = ACCESSORY_SLOTS.flatMap(slot => [
        { slot, id: '', key: `none_${slot}` },
        ...ACCESSORIES.filter(def => def.slot === slot).map(def => ({
            slot, id: def.id, key: def.id, def, preview: accessoryPreview(def),
        })),
    ]);

    constructor() {
        this.pictures.follow(this.figure, this.ids, this.fit);
        void this.load();
        void this.loadFigure();
    }

    /** Not while a save is being written (`openWardrobe`); it closes itself once that lands. */
    mayClose(): boolean { return !this.saving; }

    protected t(key: string): string { return this.trans.instant(`story.wardrobe.${key}`) as string; }

    private async load(): Promise<void> {
        try {
            const [look, owned] = await Promise.all([
                this.appearance.getLook(this.data.rosterId),
                this.ownership.load({ askCard: true }),
            ]);
            this.owned.set(owned);
            this.ids.set(look.ids);
            this.fit.set(look.fit);
            this.loaded.set(true);
        } catch { this.notice.set(this.t('error')); }
        finally { this.busy.set(false); }
    }

    /** The species and coat the preview draws, from the roster entry (never the title's name). */
    private async loadFigure(): Promise<void> {
        try {
            const entry = (await this.saves.getRoster()).find(member => member.id === this.data.rosterId);
            if (!entry) return;
            this.figure.set({ species: entry.species, variant: spriteVariantFor(entry), portrait: portraitOf(entry) });
        } catch {
            // No figure: no pictures, the wardrobe still works.
        }
    }

    protected selected(slot: string, id: string): boolean {
        return (selectAccessories(this.ids()).find(def => def.slot === slot)?.id ?? '') === id;
    }

    protected isLocked(choice: WardrobeChoice): boolean {
        return !!choice.def && !canWearAccessory(choice.def, this.owned());
    }

    protected lockedHint(choice: WardrobeChoice): string {
        // A crafted piece (doc 53 §10) names the station that makes it; every
        // other earned piece has a line of its own under `earn`.
        const recipe = craftRecipeForEarnedBy(choice.def?.earnedBy);
        const how = recipe
            ? this.trans.instant(recipe.learn === 'story' ? 'story.wardrobe.earn.craft-story' : 'story.wardrobe.earn.craft', {
                station: this.trans.instant(`story.crafting.station.${recipe.station}`) as string,
            }) as string
            : this.t(`earn.${choice.def?.earnedBy ?? ''}`);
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
        // A swap keeps the slot's nudge; its "none" row clears it.
        this.fit.set(fitAfterChoice(this.fit(), slot, id));
    }

    protected async save(): Promise<void> {
        if (this.busy() || !this.loaded()) return;
        this.busy.set(true);
        this.saving = true;
        this.notice.set('');
        try {
            const fit = fitWithin(this.fit(), (slot, facing) => this.pictures.reach(slot, facing));
            const look = await this.appearance.setLook(this.data.rosterId, this.ids(), fit);
            this.sync.markDirty();
            this.saving = false;
            this.dialogRef.close(look);
        } catch { this.notice.set(this.t('error')); }
        finally {
            this.saving = false;
            this.busy.set(false);
        }
    }
}
