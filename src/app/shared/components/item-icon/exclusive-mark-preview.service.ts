import { Injectable, inject, isDevMode, signal } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { exclusiveItemMark, exclusiveMarkWords } from '../../lib/items/exclusive-item-mark';
import type { ExclusiveItemMark } from '../../lib/items/exclusive-item-mark';
import { idleFrameUrl } from '../../lib/sprites/idle-frame';
import { AssetService } from '../../../core/services/asset.service';
import { PortraitLoaderService } from '../../lib/portraits/portrait-loader.service';
import { speciesPortrait } from '../../lib/portraits/species-portrait';
import { SpeciesArtCache } from '../species-art-note/species-art-cache';

/**
 * The three ways to say whom an exclusive item is for (owner 2026-12-22),
 * and none:
 *
 * - `portrait` (A): the species' portrait in the icon's bottom right corner;
 * - `sprite` (B): the species' idle sprite there, one still frame;
 * - `beside` (C): nothing on the icon, the portrait beside the item's name.
 *
 * A type item shows its type's icon in the same place in all three.
 */
export type ExclusiveMarkStyle = 'off' | 'portrait' | 'sprite' | 'beside';

/** Where a surface draws a mark: on the icon's corner, or beside the name. */
export type ExclusiveMarkPlace = 'corner' | 'beside';

/**
 * The switch the owner's preview runs on. `off` everywhere, and only
 * `__pmdTestApi.useExclusiveMarkPreview` turns it on, in a dev or e2e build:
 * no player can reach a mark, and with it off nothing is requested.
 *
 * It also holds the pictures, once per species for the whole game. A mark
 * asks for its picture when it is first drawn, and every list that draws one
 * is windowed, so only the page on screen is ever asked for.
 */
@Injectable({ providedIn: 'root' })
export class ExclusiveMarkPreviewService {
    private readonly assets = inject(AssetService);
    private readonly portraits = new SpeciesArtCache(inject(PortraitLoaderService));
    private readonly sprites = signal<ReadonlyMap<string, string | null>>(new Map());
    private readonly askedSprites = new Set<string>();
    private readonly current = signal<ExclusiveMarkStyle>('off');
    readonly style = this.current.asReadonly();

    /** Refused outside a dev build and the e2e build's `debugHooks`, as `WorldConfigService.useTestRelay` is. */
    use(style: ExclusiveMarkStyle): void {
        if (!isDevMode() && !environment.debugHooks) {
            throw new Error('ExclusiveMarkPreviewService.use: debug hooks only');
        }
        this.current.set(style);
    }

    /** The mark `place` draws for an item id, or null for none. */
    markAt(itemId: string | null, place: ExclusiveMarkPlace): ExclusiveItemMark | null {
        const style = this.current();
        if (itemId === null || style === 'off') return null;
        return (style === 'beside') === (place === 'beside') ? exclusiveItemMark(itemId) : null;
    }

    /**
     * `, for the Bulbasaur line`: what the item's accessible name adds, in
     * the host's own translate call. '' with the preview off, and for any
     * other item.
     */
    labelSuffix(itemId: string, t: (key: string, params?: Record<string, string>) => string): string {
        const mark = this.current() === 'off' ? null : exclusiveItemMark(itemId);
        return mark ? `, ${exclusiveMarkWords(mark, t)}` : '';
    }

    /** Ask for a species' picture, once. Never throws: with no picture the mark is not drawn. */
    load(species: string): void {
        if (this.current() !== 'sprite') {
            void this.portraits.load([speciesPortrait(species)]);
            return;
        }
        if (this.askedSprites.has(species)) return;
        this.askedSprites.add(species);
        void idleFrameUrl(species, path => this.assets.getAssetUrl(path)).then(url =>
            this.sprites.update(map => new Map(map).set(species, url)),
        );
    }

    /** The picture asked for with `load`, or null while it loads and when there is none. */
    url(species: string): string | null {
        if (this.current() === 'sprite') return this.sprites().get(species) ?? null;
        return this.portraits.url(speciesPortrait(species));
    }
}
