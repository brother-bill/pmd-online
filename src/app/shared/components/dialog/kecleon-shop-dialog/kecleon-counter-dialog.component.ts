import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import type { ShopCheckoutChoice, ShopCheckoutSheet } from '../../../lib/dungeon/kecleon-shop';

/**
 * The in-dungeon counter's two sheets (doc 30 §1.3): Kecleon asking to be
 * paid for what you are carrying off his carpet, and Kecleon offering to buy
 * something out of your bag.
 *
 * Chrome is `PmdDialogFrame` and `.pmd-button`, like every other dialog —
 * this file adds copy and rows, nothing else. It lives beside the hub shop
 * dialog on purpose: same brother, same counter, different floor.
 *
 * Copy is i18n-keyed (`story.shop.*` in public/i18n/{en,es,ja}.json). The
 * dungeon MESSAGE LOG stays inline English like the rest of the log — see
 * CLAUDE.md's note on that known gap.
 */

/**
 * Exported since doc 30 §1.3.2: the Secret Bazaar's five counters are the
 * same counter — a title, a line of the keeper's voice, priced rows and a
 * way out — so the bazaar sheet imports this rather than growing a second
 * copy of it (`secret-bazaar-dialog.component.ts`). If you are about to
 * paste these rules into a third in-dungeon counter, import them instead.
 */
export const COUNTER_STYLES = `
    app-pmd-dialog-frame {
        width: 380px;
        max-height: calc(70dvh * var(--ui-dialog-zoom-inv, 0.3333));
    }

    /* The title is i18n-keyed and ja.json renders it in kana, which the
       80-codepoint game font does not carry — so the heading is sized by a
       fallback face and must state its own line box rather than inherit the
       global h2.title 0.625 (= the game font's own). 1.2 is the value the
       other fallback-sized headings use, and unlike line-height:normal it
       stays proportional through the pane zoom. Specificity (0,2,2) beats
       the global rule outright rather than betting on stylesheet order;
       ui-scale.config.spec.ts fails if a title skips this. */
    app-pmd-dialog-frame h2.title {
        line-height: 1.2;
    }

    .title {
        margin: 0 0 8px;
        font-size: calc(16px * var(--ui-font-scale, 1));
    }

    .body {
        margin: 0 0 8px;
        font-size: calc(13px * var(--ui-font-scale, 1));
        line-height: 1.5;
    }

    .rows {
        list-style: none;
        margin: 0 0 8px;
        padding: 0;
    }

    .row {
        display: flex;
        align-items: center;
        gap: 8px;
        background: rgba(255, 255, 255, 0.07);
        border: 1px solid rgba(255, 255, 255, 0.2);
        border-radius: 4px;
        padding: 3px 8px;
        margin-bottom: 2px;
        font-size: calc(12px * var(--ui-font-scale, 1));
    }

    .name {
        flex: 1;
    }

    .price {
        color: var(--pmd-gold-bright);
    }

    .total {
        margin: 0 0 4px;
        font-size: calc(13px * var(--ui-font-scale, 1));
        color: var(--pmd-gold-bright);
    }

    .note {
        margin: 0;
        font-size: calc(11px * var(--ui-font-scale, 1));
        color: #ff8a65;
    }

    .actions {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin-top: 8px;
    }

    .action {
        font-size: calc(12px * var(--ui-font-scale, 1));
        padding: 7px 12px;
        text-align: left;
    }
`;

/** Pay / put back / walk out with them. */
@Component({
    selector: 'app-kecleon-checkout-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.shop.checkout.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.shop.checkout.title') }}</h2>
            <p class="body">{{ t('story.shop.checkout.lede') }}</p>
            <ul class="rows">
                @for (line of data.lines; track line.itemKey) {
                <li class="row">
                    <span class="name"
                        >{{ line.name }}@if (line.count > 1) { <small>×{{ line.count }}</small> }</span
                    >
                    <span class="price">{{ line.price }}P</span>
                </li>
                }
            </ul>
            <p class="total" role="status">
                {{ t('story.shop.checkout.total', { total: data.total, money: data.money }) }}
            </p>
            @if (!data.canPay) {
            <p class="note">{{ t('story.shop.checkout.short') }}</p>
            }
            <div class="actions" pmdDialogFooter>
                <button
                    type="button"
                    class="pmd-button action"
                    [disabled]="!data.canPay"
                    (click)="dialogRef.close('pay')">
                    {{ t('story.shop.checkout.pay') }}
                </button>
                <button type="button" class="pmd-button action" (click)="dialogRef.close('put-back')">
                    {{ t('story.shop.checkout.put-back') }}
                </button>
                <button type="button" class="pmd-button action" (click)="dialogRef.close('steal')">
                    {{ t('story.shop.checkout.steal') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [COUNTER_STYLES],
})
export class KecleonCheckoutDialogComponent {
    protected readonly dialogRef = inject<DialogRef<ShopCheckoutChoice>>(DialogRef);
    protected readonly data = inject<ShopCheckoutSheet>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}

export interface KecleonSellOffer {
    itemKey: string;
    name: string;
    price: number;
}

/** "I'll give you N Poké for that" — the selling half. */
@Component({
    selector: 'app-kecleon-sell-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.shop.sell.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.shop.sell.title') }}</h2>
            <p class="body">{{ offer() }}</p>
            <div class="actions" pmdDialogFooter>
                <button type="button" class="pmd-button action" (click)="dialogRef.close(true)">
                    {{ t('story.shop.sell.accept') }}
                </button>
                <button type="button" class="pmd-button action" (click)="dialogRef.close(false)">
                    {{ t('story.shop.sell.decline') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [COUNTER_STYLES],
})
export class KecleonSellDialogComponent {
    protected readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
    protected readonly data = inject<KecleonSellOffer>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);

    protected readonly offer = computed(() =>
        this.t('story.shop.sell.offer', { item: this.data.name, price: this.data.price }),
    );

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
