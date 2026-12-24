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
 * A link that fails to load walks to the next one. When the chain runs out,
 * `failed` fires once and the host draws its own stand-in (a "?" in storage,
 * a glyph at the counter); this component never shows a broken-image mark.
 * An id with an EMPTY chain draws nothing and fires nothing — the host asks
 * `hasItemIcon()` first and never mounts one for it.
 */
@Component({
    selector: 'app-item-icon',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (icon(); as current) { @if (current.strip) {
        <span class="frame">
            <img class="strip" alt="" [attr.loading]="lazy() ? 'lazy' : null" [src]="url(current.path)" (error)="next()" />
        </span>
        } @else {
        <img class="still" alt="" [attr.loading]="lazy() ? 'lazy' : null" [src]="url(current.path)" (error)="next()" />
        } }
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

    readonly itemId = input.required<string>();
    /** Load the picture when it nears the screen: for a long list that scrolls. */
    readonly lazy = input(false, { transform: booleanAttribute });

    /** Every link failed, or there were none: the host draws its stand-in. */
    readonly failed = output<void>();

    private readonly chain = computed(() => itemIconChain(this.itemId()));

    /** Which link is showing; back to the best one whenever the id changes. */
    private readonly link = linkedSignal({ source: this.chain, computation: () => 0 });

    protected readonly icon = computed(() => this.chain()[this.link()]);

    protected url(path: string): string {
        return this.assets.getAssetUrl(path);
    }

    protected next(): void {
        const at = this.link() + 1;
        this.link.set(at);
        if (at >= this.chain().length) this.failed.emit();
    }
}
