import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    output,
    signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AssetService } from '../../../../core/services/asset.service';
import { AssetGalleryService } from '../../../../core/services/gallery/asset-gallery.service';
import { ITEM_REGISTRY, describeItem } from '../../../../shared/config/item-registry';
import { STATUS_META } from '../../../dungeon/lib/turn-system/status-engine';
import type { StatusType } from '../../../dungeon/lib/turn-system/entity-types';
import { OBJECT_CONFIGS } from '../../../../shared/types/dungeon-object-types';
import {
    BOSS_BATTLE_BGM,
    BOSS_CUTSCENE_BGM,
    DUNGEON_BGM_OVERRIDES,
    HUB_BGM,
    MENU_BGM,
    QUIZ_BGM,
    STORY_BGM,
    THEME_BGM,
} from '../../../../shared/config/music-registry';
import { copyText } from '@singularity/ngx-ui';

interface ManifestTrack {
    file: string;
    title: string;
    seconds: number;
}

interface TrackRow {
    /** Registry-style path: `<game>/<slug>` (no extension). */
    path: string;
    game: string;
    title: string;
    seconds: number;
    /** ThemeTags / dungeon ids / special slots currently playing this track. */
    usedBy: string[];
}

const MOODS_STORAGE_KEY = 'pmd-debug-music-moods';

/**
 * F3 → Asset map (user request): the ground-truth table of every name↔asset
 * mapping — item sprites (rendered from the live CDN, so a mis-mapped or
 * missing texture is visible at a glance), status glyphs, trap/object
 * sprites, and the music catalog with editable mood tags. Export dumps the
 * whole thing as JSON for LLM-assisted curation; moods persist in
 * localStorage so they survive reloads until exported.
 */
