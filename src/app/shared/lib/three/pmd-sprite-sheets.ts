import * as THREE from 'three';

import { ANIMATION_FALLBACKS, FISHING_ANIMATION_FALLBACKS } from '../../config/sprite-animation-sets';
import { dollAnimationsOf } from '../../config/substitute-art';
import type { OffsetData } from '../sprites/accessory-pose';
import type { AnimationMetadata, PokemonManifest } from '../../types/sprite-manifest';
import { fitSheetToGpu, type TextureLimited } from '../rendering/fold-sheet';
import { atlasFrameCell } from '../pokemon-sprite/sheet-directions';
import { drawnVariantId, spriteVariantKey, type SpriteVariant } from '../sprites/sprite-variant';
import { SUBSTITUTE_SPRITE_ID, SUBSTITUTE_VARIANT_ID } from '../sprites/substitute-doll';
import { fetchJson, loadImage } from './fetch-asset';
import { feetFromLowestOpaqueRow, feetFromShadow, opaqueHalfWidths, type RgbaBlock } from './pmd-billboard-math';

/**
 * SpriteCollab sheets for a three.js view (doc 44 §5.4, D8): the 3D view
 * fetches its OWN copy of the atlases rather than borrowing the images
 * Phaser decoded, which keeps it out of `PokemonSpriteManager`'s refcounts
 * and eviction rules. The browser's HTTP cache makes the second fetch of a
 * URL the square already loaded nearly free.
 *
 * It reads what the manager reads — `sprites/<id>/manifest.json`, then per
 * animation the `Anim` atlas, the `Shadow` atlas (the feet) and the offset
 * data (the hand) the manifest names — and never a full variant: every load
 * names a role set from `sprite-animation-sets.ts`.
 *
 * One `PmdSpriteSheets` is one texture registry. It belongs to one view, it
 * caches per species/coat/set inside that view, and `dispose()` frees every
 * texture it made — so the cache is exactly as long-lived as the renderer
 * the textures were uploaded to, never a process-wide map (CLAUDE.md,
 * "scope what can be scoped").
 */

export interface FrameRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** One animation of one sheet, ready to draw. */
export interface PmdAnimationSheet {
    /** The manifest name actually loaded (`Attack` when `Throw` was asked for and missing). */
    readonly name: string;
    readonly texture: THREE.Texture;
    readonly imageSize: { readonly w: number; readonly h: number };
    readonly frameSize: { readonly w: number; readonly h: number };
    /** SpriteCollab ticks (1/60 s) per frame. */
    readonly durations: readonly number[];
    /** Keyed `row_frame`, both unpadded; `frameRect()` reads it. */
    readonly frames: ReadonlyMap<string, FrameRect>;
    /** Hand and head markers per row and frame; absent when the sheet has none. */
    readonly offsets?: OffsetData;
    /** Texels from the frame's bottom edge up to the ground contact. */
    readonly feetTexels: number;
    /**
     * How far the drawn body reaches left and right of the feet, texels, over
     * every frame (`opaqueHalfWidths`); absent when the sheet could not be read.
     */
    readonly opaqueHalfTexels?: { readonly left: number; readonly right: number };
}

export interface PmdSpriteSheet {
    readonly dexId: string;
    readonly variantId: string;
    /** Keyed by the ROLE name asked for; `Throw` may hold the `Attack` sheet. */
    readonly animations: ReadonlyMap<string, PmdAnimationSheet>;
}

/** The atlas rect for `row`/`frame`, falling back to row 0 for single-direction animations. */
export function frameRect(anim: PmdAnimationSheet, row: number, frame: number): FrameRect | undefined {
    return anim.frames.get(`${row}_${frame}`) ?? anim.frames.get(`0_${frame}`);
}

/**
 * Which manifest animation plays each role in `set`: the name itself when
 * the species has it, else the first fallback it does have
 * (`ANIMATION_FALLBACKS`, then `FISHING_ANIMATION_FALLBACKS`). A role the
 * species cannot play at all is left out.
 */
