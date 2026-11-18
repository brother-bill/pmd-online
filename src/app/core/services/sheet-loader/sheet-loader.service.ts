import { Injectable, inject } from '@angular/core';
import Phaser from 'phaser';
import { AssetService } from '../asset.service';
import { BuildVersionService, withBuildStamp } from '../build-version/build-version.service';
import {
    BEAM_LAYERS,
    SHEET_CATEGORIES,
    beamLayerPresent,
    beamLayerToSheet,
    isBeamManifest,
    isSheetManifest,
    sheetFrameName,
    sheetTextureKey,
    type BeamEntry,
    type BeamLayer,
    type BeamLayerName,
    type SheetCategory,
    type SheetEntry,
} from '../../../shared/lib/rendering/sheet-manifest';

/**
 * The dump carries NO timing for these categories (doc 30 §3), so every
 * caller states a rate. This is the "no opinion" rate, not a default the
 * art implies: badges want ~8, beams ~12, and the debug gallery (A4) lets
 * the owner dial one in per sheet.
 */
export const DEFAULT_SHEET_FPS = 12;

/**
 * How long `ensureLoaded` waits before asking again after a transient
 * failure, one entry per retry. Two retries over ~4s ride out a CDN blip
 * without hammering it; past that the call gives up for now, unremembered.
 */
export const TRANSIENT_RETRY_MS: readonly number[] = [1_000, 3_000];

type SheetLoadResult = 'loaded' | 'missing' | 'transient' | 'cancelled';

/** The part of a failed `Phaser.Loader.File` this loader reads. */
interface SheetLoadErrorFile {
    key?: string;
    xhrLoader?: { status?: number } | null;
}

/**
 * Whether a failed file means "this sheet is not there" (remember it, never
 * ask again this session) or "the request failed" (ask again).
 *
 * Phaser reports both through the same `FILE_LOAD_ERROR`, and does not retry
 * an HTTP error itself (`loader.maxRetries` only covers `onerror`/timeouts).
 * The XHR status tells them apart: a 4xx is the CDN's answer about the file,
 * except 408/429, which are about the request; a 5xx (R2/Cloudflare's
 * "Internal Error") or status 0 (connection dropped, timed out) is not an
 * answer at all. With no XHR to read (an `HTMLImageElement` load, or a test
 * fake), the old behaviour stands: missing.
 */
export function sheetLoadFailure(file: SheetLoadErrorFile): 'missing' | 'transient' {
    const status = file.xhrLoader?.status;
    if (status === undefined) return 'missing';
    if (status === 0 || status === 408 || status === 429 || status >= 500) return 'transient';
    return 'missing';
}

/**
 * One loader for the flat sheet categories — `icon/`, `objects/`, `bg/`
 * and the per-layer sheets of `beam/` (design doc 30 §3, ticket A1).
 *
 * Generalises the `particle/` idiom: a manifest fetched in `preload`, read
 * out of the JSON cache in `create`, then one lazy `load.atlas` per key the
 * first time something asks for it. Everything here is 404-tolerant — a
 * category whose manifest has not been uploaded yet simply has no sheets,
 * and a sheet whose image is missing is paid for once and then remembered in
 * `missing` (a 4xx; a 5xx or a dropped connection is retried instead, see
 * `sheetLoadFailure`). Nothing throws: these are cosmetic layers on fire-and-forget
 * paths (a peer's replayed move, a status badge, a weather overlay), and a
 * rejection there surfaces as a page error. The tolerance is kept now that
 * all four manifests are live: it is what lets an upload land in the
 * pipeline's own time instead of in lockstep with a deploy.
 *
 * `bg/` joined the other three on 2026-09-14 (ticket A7), which retired the
 * weather overlays' load-by-filename slicer — a K-frame backdrop is a
 * one-row strip of K frames like any other sheet, and a 1-frame backdrop is
 * a one-frame atlas the caller just draws.
 *
 * ## Why `ParticleLoaderService` was not folded into this
 *
 * It stays as it is, deliberately. This service is multi-category — it
 * holds four manifests keyed by prefix and namespaces every texture key
 * (`sheet:<category>:<key>`) so an atlas cannot collide with the plain
 * `load.image('Stairs_Down.None')` textures the dungeon already queues.
 * The particle loader is single-category with a different manifest field
 * (`particles`), BARE texture keys, `particle:<key>:<dir>` animation keys
 * baked into the combat VFX path, a rejecting `ensureLoaded`, and the
 * whole `playOnceAt/playForAt/playTo` controller API on top. Subclassing
 * would mean overriding every one of those seams AND inverting the
 * multi-category storage — more coupling than the ~40 shared lines are
 * worth, on the one path where a behaviour change is invisible to the
 * combat goldens (they assert RNG, not VFX). The shared contract that
 * matters is the frame-key scheme, and that lives in `sheet-manifest.ts`.
 */
