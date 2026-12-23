import { Injectable, inject } from '@angular/core';
import { AssetService } from '../../../../core/services/asset.service';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import type { PortraitVariant } from '../../../../shared/lib/portraits/portrait-loader.service';
import { getPMDSpriteInfo, portraitVariantsFor } from '../../../../shared/lib/pokemon-data';
import { drawnVariantId, spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { SheetImageService } from '../../../../shared/lib/sprites/sheet-image.service';
import type { FrameBox } from '../../../../shared/lib/sprites/sheet-image.service';
import type { OffsetData } from '../../../../shared/lib/sprites/accessory-pose';
import type { SpriteVariantSource } from '../../../../shared/lib/sprites/sprite-variant';
import type { PokemonManifest } from '../../../../shared/types/sprite-manifest';
import { EMOTE_PARTICLE_FRAMES, EMOTE_PARTICLE_FPS } from '../../../../shared/config/emotes/emote-registry';
import { emotePortraitTrait } from '../../lib/emote/emote-portrait';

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
 * Root-provided, and its only state is the manifest cache, keyed by sprite
 * id; every failure is `null` (the caller draws the game's own fallback,
 * the glyph bubble), never a throw.
 */
@Injectable({ providedIn: 'root' })
export class EmotePreviewArtService {
    private readonly assets = inject(AssetService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly sheets = inject(SheetImageService);
    private readonly manifests = new Map<string, Promise<PokemonManifest | null>>();

    /** The sprite id the scenes draw `speaker` with (`getPMDSpriteInfo`). */
    spriteIdFor(speaker: EmotePreviewSpeaker): string {
        return getPMDSpriteInfo(speaker.species).spriteId;
    }

    /**
     * The first animation of `chain` the speaker's sprite has, as a strip;
     * null when the manifest or the sheet does not load, or it has none.
     */
    async spriteStrip(speaker: EmotePreviewSpeaker, chain: readonly string[]): Promise<EmoteSpriteStrip | null> {
        const found = await this.animation(speaker, chain);
        if (!found) return null;
        const strip = await this.strip(found.url, found.frameW, found.frameH, found.durations);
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
        const manifest = await this.manifest(spriteId);
        if (!manifest) return null;
        const variantId = drawnVariantId(manifest, spriteVariantFor(speaker));
        const variant = variantId ? manifest.variants[variantId] : undefined;
        if (!variant) return null;
        const animation = chain.find(name => !!variant.animations[name]);
        if (!animation) return null;
        const meta = variant.animations[animation];
        const dir = `sprites/${spriteId}/${variant.metadata?.path ?? variantId}/`;
        const marks = meta.files.offset_data;
        return {
            spriteId, variantId, animation,
            url: this.assets.getAssetUrl(`${dir}${meta.files.Anim?.image ?? `${animation}-Anim.png`}`),
            offsetsUrl: marks ? this.assets.getAssetUrl(`${dir}${marks}`) : null,
            frameW: meta.frame_width,
            frameH: meta.frame_height,
            durations: meta.durations.length > 0 ? meta.durations : [1],
        };
    }

    /**
     * The portrait the bubble shows for `emotion`, or null without one.
     *
     * Found by DEX NUMBER and coat (`portraitVariantsFor`, the lookup
     * `loadSpeciesPortraitUrl` uses), never through the sprite id: that is
     * '0000' for a species with no overworld sprites, and portrait 0000 is
     * SpriteCollab's placeholder Bulbasaur. A shiny leader previews its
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

    private manifest(spriteId: string): Promise<PokemonManifest | null> {
        let pending = this.manifests.get(spriteId);
        if (!pending) {
            pending = fetch(this.assets.getAssetUrl(`sprites/${spriteId}/manifest.json`))
                .then(res => (res.ok ? (res.json() as Promise<PokemonManifest>) : null))
                .catch(() => null);
            // A miss is not cached: the next preview asks again.
            void pending.then(found => {
                if (!found) this.manifests.delete(spriteId);
            });
            this.manifests.set(spriteId, pending);
        }
        return pending;
    }
}
