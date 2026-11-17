import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { MapPreviewService } from '../../../services/map-preview.service';
import type { MapPreviewRefusal } from '../../../services/map-preview.service';
import {
    MAP_PREVIEW_ENTRIES,
    MAP_PREVIEW_GROUPS,
    MAP_PREVIEW_GROUP_LABELS,
    filterMapPreviewEntries,
} from '../../../../../shared/config/maps/map-preview-registry';
import type { MapPreviewEntry, MapPreviewGroup } from '../../../../../shared/config/maps/map-preview-registry';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

const REFUSALS: Readonly<Record<MapPreviewRefusal, string>> = {
    gate: 'The map browser needs ?dev (or ?debug) and an admin account.',
    'no-target': 'This map cannot be previewed safely (see its note).',
    'no-scene': 'No scene is up yet.',
    origin: 'Start a preview from the square, a district, your plot or your house — not mid-run or mid-scene.',
    busy: 'A preview is still loading.',
};

/** One group of rows, as the list draws it. */
interface MapBrowserSection {
    group: MapPreviewGroup;
    label: string;
    rows: readonly MapPreviewEntry[];
}

/**
 * Dev tools → Maps → Map browser (owner, 2026-10-22): every non-dungeon
 * map in the game (`MAP_PREVIEW_ENTRIES`), searchable and grouped, each row
 * a button that teleports into a no-save PREVIEW (`MapPreviewService`).
 * Rows that cannot be previewed safely stay listed, disabled, with why.
 *
 * Developer-only (the developer-settings gate), so English inline rather
 * than i18n keys. Keyboard and pad come from `DialogService`: arrows / the
 * d-pad walk the buttons, Enter / A picks, Escape / B closes.
 */
@Component({
    selector: 'app-map-browser-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame label="Map browser" scroll="body">
            <h2 class="title" pmdDialogHeader>Map browser</h2>
            <div class="head" pmdDialogHeader>
                <p class="hint">
                    Preview a map: nothing is saved, no story plays, no fight starts.
                    {{ preview.active() ? 'Return puts you back where you started.' : '' }}
                </p>
                <div class="filters">
                    <label class="search">
                        <span>Search</span>
                        <input
                            type="search"
                            class="search-input"
                            data-testid="map-browser-search"
                            [value]="text()"
                            (input)="text.set($any($event.target).value)" />
                    </label>
                    <div class="groups" role="group" aria-label="Map kinds">
                        @for (option of groupOptions; track option.group) {
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="group-tab"
                                [attr.aria-pressed]="group() === option.group"
                                (click)="group.set(option.group)">
                                {{ option.label }} ({{ option.count }})
                            </button>
                        }
                    </div>
                </div>
                @if (status(); as s) {
                    <p class="status" role="status">{{ s }}</p>
                }
                @if (preview.active()) {
                    <button type="button" libGameBtn variant="secondary" class="return" data-testid="map-browser-return" (click)="returnBack()">
                        Return to where you were
                    </button>
                }
            </div>

            @for (section of sections(); track section.group) {
                <section class="section" [attr.aria-label]="section.label">
                    <h3 class="section-title">{{ section.label }} ({{ section.rows.length }})</h3>
                    <ul class="rows">
                        @for (row of section.rows; track row.id) {
                            <li class="row">
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="pick"
                                    [attr.data-map-id]="row.id"
                                    [attr.aria-describedby]="'map-note-' + row.id"
                                    [disabled]="!row.target"
                                    (click)="pick(row)">
                                    {{ row.name }}
                                </button>
                                <span class="note" [id]="'map-note-' + row.id">
                                    {{ row.reached }}{{ row.note ? ' · ' + row.note : '' }}
                                </span>
                            </li>
                        }
                    </ul>
                </section>
            } @empty {
                <p class="hint" role="status">No map matches.</p>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Never wider than the room the frame is capped to (real px, so
               x the pane zoom's inverse, as the frame's own cap is): the
               dialog container is sized to this host and centred, so a host
               wider than its frame pushed the whole dialog off the left edge
               (2026-11-07 nightly, after the overlay gutter). */
            :host { display: block; width: min(860px, calc(var(--pmd-dialog-room-w, 96dvw) * var(--ui-dialog-zoom-inv, 0.3333))); }
            .head { display: flex; flex-direction: column; gap: 6px; }
            .hint, .status, .note { font-size: 13px; line-height: 1.3; margin: 0; }
            .status { color: var(--pmd-warn); }
            .filters { display: flex; flex-direction: column; gap: 6px; }
            .search { display: flex; gap: 8px; align-items: center; font-size: 14px; line-height: 1.3; }
            .search-input { flex: 1; font: inherit; padding: 6px 8px; }
            .groups { display: flex; flex-wrap: wrap; gap: 4px; }
            .group-tab { font-size: 12px; line-height: 1.2; }
            .group-tab[aria-pressed='true'] { color: var(--pmd-gold); }
            .section-title { font-size: 15px; line-height: 1.3; margin: 10px 0 4px; color: var(--pmd-gold); }
            .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
            .row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
            .pick { font-size: 13px; line-height: 1.2; text-align: left; }
            .note { opacity: 0.8; }
        `,
    ],
})
export class MapBrowserDialogComponent {
    protected readonly preview = inject(MapPreviewService);
    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);

    protected readonly text = signal('');
    protected readonly group = signal<MapPreviewGroup | 'all'>('all');
    protected readonly status = signal<string | null>(null);

    protected readonly groupOptions = (['all', ...MAP_PREVIEW_GROUPS] as const).map(group => ({
        group,
        label: group === 'all' ? 'All' : MAP_PREVIEW_GROUP_LABELS[group],
        count: filterMapPreviewEntries(MAP_PREVIEW_ENTRIES, group, '').length,
    }));

    readonly sections = computed<MapBrowserSection[]>(() => {
        const rows = filterMapPreviewEntries(MAP_PREVIEW_ENTRIES, this.group(), this.text());
        return MAP_PREVIEW_GROUPS.map(group => ({
            group,
            label: MAP_PREVIEW_GROUP_LABELS[group],
            rows: rows.filter(row => row.group === group),
        })).filter(section => section.rows.length > 0);
    });

    async pick(row: MapPreviewEntry): Promise<void> {
        if (!this.preview.canStartHere()) {
            this.status.set(REFUSALS.origin);
            return;
        }
        // Closed first: the dialog owns the pad and the keys, and the
        // preview is a place to walk around in.
        this.dialogRef.close();
        await this.preview.preview(row);
    }

    async returnBack(): Promise<void> {
        this.dialogRef.close();
        await this.preview.returnFromPreview();
    }
}
