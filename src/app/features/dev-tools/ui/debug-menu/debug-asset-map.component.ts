import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { AssetService } from '../../../../core/services/asset.service';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { AssetGalleryService } from '../../services/gallery/asset-gallery.service';
import { ITEM_REGISTRY, describeItem } from '../../../../shared/config/item-registry';
import { EXCLUSIVE_ITEM_ART, EXCLUSIVE_ITEM_ART_PENDING } from '../../../../shared/config/exclusive-item-art.config';
import type { ExclusiveArtSource } from '../../../../shared/config/exclusive-item-art.config';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import type { ExclusiveGroup } from '../../../../shared/config/exclusive-items/exclusive-item-source';
import { STATUS_META } from '../../../dungeon/lib/turn-system/status-engine';
import type { StatusType } from '../../../../shared/types/status';
import { OBJECT_CONFIGS } from '../../../../shared/types/dungeon-object-types';
import {
    BOSS_BATTLE_BGM,
    BOSS_CUTSCENE_BGM,
    DUNGEON_BGM,
    HUB_BGM,
    MENU_BGM,
    QUIZ_BGM,
    STORY_BGM,
    THEME_BGM,
} from '../../../../shared/config/music-registry';
import { LibGameButtonDirective, copyText } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { buildItemManifest } from '../../lib/item-manifest/item-manifest';
import type { ManifestEntry } from '../../lib/item-manifest/item-manifest';
import {
    CATALOG_FILTER_ALL,
    CATALOG_KINDS,
    CATALOG_SOURCES,
    filterCatalog,
} from '../../lib/item-manifest/catalog-filter';
import type { CatalogFilter } from '../../lib/item-manifest/catalog-filter';

/**
 * F3 → Asset map (user request): the ground-truth table of every name↔asset
 * mapping — item sprites (rendered from the live CDN, so a mis-mapped or
 * missing texture is visible at a glance), status glyphs and trap/object
 * sprites. Export dumps the whole thing as JSON for LLM-assisted curation.
 *
 * Its Catalog tab is the item manifest (doc 43 §2, ticket M1): every
 * obtainable item, furniture piece, swatch, wardrobe piece and emote, with
 * every place it comes from, filterable by kind and source ("no source" is
 * the list nothing hands out), read off the game's own tables at the moment
 * it opens (`buildItemManifest`). Its art column judges `objects/` sheets
 * against the LIVE manifest, like the gallery's Placeholders tab.
 *
 * Its Exclusive tab is the exclusive items' art (doc 88 §8 EX-7.2): all 910
 * source items from `EXCLUSIVE_ITEM_ART`, built or not, each with its icon
 * from the live CDN, its look and where that look came from. A key is
 * `pending` while it waits on the owner's upload (`EXCLUSIVE_ITEM_ART_PENDING`),
 * `broken` when it 404s without being pending, and `shipped` otherwise.
 *
 * Its Music tab is a way to the Dev tools Music page (owner R19), which
 * lists every track with where it plays and the owner's notes. The per-track
 * "mood" this tab used to keep (`pmd-debug-music-moods`) is folded into
 * those notes the first time the page opens (`MusicNotesService`).
 */
/** Rows the Catalog tab draws at once: its filters reach the rest, and all of them took seconds to draw. */
const CATALOG_ROWS_DRAWN = 200;

type AssetMapTab = 'items' | 'catalog' | 'exclusive' | 'statuses' | 'traps' | 'music';

type ExclusiveArtState = 'shipped' | 'pending' | 'broken';

interface ExclusiveArtRow {
    readonly name: string;
    readonly group: ExclusiveGroup;
    readonly shape: string;
    readonly tint: string;
    /** The full CDN key, `item/<Shape>_<Tint>.None.png`. */
    readonly key: string;
    readonly shapeFrom: ExclusiveArtSource;
    readonly tintFrom: ExclusiveArtSource;
    /** On the owner's upload list: a 404 here is expected, not a fault. */
    readonly pending: boolean;
}

function exclusiveArtRows(): ExclusiveArtRow[] {
    const groups = new Map(EXCLUSIVE_ITEMS_TABLE.map(item => [item.name, item.group]));
    return EXCLUSIVE_ITEM_ART.map(art => {
        const group = groups.get(art.name);
        if (!group) throw new Error(`asset map: ${art.name} has art but no exclusive item row`);
        return {
            name: art.name,
            group,
            shape: art.shape,
            tint: art.tint,
            key: art.key,
            shapeFrom: art.shapeFrom,
            tintFrom: art.tintFrom,
            pending: EXCLUSIVE_ITEM_ART_PENDING.has(art.key),
        };
    });
}

