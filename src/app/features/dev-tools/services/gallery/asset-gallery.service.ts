import { Injectable, computed, inject, signal } from '@angular/core';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { ParticleLoaderService } from '../../../dungeon/lib/particle/particle-loader.service';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import {
    GALLERY_SHEET_CATEGORY,
    GalleryVerdictStore,
    beamGalleryRows,
    filterGalleryRows,
    itemGalleryRows,
    sheetGalleryRows,
} from '../../../../shared/lib/gallery/asset-gallery';
import type {
    GalleryKind,
    GalleryRow,
    GalleryVerdict,
} from '../../../../shared/lib/gallery/asset-gallery';
import {
    furniturePlaceholderRows,
    homeStyleSheetRows,
    starterTentSheetRows,
    heroHouseSheetRows,
    missingSheetRows,
    placeholderGalleryRows,
} from '../../../../shared/lib/gallery/placeholder-art';
import type {
    PlaceholderRow,
    SheetLedgerInput,
} from '../../../../shared/lib/gallery/placeholder-art';
import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import { SWATCH_LIST, awaitsStrip } from '../../../../shared/config/swatch-registry';
import { SHADOW_SHEET } from '../../../../shared/lib/home-draw/furniture-draw';
import { heroHouseSheets, starterTentSheets } from '../../../../shared/config/home/house-registry';
import { homeStyleSheets } from '../../../../shared/config/home/home-style.config';

/** One "show me this" request, as the scene's preview stage receives it. */
export interface GalleryPlayRequest {
    kind: GalleryKind;
    key: string;
    /** 4–30; the dump carries no timing, so the owner dials one in (doc 30 §3). */
    fps: number;
    /** Hold it on screen looping, rather than playing exactly one cycle. */
    loop: boolean;
    /** Play on the walking leader instead of on the stage's target dummy. */
    atLeader: boolean;
}

/**
 * The scene half of the gallery. Registered by whichever scene can actually
 * draw (today: the hub), so the panel never holds a Phaser reference.
 */
export interface GalleryStage {
    /** Draw it. Resolves false when the asset is unknown or its files 404. */
    play(request: GalleryPlayRequest): Promise<boolean>;
    /** Tear the stage down — the panel closed, or the scene is leaving. */
    clear(): void;
}

/** Bounds of the gallery's fps slider (doc 30 §4). */
export const GALLERY_FPS_RANGE = { min: 4, max: 30, default: 12 } as const;

/**
 * The hub asset gallery (design doc 30 §4, ticket A4) — the state both halves
 * share.
 *
 * The panel is Angular and the preview is Phaser, and neither may import the
 * other: the panel lives in the F3 overlay that renders over every scene, and
 * the stage only exists while a scene that can draw is up. So this holds the
 * selection, the playback knobs and the verdicts, and the scene REGISTERS a
 * `GalleryStage` with it on entry — the same shape `HubMenuService.onUseMove`
 * uses, for the same reason.
 *
 * The catalogue is read on demand rather than mirrored into signals: the two
 * loaders fill their manifests in a scene's `create`, so a snapshot taken
 * when this service was constructed would be empty forever. `rows()` asks
 * them at the moment the tab is opened.
 */
@Injectable({ providedIn: 'root' })
export class AssetGalleryService {
    private readonly particles = inject(ParticleLoaderService);
    private readonly sheets = inject(SheetLoaderService);

    private readonly store = new GalleryVerdictStore();

    readonly open = signal(false);
    readonly kind = signal<GalleryKind>('particles');
    readonly query = signal('');
    /** The row last played, so the footer's verdict buttons have a subject. */
    readonly selectedKey = signal<string | null>(null);
    readonly fps = signal<number>(GALLERY_FPS_RANGE.default);
    readonly loop = signal(true);
    readonly atLeader = signal(false);
    readonly verdicts = signal<Readonly<Record<string, GalleryVerdict>>>(this.store.all());

    /**
     * Bumped after every play attempt. `broken()` reads the loaders' own
     * "this 404'd" sets, which are plain Sets and cannot be subscribed to —
     * this is what makes the list re-render once an attempt has settled.
     */
    private readonly attempts = signal(0);

    private stage: GalleryStage | null = null;

    /** True while a scene is up that can actually draw a preview. */
    readonly hasStage = signal(false);

    /** Whether a preview is playable right now — the panel says so if not. */
    readonly ready = computed(() => this.hasStage());

    registerStage(stage: GalleryStage): void {
        this.stage = stage;
        this.hasStage.set(true);
    }

    /**
     * Drop a stage — but only if it is still the live one. Scene transitions
     * start the incoming scene BEFORE the outgoing one shuts down (the rule
     * the sprite eviction sweep is built around), so an unguarded unregister
     * on the way out would delete the stage the next scene just installed.
     */
    unregisterStage(stage: GalleryStage): void {
        if (this.stage !== stage) return;
        this.stage = null;
        this.hasStage.set(false);
    }

    /** Open/close the panel; closing tears the preview stage down with it. */
    setOpen(open: boolean): void {
        this.open.set(open);
        if (!open) this.stage?.clear();
    }

    /** Every row of a tab, unfiltered, straight off the live manifests. */
    rows(kind: GalleryKind): GalleryRow[] {
        if (kind === 'particles') return sheetGalleryRows('particles', this.particles.list());
        if (kind === 'beams') return beamGalleryRows(this.sheets.beams());
        if (kind === 'items') return itemGalleryRows(Object.values(ITEM_REGISTRY));
        if (kind === 'placeholders') return placeholderGalleryRows(this.placeholderRows());
        const category = GALLERY_SHEET_CATEGORY[kind];
        return category ? sheetGalleryRows(kind, this.sheets.list(category)) : [];
    }

