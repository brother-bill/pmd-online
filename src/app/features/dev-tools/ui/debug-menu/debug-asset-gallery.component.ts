import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    signal,
} from '@angular/core';
import { AssetService } from '../../../../core/services/asset.service';
import {
    AssetGalleryService,
    GALLERY_FPS_RANGE,
} from '../../../../core/services/gallery/asset-gallery.service';
import { PmdDialogFrameComponent } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorListDirective } from '../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import {
    GALLERY_KINDS,
    GALLERY_VERDICTS,
    GALLERY_VERDICT_LABELS,
    filterGalleryRows,
} from '../../../../shared/lib/gallery/asset-gallery';
import type {
    GalleryKind,
    GalleryRow,
    GalleryVerdict,
} from '../../../../shared/lib/gallery/asset-gallery';
import { AutoScrollOverflowDirective } from '../../../../shared/directives/auto-scroll-overflow.directive';
import { LibGameRangeDirective, copyText } from '@singularity/ngx-ui';

/** Tab captions. Debug-only copy stays English, like the rest of F3. */
const KIND_LABELS: Record<GalleryKind, string> = {
    particles: 'Particles',
    items: 'Items',
    objects: 'Objects',
    icons: 'Icons',
    beams: 'Beams',
    bg: 'BG',
    placeholders: 'Placeholders',
};

/**
 * F3 → Asset gallery (design doc 30 §4, ticket A4).
 *
 * The Asset MAP next door is a table of `<img>`: it can tell you a texture
 * exists and nothing about how it behaves. This is the other half — every
 * particle, item, object, icon, beam and bg overlay, played **in the hub
 * scene at game scale** against a target dummy, at a rate the owner picks,
 * so "is this good" is a question the art can actually answer.
 *
 * Three things about its shape:
 *
 * - It is a fixed panel in SCREEN space (see ui-scale.config.ts), not a CDK
 *   dialog, for one reason: the preview it drives is behind it. A modal pane
 *   would darken and cover the square the assets are playing in. So it is
 *   parked in the column beside the F3 menu and leaves the right two-thirds
 *   of the viewport — where the stage is placed — clear.
 * - The chrome is still `PmdDialogFrameComponent`, because a panel that
 *   hand-rolls its own border is the thing that component exists to stop,
 *   and the frame carries the inset focus ring for everything inside it.
 * - The lists are `appPmdCursorList` (doc 29): 665 particles do not get a
 *   scrollbar. `scroll="none"` on the frame is the other half of that.
 *
 * Verdicts (`good` / `wrong split` / `unused`) persist to localStorage like
 * the music moods, and ride the Asset-map export so an LLM pass can consume
 * the whole judgement in one file.
 *
 * The seventh tab, **Placeholders** (doc 31 §7, ticket W4), inverts all of
 * that: it lists the art that is NOT there — the furniture rows still drawing
 * a labelled primitive and the `objects/` keys the app names that the
 * manifest lacks — so the owner reads the ledger beside the verdict marks
 * instead of in a terminal. It needs no preview stage and nothing plays;
 * pressing a row selects it, which is what the verdict buttons act on.
 */
