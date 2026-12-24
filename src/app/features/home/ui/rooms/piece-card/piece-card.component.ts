import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { LibGameButtonDirective, LibInfoTipComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import type { CatalogPiece } from '../../../view-3d/rooms/pack-room-decor';
import { waresRoom } from '../../../view-3d/rooms/pack-room-wares';
import { piecePicture } from '../../../view-3d/rooms/pack-yard';
import { WaresTrackedService } from '../../../services/wares-tracked.service';
import { RoomIconComponent } from '../room-icon/room-icon.component';

/** The chosen piece: its picture, name, price, set and size, and Track with what that does. More buttons go in it. As high with nothing chosen, so what is under it stays where it is. */
@Component({
    selector: 'app-piece-card',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibInfoTipComponent, RoomIconComponent],
    template: `
        @if (slim()) {
        <div class="line" [class.quiet]="!name()">
            @if (name()) {
                <strong class="cut">{{ name() }}</strong>
                <span class="price">{{ price() }}</span>
                <button type="button" libGameBtn variant="secondary" data-testid="piece-more" [attr.aria-label]="t('packRooms.about', { name: name() })" [attr.aria-expanded]="more()" (click)="more.set(!more())"><app-room-icon name="info" /></button>
            } @else {
                <span role="status">{{ hint() }}</span>
            }
        </div>
        }
        @if (!slim() || (name() && more())) {
        <div class="card">
            <span class="picture">
                @if (piece(); as ware) {
                    <img alt="" width="64" height="64" [src]="pictureOf(ware)" />
                }
            </span>
            <div class="facts">
                @if (name()) {
                    <strong>{{ name() }}</strong>
                } @else {
                    <span role="status">{{ hint() }}</span>
                }
                @if (price()) {
                    <span class="price">{{ price() }}</span>
                }
                @for (detail of details(); track $index) {
                    <span>{{ detail }}</span>
                }
            </div>
            <div class="does">
                <ng-content />
                @if (piece() || !name()) {
                    @let ware = sold();
                    <span class="pair">
                        <button type="button" libGameBtn variant="secondary" data-testid="piece-track" [attr.aria-pressed]="!!ware && tracked.has(ware)" [attr.aria-disabled]="!ware || null" (click)="ware && tracked.toggle(ware)">
                            <app-room-icon name="track" /> {{ t(ware && tracked.has(ware) ? 'packRooms.wares.tracked' : 'packRooms.wares.track') }}
                        </button>
                        <lib-info-tip [label]="t('packRooms.about', { name: t('packRooms.wares.track') })"><p>{{ t('packRooms.wares.trackInfo') }}</p></lib-info-tip>
                    </span>
                }
            </div>
        </div>
        }
    `,
    styles: [
        `
            :host { display: block; flex-shrink: 0; }
            /* On a phone one line, as high with nothing in it: what is under it stays where it is. */
            .line { display: flex; align-items: center; gap: 8px; min-height: var(--ui-target-min); font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1))); line-height: 1.25; --room-icon-size: 16px; --lib-game-btn-padding: 3px 7px; --lib-game-btn-min-height: var(--ui-target-min); }
            .line button { margin-inline-start: auto; }
            .line.quiet { opacity: 0.85; }
            .cut { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            .card { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; box-sizing: border-box; padding: 5px 7px; border: 1px solid rgb(255 215 106 / 0.45); border-radius: var(--ui-radius-md); background: linear-gradient(135deg, rgb(255 215 106 / 0.16), rgb(74 104 190 / 0.2) 60%); font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1))); line-height: 1.3; }
            img { display: block; width: 100%; height: 100%; object-fit: contain; }
            .picture { flex: none; width: 42px; height: 42px; border-radius: 5px; background: radial-gradient(circle at 50% 40%, rgb(255 255 255 / 0.22), rgb(255 255 255 / 0.04)); }
            /* A name, a price and two lines, whether there are any or not: what is under the card never moves (owner 2026-12-22). */
            .facts { flex: 1 1 100px; min-width: 0; min-height: calc(2 * 1.3 * max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1))) + 2 * 1.3em + 3px); display: flex; flex-direction: column; gap: 1px; }
            .facts strong, .price { font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1))); }
            .price { color: var(--pmd-gold); }
            .does { flex: 1 1 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; --room-icon-size: 13px; --lib-game-btn-padding: 3px 7px; --lib-game-btn-min-height: var(--ui-target-min); --lib-game-btn-gap: 4px; --lib-game-btn-display: inline-flex; }
            .pair { display: inline-flex; align-items: center; gap: 2px; }
            /* Track alone, or held upright: one line, as the list under it needs the height. */
            .card:not(:has(.does > :not(.pair))) { flex-wrap: nowrap; }
            .card:not(:has(.does > :not(.pair))) .does { flex: 0 1 auto; }
            @media (max-aspect-ratio: 1/1) { .card { flex-wrap: nowrap; } .does { flex: 0 1 auto; } }
        `,
    ],
})
export class PieceCardComponent {
    /** As the packs' list has it; without one there is no picture, and only what the shop has can be tracked. */
    readonly piece = input<CatalogPiece | null>(null);
    /** Empty while nothing is chosen: the hint is shown in its place. */
    readonly name = input.required<string>();
    readonly hint = input('');
    readonly price = input('');
    readonly details = input<readonly string[]>([]);
    /** On a phone: its name and price on one line, the rest behind a button. */
    readonly slim = input(false);
    protected readonly more = signal(false);

    protected readonly sold = computed(() => {
        const piece = this.piece();
        return piece && waresRoom(piece.file) ? piece : null;
    });
    protected readonly tracked = inject(WaresTrackedService);
    protected readonly pictureOf = piecePicture;
    private readonly translations = inject(TranslationService);

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }
}
