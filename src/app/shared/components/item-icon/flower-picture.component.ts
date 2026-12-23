import { ChangeDetectionStrategy, Component, inject, input, resource } from '@angular/core';
import type { FlowerColour, FlowerSpecies } from '../../config/flower-genetics';
import { ModelPictureService } from './model-picture.service';

/**
 * A garden flower in bloom, in one of its colors, as the camp's 3D stands it
 * (`ModelPictureService.flower`). A color the garden has not grown yet
 * (`known` false) is the same flower as a plain pale shape, so nothing is given
 * away. Decoration only: whoever shows it says the color and its state in
 * words. Without a picture (no WebGL, no file) the space stays empty. The
 * host is sized by its consumer.
 */
@Component({
    selector: 'app-flower-picture',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { 'aria-hidden': 'true' },
    template: `
        @if (picture.value(); as url) {
        <img [src]="url" alt="" [class.unknown]="!known()" />
        }
    `,
    styles: [
        `
            :host {
                display: block;
            }

            img {
                display: block;
                width: 100%;
                height: 100%;
                object-fit: contain;
                image-rendering: auto;
            }

            img.unknown {
                filter: brightness(0) invert(1);
                opacity: 0.28;
            }
        `,
    ],
})
export class FlowerPictureComponent {
    private readonly pictures = inject(ModelPictureService);

    readonly species = input.required<FlowerSpecies>();
    readonly colour = input.required<FlowerColour>();
    readonly known = input(true);

    protected readonly picture = resource({
        // A plain shape has no color to show, so every one of a species is one picture.
        params: () => ({ species: this.species(), colour: this.known() ? this.colour() : null }),
        loader: ({ params }) => this.pictures.flower(params.species, params.colour),
    });
}
