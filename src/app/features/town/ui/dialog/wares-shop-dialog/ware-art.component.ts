import { ChangeDetectionStrategy, Component, computed, inject, input, resource, signal } from '@angular/core';

import { FurniturePictureComponent } from '../../../../../shared/components/item-icon/furniture-picture.component';
import { ModelPictureService } from '../../../../../shared/components/item-icon/model-picture.service';
import { RoomIconComponent } from '../../../../home/ui/rooms/room-icon/room-icon.component';
import { EmotePreviewComponent } from '../../../../multiplayer/ui/emote-preview/emote-preview.component';
import { WornPreviewComponent } from '../../worn-preview/worn-preview.component';
import type { QuickWare } from './quick-wares';
import type { WaresCounter } from './wares-counter';

/**
 * A ware of the quick shop as a picture, which has to say by itself what it
 * is (owner 2026-12-29: there is no larger one to open): furniture and
 * places as they are, an outfit on the player's own Pokémon, an emote as it
 * plays, a seed as the flower it grows into. Decorative: its name is beside it.
 */
@Component({
    selector: 'app-ware-art',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [EmotePreviewComponent, FurniturePictureComponent, RoomIconComponent, WornPreviewComponent],
    host: { '[class.wide]': 'pictures().length > 1' },
    template: `
        @let it = ware();
        @let from = counter();
        @if (pictures().length) {
            @for (picture of pictures(); track picture) {
                <img alt="" loading="lazy" decoding="async" [src]="picture" (error)="lose(picture)" />
            }
        } @else if (it.picture) {
            <app-room-icon name="sofa" />
        } @else {
            @switch (from.artOf(it.id)) {
                @case ('emote') {
                    <app-emote-preview mode="icon" [emoteId]="it.id" [speaker]="from.speaker()" />
                }
                @case ('worn') {
                    @let drawing = from.drawing(it.id)!;
                    <app-worn-preview layout="front" [piece]="from.worn(it.id)!" [wearer]="from.speaker()">
                        <svg aria-hidden="true" focusable="false" shape-rendering="crispEdges" [attr.viewBox]="'-2 -2 ' + (drawing.w + 4) + ' ' + (drawing.h + 4)">
                            @for (run of drawing.runs; track $index) {
                                <rect [attr.x]="run.x" [attr.y]="run.y" [attr.width]="run.w" height="1" [attr.fill]="run.fill" />
                            }
                        </svg>
                    </app-worn-preview>
                }
                @case ('icon') {
                    @if (bloom.value(); as flower) {
                        <img class="bloom" alt="" [src]="flower" />
                    } @else {
                        <app-furniture-picture [itemId]="it.id" (failed)="from.noIcon(it.id)" />
                    }
                }
                @default {
                    <span class="glyph" aria-hidden="true">{{ from.glyph(it.id) }}</span>
                }
            }
        }
    `,
    styles: [
        `
            :host { flex: none; display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; overflow: hidden; border-radius: var(--ui-radius-md); background: radial-gradient(circle at 50% 40%, rgb(255 255 255 / 0.24), rgb(255 255 255 / 0.05)); --room-icon-size: 28px; }
            /* Places, side by side over the whole of a card. */
            :host(.wide) { width: auto; height: 52px; gap: 2px; }
            :host(.wide) img { flex: 1 1 0; min-width: 0; object-fit: cover; }
            img, svg { width: 100%; height: 100%; object-fit: contain; }
            svg { width: 72%; height: 72%; margin: auto; }
            app-furniture-picture { width: 36px; height: 36px; }
            .glyph { font-size: 1.5rem; line-height: 1.2; }
            app-emote-preview { width: 100%; height: 100%; }
            app-worn-preview { height: 100%; padding: 0; border: 0; background: none; --worn-height: 100%; }
        `,
    ],
})
export class WareArtComponent {
    private readonly models = inject(ModelPictureService);
    readonly ware = input.required<QuickWare>();
    readonly counter = input.required<WaresCounter>();
    /** The pictures that did not come. */
    private readonly lost = signal<ReadonlySet<string>>(new Set());
    protected readonly pictures = computed(() => {
        const { id, picture } = this.ware();
        return (picture ? [picture] : this.counter().pictures(id)).filter(each => !this.lost().has(each));
    });
    /** The flower a seed grows into. The seed itself until it is drawn, and where it cannot be. */
    protected readonly bloom = resource({
        params: () => this.counter().bloom(this.ware().id) ?? undefined,
        loader: ({ params: { species, colour } }) => this.models.flower(species, colour),
    });

    protected lose(picture: string): void {
        this.lost.update(lost => new Set(lost).add(picture));
    }
}