export function resolveAnimationSet(
    available: Readonly<Record<string, unknown>>,
    set: readonly string[],
): Map<string, string> {
    const out = new Map<string, string>();
    for (const role of set) {
        if (available[role]) {
            out.set(role, role);
            continue;
        }
        const chain = [...(ANIMATION_FALLBACKS[role] ?? []), ...(FISHING_ANIMATION_FALLBACKS[role] ?? [])];
        const substitute = chain.find(alt => !!available[alt]);
        if (substitute) out.set(role, substitute);
    }
    return out;
}

/** The images this loader draws from: decoded, with their pixel size. */
export type SheetImage = TexImageSource & { readonly width: number; readonly height: number };

export interface PmdSpriteSheetsOptions {
    /** `AssetService.getAssetUrl` — the app's only URL joiner. */
    readonly resolveUrl: (rel: string) => string;
    /**
     * The view's renderer, for the widest texture its GPU takes: a wider
     * sheet is folded into rows that fit (`fold-sheet.ts`), where three.js
     * would shrink the whole picture and blur its pixels.
     */
    readonly renderer?: TextureLimited;
    /** Seams for specs; the defaults are the browser's. */
    readonly fetchJson?: (url: string) => Promise<unknown>;
    readonly loadImage?: (url: string) => Promise<SheetImage>;
    /** RGBA of one atlas rect, or null where there is no 2D canvas. */
    readonly readPixels?: (image: SheetImage, rect: FrameRect) => RgbaBlock | null;
}

/** The Substitute doll's own sheets. */
const DOLL_DIR = `sprites/${SUBSTITUTE_SPRITE_ID}/${SUBSTITUTE_VARIANT_ID}/`;

interface AtlasJson {
    frames: Record<string, { frame: FrameRect }>;
}

/** What a seeded Spinda's sheets are painted from: the seed, and the drawn variant's name (its coat). */
interface SpotPaint {
    readonly seed: number;
    readonly variant: string;
}

export class PmdSpriteSheets {
    private readonly cache = new Map<string, Promise<PmdSpriteSheet>>();
    private readonly textures = new Set<THREE.Texture>();
    private disposed = false;
    private readonly fetchJson: (url: string) => Promise<unknown>;
    private readonly loadImage: (url: string) => Promise<SheetImage>;
    private readonly readPixels: (image: SheetImage, rect: FrameRect) => RgbaBlock | null;

    constructor(private readonly options: PmdSpriteSheetsOptions) {
        this.fetchJson = options.fetchJson ?? fetchJson;
        this.loadImage = options.loadImage ?? loadImage;
        this.readPixels = options.readPixels ?? defaultReadPixels;
    }

    /**
     * The sheet for `dexId` with the animations `set` names (a role set —
     * never a full variant), in the coat, form and look `coat` asks for
     * (`drawnVariantId`, the picker every reader of a manifest shares): the
     * nearest art there is when the species lacks one. A look drawn with
     * only some of the animations takes each one it lacks from the coat it
     * would wear without the look, as the 2D manager does. `spots` is a
     * Spinda's seed (`SpriteVariant.spots`, doc 94 §7): its own pattern is painted
     * over the stock spots on every sheet, in the drawn coat's ramps, and
     * the painted pixels are what is uploaded. Each seed is its own cache
     * entry; any other species (anything but 0327, the one the painter's
     * tables describe) ignores it, as does 0. Rejects when the
     * manifest, or the set's FIRST role (the one the view stands in), cannot
     * be loaded; a later role that fails is left out and logged.
     */
    load(dexId: string, set: readonly string[], coat: SpriteVariant = {}): Promise<PmdSpriteSheet> {
        if (this.disposed) return Promise.reject(new Error('PmdSpriteSheets: disposed'));
        const id = dexId.padStart(4, '0');
        const want = id === '0327' ? coat : { ...coat, spots: 0 };
        const key = `${id}${spriteVariantKey(want)}|${set.join(',')}`;
        let pending = this.cache.get(key);
        if (!pending) {
            pending = this.fetchSheet(id, set, want);
            this.cache.set(key, pending);
            // A failed load is not cached: the next ask tries again.
            pending.catch(() => this.cache.delete(key));
        }
        return pending;
    }