@Component({
    selector: 'app-debug-asset-gallery',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameRangeDirective, 
        PmdDialogFrameComponent,
        PmdCursorListDirective,
        PmdCursorRailComponent,
        PmdCursorRowDirective,
        AutoScrollOverflowDirective,
    ],
    template: `
        <app-pmd-dialog-frame
            class="gallery-frame"
            role="region"
            aria-label="Asset gallery"
            scroll="none"
            (keydown.escape)="close()">
            <div pmdDialogHeader>
                <div class="head-row">
                    <h2 class="title">ASSET GALLERY</h2>
                    <button type="button" class="chip close" (click)="close()">✕ Close</button>
                </div>
                <div class="tabs" role="tablist" aria-label="Asset kind">
                    @for (k of kinds; track k) {
                        <button
                            type="button"
                            role="tab"
                            class="chip"
                            [class.active]="kind() === k"
                            [attr.aria-selected]="kind() === k"
                            (click)="selectKind(k)">
                            {{ label(k) }} ({{ count(k) }})
                        </button>
                    }
                </div>
                <label class="filter">
                    <span class="sr-only">Filter assets by name</span>
                    <input
                        type="search"
                        placeholder="filter…"
                        [value]="gallery.query()"
                        (input)="setQuery($event)" />
                </label>
                <p class="hint" role="status">{{ status() }}</p>
            </div>

            <ul
                class="rows"
                [appPmdCursorList]="visible()"
                pageSize="auto"
                #list="appPmdCursorList"
                [ariaLabel]="listLabel()">
                @for (slot of list.window(); track slot.item.key) {
                    @let row = slot.item;
                    <li [appPmdCursorRow]="slot">
                        <button
                            type="button"
                            class="row"
                            [class.broken]="isBroken(row)"
                            [class.chosen]="row.key === gallery.selectedKey()"
                            [attr.aria-current]="slot.active ? 'true' : null"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            (focus)="list.pointTo(slot.index)"
                            (click)="play(row)">
                            <span class="key" appAutoScrollLine>{{ row.key }}</span>
                            <span class="geom">{{ row.geometry }}</span>
                            <!-- The ledger's shelf + recommended source
                                 (doc 31 §7). Only this tab has one, and it
                                 is the row's whole payload — there is no
                                 geometry to read off art that is not drawn. -->
                            @if (row.kind === 'placeholders') {
                                <span class="badge todo">{{ row.note }}</span>
                            }
                            @if (verdictOf(row); as v) {
                                <span class="badge verdict">{{ verdictLabel(v) }}</span>
                            }
                            @if (isBroken(row)) {
                                <span class="badge bad">404</span>
                            }
                        </button>
                    </li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="list" />

            <div pmdDialogFooter class="foot">
                <p class="detail">{{ detail() }}</p>
                <div class="controls">
                    <label class="knob">
                        fps {{ gallery.fps() }}
                        <input
                            type="range"
                            libGameRange
                            [min]="fpsRange.min"
                            [max]="fpsRange.max"
                            step="1"
                            [value]="gallery.fps()"
                            aria-label="Frames per second"
                            (input)="setFps($event)" />
                    </label>
                    <label class="knob">
                        <input
                            type="checkbox"
                            [checked]="gallery.loop()"
                            (change)="gallery.loop.set(!gallery.loop())" />
                        loop
                    </label>
                    <button
                        type="button"
                        class="chip"
                        [class.active]="gallery.atLeader()"
                        [attr.aria-pressed]="gallery.atLeader()"
                        (click)="toggleAtLeader()">
                        Play at leader
                    </button>
                    <button type="button" class="chip" [disabled]="!gallery.selectedKey()" (click)="replay()">
                        Replay
                    </button>
                </div>
                <div class="controls verdicts">
                    <span class="knob">verdict:</span>
                    @for (v of verdicts; track v) {
                        <button
                            type="button"
                            class="chip"
                            [class.active]="currentVerdict() === v"
                            [attr.aria-pressed]="currentVerdict() === v"
                            [disabled]="!gallery.selectedKey()"
                            (click)="setVerdict(v)">
                            {{ verdictLabel(v) }}
                        </button>
                    }
                    <button
                        type="button"
                        class="chip"
                        [disabled]="!currentVerdict()"
                        (click)="setVerdict(null)">
                        clear
                    </button>
                    <button type="button" class="chip export" (click)="exportJson()">
                        Export JSON
                    </button>
                </div>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* SCREEN space (ui-scale.config.ts): real px, --ui-font-scale is
               1 here, and every line box states its own line-height because
               'normal' is re-resolved per used size in a zoomed pane. */
            :host {
                position: fixed;
                top: 12px;
                left: var(--dev-hub-right, 264px);
                width: 440px;
                bottom: 12px;
                z-index: 10001;
                pointer-events: auto;
            }

            .gallery-frame {
                width: 100%;
                height: 100%;
                font-family: monospace;
                font-size: 12px;
                line-height: 1.4;
                /* The frame caps itself at 92dvh and its chrome regions at
                   30dvh each, each multiplied by --ui-dialog-zoom-inv. That
                   factor exists to undo a CDK pane's own zoom, which multiplies
                   dvh — and this panel is a SCREEN-space sibling of the
                   overlay wrapper, with no zoom on it at all. Inheriting the
                   document's 1/magnification (0.33 at the desktop default)
                   made the frame 31dvh tall and clipped its header to 10dvh:
                   measured, the filter box's hint line and half the verdict
                   row were simply gone. 1 is what "no pane zoom" means. */
                --ui-dialog-zoom-inv: 1;
            }

            .head-row {
                display: flex;
                align-items: center;
                gap: 6px;
            }

            .title {
                flex: 1;
                margin: 0;
                font-family: monospace;
                font-size: 13px;
                line-height: 1.4;
                color: #ffd76a;
            }

            .tabs,
            .controls {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px;
                margin-top: 4px;
            }

            .chip {
                background: #1c2438;
                border: 1px solid #3a4a6a;
                border-radius: 4px;
                color: inherit;
                font: inherit;
                line-height: 1.4;
                padding: 6px;
                cursor: pointer;
            }

            .chip:hover:not(:disabled) {
                background: #263352;
            }

            .chip:disabled {
                opacity: 0.45;
                cursor: default;
            }

            .chip.active {
                background: #2c3c62;
                border-color: #ffd76a;
            }

            .chip.export {
                color: #9fe8a8;
            }

            .filter {
                display: block;
                margin-top: 4px;
            }

            .filter input {
                width: 100%;
                box-sizing: border-box;
                background: #1c2438;
                border: 1px solid #3a4a6a;
                border-radius: 4px;
                color: inherit;
                font: inherit;
                line-height: 1.4;
                padding: 6px;
            }

            .hint {
                margin: 4px 0 0;
                line-height: 1.4;
                color: #8892a8;
            }

            /* Rows must be PIXEL-UNIFORM: pageSize="auto" measures one row's
               stride and speaks for all of them (doc 29 §3.6). Hence the
               stated height, the nowrap, and the ellipsis. */
            .rows {
                list-style: none;
                margin: 6px 0 0;
                padding: 0;
            }

            .rows li {
                margin-bottom: 2px;
            }

            .row {
                display: flex;
                align-items: center;
                gap: 6px;
                width: 100%;
                height: 26px;
                box-sizing: border-box;
                /* The inset focus ring is painted in the band just inside the
                   border edge — --lib-game-ring-clearance is the floor it needs. */
                padding: var(--lib-game-ring-clearance, 6px);
                background: rgba(255, 255, 255, 0.06);
                border: 1px solid rgba(255, 255, 255, 0.18);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                line-height: 1.4;
                text-align: left;
                cursor: pointer;
                overflow: hidden;
            }

            .row.chosen {
                background: rgba(128, 216, 255, 0.18);
                border-color: rgba(128, 216, 255, 0.6);
            }

            .row.broken {
                background: rgba(122, 58, 58, 0.35);
            }

            /* One line, panned rather than ellipsed (appAutoScrollLine
               owns the overflow). An asset key is a long slash-separated
               path whose TAIL is the identifying part, so an ellipsis here
               cut off exactly the half worth reading. */
            .key {
                flex: 1 1 auto;
                min-width: 0;
                white-space: nowrap;
                color: #8fb8ff;
            }

            .geom {
                flex: 0 0 auto;
                white-space: nowrap;
                color: #9aa4ba;
            }

            .badge {
                flex: 0 0 auto;
                border-radius: 3px;
                padding: 0 4px;
                white-space: nowrap;
            }

            .badge.verdict {
                background: #2c3c62;
                color: #ffd76a;
            }

            .badge.bad {
                background: #7a3a3a;
                color: #ffd8d8;
            }

            /* Amber, not red: a placeholder is scheduled work, not a fault
               (doc 22 §8). The word in the badge carries it either way —
               colour is never the only signal (WCAG 1.4.1). */
            .badge.todo {
                background: #4a3c1c;
                color: #ffd76a;
            }

            .foot {
                margin-top: 6px;
            }

            .detail {
                margin: 0;
                line-height: 1.4;
                color: #9aa4ba;
                word-break: break-word;
            }

            .knob {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                line-height: 1.4;
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                padding: 0;
                margin: -1px;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
                border: 0;
            }
        `,
    ],
})
export class DebugAssetGalleryComponent {
    protected readonly gallery = inject(AssetGalleryService);
    private readonly assets = inject(AssetService);

