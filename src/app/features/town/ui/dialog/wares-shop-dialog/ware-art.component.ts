import { ChangeDetectionStrategy, Component, computed, inject, input, resource, signal } from '@angular/core';

import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { ModelPictureService } from '../../../../../shared/components/item-icon/model-picture.service';
import { PiecePreviewComponent } from '../../../../home/ui/rooms/piece-preview/piece-preview.component';
import { RoomIconComponent } from '../../../../home/ui/rooms/room-icon/room-icon.component';
import { EmotePreviewComponent } from '../../../../multiplayer/ui/emote-preview/emote-preview.component';
import { WornPreviewComponent } from '../../worn-preview/worn-preview.component';
import type { QuickWare } from './quick-wares';
import type { WaresCounter } from './wares-counter';

/**
 * A ware of the quick shop as a picture: small on its tile, or large in the
 * preview panel, where furniture is in 3D, an outfit is worn, an emote is
 * played, a seed is in bloom and the ground is the camps to choose from.
 * Decorative: its name is beside it.
 */
@Component({
    selector: 'app-ware-art',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [EmotePreviewComponent, ItemIconComponent, PiecePreviewComponent, RoomIconComponent, WornPreviewComponent],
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
        } @else if (camps().length) {
            <ul class="camps whole">
                @for (camp of camps(); track camp.picture) {
                    <li><img alt="" decoding="async" [src]="camp.picture" (error)="hide($event)" />{{ camp.name }}</li>
                }
            </ul>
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
                    @if (bloom.value(); as flower) {
                        <img class="bloom whole" alt="" [src]="flower" />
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
            .glyph { font-size: 1.5rem; line-height: 1.2; }
            app-emote-preview { width: 100%; height: 100%; }
            :host(.large) { width: auto; height: auto; align-self: stretch; --worn-height: 100%; --stage-height: 100%; }
            :host(.large) .icon { width: 96px; height: 96px; }
            :host(.large) .glyph { font-size: 4.5rem; }
            .camps { display: grid; grid-template: repeat(2, minmax(0, 1fr)) / repeat(2, minmax(0, 1fr)); gap: var(--ui-space-2); margin: 0; padding: var(--ui-space-2); list-style: none; text-align: center; }
            .camps li { display: flex; flex-direction: column; min-height: 0; }
            .camps img { flex: 1 1 0; min-height: 0; }
            .whole { flex: 1 1 auto; align-self: stretch; min-width: 0; min-height: 0; box-sizing: border-box; }
        `,
    ],
})
export class WareArtComponent {
    private readonly models = inject(ModelPictureService);
    readonly ware = input.required<QuickWare>();
    readonly counter = input.required<WaresCounter>();
    /** In the preview panel; all that needs 3D is fetched only then. */
    readonly large = input(false);
    /** The picture that did not come. */
    protected readonly broken = signal('');
    protected readonly camps = computed(() => (this.large() ? this.counter().camps(this.ware().id) : []));
    /** The flower a seed grows into. The seed itself until it is drawn, and where it cannot be. */
    protected readonly bloom = resource({
        params: () => (this.large() && this.counter().bloom(this.ware().id)) || undefined,
        loader: ({ params: { species, colour } }) => this.models.flower(species, colour),
    });

    protected hide({ target }: Event): void {
        (target as HTMLElement).hidden = true;
    }
}