@Injectable({ providedIn: 'root' })
export class SheetLoaderService {
    private readonly assets = inject(AssetService);
    private readonly build = inject(BuildVersionService);

    private readonly sheets = new Map<SheetCategory, Map<string, SheetEntry>>();
    private readonly beamEntries = new Map<string, BeamEntry>();
    /** Categories whose manifest resolved (even to zero sheets). */
    private readonly ready = new Set<SheetCategory>();
    /** Loaded texture keys, and keys that 404'd — pay each miss once. */
    private readonly loaded = new Set<string>();
    private readonly missing = new Set<string>();

    /** JSON cache key for a category manifest. */
    manifestCacheKey(category: SheetCategory): string {
        return `sheet_${category}_manifest`;
    }

    /** Texture key for a sheet — see `sheetTextureKey` for why it is namespaced. */
    textureKey(category: SheetCategory, key: string): string {
        return sheetTextureKey(category, key);
    }

    /** Animation key. The fps is part of it — the same strip is legitimately
     *  played at different rates (a badge at 8, the gallery at whatever) —
     *  and so is `repeat`, because an ambient prop looping a sheet forever
     *  and a one-shot playing the same sheet at the same rate are two
     *  registrations, not one. `repeat: 0` keeps the original key shape. */
    animKey(
        category: SheetCategory,
        key: string,
        dir: string,
        fps: number,
        repeat = 0,
    ): string {
        return `sheet:${category}:${key}:${dir}@${fps}${repeat ? `r${repeat}` : ''}`;
    }

    /**
     * Queue the category manifests. Safe to call from every scene's preload.
     * Each is asked for under the build's stamp (`withBuildStamp`): the
     * manifests keep their URL across uploads, and a bare one could read
     * the CDN's copy from before the last. The stamp is read when this is
     * called; before `version.json` has answered it is the bare URL, as
     * before the stamp existed.
     */
    preloadManifests(
        scene: Phaser.Scene,
        categories: readonly SheetCategory[] = SHEET_CATEGORIES,
    ): void {
        for (const category of categories) {
            const cacheKey = this.manifestCacheKey(category);
            if (scene.cache.json.get(cacheKey)) continue;
            scene.load.json(cacheKey, this.assets.getAssetUrl(withBuildStamp(`${category}/manifest.json`, this.build.version())));
        }
    }

    /** Read whatever landed in the JSON cache. A missing manifest is fine. */
    initFromCache(
        scene: Phaser.Scene,
        categories: readonly SheetCategory[] = SHEET_CATEGORIES,
    ): void {
        for (const category of categories) {
            const raw: unknown = scene.cache.json.get(this.manifestCacheKey(category));
            if (!raw) continue;

            const byKey = new Map<string, SheetEntry>();
            if (isBeamManifest(raw)) {
                for (const beam of raw.beams) {
                    this.beamEntries.set(beam.key, beam);
                    for (const layerName of BEAM_LAYERS) {
                        const layer = beam.layers[layerName];
                        if (!beamLayerPresent(layer)) continue;
                        const sheet = beamLayerToSheet(beam.key, layerName, layer);
                        byKey.set(sheet.key, sheet);
                    }
                }
            } else if (isSheetManifest(raw)) {
                for (const sheet of raw.sheets) byKey.set(sheet.key, sheet);
            } else {
                continue;
            }
            this.sheets.set(category, byKey);
            this.ready.add(category);
        }
    }

    /** True once the category's manifest has been read (or found empty). */
    isReady(category: SheetCategory): boolean {
        return this.ready.has(category);
    }

    list(category: SheetCategory): SheetEntry[] {
        return [...(this.sheets.get(category)?.values() ?? [])];
    }

    get(category: SheetCategory, key: string): SheetEntry | undefined {
        return this.sheets.get(category)?.get(key);
    }

    exists(category: SheetCategory, key: string): boolean {
        return !!this.get(category, key);
    }

