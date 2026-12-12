import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { ItemIconComponent } from '../../../shared/components/item-icon/item-icon.component';
import { PortraitLoaderService } from '../../../shared/lib/portraits/portrait-loader.service';
import { loadSpeciesPortraitUrl, speciesPortrait } from '../../../shared/lib/portraits/species-portrait';
import type { WikiArt } from '../wiki.models';

/**
 * One picture from the game's own art on the wiki (`WikiArt`): an item's
 * icon through `ItemIconComponent`, or a species' portrait through
 * `loadSpeciesPortraitUrl`. It always stands beside its name in words, so
 * it is decoration for a screen reader (`aria-hidden`, empty alt). A
 * portrait that cannot be found leaves the box empty: the name beside it
 * still says who it is.
 *
 * The host is a fixed square (`size`, in em), so nothing shifts when a
 * portrait arrives.
 */
@Component({
    selector: 'app-wiki-art',
    imports: [ItemIconComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { 'aria-hidden': 'true', '[style.--wiki-art-size]': "size() + 'em'" },
    template: `
        @switch (art().kind) {
            @case ('item') { <app-item-icon class="icon" [itemId]="itemId()" /> }
            @case ('species') { @if (portrait(); as url) { <img class="face" alt="" [src]="url" /> } }
        }
    `,
    styles: [`
        :host {
            display: inline-flex;
            flex: 0 0 auto;
            width: var(--wiki-art-size);
            height: var(--wiki-art-size);
            vertical-align: middle;
            image-rendering: pixelated;
        }
        .icon { width: 100%; height: 100%; }
        .face { display: block; width: 100%; height: 100%; object-fit: contain; image-rendering: pixelated; }
    `],
})
export class WikiArtComponent {
    readonly art = input.required<WikiArt>();
    /** The square's side, in em of the surrounding text. */
    readonly size = input(1.5);

    private readonly portraits = inject(PortraitLoaderService);
    protected readonly portrait = signal<string | null>(null);

    protected itemId(): string {
        const art = this.art();
        return art.kind === 'item' ? art.itemId : '';
    }

    constructor() {
        effect(onCleanup => {
            const art = this.art();
            this.portrait.set(null);
            if (art.kind !== 'species') return;
            let live = true;
            onCleanup(() => { live = false; });
            // Best-effort, like every static face: null keeps the box empty.
            void loadSpeciesPortraitUrl(this.portraits, speciesPortrait(art.species)).then(url => {
                if (live) this.portrait.set(url);
            });
        });
    }
}
