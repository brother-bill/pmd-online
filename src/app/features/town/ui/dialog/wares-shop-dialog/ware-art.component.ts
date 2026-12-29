import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

import { FlowerPictureComponent } from '../../../../../shared/components/item-icon/flower-picture.component';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { PiecePreviewComponent } from '../../../../home/ui/rooms/piece-preview/piece-preview.component';
import { RoomIconComponent } from '../../../../home/ui/rooms/room-icon/room-icon.component';
import { EmotePreviewComponent } from '../../../../multiplayer/ui/emote-preview/emote-preview.component';
import { WornPreviewComponent } from '../../worn-preview/worn-preview.component';
import type { QuickWare } from './quick-wares';
import type { WaresCounter } from './wares-counter';

/**
 * A ware of the quick shop as a picture: small on its tile, or large in the
 * preview panel, where furniture is in 3D, an outfit is worn, an emote is
 * played and a seed is in bloom. Decorative: its name is beside it.
 */
@Component({
    selector: 'app-ware-art',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [EmotePreviewComponent, FlowerPictureComponent, ItemIconComponent, PiecePreviewComponent, RoomIconComponent, WornPreviewComponent],
    host: { '[class.large]': 'large()' },
    template: `
        @let it = ware();
        @let from = counter();
        @if (it.picture; as picture) {
            @if (large() && it.piece) {
                <app-piece-preview class="whole" [piece]="it.piece" [picture]="picture" />
            } @else if (broken() === picture) {
                <app-room-icon name="sofa" />
            } @else {
                <img alt="" width="64" height="64" loading="lazy" decoding="async" [src]="picture" (error)="broken.set(picture)" />
            }
        } @else {
            @switch (from.artOf(it.id)) {
                @case ('emote') {
                    <app-emote-preview [mode]="large() ? 'stage' : 'icon'" [play]="large()" [emoteId]="it.id" [speaker]="from.speaker()" />
                }
                @case ('worn') {
                    @let drawing = from.drawing(it.id)!;
                    @if (large()) {
                        <app-worn-preview class="whole" layout="rows" [piece]="from.worn(it.id)!" [wearer]="from.speaker()" />
                    } @else {
                        <svg aria-hidden="true" focusable="false" shape-rendering="crispEdges" [attr.viewBox]="'-2 -2 ' + (drawing.w + 4) + ' ' + (drawing.h + 4)">
                            @for (run of drawing.runs; track $index) {
                                <rect [attr.x]="run.x" [attr.y]="run.y" [attr.width]="run.w" height="1" [attr.fill]="run.fill" />
                            }
                        </svg>
                    }
                }
                @case ('icon') {
                    @if (bloom(); as flower) {
                        <app-flower-picture class="whole" [species]="flower.species" [colour]="flower.colour" />
                    } @else {
                        <app-item-icon class="icon" [itemId]="it.id" (failed)="from.noIcon(it.id)" />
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
            img, svg { width: 100%; height: 100%; object-fit: contain; }
            svg { width: 72%; height: 72%; }
            .icon { width: 32px; height: 32px; }
            .glyph { font-size: 24px; line-height: 1.2; }
            app-emote-preview { width: 100%; height: 100%; }
            :host(.large) { width: auto; height: auto; align-self: stretch; --worn-height: 100%; --stage-height: 100%; }
            :host(.large) .icon { width: 96px; height: 96px; }
            :host(.large) .glyph { font-size: 72px; }
            .whole { flex: 1 1 auto; align-self: stretch; min-width: 0; min-height: 0; box-sizing: border-box; }
        `,
    ],
})
export class WareArtComponent {
    readonly ware = input.required<QuickWare>();
    readonly counter = input.required<WaresCounter>();
    /** In the preview panel; all that needs 3D is fetched only then. */
    readonly large = input(false);
    /** The picture that did not come. */
    protected readonly broken = signal('');
    protected readonly bloom = computed(() => (this.large() ? this.counter().bloom(this.ware().id) : null));
}
