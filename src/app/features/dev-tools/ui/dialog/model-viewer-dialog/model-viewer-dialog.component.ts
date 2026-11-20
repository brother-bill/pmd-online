import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    InjectionToken,
    afterNextRender,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import {
    ConnectionHealthService,
    LibGameButtonDirective,
    LibGameCheckboxDirective,
    LibGameChoiceDirective,
    LibGameMenuComponent,
    type LibGameMenuOption,
    type LibGameMenuSelectEvent,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { AssetService } from '../../../../../core/services/asset.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { ModelPrefetchService } from '../../../../../core/services/graphics/model-prefetch.service';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { MODEL_REGISTRY, modelFilePath, type ModelRow, type ModelTier } from '../../../../../shared/config/model-registry';
import { MODEL_TIER_ORDER, type ModelManifest } from '../../../../../shared/lib/graphics/model-tiers';
import {
    MODEL_VIEWER_KINDS,
    MODEL_VIEWER_KIND_KEYS,
    MODEL_VIEWER_TIMES,
    checkingTierProbes,
    filterModelViewerEntries,
    formatBytes,
    manifestTierBytes,
    modelRowNumbers,
    modelViewerEntries,
    needsTierProbe,
    probeModelFile,
    type ModelTierProbe,
    type ModelViewerDialogData,
    type ModelViewerEntry,
    type ModelViewerFacts,
    type ModelViewerKind,
    type ModelViewerShown,
    type ModelViewerStage,
    type ModelViewerStageFactory,
    type ModelViewerTime,
} from '../../../lib/model-viewer/model-viewer';
import { DebugToolsService } from '../../../services/debug-tools.service';

/**
 * Fetches the three.js stage (`model-viewer-stage.ts`) as its own chunk,
 * the first time a row is chosen. A token so a spec stands a fake stage in
 * and never builds a renderer.
 */
export const MODEL_VIEWER_STAGE_LOADER = new InjectionToken<() => Promise<ModelViewerStageFactory>>(
    'MODEL_VIEWER_STAGE_LOADER',
    {
        providedIn: 'root',
        factory: () => async () => (await import('../../../lib/model-viewer/model-viewer-stage')).createModelViewerStage,
    },
);

/**
 * The registry the stage reads. With a staging server in force (`?assets=`,
 * doc 30 §3.4) a placeholder row is asked for as if shipped, as the room
 * does (`home3dModelRegistry`), so a staged file can be judged before its
 * upload; otherwise the registry as it is, and a placeholder asks nothing.
 */
export function modelViewerRegistry(staging: boolean): Readonly<Record<string, ModelRow>> {
    if (!staging) return MODEL_REGISTRY;
    const promoted: Record<string, ModelRow> = {};
    for (const [id, row] of Object.entries(MODEL_REGISTRY) as [string, ModelRow][]) {
        promoted[id] = row.status === 'shipped' ? row : { ...row, status: 'shipped' };
    }
    return promoted;
}

const TIER_KEYS: Readonly<Record<ModelTier, string>> = {
    phone: 'devTools.modelViewer.tier.phone',
    desktop: 'devTools.modelViewer.tier.desktop',
    high: 'devTools.modelViewer.tier.high',
};

const TIME_KEYS: Readonly<Record<ModelViewerTime, string>> = {
    day: 'devTools.modelViewer.time.day',
    golden: 'devTools.modelViewer.time.golden',
    night: 'devTools.modelViewer.time.night',
};

type ViewerStatus =
    | { readonly kind: 'idle' }
    | { readonly kind: 'loading'; readonly id: string }
    | { readonly kind: 'shown'; readonly id: string; readonly shown: Exclude<ModelViewerShown, { kind: 'stale' }> }
    | { readonly kind: 'noStage'; readonly reason: string }
    | { readonly kind: 'lost' };

/**
 * Dev tools → Home and garden → Model viewer (owner ask 2026-11-20): any of
 * the shipped 3D models, one at a time, without loading the rest.
 *
 * Opening it reads two tables and nothing else: the list is every id in
 * `MODEL_REGISTRY` grouped by kind (`modelViewerEntries`), with a filter. No
 * file, no manifest and no three.js chunk is fetched until a row is chosen;
 * then the stage chunk loads once and the chosen model alone is asked for,
 * through `PmdModelLibrary`. Choosing another frees the last.
 *
 * Behind `DebugToolsService.canUseDevTools`: anyone who reaches it some
 * other way gets a locked notice and no stage.
 *
 * Input: the list is a `lib-game-menu` (arrows, Home/End, typeahead; Enter
 * or Space or a click picks). It owns Up/Down for the dialog's walk
 * (`data-pmd-arrow-owner`), so the d-pad moves its cursor, and hands
 * Left/Right back to the walk so the pad reaches the controls beside it.
 * Every control there is a `libGameBtn` (A, Enter, Space, a tap); the wheel
 * over the stage zooms too. B or Escape closes.
 *
 * Tier sizes are the manifest's. A model the manifest does not list (a
 * stale copy cached at the CDN edge, 2026-11-20) has its three tier files
 * HEAD-checked once, and each button gives the Content-Length; only a HEAD
 * miss reads "missing".
 *
 * Ids are set in Pixel Operator, not the game face: Pokemon-MD's underscore
 * is drawn as two, so `house_dome` read as `house__dome`.
 */
@Component({
    selector: 'app-model-viewer-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown)': 'onListKey($event)' },
    imports: [
        LibGameButtonDirective,
        LibGameCheckboxDirective,
        LibGameChoiceDirective,
        LibGameMenuComponent,
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t('devTools.modelViewer.title')" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ t('devTools.modelViewer.title') }}</h2>

            @if (!allowed) {
                <p class="locked" role="status" data-testid="model-viewer-locked">{{ t('devTools.modelViewer.locked') }}</p>
            } @else {
                <div class="layout">
                    <section class="picker" [attr.aria-label]="t('devTools.modelViewer.list')">
                        <label class="search">
                            <span>{{ t('devTools.modelViewer.search') }}</span>
                            <input
                                type="search"
                                class="search-input"
                                data-testid="model-viewer-search"
                                [value]="query()"
                                (input)="query.set($any($event.target).value)" />
                        </label>
                        <div class="kinds" role="group" [attr.aria-label]="t('devTools.modelViewer.kinds')">
                            @for (option of kindOptions; track option.kind) {
                                <button
                                    type="button"
                                    libGameBtn
                                    variant="secondary"
                                    [attr.data-kind]="option.kind"
                                    [attr.aria-pressed]="kind() === option.kind"
                                    (click)="kind.set(option.kind)">
                                    {{ option.label }}
                                </button>
                            }
                        </div>
                        <p class="count" aria-live="polite" data-testid="model-viewer-count">
                            {{ t('devTools.modelViewer.count', { shown: shown().length, total: entries.length }) }}
                        </p>
                        <!-- One Tab stop; arrows walk it. Left/Right go back to the dialog's walk. -->
                        <div class="list" appPmdDialogScroll data-pmd-arrow-owner>
                            @if (options().length) {
                                <lib-game-menu
                                    data-testid="model-viewer-list"
                                    [options]="options()"
                                    [ariaLabel]="t('devTools.modelViewer.list')"
                                    [autoFocus]="false"
                                    [gamepadEnabled]="false"
                                    [crossAxisNav]="false"
                                    (selected)="onPick($event)" />
                            } @else {
                                <p class="hint" role="status">{{ t('devTools.modelViewer.empty') }}</p>
                            }
                        </div>
                    </section>

                    <section class="viewer" [attr.aria-label]="t('devTools.modelViewer.stageLabel')">
                        <div class="stage-row">
                            <div class="stage" #stageHost data-testid="model-viewer-stage" (wheel)="onWheel($event)">
                                <canvas #canvas class="canvas" [attr.aria-label]="stageAria()" role="img"></canvas>
                            </div>
                            @if (sprite(); as s) {
                                <figure class="sprite" data-testid="model-viewer-sprite">
                                    <img [src]="s.url" [alt]="s.alt" />
                                    <figcaption>{{ s.caption }}</figcaption>
                                </figure>
                            }
                        </div>
                        <p class="status" role="status" data-testid="model-viewer-status">{{ statusText() }}</p>
                        @if (placed() && placedShown()) {
                            <p class="hint">{{ t('devTools.modelViewer.placedLegend') }}</p>
                        }

                        <div class="controls" role="group" [attr.aria-label]="t('devTools.modelViewer.view')">
                            <button type="button" libGameBtn variant="secondary" data-testid="model-viewer-turn-left" (click)="stage?.turn(-1)">
                                {{ t('devTools.modelViewer.turnLeft') }}
                            </button>
                            <button type="button" libGameBtn variant="secondary" data-testid="model-viewer-turn-right" (click)="stage?.turn(1)">
                                {{ t('devTools.modelViewer.turnRight') }}
                            </button>
                            <button type="button" libGameBtn variant="secondary" (click)="stage?.zoom(-1)">
                                {{ t('devTools.modelViewer.zoomIn') }}
                            </button>
                            <button type="button" libGameBtn variant="secondary" (click)="stage?.zoom(1)">
                                {{ t('devTools.modelViewer.zoomOut') }}
                            </button>
                            <button type="button" libGameBtn variant="secondary" (click)="stage?.reset()">
                                {{ t('devTools.modelViewer.reset') }}
                            </button>
                        </div>

                        <div class="controls" role="group" [attr.aria-label]="t('devTools.modelViewer.tier.group')">
                            @for (row of tierRows(); track row.tier) {
                                <button
                                    type="button"
                                    libGameBtn
                                    variant="secondary"
                                    [attr.data-tier]="row.tier"
                                    [attr.aria-pressed]="tier() === row.tier"
                                    (click)="setTier(row.tier)">
                                    {{ row.label }}
                                </button>
                            }
                        </div>

                        <div class="controls" role="group" [attr.aria-label]="t('devTools.modelViewer.time.group')">
                            @for (time of times; track time) {
                                <button
                                    type="button"
                                    libGameBtn
                                    variant="secondary"
                                    [attr.data-time]="time"
                                    [attr.aria-pressed]="lightTime() === time"
                                    (click)="setTime(time)">
                                    {{ t(timeKeys[time]) }}
                                </button>
                            }
                        </div>

                        @if (selectedEntry()?.furniture) {
                            <label libGameChoice class="toggle-row">
                                <input
                                    type="checkbox"
                                    libGameCheckbox
                                    data-testid="model-viewer-placed"
                                    [checked]="placed()"
                                    (change)="onPlaced($event)" />
                                <span>{{ t('devTools.modelViewer.placed') }}</span>
                            </label>
                        }

                        @if (factLines().length) {
                            <ul class="facts" data-testid="model-viewer-facts" [attr.aria-label]="t('devTools.modelViewer.facts.heading')">
                                @for (line of factLines(); track $index) {
                                    <li>{{ line }}</li>
                                }
                            </ul>
                        }
                    </section>
                </div>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host {
                display: block;
                width: min(1100px, calc(var(--pmd-dialog-room-w, 96dvw) * var(--ui-dialog-zoom-inv, 0.3333)));
                /* A face whose underscore is one stroke: the game face draws it doubled. */
                --model-viewer-id-face: 'Pixel Operator', ui-monospace, monospace;
            }
            .status, .count, .search-input, .facts, .sprite figcaption { font-family: var(--model-viewer-id-face); }
            .locked, .hint, .status, .count { margin: 0; font-size: 0.8125rem; line-height: 1.35; }
            .layout { display: flex; gap: 12px; align-items: flex-start; min-height: 0; }
            .picker { flex: 0 0 300px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
            .viewer { flex: 1 1 auto; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
            .search { display: flex; gap: 8px; align-items: center; font-size: 0.875rem; line-height: 1.3; }
            .search-input { flex: 1; min-width: 0; font: inherit; padding: 6px 8px; }
            .kinds, .controls { display: flex; flex-wrap: wrap; gap: 4px; --lib-game-btn-padding: 3px 8px; --lib-game-btn-min-height: 24px; }
            .kinds button, .controls button { font-size: 0.75rem; line-height: 1.2; }
            .list { --lib-game-menu-font-family: var(--model-viewer-id-face); max-height: 420px; overflow-y: auto; font-size: 0.8125rem; line-height: 1.3; }
            .stage-row { display: flex; gap: 8px; align-items: stretch; }
            .stage { flex: 1 1 auto; height: 360px; min-width: 0; background: #10141c; }
            .canvas { display: block; width: 100%; height: 100%; }
            .sprite { flex: 0 0 160px; margin: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; background: #10141c; }
            .sprite img { max-width: 150px; max-height: 300px; image-rendering: pixelated; }
            .sprite figcaption { font-size: 0.6875rem; line-height: 1.3; word-break: break-all; text-align: center; }
            .status { color: var(--pmd-info); }
            .toggle-row { font-size: 0.8125rem; line-height: 1.3; }
            .facts { margin: 0; padding: 0; list-style: none; font-size: 0.75rem; line-height: 1.4; word-break: break-all; }
            @media (max-width: 760px) {
                .layout { flex-direction: column; }
                .picker { flex-basis: auto; width: 100%; }
                .stage { height: 260px; }
            }
        `,
    ],
})
export class ModelViewerDialogComponent {
    private readonly tools = inject(DebugToolsService);
    private readonly assets = inject(AssetService);
    private readonly dialogs = inject(DialogService);
    private readonly prefetch = inject(ModelPrefetchService);
    private readonly ui = inject(UiSettingsService);
    private readonly health = inject(ConnectionHealthService, { optional: true });
    private readonly loadStage = inject(MODEL_VIEWER_STAGE_LOADER);
    private readonly translations = inject(TranslationService);
    private readonly data = inject<ModelViewerDialogData | null>(DIALOG_DATA, { optional: true });

    /** The gate, read once: a closed one renders the notice and builds nothing. */
    protected readonly allowed = this.tools.canUseDevTools();

    private readonly registry = modelViewerRegistry(!!this.assets.getBaseOverride());
    /** Pure and fixed for the build: the registries do not change while the game runs. */
    protected readonly entries = modelViewerEntries(this.registry);
    protected readonly times = MODEL_VIEWER_TIMES;
    protected readonly timeKeys = TIME_KEYS;

    protected readonly query = signal('');
    protected readonly kind = signal<ModelViewerKind | 'all'>('all');
    protected readonly kindOptions = (['all', ...MODEL_VIEWER_KINDS] as const).map(kind => {
        const count = kind === 'all' ? this.entries.length : this.entries.filter(entry => entry.kind === kind).length;
        return {
            kind,
            label: kind === 'all'
                ? this.t('devTools.modelViewer.all', { count })
                : this.t('devTools.modelViewer.kindCount', { kind: this.t(MODEL_VIEWER_KIND_KEYS[kind]), count }),
        };
    });
    protected readonly shown = computed(() =>
        filterModelViewerEntries(this.entries, this.kind(), this.query(), entry => this.name(entry)),
    );
    protected readonly options = computed<LibGameMenuOption<string>[]>(() =>
        this.shown().map(entry => ({ label: this.rowLabel(entry), value: entry.id })),
    );

    protected readonly selectedId = signal<string | null>(null);
    protected readonly selectedEntry = computed(() => this.entries.find(entry => entry.id === this.selectedId()) ?? null);
    protected readonly tier = signal<ModelTier>('desktop');
    protected readonly lightTime = signal<ModelViewerTime>('day');
    protected readonly placed = signal(false);
    protected readonly status = signal<ViewerStatus>({ kind: 'idle' });
    /** The CDN's tier manifest, once a row has been chosen (nothing is asked before). */
    protected readonly manifest = signal<ModelManifest | null>(null);
    /**
     * What a HEAD of each tier file answered, per model id, for a model the
     * manifest does not list. Asked once per id for the dialog's life.
     */
    protected readonly tierProbes = signal<ReadonlyMap<string, Readonly<Record<ModelTier, ModelTierProbe>>>>(new Map());

    protected readonly facts = computed<ModelViewerFacts | null>(() => {
        const status = this.status();
        return status.kind === 'shown' && status.shown.kind === 'loaded' ? status.shown.facts : null;
    });
    protected readonly placedShown = computed(() => !!this.facts()?.room);

    protected readonly tierRows = computed(() => {
        const entry = this.selectedEntry();
        const manifest = this.manifest();
        return MODEL_TIER_ORDER.map(tier => {
            const name = this.t(TIER_KEYS[tier]);
            if (!entry) return { tier, label: name };
            if (!entry.row.tiered) return { tier, label: this.t('devTools.modelViewer.tier.untiered', { tier: name }) };
            const bytes = manifestTierBytes(manifest, entry.id, tier);
            if (bytes !== null) return { tier, label: this.t('devTools.modelViewer.tier.size', { tier: name, size: formatBytes(bytes) }) };
            // The manifest lists the model but not this tier: the library never asks for it.
            if (manifest?.models[entry.id]) return { tier, label: this.t('devTools.modelViewer.tier.unlisted', { tier: name }) };
            return { tier, label: this.probeLabel(name, this.tierProbes().get(entry.id)?.[tier]) };
        });
    });

    /** The 2D sprite beside the stage, for a furniture row shown "as placed". */
    protected readonly sprite = computed(() => {
        const entry = this.selectedEntry();
        const def = entry?.furniture;
        if (!def || !this.placed()) return null;
        const path = `objects/${def.baseTexture}.png`;
        return {
            url: this.assets.getAssetUrl(path),
            alt: this.t('devTools.modelViewer.spriteAlt', { name: this.name(entry) }),
            caption: path,
        };
    });

    protected readonly factLines = computed<string[]>(() => {
        const entry = this.selectedEntry();
        if (!entry) return [];
        const numbers = modelRowNumbers(entry.row);
        const statusKey = entry.row.status !== 'shipped'
            ? 'devTools.modelViewer.facts.status.placeholder'
            : entry.row.tiered ? 'devTools.modelViewer.facts.status.shippedTiered' : 'devTools.modelViewer.facts.status.shipped';
        const lines = [
            this.t('devTools.modelViewer.facts.row', {
                id: entry.id,
                size: numbers.size,
                base: numbers.base,
                lift: numbers.lift,
                status: this.t(statusKey),
            }),
        ];
        const facts = this.facts();
        if (!facts) return lines;
        lines.push(this.t('devTools.modelViewer.facts.file', { url: facts.url }));
        lines.push(this.t('devTools.modelViewer.facts.loaded', {
            tier: facts.tier ? this.t(TIER_KEYS[facts.tier]) : this.t('devTools.modelViewer.facts.oneFile'),
            size: this.loadedBytes(entry.id, facts) ?? this.t('devTools.modelViewer.facts.sizeUnknown'),
        }));
        lines.push(this.t('devTools.modelViewer.facts.triangles', { triangles: facts.triangles, meshes: facts.meshes }));
        lines.push(facts.textures.length
            ? this.t('devTools.modelViewer.facts.textures', {
                list: facts.textures.map(texture => `${texture.width}×${texture.height}`).join(', '),
            })
            : this.t('devTools.modelViewer.facts.noTextures'));
        lines.push(this.t('devTools.modelViewer.facts.size', facts.size));
        if (this.placed()) {
            lines.push(facts.room
                ? this.t('devTools.modelViewer.facts.room', {
                    ...facts.room.size,
                    w: facts.room.footprint.w,
                    d: facts.room.footprint.d,
                    h: facts.room.pictureHeight,
                })
                : this.t('devTools.modelViewer.facts.noRoom'));
        }
        return lines;
    });

    protected readonly statusText = computed(() => {
        const status = this.status();
        switch (status.kind) {
            case 'idle':
                return this.t('devTools.modelViewer.status.idle');
            case 'loading':
                return this.t('devTools.modelViewer.status.loading', { id: status.id });
            case 'noStage':
                return this.t('devTools.modelViewer.status.noStage', { reason: status.reason });
            case 'lost':
                return this.t('devTools.modelViewer.status.lost');
            case 'shown':
                return this.shownText(status.id, status.shown);
        }
    });

    protected readonly stageAria = computed(() => {
        const id = this.selectedId();
        return id ? this.t('devTools.modelViewer.stageShows', { id }) : this.t('devTools.modelViewer.stageLabel');
    });

    private readonly stageHost = viewChild<ElementRef<HTMLElement>>('stageHost');
    private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');
    protected stage: ModelViewerStage | null = null;
    private stageBoot: Promise<ModelViewerStage | null> | null = null;
    private resizeObserver: ResizeObserver | null = null;
    private destroyed = false;
    /** Bumped by each pick, so a slow load that lands late is dropped. */
    private pick = 0;

    constructor() {
        inject(DestroyRef).onDestroy(() => {
            this.destroyed = true;
            this.resizeObserver?.disconnect();
            this.resizeObserver = null;
            this.stage?.dispose();
            this.stage = null;
        });
        const first = this.data?.id;
        if (this.allowed && first && this.entries.some(entry => entry.id === first)) {
            this.selectedId.set(first);
            afterNextRender(() => void this.choose(first));
        }
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    /** The row's display name: a furniture row's own, else its id. */
    protected name(entry: ModelViewerEntry): string {
        const def = entry.furniture;
        if (!def) return entry.id;
        const name = this.t(def.nameKey);
        return name && name !== def.nameKey ? name : def.label;
    }

    private rowLabel(entry: ModelViewerEntry): string {
        const label = entry.furniture
            ? this.t('devTools.modelViewer.rowNamed', { name: this.name(entry), id: entry.id })
            : entry.id;
        return entry.row.status === 'shipped' ? label : this.t('devTools.modelViewer.rowPlaceholder', { label });
    }

    protected onPick(event: LibGameMenuSelectEvent<string>): void {
        const id = event.option.value;
        if (id) void this.choose(id);
    }

    /** Left/Right leave the list for the dialog's walk; Up/Down stay the list's. */
    protected onListKey(event: KeyboardEvent): void {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        if (!(event.target instanceof Element) || !event.target.closest('.list')) return;
        event.preventDefault();
        this.dialogs.walkFocus(event.key === 'ArrowRight' ? 1 : -1);
    }

    protected onWheel(event: WheelEvent): void {
        if (!this.stage) return;
        event.preventDefault();
        this.stage.wheel(event.deltaY);
    }

    protected setTier(tier: ModelTier): void {
        if (this.tier() === tier) return;
        this.tier.set(tier);
        this.reshow();
    }

    protected setTime(time: ModelViewerTime): void {
        this.lightTime.set(time);
        this.stage?.setTime(time);
    }

    protected onPlaced(event: Event): void {
        this.placed.set((event.target as HTMLInputElement).checked);
        this.reshow();
    }

    /** Choose a row: the stage chunk the first time, then that one model. */
    async choose(id: string): Promise<void> {
        if (!this.allowed || this.destroyed) return;
        const pick = ++this.pick;
        this.selectedId.set(id);
        this.status.set({ kind: 'loading', id });
        // The tier sizes: asked once, now that a row is chosen; HEADs for a model it does not list.
        void this.prefetch.manifest().catch(() => null).then(manifest => {
            if (this.destroyed) return;
            this.manifest.set(manifest);
            this.probeTiers(id, manifest);
        });
        const stage = await this.ensureStage();
        if (!stage || pick !== this.pick || this.destroyed) return;
        const entry = this.entries.find(row => row.id === id);
        const shown = await stage.show({ id, tier: this.tier(), placed: this.placed() && !!entry?.furniture });
        if (pick !== this.pick || this.destroyed || shown.kind === 'stale') return;
        this.status.set({ kind: 'shown', id, shown });
    }

    /** HEAD each tier file of a model the manifest does not list, once per id. */
    private probeTiers(id: string, manifest: ModelManifest | null): void {
        const entry = this.entries.find(row => row.id === id);
        if (!entry || !needsTierProbe(manifest, id, entry.row) || this.tierProbes().has(id)) return;
        this.tierProbes.update(map => new Map(map).set(id, checkingTierProbes()));
        for (const tier of MODEL_TIER_ORDER) {
            const url = this.assets.getAssetUrl(modelFilePath(entry.row, tier));
            void probeModelFile(url, BALANCE.modelHeadTimeoutMs, (input, init) => globalThis.fetch(input, init), elapsedMs =>
                this.health?.record('timeout', elapsedMs),
            ).then(probe => {
                if (this.destroyed) return;
                this.tierProbes.update(map => {
                    const tiers = map.get(id) ?? checkingTierProbes();
                    return new Map(map).set(id, { ...tiers, [tier]: probe });
                });
            });
        }
    }

    private probeLabel(tier: string, probe: ModelTierProbe | undefined): string {
        switch (probe?.kind) {
            case undefined:
            case 'checking':
                return this.t('devTools.modelViewer.tier.checking', { tier });
            case 'present':
                return probe.bytes === null
                    ? this.t('devTools.modelViewer.tier.present', { tier })
                    : this.t('devTools.modelViewer.tier.size', { tier, size: formatBytes(probe.bytes) });
            case 'missing':
                return this.t('devTools.modelViewer.tier.missing', { tier });
            case 'unchecked':
                return this.t('devTools.modelViewer.tier.unchecked', { tier });
        }
    }

    /** The loaded file's size: the manifest's, else its tier's HEAD answer; null where neither said. */
    private loadedBytes(id: string, facts: ModelViewerFacts): string | null {
        if (facts.bytes !== null) return formatBytes(facts.bytes);
        const probe = facts.tier ? this.tierProbes().get(id)?.[facts.tier] : undefined;
        return probe?.kind === 'present' && probe.bytes !== null ? formatBytes(probe.bytes) : null;
    }

    private reshow(): void {
        const id = this.selectedId();
        if (id && this.stage) void this.choose(id);
    }

    private ensureStage(): Promise<ModelViewerStage | null> {
        this.stageBoot ??= this.bootStage();
        return this.stageBoot;
    }

    private async bootStage(): Promise<ModelViewerStage | null> {
        const canvas = this.canvas()?.nativeElement;
        const host = this.stageHost()?.nativeElement;
        if (!canvas || !host) {
            this.status.set({ kind: 'noStage', reason: 'no canvas' });
            return null;
        }
        try {
            const create = await this.loadStage();
            if (this.destroyed) return null;
            const stage = create({
                canvas,
                resolveUrl: relative => this.assets.getAssetUrl(relative),
                manifest: () => this.prefetch.manifest(),
                registry: this.registry,
                reducedMotion: this.ui.reduceMotion(),
                onTimeout: (_url, elapsedMs) => this.health?.record('timeout', elapsedMs),
                onFrameError: error => {
                    console.error('[Model viewer] frame', error);
                    this.status.set({ kind: 'noStage', reason: error instanceof Error ? error.message : String(error) });
                },
                onContextLost: () => this.status.set({ kind: 'lost' }),
            });
            stage.setTime(this.lightTime());
            this.stage = stage;
            this.fit(host);
            if (typeof ResizeObserver !== 'undefined') {
                this.resizeObserver = new ResizeObserver(() => this.fit(host));
                this.resizeObserver.observe(host);
            }
            return stage;
        } catch (error) {
            console.error('[Model viewer] stage', error);
            this.status.set({ kind: 'noStage', reason: error instanceof Error ? error.message : String(error) });
            return null;
        }
    }

    private fit(host: HTMLElement): void {
        const rect = host.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        this.stage?.resize(Math.round(rect.width * dpr), Math.round(rect.height * dpr), dpr);
    }

    private shownText(id: string, shown: Exclude<ModelViewerShown, { kind: 'stale' }>): string {
        switch (shown.kind) {
            case 'loaded':
                return this.t('devTools.modelViewer.status.loaded', { id });
            case 'placeholder':
                return this.t('devTools.modelViewer.status.placeholder', { id });
            case 'timeout':
                return this.t('devTools.modelViewer.status.timeout', { id, url: shown.url });
            case 'missing':
                return shown.urls.length
                    ? this.t('devTools.modelViewer.status.missing', { id, urls: shown.urls.join(', ') })
                    : this.t('devTools.modelViewer.status.missingNone', { id });
        }
    }
}
