import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { FlowerPictureComponent } from '../../../../../shared/components/item-icon/flower-picture.component';
import { FurniturePictureComponent } from '../../../../../shared/components/item-icon/furniture-picture.component';
import type { BedRow, YardBedsService } from '../../../services/yard-beds.service';
import type { NudgeWay } from '../../../view-3d/rooms/pack-room';
import { MOVE_WAYS } from '../yard-moves/yard-moves.component';

/** What a button here asks for of the bed in hand. */
export type BedAct = 'down' | 'turn' | 'putAway' | 'cancel';

/** The garden in the yard's panel: the bed in hand, and all there is to plant or bring out. */
@Component({
    selector: 'app-yard-beds',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [FlowerPictureComponent, FurniturePictureComponent, LibGameButtonDirective],
    template: `
        <p class="note">{{ t('info') }}</p>
        @if (beds().inHand(); as held) {
            <div class="row" role="group" [attr.aria-label]="move('ways.label', { name: held.name })">
                <strong class="name">{{ held.name }}</strong>
                @if (!held.fast) {
                    @for (each of ways; track each.way) {
                        <button type="button" libGameBtn variant="secondary" class="way" [attr.data-way]="each.way" [attr.aria-label]="move('ways.' + each.way)" (click)="nudged.emit(each.way)"><span aria-hidden="true">{{ each.glyph }}</span></button>
                    }
                }
            </div>
            <div class="row">
                @if (!held.fast) {
                    <button type="button" libGameBtn data-bed-act="down" [attr.aria-disabled]="!!held.trouble || beds().busy() || null" (click)="acted.emit('down')">{{ t(held.fresh ? 'plant' : 'down') }}</button>
                }
                @if (held.turns) {
                    <button type="button" libGameBtn variant="secondary" data-bed-act="turn" (click)="acted.emit('turn')">{{ t('turn') }}</button>
                }
                @if (!held.fresh) {
                    <button type="button" libGameBtn variant="secondary" data-bed-act="putAway" [attr.aria-disabled]="beds().busy() || null" (click)="acted.emit('putAway')">{{ t('putAway') }}</button>
                }
                <button type="button" libGameBtn variant="secondary" data-bed-act="cancel" (click)="acted.emit('cancel')">{{ t('cancel') }}</button>
            </div>
        }
        <p class="note" [class.no]="!!trouble()" role="status" data-testid="yard-beds-status">{{ status() }}</p>
        @if (beds().rows().length) {
            <ul class="grid" [attr.aria-label]="t('list')">
                @for (row of beds().rows(); track row.key) {
                    <li>
                        <button type="button" libGameBtn variant="card" class="bed" [attr.data-bed]="row.key" [attr.aria-label]="spoken(row)" [attr.aria-disabled]="beds().busy() || null" (click)="taken.emit(row)">
                            @if (row.flower; as flower) {
                                <app-flower-picture [species]="flower.species" [colour]="flower.colour" />
                            } @else {
                                <app-furniture-picture [itemId]="row.furnitureId" />
                            }
                            <span class="line">{{ row.name }}</span>
                            <span class="line extra">{{ note(row) }}</span>
                        </button>
                    </li>
                }
            </ul>
        } @else {
            <p class="note" data-testid="yard-beds-none">{{ t('none') }}</p>
        }
        <button type="button" libGameBtn variant="secondary" class="guide" data-testid="yard-beds-guide" (click)="guide.emit()">{{ t('guide') }}</button>
    `,
    styles: [
        `
            :host { display: flex; flex-direction: column; gap: var(--ui-space-2); --lib-game-btn-padding: 4px 8px; --lib-game-btn-min-height: var(--ui-target-min); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .note { margin: 0; }
            .note:empty { display: none; }
            .no { color: var(--pmd-warn); }
            .row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--ui-space-2); }
            .name { flex: 1 1 100%; }
            .guide { align-self: flex-start; }
            .way { min-width: var(--ui-target-min); }
            .grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(62px, 1fr)); gap: 3px; --lib-game-btn-card-padding: 3px 2px; --lib-game-btn-card-border-width: 1px; }
            .bed { display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 0; width: 100%; height: 100%; min-width: 0; font-size: max(var(--ui-text-floor, 0px), calc(8px * var(--ui-font-scale, 1))); line-height: 1.25; }
            app-flower-picture, app-furniture-picture { width: 34px; height: 34px; }
            .line { width: 100%; text-align: center; overflow-wrap: anywhere; }
            .extra { color: var(--pmd-gold); }
        `,
    ],
})
export class YardBedsComponent {
    readonly beds = input.required<YardBedsService>();
    readonly taken = output<BedRow>();
    readonly nudged = output<NudgeWay>();
    readonly acted = output<BedAct>();
    readonly guide = output<void>();

    protected readonly ways = MOVE_WAYS;
    private readonly translations = inject(TranslationService);

    protected readonly trouble = computed(() => {
        const held = this.beds().inHand();
        return held?.fast ?? this.beds().refused() ?? held?.trouble ?? null;
    });
    protected readonly status = computed(() => this.trouble() ?? (this.beds().inHand() ? this.t('fits') : ''));

    protected note(row: BedRow): string {
        return row.kind === 'away' ? this.t('away') : this.t(row.kind === 'seed' ? 'seeds' : 'owned', { count: row.count });
    }

    protected spoken(row: BedRow): string {
        return `${row.name}, ${this.note(row)}`;
    }

    protected move(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(`packRooms.yard.move.${key}`, params) as string;
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(`packRooms.yard.beds.${key}`, params) as string;
    }
}
