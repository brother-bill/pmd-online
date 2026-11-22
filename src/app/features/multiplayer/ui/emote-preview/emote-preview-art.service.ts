import { Injectable, inject } from '@angular/core';
import { AssetService } from '../../../../core/services/asset.service';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import type { PortraitVariant } from '../../../../shared/lib/portraits/portrait-loader.service';
import { getPMDSpriteInfo, portraitVariantsFor } from '../../../../shared/lib/pokemon-data';
import { pickSpriteVariant, spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import type { SpriteVariantSource } from '../../../../shared/lib/sprites/sprite-variant';
import type { PokemonManifest } from '../../../../shared/types/sprite-manifest';
import { EMOTE_PARTICLE_FRAMES, EMOTE_PARTICLE_FPS } from '../../../../shared/config/emotes/emote-registry';
import { emotePortraitTrait } from '../../lib/emote/emote-portrait';

/**
 * One animation of the player's own sprite, as a DOM strip: row 0 of its
 * `Anim` sheet (the "down" facing, the one a single-direction animation
 * also has). SpriteCollab's Anim sheets are an untrimmed grid, one row per
 * direction and one column per frame, so frame `i` is at
 * `(-i * frameW, 0)` and no atlas JSON is needed.
 */
export interface EmoteSpriteStrip {
    /** The manifest animation actually drawn (a chain's first that exists). */
    readonly animation: string;
    readonly url: string;
    readonly frameW: number;
    readonly frameH: number;
    /** SpriteCollab ticks (1/60 s) per frame; its length is the frame count. */
    readonly durations: readonly number[];
}

/** One `Emote_*` particle strip, ready for a CSS background. */
export interface EmoteParticleStrip {
    readonly url: string;
    readonly frameW: number;
    readonly frameH: number;
    readonly frames: number;
    /** One play of the strip, ms, at the particle layer's own rate. */
    readonly cycleMs: number;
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
    private readonly manifests = new Map<string, Promise<PokemonManifest | null>>();

    /** The sprite id the scenes draw `speaker` with (`getPMDSpriteInfo`). */
    spriteIdFor(speaker: EmotePreviewSpeaker): string {
        return getPMDSpriteInfo(speaker.species).spriteId;
    }

    /**
     * The first animation of `chain` the speaker's sprite has, as a strip;
     * null when the manifest does not load or lists none of them.
     */
    async spriteStrip(speaker: EmotePreviewSpeaker, chain: readonly string[]): Promise<EmoteSpriteStrip | null> {
        const spriteId = this.spriteIdFor(speaker);
        const manifest = await this.manifest(spriteId);
        if (!manifest) return null;
        const coats = Object.entries(manifest.variants).map(([id, entry]) => ({ ...entry.metadata, id }));
        const variantId =
            pickSpriteVariant(coats, spriteVariantFor(speaker))?.id ??
            (manifest.variants[manifest.default_variant] ? manifest.default_variant : Object.keys(manifest.variants)[0]);
        const variant = variantId ? manifest.variants[variantId] : undefined;
        if (!variant) return null;
        const animation = chain.find(name => !!variant.animations[name]);
        if (!animation) return null;
        const meta = variant.animations[animation];
        const image = meta.files.Anim?.image ?? `${animation}-Anim.png`;
        const dir = `sprites/${spriteId}/${variant.metadata?.path ?? variantId}/`;
        return {
            animation,
            url: this.assets.getAssetUrl(`${dir}${image}`),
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
        const wanted = portraitVariantsFor(speaker.species, {
            shiny: speaker.shiny,
            arrivedAs: speaker.arrivedAs ?? null,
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

    /** A PMD particle strip, or null for a sheet the table does not list. */
    particle(sheet: string): EmoteParticleStrip | null {
        const frames = EMOTE_PARTICLE_FRAMES[sheet];
        if (!frames) return null;
        return {
            url: this.assets.getAssetUrl(`particle/${sheet}.png`),
            ...frames,
            cycleMs: Math.round((frames.frames / EMOTE_PARTICLE_FPS) * 1000),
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
