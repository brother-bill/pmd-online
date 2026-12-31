import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { WaresTrackedService } from '../../../services/wares-tracked.service';
import type { CatalogPiece } from '../../../view-3d/rooms/pack-room-decor';
import { piecePicture } from '../../../view-3d/rooms/pack-yard';
import { HudIconComponent } from '../../../../../shared/components/hud-icon/hud-icon.component';
import { RoomIconComponent } from '../room-icon/room-icon.component';

/** What the bar has to say of the chosen thing. */
export interface ChosenWare {
    readonly name: string;
    readonly price: string;
    /** Its set and size, how many are owned. */
    readonly details: string;
    readonly onSale: boolean;
    /** For sale today, or why not, in words. */
    readonly state: string;
}

/**
 * The chosen piece along the foot of the shop: what it is, its price, and in
 * words whether it can be bought now; Buy is always there and never moves
 * (owner 2026-12-22: "I have to scroll slightly down to buy", "those buttons
 * shift the UI"). Its height is the same with nothing chosen.
 */
@Component({
    selector: 'app-ware-bar',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudIconComponent, LibGameButtonDirective, RoomIconComponent],
    template: `
        <section class="bar" [class.card]="card()" [attr.aria-label]="t('packRooms.wares.details')" data-testid="wares-card">
            <span class="picture">
                @if (piece(); as ware) {
                    <img alt="" width="64" height="64" [src]="pictureOf(ware)" />
                }
            </span>
            <div class="facts">
                @if (ware(); as chosen) {
                    <span class="line"><strong>{{ chosen.name }}</strong> <span class="price">{{ chosen.price }}</span></span>
                    <span class="line">{{ chosen.details }}</span>
                } @else {
                    <span class="line">{{ hint() }}</span>
                }
            </div>
            <div class="corner">
                <ng-content select="[wareActs]" />
                @if (card()) {
                    <button type="button" libGameBtn variant="ghost" class="close" data-testid="wares-close" [attr.aria-label]="t('packRooms.menu.close')" (click)="left.emit()"><app-hud-icon name="close" /></button>
                }
            </div>
            <div class="facts money">
                <span class="line" role="status" data-testid="wares-state" [class.sale]="ware()?.onSale && !failed()" [class.failed]="failed()">{{ notice() || (ware()?.state ?? '') }}</span>
                <span class="line" data-testid="wares-money">{{ purse() }}</span>
            </div>
            <div class="does">
                <button type="button" libGameBtn class="buy" data-testid="wares-buy" [attr.data-pmd-hold-subject]="piece()?.picture" [attr.aria-disabled]="!canBuy() || null" (click)="canBuy() && bought.emit()"><app-room-icon name="buy" />{{ t('packRooms.wares.buy') }}</button>
                <button type="button" libGameBtn variant="secondary" data-testid="piece-track" [attr.aria-pressed]="tracking()" [attr.aria-disabled]="!piece() || null" (click)="track()"><app-room-icon name="track" />{{ t('packRooms.wares.track') }}</button>
                <button type="button" libGameBtn variant="secondary" data-testid="wares-alike" [attr.aria-disabled]="!piece() || null" (click)="piece() && alike.emit()">{{ t('packRooms.wares.alike') }}</button>
            </div>
        </section>
    `,
    styles: [
        `
            :host { display: block; flex: none; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .bar { display: flex; align-items: center; gap: var(--ui-space-3); box-sizing: border-box; padding: 5px 8px; border: 1px solid rgb(255 215 106 / 0.45); border-radius: var(--ui-radius-md); background: linear-gradient(135deg, rgb(255 215 106 / 0.16), rgb(74 104 190 / 0.2) 60%); }
            .picture { flex: none; width: 38px; height: 38px; border-radius: 5px; background: radial-gradient(circle at 50% 40%, rgb(255 255 255 / 0.22), rgb(255 255 255 / 0.04)); }
            img { display: block; width: 100%; height: 100%; object-fit: contain; }
            .facts { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
            /* A line each, whatever they say: nothing under or beside them moves. */
            .line { display: block; min-height: 1.35em; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
            strong, .price { font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1))); }
            .facts:not(.money) .line:first-child { min-height: calc(1.35 * max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1)))); }
            .price { margin-inline-start: 6px; color: var(--pmd-gold); }
            .money { text-align: end; }
            .sale { color: var(--pmd-ok); }
            .failed { color: var(--pmd-warn); }
            .does { flex: none; display: flex; gap: 5px; --room-icon-size: 15px; --lib-game-btn-padding: 5px 10px; --lib-game-btn-min-height: var(--ui-target-min); --lib-game-btn-gap: 5px; --lib-game-btn-display: inline-flex; }
            .corner { flex: none; align-self: flex-start; display: flex; gap: 3px; --hud-icon-size: var(--ui-icon-md); --room-icon-size: var(--ui-icon-md); --lib-game-btn-padding: 3px; --lib-game-btn-min-height: var(--ui-target-min); }
            .corner:empty { display: none; }
            .close { min-width: var(--ui-target-min); }
            .does button { font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1))); line-height: 1.2; }
            .buy { min-width: 84px; justify-content: center; }
            /* Over the picture while the buyer walks round: narrow, and dark enough to be read on any room. */
            .card { flex-wrap: wrap; gap: 4px 8px; background-color: var(--pmd-place-card); }
            .card .money { flex-basis: 100%; flex-direction: row; gap: 8px; text-align: start; order: 1; }
            .card .money .line:first-child { flex: 1 1 auto; }
            .card .money .line:last-child { flex: none; }
            .card .does { flex: 1 1 100%; flex-wrap: wrap; order: 2; }
            .card .does button { flex: 1 1 auto; justify-content: center; }
            @media (max-aspect-ratio: 1/1) {
                .bar { flex-wrap: wrap; gap: 4px 8px; }
                .money { flex-basis: 100%; flex-direction: row; gap: 8px; text-align: start; order: 1; }
                .money .line:first-child { flex: 1 1 auto; }
                .money .line:last-child { flex: none; }
                .does { flex: 1 1 100%; order: 2; }
                .does button { flex: 1 1 auto; justify-content: center; }
            }
        `,
    ],
})
export class WareBarComponent {
    /** The furniture chosen, which has a picture and can be tracked; a wall or a floor has neither. */
    readonly piece = input<CatalogPiece | null>(null);
    readonly ware = input.required<ChosenWare | null>();
    readonly canBuy = input.required<boolean>();
    /** What to do while nothing is chosen. */
    readonly hint = input('');
    /** How the last purchase went; it stands in the state's place. */
    readonly notice = input('');
    /** Whether `notice` says that nothing was bought. */
    readonly failed = input(false);
    readonly purse = input('');
    /** A small card over the picture, which can be put away, in place of the bar along the foot. */
    readonly card = input(false);
    readonly left = output<void>();
    readonly bought = output<void>();
    readonly alike = output<void>();

    protected readonly tracked = inject(WaresTrackedService);
    protected readonly pictureOf = piecePicture;
    protected readonly tracking = computed(() => {
        const piece = this.piece();
        return !!piece && this.tracked.has(piece);
    });
    private readonly translations = inject(TranslationService);

    protected t(key: string): string {
        return this.translations.instant(key) as string;
    }

    protected track(): void {
        const piece = this.piece();
        if (piece) this.tracked.toggle(piece);
    }
}