    /** Free every texture this registry made. Loads still in flight free theirs on arrival. */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const texture of this.textures) texture.dispose();
        this.textures.clear();
        this.cache.clear();
    }

    private async fetchSheet(id: string, set: readonly string[], want: SpriteVariant): Promise<PmdSpriteSheet> {
        const base = `sprites/${id}/`;
        const manifest = (await this.fetchJson(this.options.resolveUrl(`${base}manifest.json`))) as PokemonManifest;
        const variantId = drawnVariantId(manifest, want);
        const variant = variantId ? manifest.variants[variantId] : undefined;
        if (!variant || !variantId) throw new Error(`sprite manifest for ${id} has no variants`);
        const dirOf = (path: string) => `${base}${manifest.variants[path].metadata?.path ?? path}/`;
        const paint = want.spots ? { seed: want.spots, variant: variant.metadata?.name ?? variantId } : undefined;

        const usualId = (want.look && drawnVariantId(manifest, { ...want, look: undefined })) || variantId;
        const usual = manifest.variants[usualId].animations;
        const available = { ...(await this.dollAnimations(id)), ...usual, ...variant.animations };
        const roles = resolveAnimationSet(available, set);
        const byName = new Map<string, Promise<PmdAnimationSheet>>();
        for (const name of new Set(roles.values())) {
            const dir = variant.animations[name] ? dirOf(variantId) : usual[name] ? dirOf(usualId) : DOLL_DIR;
            const pending = this.fetchAnimation(dir, name, available[name], paint);
            // Awaited below in role order; until then a rejection is not unhandled.
            pending.catch(() => undefined);
            byName.set(name, pending);
        }

        const animations = new Map<string, PmdAnimationSheet>();
        for (const role of set) {
            const name = roles.get(role);
            const pending = name ? byName.get(name) : undefined;
            if (!pending) {
                if (role === set[0]) throw new Error(`sprite ${id} cannot play ${role}`);
                continue;
            }
            try {
                animations.set(role, await pending);
            } catch (error) {
                if (role === set[0]) throw error;
                console.warn(`[PmdSpriteSheets] ${id} ${role} did not load`, error);
            }
        }
        return { dexId: id, variantId, animations };
    }

    /** The animations the Substitute doll plays for `id` (`dollAnimationsOf`), as the 2D manager borrows them; none when it does not load. */
    private async dollAnimations(id: string): Promise<Record<string, AnimationMetadata>> {
        const names = dollAnimationsOf(id);
        if (names.length === 0) return {};
        const manifest = await this.fetchJson(this.options.resolveUrl(`sprites/${SUBSTITUTE_SPRITE_ID}/manifest.json`)).catch(() => undefined);
        const doll = (manifest as PokemonManifest | undefined)?.variants[SUBSTITUTE_VARIANT_ID]?.animations ?? {};
        return Object.fromEntries(Object.entries(doll).filter(([name]) => names.includes(name)));
    }

    private async fetchAnimation(
        dir: string,
        name: string,
        meta: AnimationMetadata,
        paint: SpotPaint | undefined,
    ): Promise<PmdAnimationSheet> {
        const anim = meta.files.Anim ?? { image: `${name}-Anim.png`, json: `${name}-Anim.json` };
        const url = (file: string) => this.options.resolveUrl(`${dir}${file}`);
        const shadowFiles = meta.files.Shadow;
        const [atlas, sheet, offsets, shadow] = await Promise.all([
            this.fetchJson(url(anim.json)) as Promise<AtlasJson>,
            this.loadImage(url(anim.image)),
            meta.files.offset_data
                ? (this.fetchJson(url(meta.files.offset_data)) as Promise<OffsetData>).catch(() => undefined)
                : Promise.resolve(undefined),
            shadowFiles
                ? Promise.all([
                      this.fetchJson(url(shadowFiles.json)) as Promise<AtlasJson>,
                      this.loadImage(url(shadowFiles.image)),
                  ]).catch(() => undefined)
                : Promise.resolve(undefined),
        ]);

        const frames = new Map<string, FrameRect>();
        for (const [frameName, entry] of Object.entries(atlas.frames)) {
            const k = atlasFrameCell(frameName);
            if (k) frames.set(k, entry.frame);
        }
        const image = fitSheetToGpu(sheet, frames, this.options.renderer);
        const imageSize = { w: image.width, h: image.height };
        const frameSize = { w: meta.frame_width, h: meta.frame_height };

        // The whole sheet read once: every frame's reach either side of its feet,
        // and a seeded Spinda's spots painted over it.
        const sheetPixels = this.readPixels(image, { x: 0, y: 0, ...imageSize });
        const opaqueHalfTexels = sheetPixels ? opaqueHalfWidths(sheetPixels, frames.values(), frameSize.w) : null;
        // A seeded Spinda's painted copy, part of this load so the stock spots
        // never show first. The painter is its own chunk (`pmd-sprite-spots.ts`).
        const texture = (paint && sheetPixels && (await import('./pmd-sprite-spots')).paintedSheetTexture(sheetPixels, frames, offsets, name, paint)) ||
            new THREE.Texture(image as THREE.Texture['image']);
        // Pixel art: no filtering, no mipmaps, and the sprite's own colours
        // written out unconverted (doc 44 §5.3).
        texture.magFilter = THREE.NearestFilter;
        texture.minFilter = THREE.NearestFilter;
        texture.generateMipmaps = false;
        texture.colorSpace = THREE.NoColorSpace;
        texture.needsUpdate = true;

        if (this.disposed) {
            texture.dispose();
            throw new Error('PmdSpriteSheets: disposed while loading');
        }
        this.textures.add(texture);

        const shadowBlock = this.shadowBlock(shadow);
        return {
            name,
            texture,
            imageSize,
            frameSize,
            durations: meta.durations,
            frames,
            offsets: offsets ?? undefined,
            feetTexels: this.feet(image, frames, frameSize.h, shadowBlock),
            ...(opaqueHalfTexels === null ? {} : { opaqueHalfTexels }),
        };
    }

    /** The species' first `Shadow` frame's pixels, or null without one. */
    private shadowBlock(shadow: [AtlasJson, SheetImage] | undefined): RgbaBlock | null {
        if (!shadow) return null;
        const [atlas, image] = shadow;
        const rect =
            Object.entries(atlas.frames).find(([n]) => atlasFrameCell(n) === '0_0')?.[1].frame ??
            Object.values(atlas.frames)[0]?.frame;
        return rect ? this.readPixels(image, rect) : null;
    }

    /**
     * The ground contact, from the first `down` frame: the species' `Shadow`
     * frame when it ships one (doc 44 §5.4), else the body's lowest opaque
     * row (the spike's reading). Read once per animation, at load.
     */
    private feet(
        body: SheetImage,
        frames: ReadonlyMap<string, FrameRect>,
        frameHeight: number,
        shadow: RgbaBlock | null,
    ): number {
        if (shadow) {
            const feet = feetFromShadow(shadow, frameHeight);
            if (feet !== null) return feet;
        }
        const first = frames.get('0_0');
        const block = first ? this.readPixels(body, first) : null;
        return block ? feetFromLowestOpaqueRow(block) : 0;
    }
}

