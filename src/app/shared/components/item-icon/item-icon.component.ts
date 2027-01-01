import {
    ChangeDetectionStrategy,
    Component,
    booleanAttribute,
    computed,
    inject,
    input,
    linkedSignal,
    output,
} from '@angular/core';
import { AssetService } from '../../../core/services/asset.service';
import { itemIconChain } from '../../lib/items/item-icon';
import { LostPictures } from './lost-pictures';

/**
 * An item's icon, drawn from `itemIconChain()` — the furniture piece's own
 * `objects/` art when it has some, its `item/` sprite otherwise (owner
 * request 2026-10-04). Every Angular surface that shows an item as a picture
 * draws this, so a new kind of icon is one edit to the chain and not one per
 * dialog.
 *
 * Fitting, for both shapes: nearest-neighbour, centred, aspect kept. A still
 * is `object-fit: contain` in the whole box. A strip shows frame 0 only: the
 * window is the largest square the box holds (`cqmin`, hence the size
 * container on the host) and the strip is scaled to that square's height,
 * so its first square frame fills the window and the rest is clipped off.
 *
 * The HOST must be given a size by the consumer (every caller sets
 * `width`/`height` on it already): a size container cannot be sized by its
 * content.
 *
 * A link that fails to load walks to the next one; a broken-image mark is
 * never shown. When there is no picture left, or there never was one:
 *
 * - With `standIn`, what the host writes inside is drawn in the icon's place
 *   (a "?" in storage, a parcel at a counter) and the icon's own box is gone,
 *   as if the host had written its stand-in there. Nothing written, nothing
 *   drawn:
 *
 *   ```html
 *   <app-item-icon standIn class="art" [itemId]="id"><span class="art glyph">?</span></app-item-icon>
 *   ```
 *
 *   The dialog's other icons of that item follow at once (`LostPictures`).
 * - Without it, the box stays and is empty, so nothing beside it moves.
 *   `failed` fires once when a chain runs out, never for an EMPTY one: ask
 *   `hasItemIcon()` first.
 */
@Component({
    selector: 'app-item-icon',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[style.display]': "standIn() && !icon() ? 'contents' : null" },
    template: `
        @if (icon(); as current) { @if (current.strip) {
        <span class="frame">
            <img class="strip" alt="" [attr.loading]="lazy() ? 'lazy' : null" [src]="url(current.path)" (error)="next()" />
        </span>
        } @else {
        <img class="still" alt="" [attr.loading]="lazy() ? 'lazy' : null" [src]="url(current.path)" (error)="next()" />
        } } @else if (standIn()) {
        <ng-content />
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                align-items: center;
                justify-content: center;
                overflow: hidden;
                container-type: size;
                image-rendering: pixelated;
            }

            img {
                display: block;
                image-rendering: pixelated;
            }

            .still {
                width: 100%;
                height: 100%;
                object-fit: contain;
            }

            .frame {
                flex: 0 0 auto;
                width: 100cqmin;
                height: 100cqmin;
                overflow: hidden;
            }

            .strip {
                width: auto;
                max-width: none;
                height: 100%;
            }
        `,
    ],
})
export class ItemIconComponent {
    private readonly assets = inject(AssetService);
    private readonly lost = inject(LostPictures);

    readonly itemId = input.required<string>();
    /** Load the picture when it nears the screen: for a long list that scrolls. */
    readonly lazy = input(false, { transform: booleanAttribute });

    /** With no picture to draw, draw what is written inside, and no box. */
    readonly standIn = input(false, { transform: booleanAttribute });

    /** Every link failed. */
    readonly failed = output<void>();

    private readonly chain = computed(() => itemIconChain(this.itemId()));

    /** Which link is showing; back to the best one whenever the id changes. */
    private readonly link = linkedSignal({ source: this.chain, computation: () => 0 });

    protected readonly icon = computed(() =>
        this.standIn() && this.lost.has(this.itemId()) ? undefined : this.chain()[this.link()],
    );

    protected url(path: string): string {
        return this.assets.getAssetUrl(path);
    }

    protected next(): void {
        const at = this.link() + 1;
        this.link.set(at);
        if (at < this.chain().length) return;
        if (this.standIn()) this.lost.add(this.itemId());
        this.failed.emit();
    }
}
