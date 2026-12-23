import { ChangeDetectionStrategy, Component, computed, inject, input, output, resource } from '@angular/core';
import { ItemIconComponent } from './item-icon.component';
import { ModelPictureService, pictureModelId } from './model-picture.service';

/**
 * An item as the 3D home shows it: a furniture piece's own model, drawn once
 * (`ModelPictureService`). A flat piece (a rug, a poster) and anything that
 * is not furniture is its icon, as everywhere (`app-item-icon`), and so is a
 * model that cannot be drawn here. Nothing is shown while a model is on its
 * way, rather than a sprite that then changes. The host is sized by its
 * consumer, as the icon's is.
 */
@Component({
    selector: 'app-furniture-picture',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent],
    host: { '[attr.data-picture]': 'shows()' },
    template: `
        @if (model.value(); as url) {
        <img [src]="url" alt="" />
        } @else if (shows() === 'icon') {
        <app-item-icon [itemId]="itemId()" (failed)="failed.emit()" />
        }
    `,
    styles: [
        `
            :host {
                display: block;
            }

            img,
            app-item-icon {
                display: block;
                width: 100%;
                height: 100%;
            }

            /* A smooth 3D picture, inside a tile that draws pixel art. */
            img {
                object-fit: contain;
                image-rendering: auto;
            }
        `,
    ],
})
export class FurniturePictureComponent {
    private readonly pictures = inject(ModelPictureService);

    readonly itemId = input.required<string>();
    /** No picture and no icon either: the host draws its stand-in. */
    readonly failed = output<void>();

    protected readonly model = resource({
        params: () => (pictureModelId(this.itemId()) ? this.itemId() : undefined),
        loader: ({ params }) => this.pictures.picture(params),
    });

    protected readonly shows = computed(() => {
        if (!pictureModelId(this.itemId())) return 'icon';
        if (this.model.isLoading()) return 'loading';
        return this.model.value() ? 'model' : 'icon';
    });
}
