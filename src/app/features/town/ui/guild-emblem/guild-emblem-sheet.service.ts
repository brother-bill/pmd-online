import { Injectable, inject, signal } from '@angular/core';
import { GUILD_EMBLEM_SHAPES, GUILD_EMBLEM_SYMBOLS, type GuildEmblemColor } from '@singularity/pmd-contracts';
import { AssetService } from '../../../../core/services/asset.service';
import {
    GUILD_EMBLEM_ART_SIZES,
    GUILD_EMBLEM_KEYS,
    GUILD_EMBLEM_STRIPS,
    guildEmblemRamp,
    hexRgb,
    type GuildEmblemArtSize,
    type GuildEmblemStripKind,
} from '../../config/guild-emblem-art';

/** How many cells each strip holds: one a part, in the contract's order. */
export const GUILD_EMBLEM_STRIP_CELLS: Readonly<Record<GuildEmblemStripKind, number>> = {
    shapes: GUILD_EMBLEM_SHAPES.length,
    symbols: GUILD_EMBLEM_SYMBOLS.length,
};

const KEY_LIGHT = hexRgb(GUILD_EMBLEM_KEYS.light);
const KEY_BASE = hexRgb(GUILD_EMBLEM_KEYS.base);
const KEY_SHADE = hexRgb(GUILD_EMBLEM_KEYS.shade);

function isKey(data: ArrayLike<number>, at: number, key: readonly [number, number, number]): boolean {
    return data[at] === key[0] && data[at + 1] === key[1] && data[at + 2] === key[2];
}

/**
 * Redraws one cell's body keys in a swatch's ramp, in place: light, base and
 * shade become the swatch's three steps; the outline, the rim and
 * transparency stay as they are. Pure, so the spec runs it on the fixture
 * strips' own pixels.
 */
export function recolorGuildEmblemPixels(data: Uint8ClampedArray | Uint8Array, color: GuildEmblemColor): void {
    const ramp = guildEmblemRamp(color);
    for (let at = 0; at < data.length; at += 4) {
        if (data[at + 3] === 0) continue;
        const to = isKey(data, at, KEY_LIGHT) ? ramp.light : isKey(data, at, KEY_BASE) ? ramp.base : isKey(data, at, KEY_SHADE) ? ramp.shade : null;
        if (!to) continue;
        data[at] = to[0];
        data[at + 1] = to[1];
        data[at + 2] = to[2];
    }
}

/**
 * The guild emblem's pixel art (`docs/art/orders/2026-12-14-guild-emblem-parts.md`):
 * the four strips, loaded once per app, and each part redrawn in a swatch
 * on a canvas and kept, one image per (part, size, color).
 *
 * Until every strip has loaded, `ready` is false and every emblem draws the
 * vector stand-in (`guild-emblem-art.ts`); a strip that never loads (offline,
 * a 404, a short image) keeps it that way for good. So does a browser whose
 * canvas cannot be read back: `part` answers null and the emblem stays
 * vector.
 */
@Injectable({ providedIn: 'root' })
export class GuildEmblemSheetService {
    private readonly assets = inject(AssetService);
    private readonly images = new Map<string, HTMLImageElement>();
    private readonly parts = new Map<string, string | null>();
    private readonly loaded = signal(false);
    readonly ready = this.loaded.asReadonly();

    constructor() {
        if (typeof Image === 'undefined') return;
        const strips = (Object.keys(GUILD_EMBLEM_STRIPS) as GuildEmblemStripKind[]).flatMap(kind =>
            GUILD_EMBLEM_ART_SIZES.map(size => ({ kind, size, url: this.assets.getAssetUrl(GUILD_EMBLEM_STRIPS[kind][size]) })),
        );
        if (strips.some(strip => !strip.url)) return;
        let pending = strips.length;
        for (const { kind, size, url } of strips) {
            const image = new Image();
            // The CDN answers with `Access-Control-Allow-Origin: *`; without
            // this the canvas is tainted and the keys cannot be read back.
            image.crossOrigin = 'anonymous';
            image.onload = () => {
                if (image.naturalWidth < size * GUILD_EMBLEM_STRIP_CELLS[kind] || image.naturalHeight < size) return;
                this.images.set(`${kind}:${size}`, image);
                pending -= 1;
                if (pending === 0) this.loaded.set(true);
            };
            image.src = url;
        }
    }

    /**
     * One part in one swatch, as an image URL, drawn once and kept; null
     * before `ready`, or when the canvas cannot be read back.
     */
    part(kind: GuildEmblemStripKind, cell: number, size: GuildEmblemArtSize, color: GuildEmblemColor): string | null {
        const image = this.images.get(`${kind}:${size}`);
        if (!image || cell < 0 || cell >= GUILD_EMBLEM_STRIP_CELLS[kind]) return null;
        const key = `${kind}:${cell}:${size}:${color}`;
        const known = this.parts.get(key);
        if (known !== undefined) return known;
        const drawn = this.draw(image, cell, size, color);
        this.parts.set(key, drawn);
        return drawn;
    }

    /**
     * One cell's pixels as the strip holds them, in the art's five values,
     * for a picture that colors them its own way (`guild-banner.ts`); null as
     * `part` is.
     */
    cell(kind: GuildEmblemStripKind, cell: number, size: GuildEmblemArtSize): Uint8ClampedArray | null {
        const image = this.images.get(`${kind}:${size}`);
        if (!image || cell < 0 || cell >= GUILD_EMBLEM_STRIP_CELLS[kind]) return null;
        try {
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const context = canvas.getContext('2d');
            if (!context) return null;
            context.drawImage(image, cell * size, 0, size, size, 0, 0, size, size);
            return context.getImageData(0, 0, size, size).data;
        } catch {
            return null;
        }
    }

    private draw(image: HTMLImageElement, cell: number, size: GuildEmblemArtSize, color: GuildEmblemColor): string | null {
        try {
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const context = canvas.getContext('2d');
            if (!context) return null;
            context.imageSmoothingEnabled = false;
            context.drawImage(image, cell * size, 0, size, size, 0, 0, size, size);
            const pixels = context.getImageData(0, 0, size, size);
            recolorGuildEmblemPixels(pixels.data, color);
            context.putImageData(pixels, 0, 0);
            return canvas.toDataURL('image/png');
        } catch {
            // A tainted canvas (a CDN that dropped its CORS header) cannot be
            // read back: this part stays the vector drawing.
            return null;
        }
    }
}
