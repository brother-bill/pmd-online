import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, inject, input, output, viewChild } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';

/** One thing for sale, in words. */
export interface PlainWare {
    readonly id: string;
    readonly name: string;
    readonly price: number;
    readonly priceText: string;
    /** The room it is of the set of. */
    readonly room: string;
    /** '' where it is not known. */
    readonly size: string;
    readonly owned: number;
    /** Why it cannot be bought now, in words; null when it can. */
    readonly refusal: string | null;
}

/**
 * Today's furniture as text, to buy from while the shop itself is not there
 * (owner 2026-12-26: "players can buy them without having to look at the
 * models"), and the quick shop's whole list. It needs no picture and no 3D view.
 */
@Component({
    selector: 'app-wares-plain-list',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogScrollDirective],
    host: { '[class.alone]': 'alone()' },
    template: `
        @if (!alone()) {
        <header>
            <h2 #head tabindex="-1" data-lib-focus-target>{{ t('shelf.today') }}</h2>
            <p class="purse">{{ purse() }}</p>
            <div class="ways">
                @if (ready()) {
                    <button type="button" libGameBtn data-testid="plain-go-in" (click)="wentIn.emit()">{{ t('goIn') }}</button>
                } @else if (broken()) {
                    <button type="button" libGameBtn data-testid="plain-retry" (click)="retry()">{{ t('retry') }}</button>
                }
                <button type="button" libGameBtn variant="secondary" data-testid="plain-exit" (click)="left.emit()">{{ t('exit') }}</button>
            </div>
        </header>
        <p class="state" role="status" data-testid="plain-state">{{ ready() ? t('ready') : state() }} {{ ready() ? '' : t('plainInfo') }}</p>
        <p class="notice" role="status" data-testid="plain-notice" [class.failed]="failed()">{{ notice() }}</p>
        }
        <div class="list" [appPmdDialogScroll]="!alone()" [attr.aria-label]="t('shelf.today')">
            @for (room of rooms(); track room.name) {
                <h3>{{ room.name }}</h3>
                <ul>
                    @for (ware of room.wares; track ware.id) {
                        <li [attr.data-ware]="ware.id">
                            <span class="what">
                                <span class="name">{{ ware.name }}</span>
                                <span class="facts">{{ factsOf(ware) }}</span>
                            </span>
                            <span class="price">{{ ware.priceText }}</span>
                            <button type="button" libGameBtn variant="secondary" [attr.aria-label]="translate('packRooms.wares.buyNamed', { name: ware.name, price: ware.priceText })" [attr.aria-disabled]="ware.refusal !== null || null" (click)="ware.refusal === null && bought.emit(ware)">{{ t('buy') }}</button>
                        </li>
                    }
                </ul>
            }
        </div>
    `,
    styles: [
        `
            :host { display: flex; flex-direction: column; gap: var(--ui-space-2); box-sizing: border-box; width: min(100%, 620px); height: 100%; min-height: 0; padding: var(--ui-space-3); color: #fff; font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1))); line-height: 1.35; }
            header { display: flex; flex-wrap: wrap; align-items: center; gap: var(--ui-space-2) var(--ui-space-4); }
            h2, h3, p, ul { margin: 0; padding: 0; font-weight: normal; }
            h2 { font-size: max(var(--ui-text-floor, 0px), calc(16px * var(--ui-font-scale, 1))); line-height: 1.3; }
            h3 { margin-top: var(--ui-space-3); color: var(--pmd-info); font-size: inherit; line-height: 1.35; }
            .purse, .price { color: var(--pmd-gold); }
            .ways { display: flex; gap: var(--ui-space-2); margin-inline-start: auto; }
            .notice { min-height: 1.35em; color: var(--pmd-ok); }
            .notice.failed { color: var(--pmd-warn); }
            .list { flex: 1 1 0; min-height: 0; overflow-y: auto; padding-inline-end: var(--ui-space-3); }
            :host(.alone) { width: 100%; height: auto; padding: 0; font-size: inherit; }
            :host(.alone) .list { flex: none; padding-inline-end: 0; overflow: visible; }
            :host(.alone) h3:first-child { margin-top: 0; }
            li { display: flex; align-items: center; gap: var(--ui-space-3); padding: 3px 0; border-bottom: 1px solid rgb(255 255 255 / 0.14); list-style: none; }
            .what { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }
            .facts { color: rgb(255 255 255 / 0.75); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); }
            button { font-size: inherit; line-height: 1.2; --lib-game-btn-padding: 4px 10px; --lib-game-btn-min-height: var(--ui-target-min); }
        `,
    ],
})
export class WaresPlainListComponent {
    readonly rows = input.required<readonly PlainWare[]>();
    /** Only the rows: the window they are in has the name, the purse and the last word, and scrolls them (the quick shop). */
    readonly alone = input(false);
    readonly purse = input('');
    /** How the last purchase went. */
    readonly notice = input('');
    readonly failed = input(false);
    /** How the shop itself is coming along, in words. */
    readonly state = input('');
    /** It is there now. */
    readonly ready = input(false);
    /** It will not come by itself. */
    readonly broken = input(false);
    readonly bought = output<PlainWare>();
    readonly wentIn = output<void>();
    readonly retried = output<void>();
    readonly left = output<void>();

    protected readonly rooms = computed(() => {
        const rooms = new Map<string, PlainWare[]>();
        for (const ware of this.rows()) rooms.set(ware.room, [...(rooms.get(ware.room) ?? []), ware]);
        return [...rooms].map(([name, wares]) => ({ name, wares }));
    });
    private readonly translations = inject(TranslationService);
    private readonly head = viewChild<string, ElementRef<HTMLElement>>('head', { read: ElementRef });

    constructor() {
        // The shop behind has no focus to give: the keys start on its name, on nothing that buys.
        afterNextRender(() => this.focusHead());
    }

    protected retry(): void {
        this.focusHead();
        this.retried.emit();
    }

    private focusHead(): void {
        this.head()?.nativeElement.focus({ preventScroll: true });
    }

    protected t(key: 'shelf.today' | 'goIn' | 'retry' | 'exit' | 'ready' | 'plainInfo' | 'buy'): string {
        return this.translate(`packRooms.wares.${key}`);
    }

    protected translate(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    protected factsOf({ size, owned, refusal }: PlainWare): string {
        return [size, owned ? this.translate('packRooms.wares.have', { count: owned }) : '', refusal ?? ''].filter(Boolean).join(' · ');
    }
}