    /**
     * One row's atlas frame names, in play order — empty for an unknown key.
     *
     * For anything that plays through `scene.anims` this is redundant with
     * `createAnimations`. It exists for the things that cannot: a
     * `TileSprite` (the weather overlays) has no animation component and
     * cycles `setFrame` itself, and would otherwise have to re-derive the
     * frame-name scheme and the frame COUNT — the two numbers the manifest
     * is there to stop anyone typing.
     */
    frameNames(category: SheetCategory, key: string, row = 0): string[] {
        const sheet = this.get(category, key);
        if (!sheet) return [];
        return Array.from({ length: Math.max(1, sheet.frames_per_row) }, (_, col) =>
            sheetFrameName(sheet.key, row, col),
        );
    }

    /** Every beam in `beam/manifest.json`, layers included. */
    beams(): BeamEntry[] {
        return [...this.beamEntries.values()];
    }

    beam(key: string): BeamEntry | undefined {
        return this.beamEntries.get(key);
    }

    /** The layers of a beam that are actually drawable (1×1 means absent). */
    beamLayers(key: string): { name: BeamLayerName; sheet: SheetEntry; layer: BeamLayer }[] {
        const beam = this.beamEntries.get(key);
        if (!beam) return [];
        return BEAM_LAYERS.flatMap(name => {
            const layer = beam.layers[name];
            if (!beamLayerPresent(layer)) return [];
            return [{ name, sheet: beamLayerToSheet(beam.key, name, layer), layer }];
        });
    }

    /**
     * Load one sheet's atlas, then register its animations at `fps`.
     * Resolves false for unknown/missing sheets, cancelled visits and a
     * transient failure that outlived its retries. Only a sheet that is
     * really not there is remembered as missing (`sheetLoadFailure`): a
     * cancelled visit, a 5xx or a dropped connection are retried — here,
     * after `TRANSIENT_RETRY_MS`, and again by the next caller.
     */
    async ensureLoaded(
        scene: Phaser.Scene,
        category: SheetCategory,
        key: string,
        fps: number = DEFAULT_SHEET_FPS,
        repeat = 0,
    ): Promise<boolean> {
        const texture = this.textureKey(category, key);
        if (this.missing.has(texture)) return false;

        const sheet = this.get(category, key);
        if (!sheet) {
            this.missing.add(texture);
            return false;
        }

        for (let attempt = 0; ; attempt++) {
            // A shutdown loader accepts queue entries but will never complete them.
            if (scene.load.state >= Phaser.Loader.LOADER_SHUTDOWN) return false;
            if (scene.textures.exists(texture)) {
                this.loaded.add(texture);
                this.createAnimations(scene, category, key, fps, repeat);
                return true;
            }
            this.loaded.delete(texture);
            const result = await this.loadAtlas(scene, category, texture, sheet);
            if (result === 'loaded') {
                this.loaded.add(texture);
                this.createAnimations(scene, category, key, fps, repeat);
                return true;
            }
            if (result === 'missing') {
                this.missing.add(texture);
                console.debug(`[Sheets] unavailable, skipping "${category}/${key}"`);
                return false;
            }
            if (result === 'cancelled') return false;
            // Transient: a CDN 5xx or a dropped connection says nothing about
            // whether the sheet exists. Remembering it as missing would leave
            // it undrawn for the rest of the session (a base with no house on
            // it, CI run 39694484234), so wait and ask again.
            const delay = TRANSIENT_RETRY_MS[attempt];
            if (delay === undefined || !(await this.waitUnlessShutdown(scene, delay))) {
                console.debug(`[Sheets] failed to load "${category}/${key}", will retry on next use`);
                return false;
            }
        }
    }