function defaultReadPixels(image: SheetImage, rect: FrameRect, settings?: CanvasRenderingContext2DSettings): RgbaBlock | null {
    const canvas = document.createElement('canvas');
    canvas.width = rect.w;
    canvas.height = rect.h;
    const ctx = canvas.getContext('2d', settings);
    if (!ctx) return null;
    ctx.drawImage(image as CanvasImageSource, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
    return { data: ctx.getImageData(0, 0, rect.w, rect.h).data, w: rect.w, h: rect.h };
}

/**
 * `readPixels` through a CPU canvas (`willReadFrequently`), for a view whose
 * first frames are what a readback would wait on. A default 2D canvas is the
 * GPU's, and reading it back waits for every frame the GPU still has queued:
 * under the 3D camp's first frames that wait was 15.7 s of a 30 s High
 * arrival (SwiftShader, 2026-11-30), the leader's sheet among them. The
 * camp passes it (`Camp3dScene`). It is not the default because the home
 * room's chunk, which carries this file, sits within bytes of its cap
 * (`home-3d-chunk.spec.ts`), and an export nothing there imports is left out
 * of that chunk.
 */
export const readPixelsOnCpu = (image: SheetImage, rect: FrameRect): RgbaBlock | null => defaultReadPixels(image, rect, { willReadFrequently: true });
