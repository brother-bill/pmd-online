import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { LibGameButtonDirective, LibGameStepperComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { HudIconComponent } from '../../../../../shared/components/hud-icon/hud-icon.component';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { WareArtComponent } from './ware-art.component';
import type { QuickWare, QuickWares } from './quick-wares';

export interface WaresPreviewData {
    readonly shop: QuickWares;
    /** What was on show when it was opened, in its order. */
    readonly wares: readonly QuickWare[];
    readonly at: number;
}

/**
 * One ware of the quick shop, large, with the ones before and after it a
 * press away. It can be ticked from here; what is chosen in a window of its
 * own is this dialog's result, for the shop to open.
 */
@Component({
    selector: 'app-wares-preview-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudIconComponent, LibGameButtonDirective, LibGameStepperComponent, PmdDialogFrameComponent, PmdDialogScrollDirective, WareArtComponent],
    template: `
        <app-pmd-dialog-frame [label]="ware().name" [size]="phone() ? 'screen' : 'full'" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ ware().name }}</h2>
            <div class="body">
                <app-ware-art class="art" [large]="true" [ware]="ware()" [counter]="data.shop.counter" />
                <div class="facts" appPmdDialogScroll>
                    <p class="price">{{ t('packRooms.wares.price', { price: number(ware().price) }) }}</p>
                    @if (ware().facts) {
                        <p>{{ ware().facts }}</p>
                    }
                    @if (data.shop.tab() !== 'ground') {
                        <p>{{ t('packRooms.wares.have', { count: number(ware().owned) }) }}</p>
                    }
                    @if (words()) {
                        <p class="words">{{ words() }}</p>
                    }
                    <p class="purse" data-testid="preview-purse">{{ data.shop.sale.purse() }}</p>
                    @if (ware().closed) {
                        <p class="closed">{{ ware().closed }}</p>
                    } @else if (ware().most > 0) {
                        <button type="button" libGameBtn variant="secondary" data-testid="preview-take" [attr.aria-pressed]="count() > 0" (click)="data.shop.toggle(ware())">{{ t(count() ? 'packRooms.wares.quick.taken' : 'packRooms.wares.quick.take') }}</button>
                        @if (count() && ware().most > 1) {
                            <lib-game-stepper [value]="count()" (valueChange)="data.shop.take(ware(), $event)" [min]="0" [max]="ware().most" [label]="t('packRooms.wares.whole.amount', { name: ware().name })" [decreaseLabel]="t('story.storage.qty.less')" [increaseLabel]="t('story.storage.qty.more')" [spinbuttonAttrs]="spinbuttonAttrs" />
                        }
                    } @else {
                        <button type="button" libGameBtn variant="secondary" data-testid="preview-choose" (click)="ref.close(ware())">{{ t('story.camp.ware.browse') }}</button>
                    }
                </div>
            </div>
            <div class="ways" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" data-testid="preview-prev" (click)="go(-1)"><app-hud-icon name="chevron-left" />{{ t('packRooms.wares.quick.prev') }}</button>
                <span class="count" role="status">{{ t('packRooms.wares.quick.place', { at: at() + 1, all: data.wares.length }) }}<span class="sr-only">{{ ware().name }}</span></span>
                <button type="button" libGameBtn variant="secondary" cdkFocusInitial data-testid="preview-next" (click)="go(1)">{{ t('packRooms.wares.quick.next') }}<app-hud-icon name="chevron-right" /></button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host { display: block; }
            app-pmd-dialog-frame { font-size: max(var(--ui-text-floor, 0px), 12px); line-height: 1.35; }
            p { margin: 0; }
            .body { flex: 1 1 auto; min-height: 0; display: flex; gap: var(--ui-space-4); }
            .art { flex: 1 1 60%; min-width: 0; min-height: 0; }
            .facts > * { flex: none; }
            .facts { flex: 1 1 30%; min-width: 120px; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; align-items: flex-start; gap: var(--ui-space-2); }
            @media (max-aspect-ratio: 1/1) { .body { flex-direction: column; } .art { flex: 1 1 auto; } .facts { flex: 0 1 auto; max-height: 45%; flex-flow: row wrap; align-items: center; column-gap: var(--ui-space-4); } }
            .purse { color: var(--pmd-gold); }
            .price { color: var(--pmd-gold); font-size: max(var(--ui-text-floor, 0px), 14px); }
            .closed { color: var(--pmd-info); }
            button { font-size: inherit; line-height: 1.2; --lib-game-btn-min-height: var(--ui-target-min); --lib-game-btn-padding: 4px 12px; }
            .ways { display: flex; align-items: center; justify-content: space-between; gap: var(--ui-space-3); --hud-icon-size: 10px; }
            .ways button { display: inline-flex; align-items: center; gap: 6px; }
        `,
    ],
})
export class WaresPreviewDialogComponent {
    protected readonly ref = inject<DialogRef<QuickWare>>(DialogRef);
    protected readonly data = inject<WaresPreviewData>(DIALOG_DATA);
    protected readonly phone = inject(PmdPointerMediaService).phone;
    private readonly translations = inject(TranslationService);
    /** The dialog walk leaves Up and Down to the number (`DialogService`'s arrow owners). */
    protected readonly spinbuttonAttrs = { 'data-pmd-arrow-owner': true } as const;
    protected readonly at = signal(this.data.at);
    /** As it is now: a purchase, or the packs' own list, may have changed it since. */
    protected readonly ware = computed(() => {
        const ware = this.data.wares[this.at()];
        return this.data.shop.shown().find(({ id }) => id === ware.id) ?? ware;
    });
    protected readonly count = computed(() => this.data.shop.countOf(this.ware()));
    protected readonly words = computed(() => (this.ware().picture ? '' : this.data.shop.counter.wordsOn(this.ware().id)));

    protected go(by: 1 | -1): void {
        const all = this.data.wares.length;
        this.at.update(at => (at + by + all) % all);
    }

    protected number(value: number): string {
        return this.data.shop.number(value);
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }
}
