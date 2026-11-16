import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { AssetService } from '../../../../core/services/asset.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import type { BaseScene } from '../../../../core/scenes/base/base.scene';
import { readDistrictMap } from '../../../../features/town/scenes/district/district-map';
import type { ColliderSpec, DistrictMapData, MapRect, TiledMapJson } from '../../../../features/town/scenes/district/district-map';
import { enterZone, returnToSquare } from '../../../../features/town/scenes/zone/enter-zone';
import { zoneMapAvailable } from '../../../../features/town/scenes/zone/zone-content';
import { ZONE_REGISTRY } from '../../../../features/town/config/zone-registry';
import { HOME_ZONE_IDS } from '../../../config/terrain-registry';
import { ZONE_KINDS } from '../../../../features/town/lib/zones/zone-manifest';
import type { ZoneKind } from '../../../../features/town/lib/zones/zone-manifest';

export interface ZoneBrowserRow {
    slug: string;
    name: string;
    kind: ZoneKind | null;
    group: string;
    tags: readonly string[];
    /** CDN key of the painting, as the registry spells it. */
    image: string;
    /** An offered home (`HOME_ZONE_IDS`), not just a painting. */
    home: boolean;
}

export type ZoneKindFilter = 'all' | ZoneKind;

const HOME_SLUGS: ReadonlySet<string> = new Set(HOME_ZONE_IDS);

/** Every registry row, in registry order. */
export const ZONE_BROWSER_ROWS: readonly ZoneBrowserRow[] = ZONE_REGISTRY.map(row => ({
    slug: row.slug,
    name: row.name ?? row.slug,
    kind: row.kind ?? null,
    group: row.group ?? '',
    tags: row.tags,
    image: row.image,
    home: HOME_SLUGS.has(row.slug),
}));

/** Kind first, then a case-blind substring of slug or name. */
export function filterZoneRows(
    rows: readonly ZoneBrowserRow[],
    kind: ZoneKindFilter,
    text: string,
): ZoneBrowserRow[] {
    const needle = text.trim().toLowerCase();
    return rows.filter(row => (kind === 'all' || row.kind === kind)
        && (!needle || row.slug.includes(needle) || row.name.toLowerCase().includes(needle)));
}

/** What the SVG over the painting draws, in map px. */
export interface ZoneOverlay {
    width: number;
    height: number;
    colliders: readonly ColliderSpec[];
    stations: readonly { name: string; x: number; y: number }[];
    exits: readonly ({ name: string } & MapRect)[];
}

export function zoneOverlay(map: DistrictMapData): ZoneOverlay {
    return {
        width: map.widthPx,
        height: map.heightPx,
        colliders: map.rawColliders,
        stations: map.stations.map(({ name, x, y }) => ({ name, x, y })),
        exits: [...map.exits].map(([name, rect]) => ({ name, ...rect })),
    };
}

/** Fixed row height: the window's arithmetic depends on it. */
const ROW_PX = 36;
/** Rows drawn beyond each edge of the viewport. */
const OVERSCAN = 4;
/** jsdom and the first frame report no height; this stands in until a scroll. */
const FALLBACK_VIEWPORT_PX = 640;

type MapState = 'checking' | 'yes' | 'no';
type Detail =
    | { slug: string; state: 'loading' }
    | { slug: string; state: 'no-map' }
    | { slug: string; state: 'error'; message: string }
    | { slug: string; state: 'ready'; overlay: ZoneOverlay };

/**
 * F3 → Zone browser (#2613 step 1): every `ZONE_REGISTRY` row, for reviewing
 * the friend-area home batches. The selected painting shows at native px
 * under its map's colliders, stations and exits, and Enter walks into it
 * through `enterZone`, the same call `__pmdTestApi.enterZone` makes.
 *
 * Dev and e2e builds only (`zoneDevToolsOpen`); the debug menu loads it with
 * `@defer`, so it is not in the production main chunk either.
 *
 * The list is windowed and draws no thumbnails. Map existence is a fetch per
 * slug (`zoneMapAvailable`), asked only for the rows on screen and cached for
 * the panel's life, so opening it costs one window of requests, not 452.
 */