    protected readonly kinds = GALLERY_KINDS;
    protected readonly verdicts = GALLERY_VERDICTS;
    protected readonly fpsRange = GALLERY_FPS_RANGE;

    /**
     * The catalogue, snapshotted rather than recomputed per render. The two
     * loaders fill their manifests in a scene's `create` and expose plain
     * Maps — nothing to subscribe to — so this is refreshed when the panel
     * opens and when a tab is picked, which is every moment it can change.
     */
    private readonly catalogue = signal<Partial<Record<GalleryKind, GalleryRow[]>>>({});
    protected readonly kind = this.gallery.kind;
    private readonly exportStatus = signal<string | null>(null);

    protected readonly rows = computed(() => this.catalogue()[this.kind()] ?? []);
    protected readonly visible = computed(() =>
        filterGalleryRows(this.rows(), this.gallery.query()),
    );

    protected readonly listLabel = computed(() => {
        const noun = this.kind() === 'placeholders' ? 'rows awaiting art' : 'assets';
        return `${this.label(this.kind())} — ${this.visible().length} ${noun}`;
    });

    protected readonly status = computed(() => {
        const exported = this.exportStatus();
        if (exported) return exported;
        const total = this.rows().length;
        // The placeholders tab needs no stage and never will: it lists the
        // art that is NOT there (doc 31 §7), so it works over any scene —
        // and its empty state is the good one, not a failed manifest load.
        if (this.kind() === 'placeholders') {
            if (total === 0) return '✔ nothing renders a stand-in';
            return `${this.visible().length} / ${total} · no art yet — see doc 31 §7`;
        }
        if (!this.gallery.ready()) return '✖ no preview stage — walk into the hub square';
        if (total === 0) return 'manifest not loaded for this category';
        return `${this.visible().length} / ${total} · select a row to play it`;
    });