    /**
     * The placeholder-art ledger (doc 31 §7), from the registries and the
     * LIVE `objects/` manifest.
     *
     * The audit script answers the same question against the committed
     * manifest fixture, which is what makes its doc table reproducible; here
     * the live one is the right source, because the point of standing in the
     * hub with this panel open is to see what the CDN has RIGHT NOW. The two
     * agree whenever the fixture is current (`pnpm run emit:objects-manifest`).
     */
    placeholderRows(): PlaceholderRow[] {
        const live = new Set(this.sheets.list('objects').map(sheet => sheet.key));
        // A retired wall or a still floor waits on no art (the audit agrees).
        const sheetRows: SheetLedgerInput[] = SWATCH_LIST.flatMap(def =>
            def.art.kind === 'sheet' && awaitsStrip(def)
                ? [
                      {
                          id: def.id,
                          label: def.themeName,
                          // `waresCategory()`'s rule: a wall swatch is a
                          // wallpaper, a floor swatch is a floor.
                          category: def.section === 'wall' ? 'wallpaper' : 'floor',
                          sheet: def.art.sheet,
                          fallback: 'draws its static atlas twin',
                      },
                  ]
                : [],
        );
        // The structures' default interior skins (ticket #1583).
        sheetRows.push(...homeStyleSheetRows(homeStyleSheets()));
        // …and the starter tents on the plot (ticket #1583, part 4).
        sheetRows.push(...starterTentSheetRows(starterTentSheets()));
        sheetRows.push(...heroHouseSheetRows(heroHouseSheets()));
        sheetRows.push({
            id: SHADOW_SHEET,
            label: 'Prop drop shadow',
            category: 'chrome',
            sheet: SHADOW_SHEET,
            fallback: 'the fallback ellipse is drawn',
        });
        return [
            ...furniturePlaceholderRows(
                Object.values(FURNITURE_REGISTRY).map(def => ({
                    id: def.id,
                    label: def.label,
                    category: def.category,
                    placeholder: def.placeholder === true,
                })),
            ),
            ...missingSheetRows(sheetRows, live),
        ];
    }

    /** A tab's rows, narrowed by the filter box. */
    visibleRows(kind: GalleryKind, query: string): GalleryRow[] {
        return filterGalleryRows(this.rows(kind), query);
    }

    /**
     * Whether this key's files failed to load. Only the sheet categories and
     * particles can answer — an item is a bare `<img>`-style texture with no
     * loader behind it, and the panel marks those from the play result.
     */
    broken(kind: GalleryKind, key: string): boolean {
        this.attempts();
        // A gallery row's key IS the manifest key (the rows are built from
        // the manifest), so no `resolveParticleKey` pass here: it is an O(n)
        // scan of 665 entries that would run per rendered row per render,
        // to answer the identity case.
        if (kind === 'particles') return this.particles.isMissing(key);
        if (kind === 'beams') {
            const layers = this.sheets.beamLayers(key);
            return (
                layers.length > 0 &&
                layers.every(layer => this.sheets.isMissing('beam', layer.sheet.key))
            );
        }
        const category = GALLERY_SHEET_CATEGORY[kind];
        return category ? this.sheets.isMissing(category, key) : false;
    }

    /**
     * Play one asset on the scene's preview stage. Resolves false when there
     * is no stage (the panel is open over a scene that cannot draw) or the
     * asset is unavailable — never rejects, for the same reason none of the
     * VFX paths do.
     */
    async play(kind: GalleryKind, key: string): Promise<boolean> {
        this.kind.set(kind);
        this.selectedKey.set(key);
        // The placeholders tab lists art that does NOT exist (doc 31 §7), so
        // selecting a row is the whole interaction — there is nothing to hand
        // the stage, and asking it to draw `bed` would clear whatever was
        // last previewed to show nothing.
        if (kind === 'placeholders') return false;
        const stage = this.stage;
        if (!stage) return false;
        let ok = false;
        try {
            ok = await stage.play({
                kind,
                key,
                fps: this.clampFps(this.fps()),
                loop: this.loop(),
                atLeader: this.atLeader(),
            });
        } catch (error) {
            console.debug('[Gallery] preview failed', kind, key, error);
        }
        this.attempts.update(n => n + 1);
        return ok;
    }

    setFps(fps: number): void {
        this.fps.set(this.clampFps(fps));
    }

    verdictOf(kind: GalleryKind, key: string): GalleryVerdict | null {
        this.verdicts();
        return this.store.get(kind, key);
    }

    setVerdict(kind: GalleryKind, key: string, verdict: GalleryVerdict | null): void {
        this.verdicts.set(this.store.set(kind, key, verdict));
    }

    /** The verdict map, for the Asset-map export (doc 30 §4 item 3). */
    allVerdicts(): Readonly<Record<string, GalleryVerdict>> {
        return this.store.all();
    }

    private clampFps(fps: number): number {
        if (!Number.isFinite(fps)) return GALLERY_FPS_RANGE.default;
        return Math.min(GALLERY_FPS_RANGE.max, Math.max(GALLERY_FPS_RANGE.min, Math.round(fps)));
    }
}