@Component({
    selector: 'app-debug-asset-map',
    standalone: true,
    imports: [LibGameButtonDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="map-panel" role="dialog" aria-label="Asset map">
            <div class="map-head">
                <span class="map-title">ASSET MAP</span>
                <button type="button" libGameBtn variant="secondary" class="tab" [attr.aria-pressed]="tab() === 'items'" (click)="tab.set('items')">
                    Items ({{ items.length }})
                </button>
                <button type="button" libGameBtn variant="secondary" class="tab" [attr.aria-pressed]="tab() === 'catalog'" (click)="tab.set('catalog')">
                    Catalog
                </button>
                <button type="button" libGameBtn variant="secondary" class="tab" data-testid="asset-map-exclusive-tab" [attr.aria-pressed]="tab() === 'exclusive'" (click)="tab.set('exclusive')">
                    Exclusive ({{ exclusive.length }})
                </button>
                <button type="button" libGameBtn variant="secondary" class="tab" [attr.aria-pressed]="tab() === 'statuses'" (click)="tab.set('statuses')">
                    Statuses ({{ statuses.length }})
                </button>
                <button type="button" libGameBtn variant="secondary" class="tab" [attr.aria-pressed]="tab() === 'traps'" (click)="tab.set('traps')">
                    Traps/Objects ({{ objects.length }})
                </button>
                <button type="button" libGameBtn variant="secondary" class="tab" [attr.aria-pressed]="tab() === 'music'" (click)="tab.set('music')">
                    Music
                </button>
                <span class="spacer"></span>
                <button type="button" libGameBtn variant="secondary" class="tab export" (click)="exportJson()">Export JSON</button>
                <button type="button" libGameBtn variant="secondary" class="tab" aria-label="Close the asset map" (click)="closed.emit()">✕</button>
            </div>
            @if (status(); as s) {
                <div class="map-status">{{ s }}</div>
            }

            <div class="map-body">
                @switch (tab()) { @case ('items') {
                <table>
                    <thead>
                        <tr><th></th><th>id</th><th>name</th><th>category</th><th>texture</th><th>effect</th></tr>
                    </thead>
                    <tbody>
                        @for (item of items; track item.id) {
                        <tr [class.broken]="missing().has(item.texture)">
                            <td>
                                <img
                                    [src]="itemUrl(item.texture)"
                                    [alt]="item.name"
                                    width="24"
                                    height="24"
                                    loading="lazy"
                                    (error)="markMissing(item.texture)" />
                            </td>
                            <td class="mono">{{ item.id }}</td>
                            <td>{{ item.name }}</td>
                            <td>{{ item.category }}</td>
                            <td class="mono">{{ item.texture }}</td>
                            <td class="desc">{{ item.description }}</td>
                        </tr>
                        }
                    </tbody>
                </table>
                } @case ('catalog') {
                <div class="catalog-controls" role="group" aria-label="Catalog filter">
                    <label>
                        search
                        <input type="search" [value]="catalogFilter().query" (input)="setCatalogQuery($event)" />
                    </label>
                    <label>
                        kind
                        <select (change)="setCatalogKind($event)">
                            <option value="all" [selected]="catalogFilter().kind === 'all'">all</option>
                            @for (kind of catalogKinds; track kind) {
                            <option [value]="kind" [selected]="catalogFilter().kind === kind">{{ kind }}</option>
                            }
                        </select>
                    </label>
                    <label>
                        source
                        <select (change)="setCatalogSource($event)">
                            <option value="all" [selected]="catalogFilter().source === 'all'">all</option>
                            <option value="none" [selected]="catalogFilter().source === 'none'">no source</option>
                            <option value="missing-art" [selected]="catalogFilter().source === 'missing-art'">missing art</option>
                            @for (source of catalogSources; track source) {
                            <option [value]="source" [selected]="catalogFilter().source === source">{{ source }}</option>
                            }
                        </select>
                    </label>
                    <span class="catalog-count" role="status">{{ catalogRows().length }} of {{ catalog().length }}@if (catalogRows().length > catalogDrawn().length) {, first {{ catalogDrawn().length }} shown}</span>
                </div>
                <table data-testid="asset-map-catalog">
                    <thead>
                        <tr><th>key</th><th>name</th><th>group</th><th>art</th><th>owned as</th><th>where it comes from</th></tr>
                    </thead>
                    <tbody>
                        @for (entry of catalogDrawn(); track entry.key) {
                        <tr [class.broken]="(entry.sources.length === 0 && entry.retiredIn === undefined) || entry.placeholder !== 'none'">
                            <td class="mono">{{ entry.key }}</td>
                            <td>{{ entry.name }}</td>
                            <td>{{ entry.group }}</td>
                            <td class="mono">{{ entry.placeholder === 'none' ? 'ok' : entry.placeholder }}</td>
                            <td>{{ entry.ownership }}</td>
                            <td class="desc">
                                @for (source of entry.sources; track $index) {
                                <div><span class="mono">{{ source.kind }}</span> {{ source.via }}</div>
                                } @empty {
                                <div>nothing hands this out</div>
                                }
                            </td>
                        </tr>
                        }
                    </tbody>
                </table>
                } @case ('exclusive') {
                <div class="catalog-controls">
                    <span class="catalog-count" role="status" data-testid="asset-map-exclusive-counts">
                        {{ exclusiveCounts().keys }} keys: {{ exclusiveCounts().shipped }} shipped,
                        {{ exclusiveCounts().pending }} pending upload, {{ exclusiveCounts().broken }} broken
                    </span>
                </div>
                <table data-testid="asset-map-exclusive">
                    <thead>
                        <tr><th></th><th>name</th><th>group</th><th>shape</th><th>tint</th><th>key</th><th>state</th><th>source (shape / tint)</th></tr>
                    </thead>
                    <tbody>
                        @for (row of exclusive; track row.name) {
                        <tr [class.broken]="exclusiveState(row.key) === 'broken'" [class.pending]="row.pending">
                            <td>
                                <img
                                    [src]="exclusiveUrl(row.key)"
                                    [alt]="row.name"
                                    width="24"
                                    height="24"
                                    loading="lazy"
                                    (error)="markMissing(row.key)" />
                            </td>
                            <td>{{ row.name }}</td>
                            <td>{{ row.group }}</td>
                            <td>{{ row.shape }}</td>
                            <td>{{ row.tint }}</td>
                            <td class="mono">{{ row.key }}</td>
                            <td class="mono">{{ exclusiveState(row.key) }}</td>
                            <td class="mono">{{ row.shapeFrom }} / {{ row.tintFrom }}</td>
                        </tr>
                        }
                    </tbody>
                </table>
                } @case ('statuses') {
                <table>
                    <thead>
                        <tr><th>glyph</th><th>type</th><th>label</th></tr>
                    </thead>
                    <tbody>
                        @for (s of statuses; track s.type) {
                        <tr>
                            <td class="glyph">{{ s.glyph }}</td>
                            <td class="mono">{{ s.type }}</td>
                            <td>{{ s.label }}</td>
                        </tr>
                        }
                    </tbody>
                </table>
                } @case ('traps') {
                <table>
                    <thead>
                        <tr><th></th><th>key</th><th>name</th><th>texture</th></tr>
                    </thead>
                    <tbody>
                        @for (o of objects; track o.key) {
                        <tr [class.broken]="missing().has(o.texture)">
                            <td>
                                <img
                                    [src]="objectUrl(o.texture)"
                                    [alt]="o.name"
                                    width="24"
                                    height="24"
                                    loading="lazy"
                                    (error)="markMissing(o.texture)" />
                            </td>
                            <td class="mono">{{ o.key }}</td>
                            <td>{{ o.name }}</td>
                            <td class="mono">{{ o.texture }}</td>
                        </tr>
                        }
                    </tbody>
                </table>
                } @case ('music') {
                <div class="music-note">
                    <p>
                        Every track, where it plays, the owner's tags and vibe notes, and Play, are on the Music page. Moods
                        written here before are folded into its vibes the first time it opens.
                    </p>
                    <button type="button" libGameBtn variant="secondary" data-testid="asset-map-open-music" (click)="openMusic.emit()">
                        Open the Music page
                    </button>
                </div>
                } }
            </div>
        </div>
    `,
    styles: [
        `
            .map-panel {
                position: fixed;
                top: 12px;
                left: var(--dev-hub-right, 264px);
                right: 12px;
                bottom: 12px;
                z-index: 10001;
                background: rgba(10, 14, 26, 0.97);
                border: 2px solid #4a5a7a;
                border-radius: 6px;
                padding: 10px;
                font-family: monospace;
                font-size: 12px;
                color: #d8e0f0;
                display: flex;
                flex-direction: column;
                gap: 6px;
                pointer-events: auto;
            }

            .map-head {
                display: flex;
                gap: 6px;
                align-items: center;
            }

            .map-title {
                font-weight: bold;
                color: #ffd76a;
                margin-right: 6px;
            }

            .spacer {
                flex: 1;
            }

            .tab {
                font: inherit;
                padding: 4px 8px;
            }

            .catalog-controls {
                display: flex;
                flex-wrap: wrap;
                gap: 10px;
                align-items: center;
                padding: 6px 4px;
            }

            .catalog-controls input,
            .catalog-controls select {
                font: inherit;
                background: #1c2438;
                color: inherit;
                border: 1px solid #3a4a6a;
                border-radius: 4px;
                padding: 2px 6px;
            }

            .catalog-count {
                color: #8892a8;
            }

            .map-status {
                color: #9fe8a8;
            }

            .map-body {
                overflow: auto;
                flex: 1;
                border-top: 1px solid #3a4a6a;
            }

            table {
                width: 100%;
                border-collapse: collapse;
            }

            th {
                text-align: left;
                position: sticky;
                top: 0;
                background: #141a2c;
                padding: 4px 8px;
                color: #8892a8;
            }

            td {
                padding: 3px 8px;
                border-bottom: 1px solid #222c44;
                vertical-align: middle;
            }

            img {
                image-rendering: pixelated;
                background: #222c44;
                border-radius: 3px;
            }

            .mono {
                color: #8fb8ff;
            }

            .desc {
                color: #9aa4ba;
                max-width: 420px;
            }

            .glyph {
                font-size: 18px;
            }

            tr.broken td {
                background: rgba(122, 58, 58, 0.35);
            }

            tr.pending td {
                background: rgba(122, 106, 58, 0.3);
            }

            .music-note {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 8px;
                padding: 10px 4px;
                max-width: 60ch;
            }

            .music-note p {
                margin: 0;
                line-height: 1.4;
            }
        `,
    ],
})
export class DebugAssetMapComponent {
    private readonly assets = inject(AssetService);
    private readonly gallery = inject(AssetGalleryService);
    private readonly sheets = inject(SheetLoaderService);
    private readonly translation = inject(TranslationService);

    readonly closed = output<void>();
    /** The Music tab's button: the hub opens the Music page. */
    readonly openMusic = output<void>();

    protected readonly tab = signal<AssetMapTab>('items');
    protected readonly status = signal<string | null>(null);
    /** Texture keys whose <img> failed to load — visibly broken + exported. */
    protected readonly missing = signal<ReadonlySet<string>>(new Set());

    protected readonly items = Object.values(ITEM_REGISTRY).map(def => ({
        id: def.id,
        name: def.name,
        category: def.category,
        texture: def.texture,
        description: describeItem(def.id),
    }));

    protected readonly statuses = (
        Object.entries(STATUS_META) as [StatusType, { glyph: string; label: string }][]
    ).map(([type, meta]) => ({ type, glyph: meta.glyph, label: meta.label }));

    protected readonly objects = Object.entries(OBJECT_CONFIGS).map(([key, cfg]) => ({
        key,
        name: cfg.name,
        texture: cfg.baseTexture,
    }));

    /** Every exclusive item's art, one row per source item, built into the registry or not. */
    protected readonly exclusive: readonly ExclusiveArtRow[] = exclusiveArtRows();

    /** The distinct keys the exclusive rows draw with, each counted once. */
    private readonly exclusiveKeys = [...new Set(this.exclusive.map(row => row.key))];

    protected readonly exclusiveCounts = computed(() => {
        const counts = { keys: this.exclusiveKeys.length, shipped: 0, pending: 0, broken: 0 };
        for (const key of this.exclusiveKeys) counts[this.exclusiveState(key)]++;
        return counts;
    });

    protected readonly catalogKinds = CATALOG_KINDS;
    protected readonly catalogSources = CATALOG_SOURCES;
    protected readonly catalogFilter = signal<CatalogFilter>(CATALOG_FILTER_ALL);

    /**
     * The item manifest, built the first time the Catalog tab (or Export)
     * asks for it: every table it reads is fixed once loaded, so once is
     * enough for the panel's life.
     */
    private manifest: ManifestEntry[] | null = null;

    protected readonly catalog = computed(() => (this.tab() === 'catalog' ? this.catalogEntries() : []));
    protected readonly catalogRows = computed(() => filterCatalog(this.catalog(), this.catalogFilter()));
    protected readonly catalogDrawn = computed(() => this.catalogRows().slice(0, CATALOG_ROWS_DRAWN));

    private catalogEntries(): ManifestEntry[] {
        if (!this.manifest) {
            const live = this.sheets.list('objects');
            this.manifest = buildItemManifest({
                // Before the objects manifest has loaded nothing can be judged missing.
                objectSheets: live.length > 0 ? new Set(live.map(sheet => sheet.key)) : undefined,
                english: key => {
                    const text: unknown = this.translation.instant(key);
                    return typeof text === 'string' && text !== key ? text : undefined;
                },
            });
        }
        return this.manifest;
    }

    protected setCatalogQuery(event: Event): void {
        const query = (event.target as HTMLInputElement).value;
        this.catalogFilter.update(filter => ({ ...filter, query }));
    }

    protected setCatalogKind(event: Event): void {
        const kind = (event.target as HTMLSelectElement).value as CatalogFilter['kind'];
        this.catalogFilter.update(filter => ({ ...filter, kind }));
    }

    protected setCatalogSource(event: Event): void {
        const source = (event.target as HTMLSelectElement).value as CatalogFilter['source'];
        this.catalogFilter.update(filter => ({ ...filter, source }));
    }

    protected itemUrl(texture: string): string {
        return this.assets.getAssetUrl(`item/${texture}.png`);
    }

    protected objectUrl(texture: string): string {
        return this.assets.getAssetUrl(`objects/${texture}.png`);
    }

    /** An exclusive look's key is a full CDN path (`item/<Shape>_<Tint>.None.png`). */
    protected exclusiveUrl(key: string): string {
        return this.assets.getAssetUrl(key);
    }

    /** Pending while the owner's upload is awaited; broken when it 404s anyway; shipped otherwise. */
    protected exclusiveState(key: string): ExclusiveArtState {
        if (EXCLUSIVE_ITEM_ART_PENDING.has(key)) return 'pending';
        return this.missing().has(key) ? 'broken' : 'shipped';
    }

    protected markMissing(texture: string): void {
        this.missing.update(prev => new Set(prev).add(texture));
    }

    /** The whole mapping as one JSON doc — download + clipboard for the LLM. */
    protected async exportJson(): Promise<void> {
        const doc = {
            generatedAt: new Date().toISOString(),
            cdnBase: this.assets.getAssetUrl(''),
            items: this.items.map(item => ({
                ...item,
                imageUrl: this.itemUrl(item.texture),
                imageMissing: this.missing().has(item.texture),
                verdict: this.gallery.verdictOf('items', item.texture),
            })),
            /**
             * The item manifest (doc 43 §2): every obtainable thing and where
             * it comes from, as the Catalog tab shows it. The same shape as
             * the checked-in `item-manifest.generated.json`'s entries.
             */
            catalog: this.catalogEntries(),
            /**
             * The exclusive items' art (doc 88 §8 EX-7), as the Exclusive tab
             * shows it: every source item, whether or not it has a registry
             * row yet, with its key's state.
             */
            exclusiveItems: {
                counts: this.exclusiveCounts(),
                rows: this.exclusive.map(row => ({
                    ...row,
                    imageUrl: this.exclusiveUrl(row.key),
                    imageMissing: this.missing().has(row.key),
                    state: this.exclusiveState(row.key),
                })),
            },
            statuses: this.statuses,
            trapsAndObjects: this.objects.map(o => ({
                ...o,
                imageUrl: this.objectUrl(o.texture),
                imageMissing: this.missing().has(o.texture),
                verdict: this.gallery.verdictOf('objects', o.texture),
            })),
            /**
             * Every verdict the owner has set in the Asset GALLERY (doc 30
             * §4), keyed `<kind>/<key>` — particles and icons and beams
             * included, which this table has no rows for. The per-row
             * `verdict` above is the same data joined onto the rows that do
             * exist here; this is the whole map, so an LLM pass gets the
             * judgement on assets the map never showed.
             */
            assetVerdicts: this.gallery.allVerdicts(),
            // Every track with where it plays and the owner's notes is the
            // Music page's export; this keeps the registry's assignments.
            music: {
                themeAssignments: THEME_BGM,
                dungeonTracks: DUNGEON_BGM,
                story: STORY_BGM,
                bossCutscenes: BOSS_CUTSCENE_BGM,
                special: { hub: HUB_BGM, menu: MENU_BGM, quiz: QUIZ_BGM, bossBattle: BOSS_BATTLE_BGM },
            },
        };
        const json = JSON.stringify(doc, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'pmd-asset-map.json';
        a.click();
        URL.revokeObjectURL(a.href);
        const copied = await copyText(json, document);
        this.status.set(
            `✔ exported ${this.items.length} items and ${this.exclusive.length} exclusive items ` +
                (copied ? '(downloaded + clipboard)' : '(downloaded; the clipboard refused)'),
        );
    }
}