    /** One `load.atlas` round trip for `texture`, classified. */
    private loadAtlas(
        scene: Phaser.Scene,
        category: SheetCategory,
        texture: string,
        sheet: SheetEntry,
    ): Promise<SheetLoadResult> {
        const base = this.assets.getAssetUrl(`${category}/`);
        return new Promise<SheetLoadResult>(resolve => {
            let settled = false;
            const settle = (result: SheetLoadResult) => {
                if (settled) return;
                settled = true;
                scene.load.off(Phaser.Loader.Events.COMPLETE, onComplete);
                scene.load.off(Phaser.Loader.Events.FILE_LOAD_ERROR, onError);
                scene.events.off(Phaser.Scenes.Events.SHUTDOWN, onShutdown);
                scene.events.off(Phaser.Scenes.Events.DESTROY, onShutdown);
                resolve(result);
            };
            const onComplete = () => {
                if (settled) return;
                settle(scene.textures.exists(texture) ? 'loaded' : 'missing');
            };
            const onError = (file?: SheetLoadErrorFile) => {
                // Stay subscribed through unrelated errors in this shared batch.
                if (file?.key === texture) settle(sheetLoadFailure(file));
            };
            const onShutdown = () => settle('cancelled');
            scene.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, onError);
            scene.load.once(Phaser.Loader.Events.COMPLETE, onComplete);
            scene.events.on(Phaser.Scenes.Events.SHUTDOWN, onShutdown);
            scene.events.on(Phaser.Scenes.Events.DESTROY, onShutdown);
            scene.load.atlas(texture, base + sheet.image, base + sheet.json);
            scene.load.start();
        });
    }

    /** Resolves true after `ms`, or false as soon as the scene shuts down. */
    private waitUnlessShutdown(scene: Phaser.Scene, ms: number): Promise<boolean> {
        return new Promise<boolean>(resolve => {
            const done = (ok: boolean) => {
                clearTimeout(timer);
                scene.events.off(Phaser.Scenes.Events.SHUTDOWN, onShutdown);
                scene.events.off(Phaser.Scenes.Events.DESTROY, onShutdown);
                resolve(ok);
            };
            const onShutdown = () => done(false);
            const timer = setTimeout(() => done(true), ms);
            scene.events.on(Phaser.Scenes.Events.SHUTDOWN, onShutdown);
            scene.events.on(Phaser.Scenes.Events.DESTROY, onShutdown);
        });
    }

    /** True once this sheet's atlas is in the texture registry. */
    isLoaded(category: SheetCategory, key: string): boolean {
        return this.loaded.has(this.textureKey(category, key));
    }

    /**
     * This sheet is unknown to the manifest, or its files 404'd — the flag
     * the asset gallery (doc 30 §4) shows as "broken". Only ever true after
     * something has tried to load it: a miss is paid for once and remembered,
     * and until then there is nothing to report.
     */
    isMissing(category: SheetCategory, key: string): boolean {
        return this.missing.has(this.textureKey(category, key));
    }

    /**
     * Register one animation per row from the sheet's own geometry, with
     * the `<key>_<row:03d>_<col:03d>.png` frame keys the generator emits.
     * Idempotent, and a no-op for an unknown key. Returns the animation
     * keys, in row order.
     */
    createAnimations(
        scene: Phaser.Scene,
        category: SheetCategory,
        key: string,
        fps: number = DEFAULT_SHEET_FPS,
        repeat = 0,
    ): string[] {
        const sheet = this.get(category, key);
        if (!sheet) return [];
        const texture = this.textureKey(category, key);
        const keys: string[] = [];

        for (let row = 0; row < Math.max(1, sheet.rows); row++) {
            const dir = sheet.row_directions[row] ?? `row${row}`;
            const animKey = this.animKey(category, key, dir, fps, repeat);
            keys.push(animKey);
            if (scene.anims.exists(animKey)) continue;

            const frames = scene.anims.generateFrameNames(texture, {
                prefix: `${sheet.key}_${row.toString().padStart(3, '0')}_`,
                start: 0,
                end: sheet.frames_per_row - 1,
                zeroPad: 3,
                suffix: '.png',
            });
            scene.anims.create({ key: animKey, frames, frameRate: fps, repeat });
        }
        return keys;
    }

    /**
     * The animation for a row direction, falling back to whatever row the
     * sheet actually has — a one-row strip asked for `:up` would otherwise
     * make Phaser warn and draw nothing (the particle loader's lesson).
     */
    resolveAnim(
        scene: Phaser.Scene,
        category: SheetCategory,
        key: string,
        dir: string,
        fps: number = DEFAULT_SHEET_FPS,
        repeat = 0,
    ): string | null {
        const exact = this.animKey(category, key, dir, fps, repeat);
        if (scene.anims.exists(exact)) return exact;
        const sheet = this.get(category, key);
        for (const rowDir of sheet?.row_directions ?? []) {
            const candidate = this.animKey(category, key, rowDir, fps, repeat);
            if (scene.anims.exists(candidate)) return candidate;
        }
        return null;
    }
}
