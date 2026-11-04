import { Injectable, inject, signal } from '@angular/core';
import { AssetService } from '../../../core/services/asset.service';
import { TYPE_COLOURS } from '../../config/type-colours.config';

/**
 * The pixel type icons (art pass 2, 2026-11-04): one 16×16 cell per type in
 * a single strip, `TYPE_ICON_ORDER` left to right, the question mark last.
 * Original designs made with PixelLab for this game (a flame, a drop, a
 * leaf…), not the series' type marks. Served from the CDN's `ui/` prefix.
 */
export const TYPE_ICON_SHEET_PATH = 'ui/type-icons.png';

/** The sheet's cell size, in art pixels. */
export const TYPE_ICON_CELL_PX = 16;

/** The strip's order: every type the chip palette knows, then `???`. */
export const TYPE_ICON_ORDER: readonly string[] = [...Object.keys(TYPE_COLOURS), '???'];

/** A type's cell on the strip; anything unlisted is the question mark (the last cell). */
export function typeIconCell(type: string): number {
    const index = TYPE_ICON_ORDER.indexOf(type);
    return index >= 0 && index < TYPE_ICON_ORDER.length - 1 ? index : TYPE_ICON_ORDER.length - 1;
}

/**
 * Loads the strip once per app. Until it has loaded (or when it never does:
 * not on the CDN yet, offline), `ready` stays false and every icon keeps
 * drawing its vector glyph.
 */
@Injectable({ providedIn: 'root' })
export class TypeIconSheetService {
    private readonly assets = inject(AssetService);
    readonly url = this.assets.getAssetUrl(TYPE_ICON_SHEET_PATH);
    private readonly loaded = signal(false);
    readonly ready = this.loaded.asReadonly();

    constructor() {
        if (typeof Image === 'undefined' || !this.url) return;
        const image = new Image();
        image.onload = () => this.loaded.set(image.naturalWidth >= TYPE_ICON_CELL_PX * TYPE_ICON_ORDER.length);
        image.src = this.url;
    }
}
