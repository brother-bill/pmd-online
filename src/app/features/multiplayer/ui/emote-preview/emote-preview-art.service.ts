import { Injectable, inject } from '@angular/core';
import type { OnDestroy } from '@angular/core';
import { AssetService } from '../../../../core/services/asset.service';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import type { PortraitVariant } from '../../../../shared/lib/portraits/portrait-loader.service';
import { spriteDirectoryOf } from '../../../../shared/config/substitute-art';
import { getPMDSpriteInfo, portraitVariantsFor } from '../../../../shared/lib/pokemon-data';
import { drawnVariantId, spriteVariantFor, variantTraits } from '../../../../shared/lib/sprites/sprite-variant';
import { SheetImageService } from '../../../../shared/lib/sprites/sheet-image.service';
import type { FrameBox } from '../../../../shared/lib/sprites/sheet-image.service';
import type { SpriteVariantSource } from '../../../../shared/lib/sprites/sprite-variant';
import { SpriteManifestService } from '../../../../shared/lib/sprites/sprite-manifest.service';
import type { OffsetData } from '../../../../shared/lib/sprites/accessory-pose';
import { paintSpotFrames, spindaCoat } from '../../../../shared/lib/sprites/spinda-spots/spinda-spots';
import type { SpindaCoat, SpotFrame } from '../../../../shared/lib/sprites/spinda-spots/spinda-spots';
import type { AnimationMetadata } from '../../../../shared/types/sprite-manifest';
import { EMOTE_PARTICLE_FRAMES, EMOTE_PARTICLE_FPS } from '../../../../shared/config/emotes/emote-registry';
import { emotePortraitTrait } from '../../lib/emote/emote-portrait';
import { EMOTE_STRIP_RASTER } from './emote-strip-raster';

/** What a Spinda's strip is painted from: its seed and coat, the sheet and its dots. */
interface SpotStripJob {
    readonly seed: number;
    readonly coat: SpindaCoat;
    readonly animation: string;
    readonly meta: AnimationMetadata;
    /** The variant's folder on the CDN, with its trailing slash. */
    readonly dir: string;
    /** The stock sheet's URL. */
    readonly url: string;
}

/**
 * One row of frames, ready for `app-emote-strip`: an animation of the
 * player's own sprite, or an `Emote_*` particle. SpriteCollab's Anim sheets
 * are an untrimmed grid, one row per direction and one column per frame, so
 * frame `i` of the "down" row (the one a single-direction animation also
 * has) is at `(i * frameW, 0)` and no atlas JSON is needed.
 */
export interface EmoteStrip {
    readonly url: string;
    readonly frameW: number;
    readonly frameH: number;
    /** The whole sheet, px. */
    readonly sheetW: number;
    readonly sheetH: number;
    /** Ticks (1/60 s) per frame; its length is the frame count. */
    readonly durations: readonly number[];
    /** Where the frames are painted, in frame pixels: all of them, so any movement is inside it. */
    readonly bounds: FrameBox;
}

/** A strip of the speaker's sprite. */
export interface EmoteSpriteStrip extends EmoteStrip {
    /** The manifest animation actually drawn (a chain's first that exists). */
    readonly animation: string;
}

/** The speaker's sheet of one animation, all its facings, and the marks a worn piece rides. */
export interface SpeakerSheet {
    readonly image: HTMLImageElement;
    readonly frameW: number;
    readonly frameH: number;
    readonly durations: readonly number[];
    readonly bounds: FrameBox;
    readonly offsets: OffsetData;
    /** The key the game's own texture has, which `cosmeticFitFor` reads. */
    readonly textureKey: string;
}

/** Who is emoting: the walker the player sees over the square (the leader). */
export type EmotePreviewSpeaker = SpriteVariantSource;

/**
 * The art an emote preview draws, fetched the way the scenes fetch it
 * (Wares counter, owner playtest 2026-11-21: "it should be more detailed
 * ... as to what is being bought").
 *
 * - The sprite is `sprites/<spriteId>/manifest.json`'s coat for the speaker
 *   (`spriteVariantFor`, so a shiny leader previews shiny), then the first
 *   animation of the chain the manifest lists: the same degrade
 *   `resolveEmoteAnimation` applies in the scene, so a Pikachu with no
 *   Dance previews the Rotate it will really do.
 * - The portrait is the speaker's own, by dex number and coat, at
 *   `emotePortraitTrait`'s face: the face `loadEmotePortrait` puts in the
 *   bubble.
 * - A particle strip is `particle/<sheet>.png` with `EMOTE_PARTICLE_FRAMES`.
 *
 * - A Spinda with a seed (`spotSeedOf`, through `spriteVariantFor`) is
 *   drawn with its own spots (doc 94 §10.5): row 0 of the sheet painted by
 *   the shared painter (`paintSpotFrames`, on that animation's
 *   `offset_data`) into an object URL, cached per seed, coat and animation.
 *   Any failure there draws the stock sheet, never nothing.
 *
 * Root-provided. Its state is the painted strips, whose object URLs are
 * freed when the service is destroyed. Every failure is `null` (the caller
 * draws the game's own fallback, the glyph bubble), never a throw.
 */