@Component({
    selector: 'app-debug-asset-map',
    standalone: true,
    imports: [FormsModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="map-panel" role="dialog" aria-label="Asset map">
            <div class="map-head">
                <span class="map-title">ASSET MAP</span>
                <button type="button" class="tab" [class.active]="tab() === 'items'" (click)="tab.set('items')">
                    Items ({{ items.length }})
                </button>
                <button type="button"
                    class="tab"
                    [class.active]="tab() === 'statuses'"
                    (click)="tab.set('statuses')">
                    Statuses ({{ statuses.length }})
                </button>
                <button type="button" class="tab" [class.active]="tab() === 'traps'" (click)="tab.set('traps')">
                    Traps/Objects ({{ objects.length }})
                </button>
                <button type="button" class="tab" [class.active]="tab() === 'music'" (click)="tab.set('music')">
                    Music ({{ tracks().length }})
                </button>
                <span class="spacer"></span>
                <button type="button" class="tab export" (click)="exportJson()">Export JSON</button>
                <button type="button" class="tab" (click)="closed.emit()">✕</button>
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
                <table>
                    <thead>
                        <tr><th>track</th><th>title</th><th>len</th><th>used by</th><th>mood</th></tr>
                    </thead>
                    <tbody>
                        @for (t of tracks(); track t.path) {
                        <tr>
                            <td class="mono">{{ t.path }}</td>
                            <td>{{ t.title }}</td>
                            <td>{{ t.seconds }}s</td>
                            <td class="desc">{{ t.usedBy.join(', ') || '—' }}</td>
                            <td>
                                <input
                                    class="mood"
                                    type="text"
                                    placeholder="mood…"
                                    [ngModel]="moodOf(t.path)"
                                    (ngModelChange)="setMood(t.path, $event)" />
                            </td>
                        </tr>
                        }
                    </tbody>
                </table>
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
                background: #1c2438;
                border: 1px solid #3a4a6a;
                border-radius: 4px;
                color: inherit;
                font: inherit;
                padding: 4px 8px;
                cursor: pointer;
            }

            .tab.active {
                background: #2c3c62;
                border-color: #ffd76a;
            }

            .tab.export {
                color: #9fe8a8;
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

            .mood {
                background: #1c2438;
                border: 1px solid #3a4a6a;
                border-radius: 4px;
                color: inherit;
                font: inherit;
                padding: 2px 6px;
                width: 140px;
            }
        `,
    ],
})
export class DebugAssetMapComponent {
    private readonly assets = inject(AssetService);
    private readonly gallery = inject(AssetGalleryService);

    readonly closed = output<void>();

    protected readonly tab = signal<'items' | 'statuses' | 'traps' | 'music'>('items');
    protected readonly status = signal<string | null>(null);
    /** Texture keys whose <img> failed to load — visibly broken + exported. */
    protected readonly missing = signal<ReadonlySet<string>>(new Set());
    protected readonly moods = signal<Record<string, string>>(this.loadMoods());
    private readonly manifest = signal<Record<string, { music: ManifestTrack[] }>>({});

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

    /** Track catalog joined with everything the registries assign it to. */
    protected readonly tracks = computed<TrackRow[]>(() => {
        const usedBy = new Map<string, string[]>();
        const use = (track: string, by: string) => {
            usedBy.set(track, [...(usedBy.get(track) ?? []), by]);
        };
        for (const [tag, track] of Object.entries(THEME_BGM)) use(track, `theme:${tag}`);
        for (const [id, track] of Object.entries(DUNGEON_BGM_OVERRIDES)) use(track, `dungeon:${id}`);
        for (const [key, track] of Object.entries(STORY_BGM)) use(track, `story:${key}`);
        for (const [key, track] of Object.entries(BOSS_CUTSCENE_BGM)) use(track, `cutscene:${key}`);
        use(HUB_BGM, 'special:hub');
        use(MENU_BGM, 'special:menu');
        use(QUIZ_BGM, 'special:quiz');
        use(BOSS_BATTLE_BGM, 'special:boss-battle');

        const rows: TrackRow[] = [];
        for (const [game, entry] of Object.entries(this.manifest())) {
            for (const track of entry.music ?? []) {
                const path = `${game}/${track.file.replace(/\.(mp3|ogg)$/, '')}`;
                rows.push({
                    path,
                    game,
                    title: track.title,
                    seconds: track.seconds,
                    usedBy: usedBy.get(path) ?? [],
                });
            }
        }
        return rows;
    });

    constructor() {
        void this.loadManifest();
    }

    protected itemUrl(texture: string): string {
        return this.assets.getAssetUrl(`item/${texture}.png`);
    }

    protected objectUrl(texture: string): string {
        return this.assets.getAssetUrl(`objects/${texture}.png`);
    }

    protected markMissing(texture: string): void {
        this.missing.update(prev => new Set(prev).add(texture));
    }

    protected moodOf(path: string): string {
        return this.moods()[path] ?? '';
    }

    protected setMood(path: string, mood: string): void {
        this.moods.update(prev => {
            const next = { ...prev };
            if (mood.trim()) next[path] = mood.trim();
            else delete next[path];
            localStorage.setItem(MOODS_STORAGE_KEY, JSON.stringify(next));
            return next;
        });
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
            music: {
                tracks: this.tracks().map(t => ({ ...t, mood: this.moods()[t.path] ?? null })),
                themeAssignments: THEME_BGM,
                dungeonOverrides: DUNGEON_BGM_OVERRIDES,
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
            `✔ exported ${this.items.length} items, ${this.tracks().length} tracks ` +
                (copied ? '(downloaded + clipboard)' : '(downloaded; the clipboard refused)'),
        );
    }

    private async loadManifest(): Promise<void> {
        try {
            const res = await fetch(this.assets.getAssetUrl('sound/manifest.json'));
            if (res.ok) {
                this.manifest.set(await res.json());
            } else {
                this.status.set('✖ sound/manifest.json not reachable — music tab empty');
            }
        } catch {
            this.status.set('✖ sound/manifest.json not reachable — music tab empty');
        }
    }

    private loadMoods(): Record<string, string> {
        try {
            return JSON.parse(localStorage.getItem(MOODS_STORAGE_KEY) ?? '{}');
        } catch {
            return {};
        }
    }
}
