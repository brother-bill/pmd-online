import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { LibGameButtonDirective, LibGameCheckboxDirective, LibGameChoiceDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../../core/services/dialog/dialog.service';

import {
    furniture3dCoverage,
    furniture3dCoverageCounts,
    missingModel,
    type Furniture3dCoverageRow,
    type Furniture3dDraw,
    type Furniture3dPicture,
} from '../../../home/lib/furniture-3d-coverage';
import { DebugToolsService } from '../../services/debug-tools.service';
import { openModelViewer } from '../../services/open-model-viewer';

/**
 * Dev tools → Home and garden → Furniture in 3D: every furniture row and
 * how the 3D views draw it, in a room and in a yard, for the operator
 * making `models/<furnitureId>.glb` files. The list is
 * `furniture3dCoverage()`, the views' own answer, so it cannot disagree
 * with what the room and the camp stand.
 *
 * Collapsed until asked: 351 rows inline would put every later section of
 * the hub a few hundred pad presses away. Each row is a button, so the
 * keyboard and the pad walk the list (the hub scrolls to the focused one)
 * and a press opens that row's slots under it: each file it would read, and
 * a bed's stages one by one.
 */

/** The picture kinds' words. */
const PICTURE_KEY: Readonly<Record<Furniture3dPicture, string>> = {
    box: 'devTools.furniture3d.kind.box',
    turnaround: 'devTools.furniture3d.kind.turnaround',
    card: 'devTools.furniture3d.kind.card',
    'floor-decal': 'devTools.furniture3d.kind.floorDecal',
    'wall-decal': 'devTools.furniture3d.kind.wallDecal',
};

const BED_KEY = {
    flower: 'devTools.furniture3d.bed.flower',
    crop: 'devTools.furniture3d.bed.crop',
} as const;

const PLACE_KEY = {
    room: 'devTools.furniture3d.place.room',
    roomViaYard: 'devTools.furniture3d.place.roomViaYard',
    yard: 'devTools.furniture3d.place.yard',
} as const;

@Component({
    selector: 'app-debug-furniture-3d-panel',
    standalone: true,
    imports: [LibGameButtonDirective, LibGameCheckboxDirective, LibGameChoiceDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="f3d-panel" role="group" [attr.aria-label]="t('devTools.furniture3d.group')">
            <p class="count" data-testid="dev-f3d-count" aria-live="polite">{{ countLine() }}</p>
            <button
                type="button"
                libGameBtn
                variant="secondary"
                data-testid="dev-f3d-toggle"
                [attr.aria-expanded]="open()"
                [attr.aria-controls]="open() ? 'dev-f3d-list' : null"
                (click)="open.set(!open())">
                {{ open() ? t('devTools.furniture3d.hide') : t('devTools.furniture3d.show') }}
            </button>
            @if (open()) {
                <label libGameChoice class="toggle-row">
                    <input
                        type="checkbox"
                        libGameCheckbox
                        data-testid="dev-f3d-missing"
                        [checked]="missingOnly()"
                        (change)="onMissingOnly($event)" />
                    <span>{{ t('devTools.furniture3d.missingOnly') }}</span>
                </label>
                <ul id="dev-f3d-list" class="rows" data-testid="dev-f3d-list" [attr.aria-label]="t('devTools.furniture3d.list')">
                    @for (row of shown(); track row.id) {
                        <li>
                            <button
                                type="button"
                                libGameBtn
                                variant="secondary"
                                [attr.data-row]="row.id"
                                [attr.aria-expanded]="selected() === row.id"
                                (click)="select(row.id)">
                                {{ line(row) }}
                            </button>
                            @if (selected() === row.id) {
                                <ul class="detail" [attr.aria-label]="name(row)">
                                    <li>{{ row.id }}</li>
                                    @for (detail of details(row); track $index) {
                                        <li>{{ detail }}</li>
                                    }
                                </ul>
                                <!-- Each slot this row stands as, on the model viewer's stage. -->
                                @for (modelId of modelIds(row); track modelId) {
                                    <button
                                        type="button"
                                        libGameBtn
                                        variant="secondary"
                                        class="view-model"
                                        [attr.data-view-model]="modelId"
                                        (click)="viewModel(modelId)">
                                        {{ t('devTools.furniture3d.viewModel', { id: modelId }) }}
                                    </button>
                                }
                            }
                        </li>
                    }
                </ul>
            }
        </div>
    `,
    styles: [
        `
            .f3d-panel {
                display: flex;
                flex-direction: column;
                gap: 4px;
                --lib-game-btn-padding: 3px 6px;
                --lib-game-btn-min-height: 24px;
            }

            .count {
                margin: 0;
                color: #ffd76a;
            }

            .rows {
                margin: 0;
                padding: 0;
                list-style: none;
                display: flex;
                flex-direction: column;
                gap: 2px;
            }

            .rows button {
                font: inherit;
                width: 100%;
                height: auto;
                text-align: left;
                white-space: normal;
            }

            .view-model {
                margin: 0 0 4px 1em;
                width: auto;
            }

            .detail {
                margin: 2px 0 4px 1em;
                padding: 0;
                list-style: none;
                color: #b8c0d0;
                line-height: 1.35;
                word-break: break-word;
            }
        `,
    ],
})
export class DebugFurniture3dPanelComponent {
    private readonly translations = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly tools = inject(DebugToolsService);

    /** Pure and fixed for the build: the registries do not change while the game runs. */
    protected readonly rows = furniture3dCoverage();
    private readonly counts = furniture3dCoverageCounts(this.rows);

    protected readonly open = signal(false);
    protected readonly missingOnly = signal(false);
    protected readonly selected = signal<string | null>(null);

    protected readonly shown = computed(() => (this.missingOnly() ? this.rows.filter(missingModel) : this.rows));

    protected readonly countLine = computed(() =>
        this.t('devTools.furniture3d.count', {
            shown: this.shown().length,
            rows: this.counts.rows,
            missing: this.counts.missing,
            awaiting: this.counts.awaitingFile,
            modeled: this.counts.modeled,
            flat: this.counts.flat,
            emissive: this.counts.emissive,
        }),
    );

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    protected onMissingOnly(event: Event): void {
        this.missingOnly.set((event.target as HTMLInputElement).checked);
    }

    protected select(id: string): void {
        this.selected.set(this.selected() === id ? null : id);
    }

    /** The model slots a row stands as, each once: a room or yard slot, or a bed's stages. */
    protected modelIds(row: Furniture3dCoverageRow): string[] {
        const ids = [row.room, row.yard].flatMap(draw => {
            if (draw.kind === 'model' || draw.kind === 'model-pending') return [draw.modelId];
            if (draw.kind === 'garden') return draw.stages.map(stage => stage.modelId);
            return [];
        });
        return [...new Set(ids)];
    }

    /** That slot in the model viewer; the hub steps aside for it. */
    protected async viewModel(id: string): Promise<void> {
        if (await openModelViewer(this.dialogs, this.tools, { id })) this.tools.closeHub();
    }

    /** The row's player-facing name, or its English label when the pack has none. */
    protected name(row: Furniture3dCoverageRow): string {
        const name = this.t(row.nameKey);
        return name && name !== row.nameKey ? name : row.label;
    }

    protected line(row: Furniture3dCoverageRow): string {
        return this.t(row.emissive ? 'devTools.furniture3d.rowGlows' : 'devTools.furniture3d.row', {
            name: this.name(row),
            room: this.draw(row.room),
            yard: this.draw(row.yard),
        });
    }

    /** One place's draw, short. */
    private draw(draw: Furniture3dDraw): string {
        switch (draw.kind) {
            case 'not-placed':
                return this.t('devTools.furniture3d.draw.notPlaced');
            case 'model':
                return this.t(draw.tiered ? 'devTools.furniture3d.draw.modelTiered' : 'devTools.furniture3d.draw.model');
            case 'model-pending':
                return this.t('devTools.furniture3d.draw.pending', { picture: this.picture(draw.meanwhile) });
            case 'garden':
                return this.t('devTools.furniture3d.draw.garden', {
                    bed: this.t(BED_KEY[draw.bed]),
                    shipped: draw.shipped,
                    total: draw.total,
                });
            default:
                return draw.slotless
                    ? this.t('devTools.furniture3d.draw.noSlot', { picture: this.picture(draw.kind) })
                    : this.picture(draw.kind);
        }
    }

    /** The open row's lines: each place's slot and file, a bed's stages one by one. */
    protected details(row: Furniture3dCoverageRow): string[] {
        return [...this.placeDetails(row.room, 'room'), ...this.placeDetails(row.yard, 'yard')];
    }

    private placeDetails(draw: Furniture3dDraw, where: 'room' | 'yard'): string[] {
        const place = this.t(where === 'room' && 'slot' in draw && draw.slot === 'yard' ? PLACE_KEY.roomViaYard : PLACE_KEY[where]);
        switch (draw.kind) {
            case 'model':
            case 'model-pending': {
                const status = draw.kind === 'model-pending'
                    ? 'devTools.furniture3d.status.placeholder'
                    : draw.tiered ? 'devTools.furniture3d.status.shippedTiered' : 'devTools.furniture3d.status.shipped';
                return [
                    this.t('devTools.furniture3d.detail.slot', { place, id: draw.modelId, status: this.t(status) }),
                    this.t('devTools.furniture3d.detail.meanwhile', { picture: this.picture(draw.meanwhile) }),
                ];
            }
            case 'garden':
                return [
                    ...draw.stages.map(stage => this.t('devTools.furniture3d.detail.stage', {
                        place,
                        stage: stage.stage,
                        id: stage.modelId,
                        status: this.t(stage.shipped ? 'devTools.furniture3d.status.shipped' : 'devTools.furniture3d.status.placeholder'),
                    })),
                    this.t('devTools.furniture3d.detail.meanwhile', { picture: this.picture(draw.meanwhile) }),
                ];
            default:
                return [this.t('devTools.furniture3d.detail.draw', { place, draw: this.draw(draw) })];
        }
    }

    private picture(kind: Furniture3dPicture): string {
        return this.t(PICTURE_KEY[kind]);
    }
}
