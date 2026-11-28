import type Phaser from 'phaser';
import { TEXTURE_FILTER } from '../../../shared/lib/lighting/lighting-textures';
import { loadStoryImage } from './story-backdrops';

/**
 * The festival lanterns' art (owner, R14 point 30: "the floating lanterns
 * look really ugly, they are just circles and rectangle shapes … we have
 * plenty of nice lanterns").
 *
 * The stand-in is the paper lantern the furniture already ships
 * (`Lantern_Paper.None`, the objects sheet, furniture row `lantern_paper`):
 * a red paper lantern with a gold cap and base and a candle lit inside. It
 * is drawn for hanging, so the lanterns use its BODY only (`body`): the
 * hook above and the handle below are cut off, and what is left floats.
 *
 * A blank lantern (Jirachi's and the Partner's, doc 68 A2-4b; Nib's in
 * A4-4a) is the same art with its red paper baked white
 * (`blankLanternPixels`), once per texture manager. A tint cannot do that:
 * a multiply only darkens red, and an add or a screen lifts the outline
 * with the paper.
 *
 * The glow is a soft round falloff painted once (`lanternGlowTexture`),
 * drawn additively and tinted the lantern's light, so a lantern lights the
 * water round it rather than sitting in a flat disc.
 */
export const LANTERN_ART = {
    /** The CDN key of the stand-in sheet (24x33). */
    path: 'objects/Lantern_Paper.None.png',
    texture: 'story-lantern-paper',
    /** The baked white-paper copy of the body. */
    blankTexture: 'story-lantern-paper-blank',
    /** The body's frame on the sheet: the cap, the paper and the base, no hook or handle (source px). */
    frame: 'float',
    body: { x: 2, y: 6, width: 20, height: 20 },
    glowTexture: 'story-lantern-glow',
    /** The glow texture's side, px: it is drawn scaled, linear, so a small one is enough. */
    glowSize: 32,
    loadTimeoutMs: 6000,
} as const;

/**
 * ART BRIEF (not made yet; the stand-in above is drawn until it is). Two
 * PixelLab sprites, each on the objects sheet:
 *
 * - a lantern on water: a square paper lantern on a wooden float, 16x16,
 *   four frames of its candle flickering (the paper's light steps, the
 *   outline holds), a blank (white paper) and a named (warm paper, one
 *   stroke of ink) version side by side;
 * - a sky lantern: a paper wish lantern rising, 12x16, three frames of the
 *   flame at its open base.
 *
 * Palette from `LANTERN_PALETTE` (`lantern-flame.ts`): paper 0xffc46b, blank paper
 * 0xfff4dc, ink 0x6a3b1a, the frame and outline 0x2b2118, light 0xffe2a8.
 * Flip the row to shipped once both keys answer on the CDN, then point
 * `LANTERN_ART.path` and the lake's sky lanterns (`lakeside-sky-lanterns.ts`)
 * at them. Never put these keys on `PENDING_UPLOAD`.
 */
export const LANTERN_ART_BRIEF = {
    shipped: false,
    water: 'objects/Lantern_Water.None.png',
    sky: 'objects/Lantern_Sky.None.png',
} as const;

/** What `setLanterns` draws a lantern with: the body's texture and frame, and the white-paper copy when it baked. */
export interface LanternArt {
    readonly texture: string;
    readonly frame: string;
    /** The white-paper body (one frame, `__BASE`); null when it could not be baked (the red one stands in). */
    readonly blank: string | null;
    readonly width: number;
    readonly height: number;
}

/**
 * The art if it is in the cache now (with its body frame, and the white
 * copy baked if it can be), null when it can never be (a scene double with
 * no loader), undefined when it has to be loaded first.
 */
export function peekLanternArt(scene: Phaser.Scene): LanternArt | null | undefined {
    const host = scene as unknown as { assetUrl?: unknown };
    if (typeof host.assetUrl !== 'function' || !scene.load || !scene.textures) return null;
    if (!scene.textures.exists(LANTERN_ART.texture)) return undefined;
    return prepareLanternArt(scene);
}

/**
 * Load the stand-in art (once per texture manager; a later call is the
 * cache's). Null when the sheet does not come (a 404, the timeout, a
 * scene with no loader), and the lanterns are drawn as shapes. Never
 * rejects.
 */