@Injectable({ providedIn: 'root' })
export class EmotePreviewArtService implements OnDestroy {
    private readonly assets = inject(AssetService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly sheets = inject(SheetImageService);
    private readonly raster = inject(EMOTE_STRIP_RASTER);
    private readonly manifests = inject(SpriteManifestService);
    /** Spinda strips by seed, coat and animation: a painted object URL, or the stock URL when nothing needed painting. */
    private readonly spotStrips = new Map<string, Promise<string | null>>();
    /** Every object URL handed out, to free on destroy. */
    private readonly objectUrls = new Set<string>();
    private destroyed = false;

    /** The sprite id the scenes draw `speaker` with (`getPMDSpriteInfo`). */
    spriteIdFor(speaker: EmotePreviewSpeaker): string {
        return spriteDirectoryOf(getPMDSpriteInfo(speaker.species).spriteId, spriteVariantFor(speaker).form);
    }

    /**
     * The first animation of `chain` the speaker's sprite has, as a strip;
     * null when the manifest or the sheet does not load, or it has none.
     */
    async spriteStrip(speaker: EmotePreviewSpeaker, chain: readonly string[]): Promise<EmoteSpriteStrip | null> {
        const found = await this.animation(speaker, chain);
        if (!found) return null;
        const url = found.spots ? (await this.spotStrip(found.spots)) ?? found.url : found.url;
        const strip = await this.strip(url, found.frameW, found.frameH, found.durations);
        return strip && { ...strip, animation: found.animation };
    }

    /**
     * The speaker standing (Idle) in all eight facings, with the sprite's
     * own head and body marks. Null without a sheet of eight or its marks:
     * then there is nothing to hang a piece on, in the game either.
     */
    async standingSheet(speaker: EmotePreviewSpeaker): Promise<SpeakerSheet | null> {
        const found = await this.animation(speaker, ['Idle']);
        if (!found?.offsetsUrl) return null;
        const [sheet, offsets] = await Promise.all([
            this.sheets.load(found.url),
            fetch(found.offsetsUrl)
                .then(res => (res.ok ? (res.json() as Promise<OffsetData>) : null))
                .catch(() => null),
        ]);
        if (!sheet || !Array.isArray(offsets) || sheet.image.naturalHeight < found.frameH * 8) return null;
        const { frameW, frameH, durations } = found;
        return {
            image: sheet.image, frameW, frameH, durations, offsets,
            bounds: sheet.bounds(frameW, frameH, durations.length, 8),
            textureKey: `${found.animation}_Anim_${found.spriteId}_${found.variantId}`,
        };
    }

    /** Where the speaker's first animation of `chain` is, in the coat it wears. */
    private async animation(speaker: EmotePreviewSpeaker, chain: readonly string[]) {
        const spriteId = this.spriteIdFor(speaker);
        const manifest = await this.manifests.get(spriteId);
        if (!manifest) return null;
        const variantId = drawnVariantId(manifest, spriteVariantFor(speaker));
        const variant = variantId ? manifest.variants[variantId] : undefined;
        if (!variant) return null;
        const animation = chain.find(name => !!variant.animations[name]);
        if (!animation) return null;
        const meta = variant.animations[animation];
        const dir = `sprites/${spriteId}/${variant.metadata?.path ?? variantId}/`;
        const marks = meta.files.offset_data;
        const url = this.assets.getAssetUrl(`${dir}${meta.files.Anim?.image ?? `${animation}-Anim.png`}`);
        const want = spriteVariantFor(speaker);
        // The look's altcolor is drawn only when the manifest had it (`pickSpriteVariant`).
        const altcolor = !!want.look && variantId!.split('/')[0] === want.look;
        const coat = spindaCoat(variantTraits(variant.metadata ?? { name: variantId! }).shiny, altcolor);
        return {
            spriteId, variantId, animation, url,
            offsetsUrl: marks ? this.assets.getAssetUrl(`${dir}${marks}`) : null,
            /** What its own spots are painted from, for a Spinda that has them. */
            spots: want.spots === undefined ? null : { seed: want.spots, coat, animation, meta, dir, url } satisfies SpotStripJob,
            frameW: meta.frame_width,
            frameH: meta.frame_height,
            durations: meta.durations.length > 0 ? meta.durations : [1],
        };
    }

    /** Frees every painted strip's object URL. */
    ngOnDestroy(): void {
        this.destroyed = true;
        for (const url of this.objectUrls) this.raster.revoke(url);
        this.objectUrls.clear();
        this.spotStrips.clear();
    }

    /**
     * The portrait the bubble shows for `emotion`, or null without one.
     *
     * Found by DEX NUMBER and coat (`portraitVariantsFor`, the lookup
     * `loadSpeciesPortraitUrl` uses), never through the sprite id: that is
     * '0000' for a species with no overworld sprites, and portrait 0000 is
     * the Substitute doll's (substitute-doll.ts). A shiny leader previews its
     * shiny face, an arrival its arrived form. The face is
     * `emotePortraitTrait`'s, the one `loadEmotePortrait` puts in the bubble.
     */
    async portraitUrl(speaker: EmotePreviewSpeaker, emotion: string): Promise<string | null> {
        const coat = spriteVariantFor(speaker);
        const wanted = portraitVariantsFor(speaker.species, {
            shiny: speaker.shiny,
            arrivedAs: speaker.arrivedAs ?? null,
            // The forme it is kept in, or its look: the coat its sprite wears.
            look: coat.form ?? coat.look ?? null,
            female: coat.female,
        });
        if (!wanted) return null;
        try {
            const manifest = await this.portraits.getManifest(wanted.dexId);
            if (!manifest) return null;
            const variant = wanted.variants
                // The CDN keys variants '0001/0001'; the loader also accepts '0001_0001'.
                .map(key => manifest.variants[key] ?? manifest.variants[key.split('/').join('_')])
                .find((found): found is PortraitVariant => (found?.traits?.length ?? 0) > 0);
            if (!variant) return null;
            const trait = emotePortraitTrait(variant.traits, emotion);
            if (!trait) return null;
            return this.portraits.buildImageUrl(wanted.dexId, variant, trait) || null;
        } catch {
            return null;
        }
    }

    /** A PMD particle strip, or null for a sheet the table does not list or that does not load. */
    async particle(sheet: string): Promise<EmoteStrip | null> {
        const frames = EMOTE_PARTICLE_FRAMES[sheet];
        if (!frames) return null;
        const ticks = 60 / EMOTE_PARTICLE_FPS;
        return this.strip(
            this.assets.getAssetUrl(`particle/${sheet}.png`),
            frames.frameW,
            frames.frameH,
            Array.from({ length: frames.frames }, () => ticks),
        );
    }

    private async strip(
        url: string,
        frameW: number,
        frameH: number,
        durations: readonly number[],
    ): Promise<EmoteStrip | null> {
        const sheet = await this.sheets.load(url);
        return sheet && {
            url, frameW, frameH, durations,
            sheetW: sheet.image.naturalWidth,
            sheetH: sheet.image.naturalHeight,
            bounds: sheet.bounds(frameW, frameH, durations.length),
        };
    }

    /**
     * A Spinda's strip, cached. Null on a failure (a fetch, a decode, a
     * canvas), which is not cached, so the next preview tries again.
     */
    private spotStrip(job: SpotStripJob): Promise<string | null> {
        const key = `${job.seed}:${job.coat}:${job.dir}${job.animation}`;
        let pending = this.spotStrips.get(key);
        if (!pending) {
            pending = this.paintSpotStrip(job).catch(() => null);
            void pending.then(found => {
                if (!found && this.spotStrips.get(key) === pending) this.spotStrips.delete(key);
            });
            this.spotStrips.set(key, pending);
        }
        return pending;
    }

    /**
     * Row 0 of the sheet with the seed's spots, as an object URL; the stock
     * URL when there is nothing to paint (no dots for row 0). Throws on a
     * failure.
     */
    private async paintSpotStrip(job: SpotStripJob): Promise<string> {
        const { meta } = job;
        if (!meta.files.offset_data) return job.url;
        const frameW = meta.frame_width;
        const frameH = meta.frame_height;
        const count = Math.max(1, meta.durations.length);
        const [offsets, pixels] = await Promise.all([
            fetch(this.assets.getAssetUrl(`${job.dir}${meta.files.offset_data}`)).then(res => {
                if (!res.ok) throw new Error(`offset_data ${res.status}`);
                return res.json() as Promise<OffsetData>;
            }),
            this.raster.read(job.url, count * frameW, frameH),
        ]);
        // Row 0 is direction 0 (down), the row the strip shows.
        const dots = Array.isArray(offsets) ? offsets.find(row => row?.direction === 0)?.frames : undefined;
        if (!dots) return job.url;
        if (frameW <= 0 || pixels.h < frameH) throw new Error('sprite sheet smaller than its manifest says');
        const frames: SpotFrame[] = [];
        for (let index = 0; (index + 1) * frameW <= pixels.w && index < count; index++) {
            frames.push({ x: index * frameW, y: 0, w: frameW, h: frameH, row: 0, offsets: dots[index], animation: job.animation, index });
        }
        const data = new Uint8ClampedArray(pixels.data);
        const stats = paintSpotFrames(data, pixels.w, frames, job.seed, job.coat);
        // No head dot on any frame: nothing changed, so the stock sheet is the same picture.
        if (stats.erased + stats.painted === 0) return job.url;
        const url = await this.raster.encode({ data, w: pixels.w, h: pixels.h });
        if (this.destroyed) {
            this.raster.revoke(url);
            return job.url;
        }
        this.objectUrls.add(url);
        return url;
    }
}