    /** Geometry + note of the selected row, so the footer says what is on screen. */
    protected readonly detail = computed(() => {
        const key = this.gallery.selectedKey();
        const row = this.rows().find(r => r.key === key);
        if (!row) return 'nothing selected';
        return [row.key, row.geometry, row.note].filter(Boolean).join(' · ');
    });

    protected readonly currentVerdict = computed(() => {
        const key = this.gallery.selectedKey();
        return key ? this.gallery.verdictOf(this.kind(), key) : null;
    });

    constructor() {
        effect(() => {
            if (!this.gallery.open()) return;
            // The tab is read as well as the open flag, so a kind switched
            // from outside the panel (`__pmdTestApi.gallery.play`) re-reads
            // manifests a later scene entry may have filled since it opened.
            this.kind();
            // …and so is the stage, which is the signal that says the
            // MANIFESTS are in. A scene is "current" from its `init`, but
            // `initFromCache` runs late in an async `create` and the stage is
            // registered on the line after it. Opening the panel while the
            // square was still staging otherwise snapshotted six empty tabs
            // and kept them: every count read 0 except Items, which comes
            // from a static registry (measured, 2026-09-14).
            this.gallery.hasStage();
            this.refresh();
        });
    }

    protected label(kind: GalleryKind): string {
        return KIND_LABELS[kind];
    }

    protected verdictLabel(verdict: GalleryVerdict): string {
        return GALLERY_VERDICT_LABELS[verdict];
    }

    protected count(kind: GalleryKind): number {
        return this.catalogue()[kind]?.length ?? 0;
    }

    protected verdictOf(row: GalleryRow): GalleryVerdict | null {
        return this.gallery.verdictOf(row.kind, row.key);
    }

    protected isBroken(row: GalleryRow): boolean {
        return this.gallery.broken(row.kind, row.key);
    }

    protected selectKind(kind: GalleryKind): void {
        this.gallery.kind.set(kind);
        this.gallery.selectedKey.set(null);
        this.refresh();
    }

    protected setQuery(event: Event): void {
        this.gallery.query.set((event.target as HTMLInputElement).value);
    }

    protected setFps(event: Event): void {
        this.gallery.setFps(Number((event.target as HTMLInputElement).value));
        this.replay();
    }

    protected toggleAtLeader(): void {
        this.gallery.atLeader.set(!this.gallery.atLeader());
        this.replay();
    }

    protected play(row: GalleryRow): void {
        this.exportStatus.set(null);
        void this.gallery.play(row.kind, row.key);
    }

    /** Re-run the current selection — after an fps/anchor change, or on demand. */
    protected replay(): void {
        const key = this.gallery.selectedKey();
        if (key) void this.gallery.play(this.kind(), key);
    }

    protected setVerdict(verdict: GalleryVerdict | null): void {
        const key = this.gallery.selectedKey();
        if (!key) return;
        this.gallery.setVerdict(this.kind(), key, verdict);
    }

    protected close(): void {
        this.gallery.setOpen(false);
    }

    /**
     * Every tab's rows plus the verdicts, downloaded and copied — the same
     * two-channel hand-off the Asset map's export uses, because the file is
     * for pasting into an LLM as often as for keeping.
     */
    protected async exportJson(): Promise<void> {
        const kinds: Record<string, unknown> = {};
        for (const kind of GALLERY_KINDS) {
            kinds[kind] = this.gallery.rows(kind).map(row => ({
                ...row,
                verdict: this.gallery.verdictOf(kind, row.key),
                broken: this.gallery.broken(kind, row.key),
            }));
        }
        const doc = {
            generatedAt: new Date().toISOString(),
            cdnBase: this.assets.getAssetUrl(''),
            verdicts: this.gallery.allVerdicts(),
            kinds,
        };
        const json = JSON.stringify(doc, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'pmd-asset-gallery.json';
        a.click();
        URL.revokeObjectURL(a.href);
        const copied = await copyText(json, document);
        this.exportStatus.set(copied ? '✔ exported (downloaded + clipboard)' : '✔ exported (downloaded; the clipboard refused)');
    }

    /**
     * Re-read every tab at once. All six together because the tab captions
     * carry their counts, and a count that is only right for the tab you are
     * standing on is the kind of thing nobody notices is wrong.
     */
    private refresh(): void {
        const next: Partial<Record<GalleryKind, GalleryRow[]>> = {};
        for (const kind of GALLERY_KINDS) next[kind] = this.gallery.rows(kind);
        this.catalogue.set(next);
    }
}
