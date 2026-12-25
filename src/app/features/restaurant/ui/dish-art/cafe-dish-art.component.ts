import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { AssetService } from '../../../../core/services/asset.service';
import { getDish } from '../../../../shared/config/cafe/recipes.config';
import { hudDishIcon } from '../hud/restaurant-hud.model';

/**
 * A dish's picture beside its name: the one the order tickets and the
 * Recipes page show (`hudDishIcon`), on the café's parchment. Decoration, so
 * hidden from a screen reader, and one that does not load leaves the plate
 * empty rather than the browser's broken-image box. `--cafe-dish-size`
 * is its size.
 */
@Component({
    selector: 'app-cafe-dish-art',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { 'aria-hidden': 'true' },
    template: `
        @if (src(); as url) {
            <img [src]="url" alt="" (error)="src.set(null)" />
        }
    `,
    styles: [
        `
            :host {
                display: block;
                flex: none;
                box-sizing: border-box;
                width: var(--cafe-dish-size, 24px);
                height: var(--cafe-dish-size, 24px);
                padding: 1px;
                border: 1px solid #583818;
                border-radius: 3px;
                background: #f0d898;
            }
            img {
                display: block;
                width: 100%;
                height: 100%;
                object-fit: contain;
                image-rendering: pixelated;
            }
        `,
    ],
})
export class CafeDishArtComponent {
    private readonly assets = inject(AssetService);

    /** The dish's id (`recipes.config.ts`). */
    readonly dish = input.required<string>();
    private readonly url = computed(() => {
        const dish = getDish(this.dish());
        return dish ? this.assets.getAssetUrl(hudDishIcon(dish)) : null;
    });
    /** Its picture's address; null once it failed to load. */
    protected readonly src = linkedSignal(() => this.url());
}
