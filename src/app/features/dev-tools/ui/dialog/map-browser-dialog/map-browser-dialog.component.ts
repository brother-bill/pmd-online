import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective, LibGameScrollStripComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { MapPreviewService } from '../../../services/map-preview.service';
import type { MapPreviewRefusal } from '../../../services/map-preview.service';
import {
    MAP_PREVIEW_ENTRIES,
    MAP_PREVIEW_GROUPS,
    MAP_PREVIEW_GROUP_LABEL_KEYS,
    filterMapPreviewEntries,
} from '../../../../../shared/config/maps/map-preview-registry';
import type { MapPreviewEntry, MapPreviewGroup } from '../../../../../shared/config/maps/map-preview-registry';

/** Each refusal's line, as a key. */
const REFUSAL_KEYS: Readonly<Record<MapPreviewRefusal, string>> = {
    gate: 'devTools.mapBrowser.refusal.gate',
    'no-target': 'devTools.mapBrowser.refusal.no-target',
    'no-scene': 'devTools.mapBrowser.refusal.no-scene',
    origin: 'devTools.mapBrowser.refusal.origin',
    busy: 'devTools.mapBrowser.refusal.busy',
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
 * It opens scrolled to, and focused on, the map on screen, or the one last
 * previewed this page (owner playtest 2026-11-21: "its annoying opening up
 * the map browser and finding my spot in the list repeatedly"). The banner's
 * Previous and Next step from there without the browser at all.
 *
 * Return to where you were is in the FOOTER, with the status line. It was
 * the last thing in the header, which the frame caps at 30dvh and clips
 * (`pmd-dialog-frame`, "Who gets the height"), so under the title, the hint,
 * the search box and a wrapped row of eight kinds it was cut in half (owner
 * playtest 2026-11-21). The kinds are one line that scrolls sideways
 * (`lib-game-scroll-strip`), so the header is the same three lines at every
 * width.
 *
 * Keyboard and pad come from `DialogService`: arrows / the d-pad walk the
 * buttons, Enter / A picks, Escape / B closes.
 */
@Component({
    selector: 'app-map-browser-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibGameScrollStripComponent, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('devTools.mapBrowser.title')" scroll="body">
            <h2 class="title" pmdDialogHeader>{{ t('devTools.mapBrowser.title') }}</h2>
            <div class="head" pmdDialogHeader>
                <label class="search">
                    <span>{{ t('devTools.mapBrowser.search') }}</span>
                    <input
                        type="search"
                        class="search-input"
                        data-testid="map-browser-search"
                        [value]="text()"
                        (input)="text.set($any($event.target).value)" />
                </label>
                <lib-game-scroll-strip class="groups" [prevLabel]="t('scroll_strip.back')" [nextLabel]="t('scroll_strip.on')">
                    <div class="group-row" role="group" [attr.aria-label]="t('devTools.mapBrowser.kinds')">
                        @for (option of groupOptions; track option.group) {
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="group-tab"
                                [attr.data-testid]="'map-browser-group-' + option.group"
                                [attr.aria-pressed]="group() === option.group"
                                (click)="group.set(option.group)">
                                {{ t('devTools.mapBrowser.groupCount', { label: option.label, count: option.count }) }}
                            </button>
                        }
                    </div>
                </lib-game-scroll-strip>
            </div>

            <p class="hint">
                {{ t('devTools.mapBrowser.hint') }}
                {{ preview.active() ? t('devTools.mapBrowser.hintReturn') : '' }}
                {{ t('devTools.mapBrowser.stepHint') }}
            </p>
            @for (section of sections(); track section.group) {
                <section class="section" [attr.aria-label]="section.label">
                    <h3 class="section-title">{{ section.label }} ({{ section.rows.length }})</h3>
                    <ul class="rows">
                        @for (row of section.rows; track row.id) {
                            <li class="row" [class.current]="row.id === currentId()">
                                <button
                                    type="button"
                                    libGameBtn variant="secondary" class="pick"
                                    [attr.data-map-id]="row.id"
                                    [attr.aria-describedby]="'map-note-' + row.id"
                                    [attr.aria-current]="row.id === preview.entry()?.id ? 'location' : null"
                                    [attr.cdkFocusInitial]="row.id === focusId() ? '' : null"
                                    [disabled]="!row.target"
                                    (click)="pick(row)">
                                    {{ row.name }}
                                </button>
                                <span class="note" [id]="'map-note-' + row.id">
                                    @if (row.id === preview.entry()?.id) {<span class="here">{{ t('devTools.mapBrowser.current') }} </span>}
                                    {{ row.reached }}{{ row.note ? ' · ' + row.note : '' }}
                                </span>
                            </li>
                        }
                    </ul>
                </section>
            } @empty {
                <p class="hint" role="status">{{ t('devTools.mapBrowser.empty') }}</p>
            }

            <div class="foot" pmdDialogFooter>
                <p class="status" role="status">{{ status() }}</p>
                @if (preview.active()) {
                    <button type="button" libGameBtn variant="secondary" class="return" data-testid="map-browser-return" (click)="returnBack()">
                        {{ t('devTools.mapBrowser.return') }}
                    </button>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Never wider than the room the frame is capped to (real px, so
               x the pane zoom's inverse, as the frame's own cap is): the
               dialog container is sized to this host and centered, so a host
               wider than its frame pushed the whole dialog off the left edge
               (2026-11-07 nightly, after the overlay gutter). */
            :host { display: block; width: min(860px, calc(var(--pmd-dialog-room-w, 96dvw) * var(--ui-dialog-zoom-inv, 0.3333))); }
            .head { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
            .hint, .status, .note { font-size: 13px; line-height: 1.3; margin: 0; }
            .hint { margin-bottom: 4px; }
            .status { color: var(--pmd-warn); flex: 1 1 12em; min-width: 0; }
            .status:empty { display: none; }
            .search { display: flex; gap: 8px; align-items: center; font-size: 14px; line-height: 1.3; }
            .search-input { flex: 1; min-width: 0; font: inherit; padding: 6px 8px; }
            .groups { display: flex; min-width: 0; --lib-game-scroll-strip-gap: 4px; --lib-game-scroll-strip-padding: 2px; }
            .group-row { display: flex; gap: 4px; }
            .group-tab { font-size: 12px; line-height: 1.2; white-space: nowrap; }
            .section-title { font-size: 15px; line-height: 1.3; margin: 10px 0 4px; color: var(--pmd-gold); }
            .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
            .row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
            .row.current { border-inline-start: 3px solid var(--pmd-gold); padding-inline-start: 6px; }
            .here { color: var(--pmd-gold); }
            .pick { font-size: 13px; line-height: 1.2; text-align: left; }
            .note { opacity: 0.8; }
            /* The footer: what was refused, and the way back. Its own row,
               which sizes to its content, so the button is never clipped. */
            .foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px 10px; }
            .return { font-size: 13px; line-height: 1.2; white-space: normal; }
        `,
    ],
})
export class MapBrowserDialogComponent {
    protected readonly preview = inject(MapPreviewService);
    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly translations = inject(TranslationService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    protected readonly text = signal('');
    protected readonly group = signal<MapPreviewGroup | 'all'>('all');
    protected readonly status = signal<string | null>(null);

    /** The map on screen, else the one last previewed: the row marked and opened on. */
    protected readonly currentId = computed(() => this.preview.entry()?.id ?? this.preview.lastEntryId());
    /**
     * The row focus starts on (`cdkFocusInitial`): the current one when it
     * can be pressed, so a closed row never takes the CDK's initial focus.
     */
    protected readonly focusId = computed(() => {
        const id = this.currentId();
        return id !== null && MAP_PREVIEW_ENTRIES.some(entry => entry.id === id && entry.target) ? id : null;
    });

    protected readonly groupOptions = (['all', ...MAP_PREVIEW_GROUPS] as const).map(group => ({
        group,
        label: this.t(group === 'all' ? 'devTools.mapBrowser.all' : MAP_PREVIEW_GROUP_LABEL_KEYS[group]),
        count: filterMapPreviewEntries(MAP_PREVIEW_ENTRIES, group, '').length,
    }));

    readonly sections = computed<MapBrowserSection[]>(() => {
        const rows = filterMapPreviewEntries(MAP_PREVIEW_ENTRIES, this.group(), this.text());
        return MAP_PREVIEW_GROUPS.map(group => ({
            group,
            label: this.t(MAP_PREVIEW_GROUP_LABEL_KEYS[group]),
            rows: rows.filter(row => row.group === group),
        })).filter(section => section.rows.length > 0);
    });

    constructor() {
        // Opened on the current map: in the middle of the list, with focus
        // on it. The CDK's own initial focus is pointed at the same button
        // (cdkFocusInitial), so whichever runs last lands in the same place.
        afterNextRender(() => this.revealCurrent(), { injector: inject(Injector) });
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    async pick(row: MapPreviewEntry): Promise<void> {
        if (!this.preview.canStartHere()) {
            this.status.set(this.t(REFUSAL_KEYS.origin));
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

    private revealCurrent(): void {
        const id = this.focusId();
        if (id === null) return;
        const button = this.host.nativeElement.querySelector<HTMLButtonElement>(`[data-map-id="${id}"]`);
        if (!button) return;
        button.scrollIntoView?.({ block: 'center' });
        button.focus({ preventScroll: true });
    }
}
