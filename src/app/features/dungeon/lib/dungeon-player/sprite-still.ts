import { ANIMATION_FALLBACKS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import type { AnimationMetadata, PokemonManifest } from '../../../../shared/types/sprite-manifest';
import { pickSpriteVariant, type SpriteVariant } from '../../../../shared/lib/sprites/sprite-variant';

/**
 * One Pokémon's standing sprite for the DOM (the evolution scene): the
 * frames of its `Idle` sheet's first row, facing the player, as rects on the
 * atlas image. A `<div>` the frame's size with the atlas as its background
 * draws one; `filter: brightness(0) invert(1)` turns it into the white
 * silhouette, which is why this is the sprite and not the portrait (a
 * SpriteCollab portrait is an opaque square, so its silhouette is a box).
 *
 * It reads what `PokemonSpriteManager` reads (`sprites/<id>/manifest.json`,
 * then the sheet's atlas JSON) and fetches its own copy: the browser's HTTP
 * cache makes a sheet the town already drew nearly free, and the DOM holds
 * no Phaser texture, so no refcount or eviction rule is touched. The coat is
 * `pickSpriteVariant`'s, so a shiny evolves into a shiny here as everywhere.
 *
 * Best-effort, like a portrait: any miss is `null` and the caller draws
 * nothing in its place.
 */

export interface FrameRect {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

export interface SpriteStill {
    /** The atlas image's URL. */
    readonly url: string;
    /** Row 0 (facing down), in frame order; never empty. */
    readonly frames: readonly FrameRect[];
    /** SpriteCollab ticks (1/60 s) per frame, one per `frames` entry. */
    readonly durations: readonly number[];
}

export interface SpriteStillOptions {
    /** `AssetService.getAssetUrl`, the app's only URL joiner. */
    readonly resolveUrl: (rel: string) => string;
    /** Seam for specs; the default is the browser's `fetch`. */
    readonly fetchJson?: (url: string) => Promise<unknown>;
}

interface AtlasJson {
    frames: Record<string, { frame: FrameRect }>;
}

/** `Idle-Anim_000_002.png` → [0, 2]: row (direction), then frame. */
function rowAndFrame(name: string): [number, number] | null {
    const match = /-Anim_(\d{3})_(\d{3})\.png$/.exec(name);
    return match ? [Number(match[1]), Number(match[2])] : null;
}

/** The sheet the still role plays: its own name, else its first fallback the species has. */
function stillSheet(animations: Readonly<Record<string, AnimationMetadata>>): AnimationMetadata | undefined {
    for (const role of SPRITE_STILL_ANIMATIONS) {
        const name = [role, ...(ANIMATION_FALLBACKS[role] ?? [])].find(n => animations[n]?.files.Anim);
        if (name) return animations[name];
    }
    return undefined;
}

export async function loadSpriteStill(
    options: SpriteStillOptions,
    species: string,
    variant?: SpriteVariant,
): Promise<SpriteStill | null> {
    const fetchJson = options.fetchJson ?? defaultFetchJson;
    try {
        const id = getPMDSpriteInfo(species).spriteId;
        const base = `sprites/${id}/`;
        const manifest = (await fetchJson(options.resolveUrl(`${base}manifest.json`))) as PokemonManifest;
        const coats = Object.entries(manifest.variants).map(([key, v]) => ({ ...v.metadata, id: key }));
        const variantId =
            pickSpriteVariant(coats, variant)?.id ??
            (manifest.variants[manifest.default_variant] ? manifest.default_variant : Object.keys(manifest.variants)[0]);
        const chosen = variantId ? manifest.variants[variantId] : undefined;
        if (!chosen) return null;
        const sheet = stillSheet(chosen.animations);
        const files = sheet?.files.Anim;
        if (!sheet || !files) return null;
        const dir = `${base}${chosen.metadata?.path ?? variantId}/`;
        const atlas = (await fetchJson(options.resolveUrl(`${dir}${files.json}`))) as AtlasJson;

        const row: { index: number; rect: FrameRect }[] = [];
        for (const [name, entry] of Object.entries(atlas.frames ?? {})) {
            const at = rowAndFrame(name);
            if (at && at[0] === 0) row.push({ index: at[1], rect: entry.frame });
        }
        if (row.length === 0) return null;
        row.sort((a, b) => a.index - b.index);
        const frames = row.map(r => r.rect);
        return {
            url: options.resolveUrl(`${dir}${files.image}`),
            frames,
            durations: frames.map((_, i) => Math.max(1, sheet.durations?.[i] ?? 10)),
        };
    } catch {
        return null;
    }
}

async function defaultFetchJson(url: string): Promise<unknown> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`sprite fetch failed (${response.status}): ${url}`);
    return response.json();
}
