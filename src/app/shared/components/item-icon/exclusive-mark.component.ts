import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { TypeIconComponent } from '../type-icon/type-icon.component';
import { ExclusiveMarkPreviewService } from './exclusive-mark-preview.service';
import type { ExclusiveMarkPlace } from './exclusive-mark-preview.service';

/**
 * Whom an exclusive item is for, as a small picture: the species' portrait
 * or idle sprite, or the type's icon (`exclusiveItemMark`). A PREVIEW, drawn
 * only while `ExclusiveMarkPreviewService` is on; otherwise the host is empty
 * and takes no room, so a surface places it without asking first.
 *
 * `corner` stands on the bottom right of the nearest positioned box (the
 * icon's); the surface moves whatever else lived there. `beside` is a square
 * in the line, after the name. Sized by `--exclusive-mark-size`.
 *
 * `aria-hidden`: the host control's accessible name says it in words
 * (`ExclusiveMarkPreviewService.labelSuffix`). The item's own icon never waits for
 * it: the picture is asked for once this is drawn, and appears when it lands.
 */
@Component({
    selector: 'app-exclusive-mark',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [TypeIconComponent],
    host: {
        'aria-hidden': 'true',
        '[class.corner]': "place() === 'corner'",
        '[class.framed]': 'framed()',
        '[class.empty]': 'type() === null && url() === null',
    },
    template: `
        @if (type(); as type) {
        <app-type-icon [type]="type" />
        } @else if (url(); as url) {
        <img alt="" [src]="url" />
        }
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex: none;
                box-sizing: border-box;
                width: var(--exclusive-mark-size, 1.2em);
                height: var(--exclusive-mark-size, 1.2em);
                --type-icon-size: var(--exclusive-mark-size, 1.2em);
                --type-icon-pixel-size: var(--exclusive-mark-size, 1.2em);
                image-rendering: pixelated;
            }

            :host(.empty) {
                display: none;
            }

            :host(.corner) {
                position: absolute;
                right: var(--exclusive-mark-inset, -4px);
                bottom: var(--exclusive-mark-inset, -4px);
                pointer-events: none;
            }

            /* A portrait is a full square of color, so it takes an edge that
               parts it from the icon under it. */
            :host(.framed) {
                outline: 1px solid rgba(0, 0, 0, 0.85);
                background: rgba(12, 18, 38, 0.98);
            }

            img {
                display: block;
                width: 100%;
                height: 100%;
                object-fit: contain;
            }

            /* The sprite has no square of its own: a dark edge around its
               outline keeps it off the icon. */
            :host(.corner:not(.framed)) img {
                filter: drop-shadow(0 0 1px #000) drop-shadow(0 0 1px #000);
            }
        `,
    ],
})
export class ExclusiveMarkComponent {
    private readonly preview = inject(ExclusiveMarkPreviewService);

    readonly itemId = input.required<string | null>();
    readonly place = input.required<ExclusiveMarkPlace>();

    private readonly mark = computed(() => this.preview.markAt(this.itemId(), this.place()));
    private readonly species = computed(() => {
        const mark = this.mark();
        return mark?.kind === 'species' ? mark.species : null;
    });
    protected readonly type = computed(() => {
        const mark = this.mark();
        return mark?.kind === 'type' ? mark.type : null;
    });
    protected readonly url = computed(() => {
        const species = this.species();
        return species === null ? null : this.preview.url(species);
    });
    protected readonly framed = computed(() => this.species() !== null && this.preview.style() !== 'sprite');

    constructor() {
        effect(() => {
            const species = this.species();
            if (species !== null) this.preview.load(species);
        });
    }
}
