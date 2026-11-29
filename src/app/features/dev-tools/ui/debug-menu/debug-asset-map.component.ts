import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { AssetService } from '../../../../core/services/asset.service';
import { AssetGalleryService } from '../../services/gallery/asset-gallery.service';
import { ITEM_REGISTRY, describeItem } from '../../../../shared/config/item-registry';
import { STATUS_META } from '../../../dungeon/lib/turn-system/status-engine';
import type { StatusType } from '../../../../shared/types/status';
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
import { LibGameButtonDirective, copyText } from '@singularity/ngx-ui';

/**
 * F3 → Asset map (user request): the ground-truth table of every name↔asset
 * mapping — item sprites (rendered from the live CDN, so a mis-mapped or
 * missing texture is visible at a glance), status glyphs and trap/object
 * sprites. Export dumps the whole thing as JSON for LLM-assisted curation.
 *
 * Its Music tab is a way to the Dev tools Music page (owner R19), which
 * lists every track with where it plays and the owner's notes. The per-track
 * "mood" this tab used to keep (`pmd-debug-music-moods`) is folded into
 * those notes the first time the page opens (`MusicNotesService`).
 */
@Component({
    selector: 'app-debug-asset-map',
    standalone: true,
    imports: [LibGameButtonDirective],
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
                    Music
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

    readonly closed = output<void>();
    /** The Music tab's button: the hub opens the Music page. */
    readonly openMusic = output<void>();

    protected readonly tab = signal<'items' | 'statuses' | 'traps' | 'music'>('items');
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

    protected itemUrl(texture: string): string {
        return this.assets.getAssetUrl(`item/${texture}.png`);
    }

    protected objectUrl(texture: string): string {
        return this.assets.getAssetUrl(`objects/${texture}.png`);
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
            `✔ exported ${this.items.length} items ` +
                (copied ? '(downloaded + clipboard)' : '(downloaded; the clipboard refused)'),
        );
    }
}
