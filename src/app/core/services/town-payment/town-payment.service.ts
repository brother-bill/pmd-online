import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../dialog/dialog.service';
import { SaveService } from '../save/save.service';
import { splitPayment, type PokePayment } from '../../../shared/lib/poke-payment/split-payment';

/**
 * A town price read against the bag and the bank, before anything is paid:
 * what the confirm line says and what the debit is then held to.
 */
export interface TownPaymentQuote {
    readonly price: number;
    /** The split as of the read, or null when the bag and the bank together are short. */
    readonly split: PokePayment | null;
}

/** What became of a till's payment. */
export type TownPaymentResult =
    | { readonly ok: true; readonly payment: PokePayment }
    /**
     * `'short'`: the bag and the bank together do not cover it (or the
     * balances moved under the confirm line). `'declined'`: the player said
     * no to paying part from the bank.
     */
    | { readonly ok: false; readonly reason: 'short' | 'declined' };

/**
 * The town till (phearow's list, owner-approved 2026-12-04): every town shop
 * pays through here, so a bag that is short is topped up from the Persian
 * Bank, and only after a line that says how much comes from each.
 *
 * - A price the bag covers is paid from the bag with no prompt, exactly as
 *   `SaveService.spendMoney` did.
 * - A price the bag does not cover, but the bag and the bank do, asks first
 *   (`confirmBankLine`), opening on Cancel because it spends savings (doc 19,
 *   the money rule). A shop that already asks "Buy this?" puts the same line
 *   in its own prompt's note (`bankLine`) instead of asking twice.
 * - Short of both, nothing is paid and nothing is asked: the shop says its
 *   own short line.
 *
 * The debit is `SaveService.payFromBagOrBank`, held to the bank share the
 * line named. Dungeon stalls never come here: they are paid from run money
 * (`features/dungeon/lib/kecleon-shop.ts`), and the bank stays in town.
 *
 * Multiplayer: a purchase is this player's own save. Nothing here touches a
 * party channel, and no peer's word reaches either purse.
 */
@Injectable({ providedIn: 'root' })
export class TownPaymentService {
    private readonly save = inject(SaveService);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);

    /** Read the bag and the bank and split `price` between them. Writes nothing. */
    async quote(price: number): Promise<TownPaymentQuote> {
        const profile = await this.save.getProfile();
        return { price, split: splitPayment(price, profile.money, profile.bankMoney ?? 0) };
    }

    /**
     * The sentence that says where the Poké comes from, or null when the bank
     * is not touched (the bag covers it, or both are short).
     */
    bankLine(quote: TownPaymentQuote): string | null {
        const split = quote.split;
        if (!split || split.bank <= 0) return null;
        return split.carried > 0
            ? this.t('story.bank.pay.split', { price: split.carried + split.bank, carried: split.carried, bank: split.bank })
            : this.t('story.bank.pay.all-bank', { price: split.bank, bank: split.bank });
    }

    /**
     * Ask before the bank is spent; true at once when it is not. `item` names
     * what is being bought in the prompt's title (omit it for a fee such as
     * a shelf refresh).
     */
    async confirmBankLine(quote: TownPaymentQuote, item?: string): Promise<boolean> {
        const line = this.bankLine(quote);
        if (!line) return true;
        return this.dialogs.confirm({
            title: item ? this.t('story.bank.pay.title-item', { item }) : this.t('story.bank.pay.title'),
            body: line,
            confirmLabel: this.t('story.bank.pay.yes'),
            cancelLabel: this.t('story.bank.pay.no'),
            defaultTo: 'cancel',
        });
    }

    /**
     * Pay a quote the player has already agreed to: never more from the bank
     * than it named. Null (nothing paid) when short now.
     */
    pay(quote: TownPaymentQuote): Promise<PokePayment | null> {
        return this.save.payFromBagOrBank(quote.price, quote.split?.bank ?? 0);
    }

    /**
     * The whole till for a shop with no prompt of its own: quote, refuse when
     * short, ask when the bank is needed, pay.
     */
    async payAtCounter(price: number, item?: string): Promise<TownPaymentResult> {
        const quote = await this.quote(price);
        if (!quote.split) return { ok: false, reason: 'short' };
        if (!(await this.confirmBankLine(quote, item))) return { ok: false, reason: 'declined' };
        const payment = await this.pay(quote);
        return payment ? { ok: true, payment } : { ok: false, reason: 'short' };
    }

    /** Hand a payment back to the purses it came from (the grant after it failed). */
    refund(payment: PokePayment): Promise<void> {
        return this.save.refundPayment(payment);
    }

    private t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