export async function loadLanternArt(scene: Phaser.Scene): Promise<LanternArt | null> {
    const peeked = peekLanternArt(scene);
    if (peeked !== undefined) return peeked;
    const loaded = await loadStoryImage(scene, LANTERN_ART.texture, LANTERN_ART.path, LANTERN_ART.loadTimeoutMs);
    return loaded && scene.textures.exists(LANTERN_ART.texture) ? prepareLanternArt(scene) : null;
}

function prepareLanternArt(scene: Phaser.Scene): LanternArt | null {
    try {
        const texture = scene.textures.get(LANTERN_ART.texture);
        const { x, y, width, height } = LANTERN_ART.body;
        if (!texture.has(LANTERN_ART.frame)) texture.add(LANTERN_ART.frame, 0, x, y, width, height);
        return { texture: LANTERN_ART.texture, frame: LANTERN_ART.frame, blank: bakeBlankLantern(scene, texture), width, height };
    } catch {
        return null;
    }
}

/** The white-paper body as its own texture; null when the sheet cannot be read back (the red one stands in). */
function bakeBlankLantern(scene: Phaser.Scene, source: Phaser.Textures.Texture): string | null {
    if (scene.textures.exists(LANTERN_ART.blankTexture)) return LANTERN_ART.blankTexture;
    if (typeof document === 'undefined') return null;
    const { x, y, width, height } = LANTERN_ART.body;
    try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(source.getSourceImage() as CanvasImageSource, x, y, width, height, 0, 0, width, height);
        const pixels = ctx.getImageData(0, 0, width, height);
        pixels.data.set(blankLanternPixels(pixels.data));
        ctx.putImageData(pixels, 0, 0);
        const baked = scene.textures.addCanvas(LANTERN_ART.blankTexture, canvas);
        if (!baked) return null;
        baked.setFilter(TEXTURE_FILTER.nearest);
        return LANTERN_ART.blankTexture;
    } catch {
        // A tainted or refused readback: the red paper stands in for the white.
        return null;
    }
}

/** The white paper a blank lantern is baked to (`LANTERN.blank`). */
const BLANK_PAPER = { r: 0xff, g: 0xf4, b: 0xdc } as const;

/**
 * Bake the stand-in's red paper white, keeping its shading: every opaque,
 * red-dominant, bright-enough pixel (the paper and its shadow, not the gold
 * cap, the orange ribs, the candle's light or the near-black outline) takes
 * the blank paper's colour at the pixel's own lightness. Pure, so a spec
 * reads it without a canvas.
 */
export function blankLanternPixels(data: Uint8ClampedArray): Uint8ClampedArray {
    const out = new Uint8ClampedArray(data);
    for (let i = 0; i < out.length; i += 4) {
        const r = out[i], g = out[i + 1], b = out[i + 2], a = out[i + 3];
        if (a === 0 || r < 100 || g > r * 0.45 || b > r * 0.45) continue;
        const lightness = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
        const shade = Math.min(1, 0.5 + lightness * 1.1);
        out[i] = Math.round(BLANK_PAPER.r * shade);
        out[i + 1] = Math.round(BLANK_PAPER.g * shade);
        out[i + 2] = Math.round(BLANK_PAPER.b * shade);
    }
    return out;
}

/**
 * The glow's falloff, white (each lantern tints it its light): painted once
 * per texture manager, linear, so drawn large it stays soft. Null where
 * there is no canvas or no texture manager (a scene double), and the glow
 * is a plain circle there.
 */
export function lanternGlowTexture(scene: Phaser.Scene): string | null {
    const textures = scene.textures as Phaser.Textures.TextureManager | undefined;
    if (!textures?.addCanvas || typeof document === 'undefined') return null;
    if (textures.exists(LANTERN_ART.glowTexture)) return LANTERN_ART.glowTexture;
    try {
        const size = LANTERN_ART.glowSize;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        gradient.addColorStop(0, 'rgba(255,255,255,1)');
        gradient.addColorStop(0.35, 'rgba(255,255,255,0.55)');
        gradient.addColorStop(0.7, 'rgba(255,255,255,0.15)');
        gradient.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, size, size);
        const texture = textures.addCanvas(LANTERN_ART.glowTexture, canvas);
        if (!texture) return null;
        texture.setFilter(TEXTURE_FILTER.linear);
        return LANTERN_ART.glowTexture;
    } catch {
        return null;
    }
}