@Component({
    selector: 'app-debug-zone-browser',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="zb-panel" role="dialog" aria-label="Zone browser">
            <div class="zb-head">
                <span class="zb-title">ZONES</span>
                @for (option of kindOptions; track option.kind) {
                    <button type="button"
                        class="tab"
                        [class.active]="kind() === option.kind"
                        [attr.aria-pressed]="kind() === option.kind"
                        (click)="setKind(option.kind)">
                        {{ option.kind }} ({{ option.count }})
                    </button>
                }
                <input
                    class="zb-filter"
                    type="search"
                    aria-label="Filter by slug or name"
                    placeholder="slug or name…"
                    [value]="text()"
                    (input)="setText($any($event.target).value)" />
                <span class="spacer"></span>
                <button type="button" class="tab" (click)="back()">Back to square</button>
                <button type="button" class="tab" aria-label="Close zone browser" (click)="closed.emit()">✕</button>
            </div>
            @if (status(); as s) {
                <div class="zb-status" role="status">{{ s }}</div>
            }
            <div class="zb-body">
                <div
                    #list
                    class="zb-list"
                    role="listbox"
                    tabindex="0"
                    aria-label="Zones"
                    [attr.aria-activedescendant]="selected() ? 'zb-' + selected() : null"
                    (scroll)="onScroll($event)"
                    (keydown)="onListKey($event)">
                    <div class="zb-spacer" [style.height.px]="rows().length * rowPx">
                        <div class="zb-window" [style.transform]="'translateY(' + windowStart() * rowPx + 'px)'">
                            @for (row of visibleRows(); track row.slug) {
                                <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus, @angular-eslint/template/click-events-have-key-events -- an aria-activedescendant option: the listbox owns the keys -->
                                <div
                                    class="zb-row"
                                    role="option"
                                    [id]="'zb-' + row.slug"
                                    [class.selected]="row.slug === selected()"
                                    [attr.aria-selected]="row.slug === selected()"
                                    (click)="select(row.slug)">
                                    <div class="zb-line">
                                        <span class="zb-name">{{ row.name }}</span>
                                        <span class="zb-map" [class]="'m-' + (maps().get(row.slug) ?? 'checking')">
                                            {{ mapLabel(row.slug) }}
                                        </span>
                                        @if (row.home) {
                                            <span class="zb-home">home</span>
                                        }
                                    </div>
                                    <div class="zb-meta">
                                        {{ row.kind ?? '—' }} · {{ row.group || '—' }} · {{ row.tags.join(' ') || '—' }}
                                    </div>
                                </div>
                            }
                        </div>
                    </div>
                </div>
                <div class="zb-detail">
                    @if (selectedRow(); as row) {
                        <div class="zb-detail-head">
                            <span class="zb-name">{{ row.name }}</span>
                            <span class="mono">{{ row.slug }}</span>
                            @if (row.home) {
                                <span class="zb-home">offered home</span>
                            }
                            <label class="zb-toggle">
                                <input
                                    type="checkbox"
                                    [checked]="overlayOn()"
                                    (change)="overlayOn.set($any($event.target).checked)" />
                                overlay
                            </label>
                            <button type="button" class="tab" [disabled]="maps().get(row.slug) !== 'yes'" (click)="enter(row.slug)">
                                Enter
                            </button>
                        </div>
                        <div class="mono dim">{{ row.image }} · {{ detailNote() }}</div>
                        <div class="zb-stage">
                            <img [src]="paintingUrl(row.image)" [alt]="row.name" />
                            @if (overlayOn() && overlay(); as o) {
                                <svg
                                    class="zb-overlay"
                                    [attr.width]="o.width"
                                    [attr.height]="o.height"
                                    [attr.viewBox]="'0 0 ' + o.width + ' ' + o.height"
                                    aria-hidden="true">
                                    @for (c of o.colliders; track $index) {
                                        @if (c.kind === 'rect') {
                                            <rect class="col" [attr.x]="c.x" [attr.y]="c.y" [attr.width]="c.w" [attr.height]="c.h" />
                                        } @else {
                                            <circle class="col" [attr.cx]="c.cx" [attr.cy]="c.cy" [attr.r]="c.r" />
                                        }
                                    }
                                    @for (e of o.exits; track $index) {
                                        <rect class="exit" [attr.x]="e.x" [attr.y]="e.y" [attr.width]="e.w" [attr.height]="e.h" />
                                        <text class="lbl exit-lbl" [attr.x]="e.x" [attr.y]="e.y - 2">{{ e.name }}</text>
                                    }
                                    @for (s of o.stations; track $index) {
                                        <circle class="stn" [class.spawn]="s.name === 'spawn'" [attr.cx]="s.x" [attr.cy]="s.y" r="3" />
                                        <text class="lbl" [attr.x]="s.x + 5" [attr.y]="s.y + 3">{{ s.name }}</text>
                                    }
                                </svg>
                            }
                        </div>
                    } @else {
                        <div class="dim">Pick a zone. ↑/↓ move through the list.</div>
                    }
                </div>
            </div>
        </div>
    `,
    styles: [
        `
            .zb-panel {
                position: fixed; top: 12px; left: var(--dev-hub-right, 264px); right: 12px; bottom: 12px; z-index: 10001;
                background: rgba(10, 14, 26, 0.97); border: 2px solid #4a5a7a; border-radius: 6px;
                padding: 10px; font-family: monospace; font-size: 12px; color: #d8e0f0;
                display: flex; flex-direction: column; gap: 6px; pointer-events: auto;
            }
            .zb-head, .zb-detail-head, .zb-line { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
            .zb-title, .zb-name { font-weight: bold; color: #ffd76a; }
            .spacer { flex: 1; }
            .tab, .zb-filter {
                background: #1c2438; border: 1px solid #3a4a6a; border-radius: 4px;
                color: inherit; font: inherit; padding: 4px 8px;
            }
            .tab { cursor: pointer; }
            .tab.active { background: #2c3c62; border-color: #ffd76a; }
            .tab:disabled { opacity: 0.45; cursor: default; }
            .zb-status { color: #9fe8a8; }
            .zb-body { flex: 1; min-height: 0; display: flex; gap: 10px; border-top: 1px solid #3a4a6a; padding-top: 6px; }
            .zb-list { width: 340px; flex: none; overflow-y: auto; position: relative; }
            .zb-spacer { position: relative; }
            .zb-row {
                height: 36px; box-sizing: border-box; padding: 2px 6px; cursor: pointer;
                border-bottom: 1px solid #222c44; overflow: hidden;
            }
            .zb-row.selected { background: #2c3c62; }
            .zb-meta, .dim { color: #8892a8; }
            .zb-meta { font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            .zb-map, .zb-home { font-size: 10px; padding: 0 4px; border-radius: 3px; }
            .m-yes { background: #1f4a2c; color: #9fe8a8; }
            .m-no { color: #8892a8; }
            .m-checking { color: #ffd76a; }
            .zb-home { background: #4a3a1a; color: #ffd76a; }
            .mono { color: #8fb8ff; }
            .zb-detail { flex: 1; min-width: 0; overflow: auto; display: flex; flex-direction: column; gap: 6px; }
            .zb-toggle { display: flex; gap: 4px; align-items: center; }
            .zb-stage { position: relative; align-self: flex-start; }
            .zb-stage img { display: block; image-rendering: pixelated; }
            .zb-overlay { position: absolute; left: 0; top: 0; overflow: visible; }
            .col { fill: rgba(255, 80, 80, 0.3); stroke: #ff5050; stroke-width: 1; }
            .exit { fill: rgba(80, 200, 255, 0.35); stroke: #50c8ff; stroke-width: 1; }
            .stn { fill: #ffd76a; stroke: #000; stroke-width: 1; }
            .stn.spawn { fill: #7cf08c; }
            .lbl {
                font: 9px monospace; fill: #fff; stroke: #000; stroke-width: 2px; paint-order: stroke;
            }
            .exit-lbl { fill: #9fe0ff; }
        `,
    ],
})
export class DebugZoneBrowserComponent {
    private readonly assets = inject(AssetService);
    private readonly scenes = inject(SceneService);

    readonly closed = output<void>();

    protected readonly rowPx = ROW_PX;
    protected readonly kind = signal<ZoneKindFilter>('all');
    protected readonly text = signal('');
    protected readonly selected = signal<string | null>(null);
    protected readonly overlayOn = signal(true);
    protected readonly status = signal<string | null>(null);
    /** `zoneMapAvailable` per slug, asked once each. */
    protected readonly maps = signal<ReadonlyMap<string, MapState>>(new Map());
    private readonly pendingMaps = new Map<string, Promise<boolean>>();
    private readonly detail = signal<Detail | null>(null);
    private readonly scrollTop = signal(0);
    private readonly viewportPx = signal(FALLBACK_VIEWPORT_PX);
    private readonly list = viewChild<ElementRef<HTMLElement>>('list');

    readonly kindOptions = (['all', ...ZONE_KINDS] as const).map(kind => ({
        kind,
        count: filterZoneRows(ZONE_BROWSER_ROWS, kind, '').length,
    }));

    readonly rows = computed(() => filterZoneRows(ZONE_BROWSER_ROWS, this.kind(), this.text()));

    protected readonly windowStart = computed(() =>
        Math.max(0, Math.floor(this.scrollTop() / ROW_PX) - OVERSCAN));

    /** The rows the list draws: the viewport's worth plus the overscan. */
    readonly visibleRows = computed(() => {
        const start = this.windowStart();
        const count = Math.ceil(this.viewportPx() / ROW_PX) + 2 * OVERSCAN;
        return this.rows().slice(start, start + count);
    });

    protected readonly selectedRow = computed(() =>
        ZONE_BROWSER_ROWS.find(row => row.slug === this.selected()) ?? null);

    protected readonly overlay = computed(() => {
        const detail = this.detail();
        return detail?.state === 'ready' && detail.slug === this.selected() ? detail.overlay : null;
    });

    protected readonly detailNote = computed(() => {
        const detail = this.detail();
        if (!detail || detail.slug !== this.selected()) return 'checking map…';
        switch (detail.state) {
            case 'loading': return 'loading map…';
            case 'no-map': return 'no playable map';
            case 'error': return `map unreadable: ${detail.message}`;
            case 'ready': {
                const o = detail.overlay;
                return `map ${o.width}×${o.height} · ${o.colliders.length} colliders · ` +
                    `${o.stations.length} stations · ${o.exits.length} exits`;
            }
        }
    });

    constructor() {
        // untracked: the checks read and write `maps`, which must not re-run these.
        effect(() => {
            const rows = this.visibleRows();
            untracked(() => rows.forEach(row => void this.checkMap(row.slug)));
        });
        effect(() => {
            const slug = this.selected();
            if (slug) untracked(() => void this.loadDetail(slug));
        });
    }

    protected paintingUrl(image: string): string {
        return this.assets.getAssetUrl(image);
    }

    protected mapLabel(slug: string): string {
        const state = this.maps().get(slug);
        return state === 'yes' ? 'map' : state === 'no' ? 'no map' : '…';
    }

    protected setKind(kind: ZoneKindFilter): void {
        this.kind.set(kind);
        this.resetScroll();
    }

    protected setText(text: string): void {
        this.text.set(text);
        this.resetScroll();
    }

    select(slug: string): void {
        this.selected.set(slug);
        this.status.set(null);
    }

    protected onScroll(event: Event): void {
        const list = event.target as HTMLElement;
        this.scrollTop.set(list.scrollTop);
        if (list.clientHeight > 0) this.viewportPx.set(list.clientHeight);
    }

    /** ↑/↓ (and Home/End) move the selection; the window follows it. */
    protected onListKey(event: KeyboardEvent): void {
        const rows = this.rows();
        if (rows.length === 0) return;
        const at = rows.findIndex(row => row.slug === this.selected());
        let next: number;
        switch (event.key) {
            case 'ArrowDown': next = Math.min(rows.length - 1, at + 1); break;
            case 'ArrowUp': next = Math.max(0, at < 0 ? 0 : at - 1); break;
            case 'Home': next = 0; break;
            case 'End': next = rows.length - 1; break;
            default: return;
        }
        event.preventDefault();
        this.select(rows[next].slug);
        const list = event.currentTarget as HTMLElement;
        const top = next * ROW_PX;
        const height = list.clientHeight || this.viewportPx();
        if (top < list.scrollTop) list.scrollTop = top;
        else if (top + ROW_PX > list.scrollTop + height) list.scrollTop = top + ROW_PX - height;
        this.scrollTop.set(list.scrollTop);
    }

    async enter(slug: string): Promise<void> {
        const ok = await enterZone(() => this.scenes.getCurrentScene() as BaseScene | undefined, slug);
        this.status.set(ok ? `✔ entered ${slug}` : `✖ could not enter ${slug}`);
    }

    async back(): Promise<void> {
        const ok = await returnToSquare(this.scenes.getCurrentScene() as BaseScene | undefined);
        this.status.set(ok ? '✔ back to the square' : '✖ already in the square (or no scene)');
    }

    private resetScroll(): void {
        this.scrollTop.set(0);
        const list = this.list()?.nativeElement;
        if (list) list.scrollTop = 0;
    }

    /** One `zoneMapAvailable` per slug for the panel's life. */
    private checkMap(slug: string): Promise<boolean> {
        const known = this.maps().get(slug);
        if (known === 'yes' || known === 'no') return Promise.resolve(known === 'yes');
        let pending = this.pendingMaps.get(slug);
        if (!pending) {
            this.maps.update(prev => new Map(prev).set(slug, 'checking'));
            pending = zoneMapAvailable(slug).then(ok => {
                this.maps.update(prev => new Map(prev).set(slug, ok ? 'yes' : 'no'));
                return ok;
            });
            this.pendingMaps.set(slug, pending);
        }
        return pending;
    }

    private async loadDetail(slug: string): Promise<void> {
        this.detail.set({ slug, state: 'loading' });
        const current = () => this.selected() === slug;
        if (!await this.checkMap(slug)) {
            if (current()) this.detail.set({ slug, state: 'no-map' });
            return;
        }
        try {
            const response = await fetch(`maps/zone-${slug}.json`);
            const json = await response.json() as TiledMapJson;
            if (current()) this.detail.set({ slug, state: 'ready', overlay: zoneOverlay(readDistrictMap(json)) });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (current()) this.detail.set({ slug, state: 'error', message });
        }
    }
}
